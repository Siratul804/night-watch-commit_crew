import type { PoolClient } from 'pg';
import { post } from './bank.repository.js';

export interface Verdict {
  session_id: string;
  seq: number;
  ref_seq: number;
  verdict: 'FRAUD' | 'LEGIT';
}

/**
 * Problem Statement §10.4. Must run inside the transaction that holds the session lock. Only an
 * OPEN hold moves money, so a repeated verdict changes nothing.
 */
export async function applyVerdict(client: PoolClient, event: Verdict): Promise<void> {
  const { session_id: sessionId, seq, ref_seq: refSeq, verdict } = event;
  if (refSeq >= seq) return;

  const resolved = await client.query<{
    account_id: string;
    receiver_account_id: string | null;
    amount: string;
  }>(
    `UPDATE holds SET status = $3
     WHERE session_id = $1 AND ref_seq = $2 AND status = 'OPEN'
     RETURNING account_id, receiver_account_id, amount`,
    [sessionId, refSeq, verdict === 'FRAUD' ? 'RELEASED' : 'CAPTURED'],
  );
  const hold = resolved.rows[0];
  if (hold) {
    const entry = { sessionId, seq, amount: Number(hold.amount) };
    if (verdict === 'FRAUD') {
      await post(client, { ...entry, accountId: hold.account_id, kind: 'RELEASE' });
    } else if (hold.receiver_account_id !== null) {
      // The sender was already debited when the amount was reserved.
      await post(client, { ...entry, accountId: hold.receiver_account_id, kind: 'CREDIT' });
    }
  }

  if (verdict === 'FRAUD') {
    // Whatever was decided about it, a processed TRANSFER names its payee.
    await client.query(
      `INSERT INTO fraud_payees (session_id, payee_account_id, confirmed_by_seq)
       SELECT session_id, payload -> 'counterparty' ->> 'account_id', $3
       FROM events WHERE session_id = $1 AND seq = $2 AND type = 'TRANSFER'
       ON CONFLICT DO NOTHING`,
      [sessionId, refSeq, seq],
    );
  }
}
