import type { PoolClient } from 'pg';
import type { BankEvent } from '../events/schemas.js';
import type { StoredEvent, StoredResponse } from './session.repository.js';

export interface Slot {
  stored: StoredEvent | undefined;
  buffered: Record<string, unknown> | undefined;
  anyBuffered: boolean;
  knownAccounts: number;
}

/**
 * Everything needed to place one delivery, in one round trip. Must follow the session lock in a
 * separate statement, so it sees what the previous holder committed.
 */
export async function inspectSlot(
  client: PoolClient,
  sessionId: string,
  seq: number,
  accountIds: string[],
): Promise<Slot> {
  const result = await client.query<{
    payload: unknown;
    response_status: number | null;
    response_body: object;
    buffered: Record<string, unknown> | null;
    any_buffered: boolean;
    known_accounts: number;
  }>(
    `SELECT e.payload, e.response_status, e.response_body,
       (SELECT payload FROM buffered_events WHERE session_id = $1 AND seq = $2) AS buffered,
       EXISTS (SELECT 1 FROM buffered_events WHERE session_id = $1) AS any_buffered,
       (SELECT count(*)::int FROM accounts
        WHERE session_id = $1 AND account_id = ANY($3)) AS known_accounts
     FROM (SELECT 1) AS one
     LEFT JOIN events e ON e.session_id = $1 AND e.seq = $2`,
    [sessionId, seq, accountIds],
  );
  const row = result.rows[0];
  if (!row) throw new Error('Slot query returned nothing');
  return {
    stored:
      row.response_status === null
        ? undefined
        : {
            payload: row.payload,
            response: { status: row.response_status, body: row.response_body },
          },
    buffered: row.buffered ?? undefined,
    anyBuffered: row.any_buffered,
    knownAccounts: row.known_accounts,
  };
}

export async function findBuffered(
  client: PoolClient,
  sessionId: string,
  seq: number,
): Promise<Record<string, unknown> | undefined> {
  const result = await client.query<{ payload: Record<string, unknown> }>(
    'SELECT payload FROM buffered_events WHERE session_id = $1 AND seq = $2',
    [sessionId, seq],
  );
  return result.rows[0]?.payload;
}

/** Buffers a future event and starts the gap timer if it is not already running. */
export async function insertBuffered(
  client: PoolClient,
  sessionId: string,
  seq: number,
  payload: unknown,
): Promise<void> {
  await client.query(
    `WITH buffered AS (
       INSERT INTO buffered_events (session_id, seq, payload) VALUES ($1, $2, $3)
     )
     UPDATE sessions SET gap_started_at = COALESCE(gap_started_at, clock_timestamp())
     WHERE session_id = $1`,
    [sessionId, seq, JSON.stringify(payload)],
  );
}

/** Stores a processed event with its response and moves the night on. */
export async function complete(
  client: PoolClient,
  event: BankEvent,
  payload: unknown,
  response: StoredResponse,
): Promise<void> {
  await client.query(
    `WITH stored AS (
       INSERT INTO events (session_id, seq, type, ts, payload, response_status, response_body)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
     ), unbuffered AS (
       DELETE FROM buffered_events WHERE session_id = $1 AND seq = $2
     )
     UPDATE sessions SET next_seq = $2::bigint + 1, gap_started_at = NULL WHERE session_id = $1`,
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

/** Starts the gap timer if events are still waiting, and clears it if none are. */
export async function updateGapTimer(client: PoolClient, sessionId: string): Promise<void> {
  await client.query(
    `UPDATE sessions SET gap_started_at = CASE
       WHEN EXISTS (SELECT 1 FROM buffered_events b WHERE b.session_id = $1)
       THEN COALESCE(gap_started_at, clock_timestamp()) END
     WHERE session_id = $1`,
    [sessionId],
  );
}

const GAP_EXPIRED = `clock_timestamp() >=
  gap_started_at + gap_timeout_ms::double precision * interval '1 millisecond'`;

/** The missing seq whose gap has timed out, if any. */
export async function overdueSeq(
  client: Pick<PoolClient, 'query'>,
  sessionId: string,
): Promise<number | undefined> {
  const result = await client.query<{ next_seq: string }>(
    `SELECT next_seq FROM sessions WHERE session_id = $1 AND ${GAP_EXPIRED}`,
    [sessionId],
  );
  const row = result.rows[0];
  return row && Number(row.next_seq);
}

/** Gives up every missing seq before the earliest waiting event. */
export async function skipGap(
  client: PoolClient,
  sessionId: string,
  force: boolean,
): Promise<void> {
  await client.query(
    `UPDATE sessions s SET gap_started_at = NULL,
       next_seq = (SELECT min(seq) FROM buffered_events b WHERE b.session_id = s.session_id)
     WHERE session_id = $1 AND ($2 OR ${GAP_EXPIRED})
       AND EXISTS (SELECT 1 FROM buffered_events b WHERE b.session_id = s.session_id)`,
    [sessionId, force],
  );
}
