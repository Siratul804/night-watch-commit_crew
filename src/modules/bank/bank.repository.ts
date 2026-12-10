import type { PoolClient } from 'pg';

export interface Account {
  available: number;
  frozen: boolean;
}

/** Callers must already hold the session lock. */
export async function findAccount(
  client: PoolClient,
  sessionId: string,
  accountId: string,
): Promise<Account | undefined> {
  const result = await client.query<{ available_balance: string; frozen: boolean }>(
    'SELECT available_balance, frozen FROM accounts WHERE session_id = $1 AND account_id = $2',
    [sessionId, accountId],
  );
  const row = result.rows[0];
  return row && { available: Number(row.available_balance), frozen: row.frozen };
}

export async function countHolds(
  client: PoolClient,
  sessionId: string,
  dhakaHour: string,
): Promise<number> {
  const result = await client.query<{ used: number }>(
    'SELECT count(*)::int AS used FROM holds WHERE session_id = $1 AND dhaka_hour = $2',
    [sessionId, dhakaHour],
  );
  return result.rows[0]?.used ?? 0;
}

export interface LedgerEntry {
  sessionId: string;
  seq: number;
  accountId: string;
  kind: 'CREDIT' | 'DEBIT' | 'RESERVE' | 'RELEASE';
  /** Signed change to the available balance. */
  amount: number;
}

/** Changes a balance and records why. */
export async function post(client: PoolClient, entry: LedgerEntry): Promise<void> {
  const values = [entry.sessionId, entry.accountId, entry.amount];
  await client.query(
    `UPDATE accounts SET available_balance = available_balance + $3
     WHERE session_id = $1 AND account_id = $2`,
    values,
  );
  await client.query(
    `INSERT INTO ledger_entries (session_id, account_id, amount, seq, kind)
     VALUES ($1, $2, $3, $4, $5)`,
    [...values, entry.seq, entry.kind],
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
