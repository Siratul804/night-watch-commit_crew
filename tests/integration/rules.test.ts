import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { migrate } from '../../src/db/migrate.js';
import { envelope, sessionStart, transfer } from '../support/events.js';

const connectionString = process.env['TEST_DATABASE_URL'];
const run = `${String(Date.now())}-${String(process.pid)}`;

const ruleset = (version: string, text: string) => ({
  version,
  default: { decision: 'APPROVE', reason: 'NONE' },
  rules: [{ id: version, priority: 1, enabled: true, text }],
});
const decline =
  'If the amount is at least 100, then decline it as mule activity, and keep checking the rest.';

// The real compiler and evaluator, end to end.
describe.skipIf(!connectionString)('rules over the API (needs TEST_DATABASE_URL)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ database: { connectionString: connectionString ?? '' }, logger: false });
    await migrate(app.database);
  });

  afterAll(async () => {
    await app.close();
  });

  const send = async (payload: object) => {
    const response = await app.inject({ method: 'POST', url: '/decide', payload });
    return { status: response.statusCode, body: response.json<Record<string, unknown>>() };
  };

  it('answers every Night 0 delivery as the fixture expects', async () => {
    const { deliveries } = JSON.parse(
      readFileSync('fixtures/Night_Watch_Night_0.json', 'utf8'),
    ) as { deliveries: { event: object; status: number; body: Record<string, unknown> }[] };

    for (const { event, status, body } of deliveries) {
      const reply = await send({ ...event, session_id: `rules-night0-${run}` });
      // explanation is not scored
      const explanation = body['explanation'] && (expect.any(String) as unknown);
      expect(reply).toEqual({
        status,
        body: explanation ? { ...body, explanation } : body,
      });
    }
  });

  it('applies a successful update and keeps it when the next one fails', async () => {
    const sid = `rules-update-${run}`;
    const start = sessionStart(sid);
    start.config.rules.rules = [];
    await send(start);
    const update = (seq: number, version: string, text: string) =>
      send({ ...envelope(sid, seq, 'RULES_UPDATE'), rules: ruleset(version, text) });

    expect((await send(transfer(sid, 2, 500))).body['decision']).toBe('APPROVE');
    expect((await update(3, 'R-2', decline)).status).toBe(200);
    expect((await update(4, 'R-3', 'Do something sensible.')).body).toEqual({
      error: 'COMPILATION_FAILED',
    });
    expect((await send(transfer(sid, 5, 500))).body).toMatchObject({
      decision: 'DECLINE',
      reason_codes: ['MULE_ACTIVITY'],
      matched_rules: ['R-2'],
      facts: {},
    });
  });

  it('uses the default after a SESSION_START that cannot compile', async () => {
    const sid = `rules-badstart-${run}`;

    expect((await send(sessionStart(sid))).status).toBe(422);
    expect((await send(transfer(sid, 2, 500))).body).toMatchObject({
      decision: 'APPROVE',
      reason_codes: ['NONE'],
      matched_rules: [],
      facts: {},
    });
  });
});
