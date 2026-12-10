import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import type { FastifyInstance } from 'fastify';

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('application routes', () => {
  it('returns 200 from /health', async () => {
    app = await buildApp({
      databaseUrl: 'postgresql://night_watch:night_watch@localhost/night_watch',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('registers /decide for later event processing', async () => {
    app = await buildApp({
      databaseUrl: 'postgresql://night_watch:night_watch@localhost/night_watch',
    });

    const response = await app.inject({
      method: 'POST',
      url: '/decide',
      payload: {},
    });

    expect(response.statusCode).toBe(501);
  });
});
