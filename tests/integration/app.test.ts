import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';

// Nothing listens on port 1, so these tests also prove the routes work without a database.
const database = {
  connectionString: 'postgresql://user:password@127.0.0.1:1/unreachable',
  max: 2,
  connectionTimeoutMillis: 500,
};

let app: FastifyInstance | undefined;

async function createApp(): Promise<FastifyInstance> {
  app = await buildApp({ database, logger: false });
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('application initialization', () => {
  it('becomes ready with the database pool attached', async () => {
    const instance = await createApp();
    await instance.ready();

    expect(instance.database.options.connectionString).toBe(database.connectionString);
  });

  it('ends the database pool when the app closes', async () => {
    const instance = await createApp();
    const pool = instance.database;

    await instance.close();

    expect(pool.ended).toBe(true);
  });
});

describe('GET /health', () => {
  it('returns exactly 200 {"status":"ok"} even though the database is unreachable', async () => {
    const instance = await createApp();

    const response = await instance.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/^application\/json/);
    expect(response.body).toBe('{"status":"ok"}');
    expect(instance.database.totalCount).toBe(0);
  });
});

describe('POST /decide', () => {
  it('is registered', async () => {
    const instance = await createApp();
    await instance.ready();

    expect(instance.hasRoute({ method: 'POST', url: '/decide' })).toBe(true);
  });

  it.each(['', 'not json', '[]', 'null', '5'])('answers MALFORMED_JSON for %j', async (body) => {
    const instance = await createApp();

    const response = await instance.inject({
      method: 'POST',
      url: '/decide',
      headers: { 'content-type': 'application/json' },
      payload: body,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'MALFORMED_JSON' });
  });
});
