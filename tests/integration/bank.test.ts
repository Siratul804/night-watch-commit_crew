import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { migrate } from '../../src/db/migrate.js';
import type { EvaluateRules } from '../../src/modules/bank/rule-evaluator.js';
import { moneyIn, otherMoneyEvents, sessionStart, transfer } from '../support/events.js';

const connectionString = process.env['TEST_DATABASE_URL'];
const run = `${String(Date.now())}-${String(process.pid)}`;
const id = (name: string) => `bank-${name}-${run}`;

// Test double, not fraud logic: the amount's last digit picks the outcome.
const evaluateRules: EvaluateRules = ({ event }) => {
  const digit = event.amount % 10;
  const decision = digit === 1 ? 'HOLD' : digit === 2 || digit === 3 ? 'DECLINE' : 'APPROVE';
  return {
    decision,
    reasonCodes: [digit === 0 ? 'NONE' : 'ACCOUNT_TAKEOVER'],
    matchedRules: digit === 0 ? [] : ['T-1'],
    freeze: digit === 3,
    facts: {},
  };
};

interface Body {
  decision: string;
  reason_codes: string[];
  balance_after: number;
  actions: unknown[];
}

describe.skipIf(!connectionString)('banking (needs TEST_DATABASE_URL)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({
      database: { connectionString: connectionString ?? '' },
      logger: false,
      evaluateRules,
    });
    await migrate(app.database);
  });

  afterAll(async () => {
    await app.close();
  });

  const send = async (payload: object) => {
    const response = await app.inject({ method: 'POST', url: '/decide', payload });
    return { status: response.statusCode, body: response.json<Body>() };
  };

  const rows = async (sql: string, sessionId: string) =>
    (await app.database.query<Record<string, unknown>>(sql, [sessionId])).rows;

  const balances = async (sid: string): Promise<unknown> =>
    Object.fromEntries<unknown>(
      (
        await rows(
          'SELECT account_id, available_balance::int AS b FROM accounts WHERE session_id = $1',
          sid,
        )
      ).map((row) => [String(row['account_id']), row['b']]),
    );

  const holds = (sid: string) =>
    rows(
      `SELECT ref_seq::int, account_id, receiver_account_id, amount::int, status
       FROM holds WHERE session_id = $1 ORDER BY ref_seq`,
      sid,
    );

  /** Every account must equal its opening balance plus its ledger entries. */
  const inconsistent = (sid: string) =>
    rows(
      `SELECT a.account_id FROM accounts a
       LEFT JOIN ledger_entries l USING (session_id, account_id)
       WHERE a.session_id = $1 GROUP BY a.session_id, a.account_id
       HAVING a.available_balance <> a.opening_balance + COALESCE(SUM(l.amount), 0)`,
      sid,
    );

  /** A night with A-113 (80000) and A-200 (500). */
  const night = async (name: string, capacity = 5) => {
    const sid = id(name);
    const start = sessionStart(sid);
    start.config.hold_capacity_per_hour = capacity;
    start.config.rules.rules = []; // outcomes come from the test evaluator
    start.config.accounts.push({ account_id: 'A-200', customer_id: 'C-200', balance: 500 });
    expect((await send(start)).status).toBe(200);
    return sid;
  };

  it('credits salary and remittance', async () => {
    const sid = await night('credit');
    const remittance = { ...otherMoneyEvents(sid)[3], seq: 3, amount: 2001 };

    const salary = await send(moneyIn(sid, 2, 1003));

    expect(salary).toEqual({
      status: 200,
      body: {
        decision: 'APPROVE',
        reason_codes: ['NONE'],
        matched_rules: [],
        actions: [],
        balance_after: 81003,
        facts: {},
        explanation: expect.any(String) as string,
      },
    });
    expect((await send(remittance)).body).toMatchObject({
      decision: 'APPROVE',
      reason_codes: ['NONE'],
      balance_after: 83004,
    });
    expect(await inconsistent(sid)).toEqual([]);
  });

  it('debits every approved money-out type', async () => {
    const sid = await night('debit');

    for (const event of otherMoneyEvents(sid).slice(0, 3)) {
      expect((await send(event)).body.decision).toBe('APPROVE');
    }
    expect((await send(transfer(sid, 5, 700))).body.balance_after).toBe(79000);
    expect(await balances(sid)).toMatchObject({ 'A-113': 79000 });
    expect(await inconsistent(sid)).toEqual([]);
  });

  it('declines insufficient funds and a rule DECLINE without moving money', async () => {
    const sid = await night('decline');

    expect((await send(transfer(sid, 2, 80010))).body).toMatchObject({
      decision: 'DECLINE',
      reason_codes: ['INSUFFICIENT_FUNDS'],
      balance_after: 80000,
      actions: [],
    });
    expect((await send(transfer(sid, 3, 102))).body).toMatchObject({
      decision: 'DECLINE',
      balance_after: 80000,
      actions: [],
    });
    expect(await balances(sid)).toMatchObject({ 'A-113': 80000 });
    expect(await rows('SELECT 1 FROM ledger_entries WHERE session_id = $1', sid)).toEqual([]);
  });

  it('freezes on a freeze rule, rejects later money-out, and still takes money in', async () => {
    const sid = await night('freeze');

    expect((await send(transfer(sid, 2, 103))).body).toMatchObject({
      decision: 'DECLINE',
      actions: [{ type: 'FREEZE', account_id: 'A-113' }],
    });
    expect((await send(transfer(sid, 3, 100))).body).toMatchObject({
      decision: 'DECLINE',
      reason_codes: ['ACCOUNT_FROZEN'],
      matched_rules: [],
      actions: [],
      balance_after: 80000,
    });
    expect((await send(moneyIn(sid, 4, 50))).body).toMatchObject({
      decision: 'APPROVE',
      balance_after: 80050,
    });
  });

  it('reserves a HOLD', async () => {
    const sid = await night('hold');

    expect((await send(transfer(sid, 2, 15001))).body).toMatchObject({
      decision: 'HOLD',
      balance_after: 64999,
    });
    expect(await holds(sid)).toEqual([
      {
        ref_seq: 2,
        account_id: 'A-113',
        receiver_account_id: null,
        amount: 15001,
        status: 'OPEN',
      },
    ]);
    expect(await inconsistent(sid)).toEqual([]);
  });

  it('applies hold capacity per Dhaka hour', async () => {
    const sid = await night('capacity', 1);
    await send(transfer(sid, 2, 101));

    expect((await send(transfer(sid, 3, 101))).body).toMatchObject({
      decision: 'APPROVE',
      reason_codes: ['HOLD_CAPACITY_EXCEEDED'],
    });
    const nextHour = transfer(sid, 4, 101, { at: '2026-12-10T23:00:00+06:00' });
    expect((await send(nextHour)).body.decision).toBe('HOLD');
    expect(await holds(sid)).toHaveLength(2);
  });

  it('credits an approved internal transfer at once', async () => {
    const sid = await night('internal');

    await send(transfer(sid, 2, 1000, { rail: 'INTERNAL', to: 'A-200' }));

    expect(await balances(sid)).toEqual({ 'A-113': 79000, 'A-200': 1500 });
    expect(await inconsistent(sid)).toEqual([]);
  });

  it('does not credit a held internal transfer, but remembers the receiver', async () => {
    const sid = await night('internal-hold');

    await send(transfer(sid, 2, 1001, { rail: 'INTERNAL', to: 'A-200' }));

    expect(await balances(sid)).toEqual({ 'A-113': 78999, 'A-200': 500 });
    expect(await holds(sid)).toMatchObject([{ receiver_account_id: 'A-200', status: 'OPEN' }]);
  });

  it('rejects unknown accounts without storing the event', async () => {
    const sid = await night('unknown');
    const unknown = { status: 400, body: { error: 'UNKNOWN_ACCOUNT' } };

    expect(await send(transfer(sid, 2, 10, { from: 'A-999' }))).toEqual(unknown);
    expect(await send(transfer(sid, 2, 10, { rail: 'INTERNAL', to: 'A-999' }))).toEqual(unknown);
    expect(await send(moneyIn(sid, 2, 10, 'A-999'))).toEqual(unknown);
    expect((await send(transfer(sid, 2, 10))).status).toBe(200);
  });

  it('applies concurrent copies of one event only once', async () => {
    const sid = await night('dup');

    const replies = await Promise.all(
      Array.from({ length: 10 }, () => send(transfer(sid, 2, 1000))),
    );

    expect(new Set(replies.map((reply) => JSON.stringify(reply))).size).toBe(1);
    expect(await balances(sid)).toMatchObject({ 'A-113': 79000 });
  });

  it('never overdraws under 30 concurrent withdrawals', async () => {
    const sid = await night('race');

    const replies = await Promise.all(
      Array.from({ length: 30 }, (_, i) => send(transfer(sid, i + 2, 10000))),
    );

    expect(replies.filter((r) => r.body.decision === 'APPROVE')).toHaveLength(8);
    expect(replies.filter((r) => r.body.reason_codes[0] === 'INSUFFICIENT_FUNDS')).toHaveLength(22);
    expect(await balances(sid)).toMatchObject({ 'A-113': 0 });
    expect(await inconsistent(sid)).toEqual([]);
  });

  it('rolls back every change if storing the event fails', async () => {
    const sid = await night('atomic');
    // Fail the last write of the transaction, for this session only.
    const trigger = `fail_${String(process.pid)}`;
    await app.database.query(`
      CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END $$;
      CREATE TRIGGER ${trigger} BEFORE INSERT ON events FOR EACH ROW
        WHEN (NEW.session_id = '${sid}') EXECUTE FUNCTION ${trigger}();`);

    try {
      for (const amount of [1001, 103, 1000]) {
        const event = transfer(sid, 2, amount, { rail: 'INTERNAL', to: 'A-200' });
        expect((await send(event)).status).toBe(500);
      }
    } finally {
      await app.database.query(`DROP FUNCTION ${trigger}() CASCADE`);
    }

    expect(await balances(sid)).toEqual({ 'A-113': 80000, 'A-200': 500 });
    expect(await holds(sid)).toEqual([]);
    expect(await rows('SELECT 1 FROM ledger_entries WHERE session_id = $1', sid)).toEqual([]);
    expect(await rows('SELECT 1 FROM accounts WHERE session_id = $1 AND frozen', sid)).toEqual([]);
  });
});
