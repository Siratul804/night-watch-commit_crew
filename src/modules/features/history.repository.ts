import type { PoolClient } from 'pg';
import type { BankEvent } from '../events/schemas.js';
import { parseEvent } from '../events/validate.js';

/**
 * The night's processed events before `seq`. Only valid, non-duplicate events are ever stored.
 * Re-parsing drops unlisted fields, which must be ignored.
 */
export async function loadHistory(
  client: PoolClient,
  sessionId: string,
  seq: number,
): Promise<BankEvent[]> {
  const result = await client.query<{ payload: Record<string, unknown> }>(
    'SELECT payload FROM events WHERE session_id = $1 AND seq < $2 ORDER BY seq',
    [sessionId, seq],
  );
  return result.rows.map(({ payload }) => {
    const parsed = parseEvent(payload);
    if (!parsed.ok) throw new Error(`Stored event no longer validates: ${parsed.error}`);
    return parsed.event;
  });
}
