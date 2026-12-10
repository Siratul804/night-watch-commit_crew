import type { PoolClient } from 'pg';

export interface Account {
  available: number;
  frozen: boolean;
  /** Holds already taken in the given Dhaka hour, across the night. */
  holdsThisHour: number;
}

/** Callers must already hold the session lock. */
export async function findAccount(
  client: PoolClient,
  sessionId: string,
  accountId: string,
  dhakaHour: string,
): Promise<Account | undefined> {
  const result = await client.query<{
    available_balance: string;
    frozen: boolean;
    holds: number;
  }>(
    `SELECT available_balance, frozen,
       (SELECT count(*)::int FROM holds WHERE session_id = $1 AND dhaka_hour = $3) AS holds
     FROM accounts WHERE session_id = $1 AND account_id = $2`,
    [sessionId, accountId, dhakaHour],
  );
  const row = result.rows[0];
  return (
    row && {
      available: Number(row.available_balance),
      frozen: row.frozen,
      holdsThisHour: row.holds,
    }
  );
}

export interface LedgerEntry {
  sessionId: string;
  seq: number;
  accountId: string;
  kind: 'CREDIT' | 'DEBIT' | 'RESERVE' | 'RELEASE';
  /** Signed change to the available balance. */
  amount: number;
}

/** Changes a balance and records why, in one round trip. */
export async function post(client: PoolClient, entry: LedgerEntry): Promise<void> {
  await client.query(
    `WITH changed AS (
       UPDATE accounts SET available_balance = available_balance + $3
       WHERE session_id = $1 AND account_id = $2
     )
     INSERT INTO ledger_entries (session_id, account_id, amount, seq, kind)
     VALUES ($1, $2, $3, $4, $5)`,
    [entry.sessionId, entry.accountId, entry.amount, entry.seq, entry.kind],
  );
}

export async function insertHold(
  client: PoolClient,
  hold: {
    sessionId: string;
    seq: number;
    accountId: string;
    receiverAccountId: string | null;
    amount: number;
    dhakaHour: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO holds (session_id, ref_seq, account_id, receiver_account_id, amount, dhaka_hour)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [hold.sessionId, hold.seq, hold.accountId, hold.receiverAccountId, hold.amount, hold.dhakaHour],
  );
}

export async function freezeAccount(
  client: PoolClient,
  sessionId: string,
  accountId: string,
): Promise<void> {
  await client.query(
    'UPDATE accounts SET frozen = true WHERE session_id = $1 AND account_id = $2',
    [sessionId, accountId],
  );
}
