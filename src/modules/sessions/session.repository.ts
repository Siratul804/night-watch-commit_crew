import type { PoolClient } from 'pg';
import type { BankEvent, SessionStart } from '../events/schemas.js';
import type { CompileResult, Ruleset } from './ruleset.js';

export interface StoredResponse {
  status: number;
  body: object;
}

export interface StoredEvent {
  payload: unknown;
  response: StoredResponse;
}

const toJson = (value: unknown): string | null => (value === null ? null : JSON.stringify(value));

const rulesetStatus = (result: CompileResult) => (result.ok ? 'ACCEPTED' : 'FAILED');

/** Inserts the session. Returns false if this session_id already exists. */
export async function insertSession(
  client: PoolClient,
  event: SessionStart,
  compiled: CompileResult,
): Promise<boolean> {
  const { config } = event;
  const result = await client.query(
    `INSERT INTO sessions (session_id, night_start, night_end, hold_capacity_per_hour,
       gap_timeout_ms, ruleset, ruleset_version, ruleset_status, compiled_rules)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (session_id) DO NOTHING`,
    [
      event.session_id,
      config.night_start,
      config.night_end,
      config.hold_capacity_per_hour,
      config.gap_timeout_ms,
      JSON.stringify(config.rules),
      config.rules.version,
      rulesetStatus(compiled),
      toJson(compiled.ok ? compiled.compiled : null),
    ],
  );
  return result.rowCount === 1;
}

export async function insertAccounts(client: PoolClient, event: SessionStart): Promise<void> {
  await client.query(
    `INSERT INTO accounts (session_id, account_id, customer_id, opening_balance, available_balance)
     SELECT $1, account_id, customer_id, balance, balance
     FROM json_to_recordset($2) AS a(account_id text, customer_id text, balance bigint)`,
    [event.session_id, JSON.stringify(event.config.accounts)],
  );
}

export interface SessionState {
  holdCapacityPerHour: number;
  ruleset: Ruleset;
  compiledRules: unknown;
  nextSeq: number;
}

/** Locks the session row until commit, so one night's events are applied one at a time. */
export async function lockSession(
  client: PoolClient,
  sessionId: string,
): Promise<SessionState | undefined> {
  const result = await client.query<{
    hold_capacity_per_hour: string;
    ruleset: Ruleset;
    ruleset_status: string;
    compiled_rules: unknown;
    next_seq: string;
  }>(
    `SELECT hold_capacity_per_hour, ruleset, ruleset_status, compiled_rules, next_seq
     FROM sessions WHERE session_id = $1 FOR UPDATE`,
    [sessionId],
  );
  const row = result.rows[0];
  return (
    row && {
      nextSeq: Number(row.next_seq),
      holdCapacityPerHour: Number(row.hold_capacity_per_hour),
      ruleset: row.ruleset,
      compiledRules: row.ruleset_status === 'ACCEPTED' ? row.compiled_rules : null,
    }
  );
}

export async function findEvent(
  client: Pick<PoolClient, 'query'>,
  sessionId: string,
  seq: number,
): Promise<StoredEvent | undefined> {
  const result = await client.query<{
    payload: unknown;
    response_status: number;
    response_body: object;
  }>(
    `SELECT payload, response_status, response_body FROM events
     WHERE session_id = $1 AND seq = $2`,
    [sessionId, seq],
  );
  const row = result.rows[0];
  return (
    row && {
      payload: row.payload,
      response: { status: row.response_status, body: row.response_body },
    }
  );
}

export async function insertEvent(
  client: PoolClient,
  event: BankEvent,
  payload: unknown,
  response: StoredResponse,
): Promise<void> {
  await client.query(
    `INSERT INTO events (session_id, seq, type, ts, payload, response_status, response_body)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      event.session_id,
      event.seq,
      event.type,
      event.ts,
      JSON.stringify(payload),
      response.status,
      JSON.stringify(response.body),
    ],
  );
}

export async function replaceRuleset(
  client: PoolClient,
  sessionId: string,
  ruleset: Ruleset,
  compiled: unknown,
): Promise<void> {
  await client.query(
    `UPDATE sessions SET ruleset = $2, ruleset_version = $3, ruleset_status = 'ACCEPTED',
       compiled_rules = $4
     WHERE session_id = $1`,
    [sessionId, JSON.stringify(ruleset), ruleset.version, toJson(compiled)],
  );
}

export async function markEnded(client: PoolClient, sessionId: string): Promise<void> {
  await client.query(`UPDATE sessions SET status = 'ENDED' WHERE session_id = $1`, [sessionId]);
}
