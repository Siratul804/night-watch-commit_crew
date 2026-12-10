import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { migrate } from '../../src/db/migrate.js';
import type { CompileRuleset } from '../../src/modules/sessions/ruleset.js';
import { customer, envelope, sessionStart, transfer } from '../support/events.js';

const connectionString = process.env['TEST_DATABASE_URL'];
const run = `${String(Date.now())}-${String(process.pid)}`;

const READS = [
  'f.mins_since_sim_swap',
  'counterparty.is_new',
  'f.out_count_10m',
  'f.failed_logins_45m',
];

// Test double for the compiler: every enabled rule reads the facts of Night 0's R-2.
const compileRuleset: CompileRuleset = (rules) => ({
  ok: true,
  compiled: rules.rules.map(({ id }) => ({
    id,
    when: { all: [...READS, 'event.amount'].map((fact) => ({ fact, op: 'eq', value: 0 })) },
  })),
});

describe.skipIf(!connectionString)('facts from stored history (needs TEST_DATABASE_URL)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({
      database: { connectionString: connectionString ?? '' },
      logger: false,
      compileRuleset,
    });
    await migrate(app.database);
  });

  afterAll(async () => {
    await app.close();
  });

  const send = async (payload: object) =>
    (await app.inject({ method: 'POST', url: '/decide', payload })).json<{ facts?: unknown }>();

  const login = (sid: string, seq: number) => ({
    ...envelope(sid, seq, 'LOGIN'),
    customer,
    device_id: 'D-1',
    geo: 'Dhaka',
    success: false,
  });

  const failedLogins = async (sid: string, seq: number) =>
    (await send(transfer(sid, seq, 10))).facts;

  it('returns exactly the Night 0 facts for the transfer', async () => {
    const { deliveries } = JSON.parse(
      readFileSync('fixtures/Night_Watch_Night_0.json', 'utf8'),
    ) as { deliveries: { event: object; body: { facts?: unknown } }[] };

    for (const { event, body } of deliveries) {
      const reply = await send({ ...event, session_id: `facts-night0-${run}` });
      if (body.facts) expect(reply.facts).toEqual(body.facts);
    }
  });

  it('counts events once each, whatever order they arrived in, and only in their session', async () => {
    const sid = `facts-order-${run}`;
    const other = `facts-other-${run}`;
    await send(sessionStart(sid));
    await send(sessionStart(other));

    const third = send(login(sid, 3)); // held until seq 2 arrives
    await send(login(sid, 2));
    await third;
    await send(login(sid, 2)); // duplicate
    await send(login(sid, 3)); // duplicate
    await send({ ...login(sid, 4), success: 'no' }); // invalid
    await send(login(other, 2));
    await send(login(sid, 4));
    await send({ ...login(sid, 4), success: true }); // mismatch

    expect(await failedLogins(sid, 5)).toMatchObject({ 'f.failed_logins_45m': 3 });
    expect(await failedLogins(other, 3)).toMatchObject({ 'f.failed_logins_45m': 1 });
  });

  it('omits facts for a transaction that never reaches the rules', async () => {
    const sid = `facts-poor-${run}`;
    await send(sessionStart(sid, 1));

    expect(await failedLogins(sid, 2)).toEqual({});
  });
});
