import type { PoolClient } from 'pg';
import type { BankEvent } from '../events/schemas.js';
import type { StoredEvent, StoredResponse } from './session.repository.js';

export interface Slots {
  stored: Map<number, StoredEvent>;
  buffered: Map<number, unknown>;
  knownAccounts: Set<string>;
}

/**
 * Everything needed to place a batch of deliveries, in one round trip. Must follow the session lock
 * in a separate statement, so it sees what the previous holder committed.
 */
export async function inspectSlots(
  client: PoolClient,
  sessionId: string,
  seqs: number[],
  accountIds: string[],
): Promise<Slots> {
  const result = await client.query<{
    kind: 'stored' | 'buffered' | 'account';
    seq: string | null;
    payload: unknown;
    response_status: number;
    response_body: object;
    account_id: string;
  }>(
    `SELECT 'stored' AS kind, seq, payload, response_status, response_body, NULL AS account_id
     FROM events WHERE session_id = $1 AND seq = ANY($2::bigint[])
     UNION ALL
     SELECT 'buffered', seq, payload, NULL, NULL, NULL FROM buffered_events WHERE session_id = $1
     UNION ALL
     SELECT 'account', NULL, NULL, NULL, NULL, account_id
     FROM accounts WHERE session_id = $1 AND account_id = ANY($3)`,
    [sessionId, seqs, accountIds],
  );
  const slots: Slots = { stored: new Map(), buffered: new Map(), knownAccounts: new Set() };
  for (const row of result.rows) {
    if (row.kind === 'account') slots.knownAccounts.add(row.account_id);
    else if (row.kind === 'buffered') slots.buffered.set(Number(row.seq), row.payload);
    else {
      slots.stored.set(Number(row.seq), {
        payload: row.payload,
        response: { status: row.response_status, body: row.response_body },
      });
    }
  }
  return slots;
}

/** Buffers future events and starts the gap timer if it is not already running. */
export async function insertBuffered(
  client: PoolClient,
  sessionId: string,
  events: Map<number, unknown>,
): Promise<void> {
  await client.query(
    `WITH buffered AS (
       INSERT INTO buffered_events (session_id, seq, payload)
       SELECT $1, * FROM unnest($2::bigint[], $3::text[]::json[])
     )
     UPDATE sessions SET gap_started_at = COALESCE(gap_started_at, clock_timestamp())
     WHERE session_id = $1`,
    [sessionId, [...events.keys()], [...events.values()].map((value) => JSON.stringify(value))],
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
