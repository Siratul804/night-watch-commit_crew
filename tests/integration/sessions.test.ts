import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { migrate } from '../../src/db/migrate.js';
import type { CompileRuleset } from '../../src/modules/sessions/ruleset.js';
import { ACK, envelope, nonMoneyEvents, ruleset, sessionStart } from '../support/events.js';

const connectionString = process.env['TEST_DATABASE_URL'];
const run = `${String(Date.now())}-${String(process.pid)}`;
const id = (name: string) => `${name}-${run}`;

// Stands in for the Task 06 compiler: fails any ruleset whose version starts with "BAD".
const compileRuleset: CompileRuleset = (rules) =>
  rules.version.startsWith('BAD') ? { ok: false } : { ok: true, compiled: null };

const FAILED = { error: 'COMPILATION_FAILED' };

describe.skipIf(!connectionString)('sessions (needs TEST_DATABASE_URL)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({
      database: { connectionString: connectionString ?? '' },
      logger: false,
      compileRuleset,
    });
    await migrate(app.database);
    await migrate(app.database); // re-running must be a no-op
  });

  afterAll(async () => {
    await app.close();
  });

  const send = async (payload: object) => {
    const response = await app.inject({ method: 'POST', url: '/decide', payload });
    return { status: response.statusCode, body: response.json<unknown>() };
  };

  const rows = async (sql: string, sessionId: string) =>
    (await app.database.query<Record<string, unknown>>(sql, [sessionId])).rows;

  const session = async (sessionId: string) =>
    (await rows('SELECT * FROM sessions WHERE session_id = $1', sessionId))[0];

  const history = (sessionId: string) =>
    rows('SELECT seq::int, type FROM events WHERE session_id = $1 ORDER BY seq', sessionId);

  const accounts = (sessionId: string) =>
    rows(
      `SELECT account_id, customer_id, opening_balance::int, available_balance::int
       FROM accounts WHERE session_id = $1`,
      sessionId,
    );

  it('SESSION_START creates the session, accounts, ruleset and history', async () => {
    const sid = id('start');

    expect(await send(sessionStart(sid))).toEqual({ status: 200, body: ACK });
    expect(await session(sid)).toMatchObject({
      status: 'ACTIVE',
      night_start: new Date('2026-12-10T22:30:00+06:00'),
      night_end: new Date('2026-12-11T04:00:00+06:00'),
      hold_capacity_per_hour: '5',
      gap_timeout_ms: '1500',
      ruleset_version: 'R-1',
      ruleset_status: 'ACCEPTED',
      ruleset: ruleset('R-1'),
    });
    expect(await accounts(sid)).toEqual([
      {
        account_id: 'A-113',
        customer_id: 'C-113',
        opening_balance: 80000,
        available_balance: 80000,
      },
    ]);
    expect(await history(sid)).toEqual([{ seq: 1, type: 'SESSION_START' }]);
  });

  it('replays a duplicate SESSION_START and rejects a different payload', async () => {
    const sid = id('dup-start');
    await send(sessionStart(sid));

    expect(await send(sessionStart(sid))).toEqual({ status: 200, body: ACK });
    expect(await send(sessionStart(sid, 5))).toEqual({
      status: 409,
      body: { error: 'PAYLOAD_MISMATCH' },
    });
    expect(await accounts(sid)).toMatchObject([{ opening_balance: 80000 }]);
    expect(await history(sid)).toHaveLength(1);
  });

  it('creates one session when the same SESSION_START arrives concurrently', async () => {
    const sid = id('race');

    const responses = await Promise.all(Array.from({ length: 8 }, () => send(sessionStart(sid))));

    expect(responses).toEqual(Array(8).fill({ status: 200, body: ACK }));
    expect(await accounts(sid)).toHaveLength(1);
    expect(await history(sid)).toHaveLength(1);
  });

  it('keeps two sessions isolated', async () => {
    const a = id('iso-a');
    const b = id('iso-b');
    await send(sessionStart(a, 100, 'R-A'));
    await send(sessionStart(b, 200, 'R-B'));
    await send({ ...envelope(a, 2, 'RULES_UPDATE'), rules: ruleset('R-A2') });
    await send(envelope(a, 3, 'SESSION_END'));

    expect(await session(a)).toMatchObject({ status: 'ENDED', ruleset_version: 'R-A2' });
    expect(await session(b)).toMatchObject({ status: 'ACTIVE', ruleset_version: 'R-B' });
    expect(await accounts(b)).toMatchObject([{ opening_balance: 200 }]);
    expect(await history(b)).toHaveLength(1);
  });

  it('ACKs every non-money event and records it under its own session', async () => {
    const sid = id('non-money');
    await send(sessionStart(sid));

    for (const event of nonMoneyEvents(sid)) {
      expect(await send(event)).toEqual({ status: 200, body: ACK });
    }

    expect(await history(sid)).toEqual([
      { seq: 1, type: 'SESSION_START' },
      ...nonMoneyEvents(sid).map(({ seq, type }) => ({ seq, type })),
    ]);
    expect(await session(sid)).toMatchObject({ status: 'ENDED' });
  });

  it('rejects an event for a session that never started, storing nothing', async () => {
    const sid = id('ghost');

    expect(await send(envelope(sid, 2, 'SESSION_END'))).toEqual({
      status: 400,
      body: { error: 'UNKNOWN_SESSION' },
    });
    expect(await history(sid)).toEqual([]);
  });

  it('does not let an invalid event take its seq', async () => {
    const sid = id('invalid');
    await send(sessionStart(sid));

    expect((await send(envelope(sid, 2, 'SIM_SWAP'))).status).toBe(400);
    expect(await send(envelope(sid, 2, 'SESSION_END'))).toEqual({ status: 200, body: ACK });
  });

  it('keeps the previous ruleset when RULES_UPDATE fails, and replays the 422', async () => {
    const sid = id('bad-update');
    const bad = { ...envelope(sid, 2, 'RULES_UPDATE'), rules: ruleset('BAD-2') };
    await send(sessionStart(sid));

    expect(await send(bad)).toEqual({ status: 422, body: FAILED });
    expect(await session(sid)).toMatchObject({
      ruleset_version: 'R-1',
      ruleset_status: 'ACCEPTED',
      ruleset: ruleset('R-1'),
    });
    await send({ ...envelope(sid, 3, 'RULES_UPDATE'), rules: ruleset('R-3') });
    expect(await send(bad)).toEqual({ status: 422, body: FAILED });
    expect(await session(sid)).toMatchObject({ ruleset_version: 'R-3' });
  });

  it('keeps the night, without live rules, when SESSION_START cannot compile', async () => {
    const sid = id('bad-start');

    expect(await send(sessionStart(sid, 80000, 'BAD-1'))).toEqual({ status: 422, body: FAILED });
    expect(await session(sid)).toMatchObject({ ruleset_status: 'FAILED', compiled_rules: null });
    expect(await accounts(sid)).toHaveLength(1);
    expect(await send(sessionStart(sid, 80000, 'BAD-1'))).toEqual({ status: 422, body: FAILED });
  });

  it('matches Night 0 on every non-money delivery', async () => {
    const fixture = JSON.parse(readFileSync('fixtures/Night_Watch_Night_0.json', 'utf8')) as {
      deliveries: { event: { type: string }; status: number; body: unknown }[];
    };
    const sid = id('night0');
    const deliveries = fixture.deliveries.filter(({ event }) => event.type !== 'TRANSFER');

    expect(deliveries).toHaveLength(6);
    for (const { event, status, body } of deliveries) {
      expect(await send({ ...event, session_id: sid })).toEqual({ status, body });
    }
  });
});
