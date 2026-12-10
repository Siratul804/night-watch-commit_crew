import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import type { EvaluateRules } from '../../src/modules/bank/rule-evaluator.js';
import { migrate } from '../../src/db/migrate.js';
import { ACK, envelope, ruleset, sessionStart, transfer } from '../support/events.js';

const connectionString = process.env['TEST_DATABASE_URL'];
const run = `${String(Date.now())}-${String(process.pid)}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Test double: an amount ending in 1 is held.
const evaluateRules: EvaluateRules = ({ event, facts }) => ({
  decision: event.amount % 10 === 1 ? 'HOLD' : 'APPROVE',
  reasonCodes: ['NONE'],
  matchedRules: [],
  freeze: false,
  facts,
});

describe.skipIf(!connectionString)('sequencing and verdicts (needs TEST_DATABASE_URL)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({
      database: { connectionString: connectionString ?? '' },
      logger: false,
      evaluateRules,
      compileRuleset: () => ({ ok: true, compiled: null }),
    });
    await migrate(app.database);
  });

  afterAll(async () => {
    await app.close();
  });

  const send = async (payload: object) => {
    const response = await app.inject({ method: 'POST', url: '/decide', payload });
    return { status: response.statusCode, body: response.json<Record<string, unknown>>() };
  };

  const rows = async (sql: string, sid: string) =>
    (await app.database.query<Record<string, unknown>>(sql, [sid])).rows;

  const balances = async (sid: string) =>
    (
      await rows(
        'SELECT available_balance::int AS b FROM accounts WHERE session_id = $1 ORDER BY account_id',
        sid,
      )
    ).map((row) => row['b']);

  /** A night with A-113 (80000) and A-200 (500). */
  const night = async (name: string, gapMs = 400) => {
    const sid = `seq-${name}-${run}`;
    const start = sessionStart(sid);
    start.config.gap_timeout_ms = gapMs;
    start.config.accounts.push({ account_id: 'A-200', customer_id: 'C-200', balance: 500 });
    expect(await send(start)).toEqual({ status: 200, body: ACK });
    return sid;
  };

  const verdict = (sid: string, seq: number, ref: number, value: string) => ({
    ...envelope(sid, seq, 'ANALYST_VERDICT'),
    ref_seq: ref,
    verdict: value,
  });

  it('processes in seq order, not arrival order', async () => {
    const sid = await night('order', 3000);

    // Held back until seq 2 arrives; seq 2 must spend first.
    const third = send(transfer(sid, 3, 50000));
    await sleep(100);
    const second = await send(transfer(sid, 2, 40000));

    expect(second.body).toMatchObject({ decision: 'APPROVE', balance_after: 40000 });
    expect((await third).body).toMatchObject({
      decision: 'DECLINE',
      reason_codes: ['INSUFFICIENT_FUNDS'],
    });
  });

  it('gives up a missing seq after the gap timeout, then rejects the late copy', async () => {
    const sid = await night('gap');
    const started = Date.now();

    expect((await send(transfer(sid, 4, 100))).status).toBe(200);
    expect(Date.now() - started).toBeGreaterThanOrEqual(390);
    expect(await send(transfer(sid, 2, 100))).toEqual({
      status: 409,
      body: { error: 'STALE_SEQ' },
    });
    expect((await send(transfer(sid, 3, 100))).status).toBe(409);
    expect((await send(transfer(sid, 5, 100))).body).toMatchObject({ balance_after: 79800 });
  });

  it('buffers a burst arriving in reverse and applies each event once', async () => {
    const sid = await night('burst', 3000);
    const seqs = Array.from({ length: 30 }, (_, i) => 31 - i);

    const replies = await Promise.all(seqs.map((seq) => send(transfer(sid, seq, 100))));

    expect(replies.map((r) => r.body['balance_after'])).toEqual(
      seqs.map((seq) => 80000 - (seq - 1) * 100),
    );
  });

  it('gives duplicates of a buffered event the same response', async () => {
    const sid = await night('dup-buffered', 3000);
    const copies = Array.from({ length: 5 }, () => send(transfer(sid, 3, 100)));
    await sleep(100);
    expect((await send(transfer(sid, 3, 999))).body).toEqual({ error: 'PAYLOAD_MISMATCH' });
    await send(transfer(sid, 2, 100));

    const replies = await Promise.all(copies);

    expect(new Set(replies.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(await balances(sid)).toEqual([79800, 500]);
  });

  it('applies each event once when a batch holds duplicates and a changed copy', async () => {
    const sid = await night('batch-dup', 5000);
    const copies = [5, 4, 5, 3, 4, 3].map((seq) => send(transfer(sid, seq, 100)));
    await sleep(600);
    const changed = send(transfer(sid, 4, 999));
    const first = [send(transfer(sid, 2, 100)), send(transfer(sid, 2, 100))];

    expect((await changed).body).toEqual({ error: 'PAYLOAD_MISMATCH' });
    const replies = await Promise.all([...copies, ...first]);
    expect(replies.map((r) => r.body['balance_after'])).toEqual([
      79600, 79700, 79600, 79800, 79700, 79800, 79900, 79900,
    ]);
    expect(await balances(sid)).toEqual([79600, 500]);
    expect(await rows('SELECT seq FROM events WHERE session_id = $1', sid)).toHaveLength(5);
  });

  it('leaves nothing behind when a batch fails, then applies it on redelivery', async () => {
    const sid = await night('batch-fail', 6000);
    const trigger = `fail_batch_${String(process.pid)}`;
    await app.database.query(`
      CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END $$;
      CREATE TRIGGER ${trigger} BEFORE INSERT ON events FOR EACH ROW
        WHEN (NEW.session_id = '${sid}' AND NEW.seq = 3) EXECUTE FUNCTION ${trigger}();`);

    const third = send(transfer(sid, 3, 100));
    try {
      await sleep(600);
      expect((await send(transfer(sid, 2, 100))).status).toBe(500);
      expect(await balances(sid)).toEqual([80000, 500]);
      expect(await rows('SELECT seq FROM events WHERE session_id = $1', sid)).toHaveLength(1);
    } finally {
      await app.database.query(`DROP FUNCTION ${trigger}() CASCADE`);
    }

    expect((await send(transfer(sid, 2, 100))).body).toMatchObject({ balance_after: 79900 });
    expect((await third).body).toMatchObject({ balance_after: 79800 });
    expect(await balances(sid)).toEqual([79800, 500]);
  });

  it('compares documented fields only', async () => {
    const sid = await night('compare');
    const event = transfer(sid, 2, 100);
    const first = await send(event);
    await send({ ...envelope(sid, 3, 'RULES_UPDATE'), rules: ruleset('R-9') });

    for (const same of [
      { ...event, received_at: '2026-12-10T23:59:59+06:00' },
      { ...event, extra: 1, customer: { ...event.customer, nickname: 'x' } },
      { ...event, memo: null },
    ]) {
      expect(await send(same)).toEqual(first);
    }
    for (const changed of [
      { ...event, amount: 101 },
      { ...event, ts: '2026-12-10T22:30:01+06:00' },
      { ...event, memo: '' },
    ]) {
      expect(await send(changed)).toEqual({ status: 409, body: { error: 'PAYLOAD_MISMATCH' } });
    }
    expect(await balances(sid)).toEqual([79900, 500]);
  });

  it('releases a held amount on FRAUD, once', async () => {
    const sid = await night('fraud');
    await send(transfer(sid, 2, 1001, { rail: 'INTERNAL', to: 'A-200' }));

    expect(await send(verdict(sid, 3, 2, 'FRAUD'))).toEqual({ status: 200, body: ACK });
    await send(verdict(sid, 4, 2, 'FRAUD'));
    await send(verdict(sid, 5, 2, 'LEGIT'));

    expect(await balances(sid)).toEqual([80000, 500]);
    expect(await rows('SELECT status FROM holds WHERE session_id = $1', sid)).toEqual([
      { status: 'RELEASED' },
    ]);
  });

  it('captures on LEGIT and credits the internal receiver, once', async () => {
    const sid = await night('legit');
    await send(transfer(sid, 2, 1001, { rail: 'INTERNAL', to: 'A-200' }));
    await send(verdict(sid, 3, 2, 'LEGIT'));
    await send(verdict(sid, 4, 2, 'LEGIT'));
    await send(verdict(sid, 5, 2, 'FRAUD'));

    expect(await balances(sid)).toEqual([78999, 1501]);
    expect(await rows('SELECT status FROM holds WHERE session_id = $1', sid)).toEqual([
      { status: 'CAPTURED' },
    ]);
  });

  it('marks the payee of any fraud transfer, only in its session, with no money effect', async () => {
    const sid = await night('payee');
    const other = await night('payee-other');
    await send(transfer(sid, 2, 100)); // approved, not held
    await send(verdict(sid, 3, 2, 'FRAUD'));
    await send(verdict(sid, 4, 99, 'FRAUD')); // future seq
    await send(verdict(sid, 5, 1, 'LEGIT')); // not a money event

    expect(await balances(sid)).toEqual([79900, 500]);
    expect(
      await rows('SELECT payee_account_id FROM fraud_payees WHERE session_id = $1', sid),
    ).toEqual([{ payee_account_id: 'X-771' }]);
    expect(
      await rows('SELECT payee_account_id FROM fraud_payees WHERE session_id = $1', other),
    ).toEqual([]);
  });

  it('marks SESSION_END only when its turn comes', async () => {
    const sid = await night('end', 3000);
    const end = send(envelope(sid, 3, 'SESSION_END'));
    await sleep(100);
    const status = () => rows('SELECT status FROM sessions WHERE session_id = $1', sid);

    expect(await status()).toEqual([{ status: 'ACTIVE' }]);
    await send(transfer(sid, 2, 100));
    expect(await end).toEqual({ status: 200, body: ACK });
    expect(await status()).toEqual([{ status: 'ENDED' }]);
  });
});

describe.skipIf(!connectionString)('Night 0 in delivery order', () => {
  it('matches every delivery with the real compiler', async () => {
    const app = await buildApp({
      database: { connectionString: connectionString ?? '' },
      logger: false,
    });
    await migrate(app.database);
    const { deliveries, waves } = JSON.parse(
      readFileSync('fixtures/Night_Watch_Night_0.json', 'utf8'),
    ) as {
      waves: { order: number[] }[];
      deliveries: {
        wave: string;
        event: { seq: number };
        status: number;
        body: Record<string, unknown>;
      }[];
    };
    const check = async ({ event, status, body }: (typeof deliveries)[number]) => {
      const response = await app.inject({
        method: 'POST',
        url: '/decide',
        payload: { ...event, session_id: `seq-night0-${run}` },
      });
      const { explanation, ...expected } = body;
      expect(response.statusCode).toBe(status);
      expect(response.json()).toEqual(
        explanation ? { ...expected, explanation: expect.any(String) as string } : expected,
      );
    };

    const pending: Promise<void>[] = [];
    const ooo = deliveries.filter((d) => d.wave === 'ooo');
    for (const delivery of deliveries.filter((d) => d.event.seq < 3)) await check(delivery);
    for (const seq of waves[0]?.order ?? []) {
      pending.push(check(ooo.find((d) => d.event.seq === seq) as (typeof deliveries)[number]));
      await sleep(100);
    }
    await Promise.all(pending);
    for (const delivery of deliveries.filter((d) => d.event.seq > 4)) await check(delivery);
    await app.close();
  });
});
