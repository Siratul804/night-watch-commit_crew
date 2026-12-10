import { describe, expect, it } from 'vitest';
import { readEnvironment } from '../../src/config/env.js';

const DATABASE_URL = 'postgresql://night_watch:night_watch@localhost/night_watch';

describe('readEnvironment', () => {
  it('reads valid environment values', () => {
    expect(
      readEnvironment({
        NODE_ENV: 'test',
        HOST: '0.0.0.0',
        PORT: '8080',
        DATABASE_URL,
        DATABASE_POOL_MAX: '4',
        DATABASE_CONNECTION_TIMEOUT_MS: '2000',
      }),
    ).toEqual({
      NODE_ENV: 'test',
      HOST: '0.0.0.0',
      PORT: 8080,
      DATABASE_URL,
      DATABASE_POOL_MAX: 4,
      DATABASE_CONNECTION_TIMEOUT_MS: 2000,
    });
  });

  it('applies defaults when only DATABASE_URL is set', () => {
    expect(readEnvironment({ DATABASE_URL })).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3000,
      DATABASE_URL,
      DATABASE_POOL_MAX: 10,
      DATABASE_CONNECTION_TIMEOUT_MS: 5000,
    });
  });

  it('accepts the short postgres:// scheme', () => {
    const url = 'postgres://user:password@localhost/db';

    expect(readEnvironment({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it.each([
    ['DATABASE_URL', {}],
    ['DATABASE_URL', { DATABASE_URL: 'not-a-url' }],
    ['DATABASE_URL', { DATABASE_URL: 'https://example.com/db' }],
    ['PORT', { DATABASE_URL, PORT: '70000' }],
    ['PORT', { DATABASE_URL, PORT: 'abc' }],
    ['NODE_ENV', { DATABASE_URL, NODE_ENV: 'staging' }],
    ['DATABASE_POOL_MAX', { DATABASE_URL, DATABASE_POOL_MAX: '0' }],
    ['DATABASE_CONNECTION_TIMEOUT_MS', { DATABASE_URL, DATABASE_CONNECTION_TIMEOUT_MS: '0' }],
  ])('rejects an invalid %s (%o)', (name, input) => {
    expect(() => readEnvironment(input)).toThrow(`Invalid environment configuration: ${name}`);
  });

  it('does not echo the connection string in the error', () => {
    const read = () => readEnvironment({ DATABASE_URL: 'mysql://user:s3cret@localhost/db' });

    expect(read).toThrow('Invalid environment configuration');
    expect(read).not.toThrow('s3cret');
  });
});
