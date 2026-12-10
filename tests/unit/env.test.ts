import { describe, expect, it } from 'vitest';
import { readEnvironment } from '../../src/config/env.js';

describe('readEnvironment', () => {
  it('reads valid environment values', () => {
    expect(
      readEnvironment({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        DATABASE_URL: 'postgresql://night_watch:night_watch@localhost/night_watch',
        DATABASE_POOL_MAX: '12',
        DATABASE_IDLE_TIMEOUT_MS: '20000',
        DATABASE_CONNECTION_TIMEOUT_MS: '4000',
      }),
    ).toEqual({
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: 3000,
      DATABASE_URL: 'postgresql://night_watch:night_watch@localhost/night_watch',
      DATABASE_POOL_MAX: 12,
      DATABASE_IDLE_TIMEOUT_MS: 20000,
      DATABASE_CONNECTION_TIMEOUT_MS: 4000,
    });
  });

  it('rejects an invalid database URL', () => {
    expect(() =>
      readEnvironment({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        DATABASE_URL: 'not-a-url',
      }),
    ).toThrow('Invalid environment configuration');
  });
});
