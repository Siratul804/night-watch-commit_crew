import type { PoolClient } from 'pg';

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

export async function insertBuffered(
  client: PoolClient,
  sessionId: string,
  seq: number,
  payload: unknown,
): Promise<void> {
  await client.query('INSERT INTO buffered_events (session_id, seq, payload) VALUES ($1, $2, $3)', [
    sessionId,
    seq,
    JSON.stringify(payload),
  ]);
}

/** Removes the processed event and moves the night on. */
export async function advance(client: PoolClient, sessionId: string, seq: number): Promise<void> {
  await client.query('DELETE FROM buffered_events WHERE session_id = $1 AND seq = $2', [
    sessionId,
    seq,
  ]);
  await client.query(
    'UPDATE sessions SET next_seq = $2, gap_started_at = NULL WHERE session_id = $1',
    [sessionId, seq + 1],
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

export async function isGapExpired(
  client: Pick<PoolClient, 'query'>,
  sessionId: string,
): Promise<boolean> {
  const result = await client.query<{ expired: boolean | null }>(
    `SELECT ${GAP_EXPIRED} AS expired FROM sessions WHERE session_id = $1`,
    [sessionId],
  );
  return result.rows[0]?.expired === true;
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
