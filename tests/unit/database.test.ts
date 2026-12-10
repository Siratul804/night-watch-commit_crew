import { describe, expect, it, vi } from 'vitest';
import { checkDatabaseConnection } from '../../src/db/check.js';
import { createPool, toPoolConfig } from '../../src/db/pool.js';

const connectionString = 'postgresql://user:password@127.0.0.1:1/unreachable';

describe('toPoolConfig', () => {
  it('maps environment values to pg pool options', () => {
    expect(
      toPoolConfig({
        DATABASE_URL: connectionString,
        DATABASE_POOL_MAX: 4,
        DATABASE_CONNECTION_TIMEOUT_MS: 2000,
      }),
    ).toEqual({ connectionString, max: 4, connectionTimeoutMillis: 2000 });
  });
});

describe('createPool', () => {
  it('applies the options without opening a connection', async () => {
    const pool = createPool({ connectionString, max: 4 }, vi.fn());

    expect(pool.options.max).toBe(4);
    expect(pool.totalCount).toBe(0);
    await pool.end();
  });

  it('reports idle client errors instead of crashing the process', async () => {
    const onError = vi.fn();
    const pool = createPool({ connectionString }, onError);
    const error = new Error('terminating connection');

    pool.emit('error', error);

    expect(onError).toHaveBeenCalledWith(error);
    await pool.end();
  });
});

describe('checkDatabaseConnection', () => {
  it('runs a trivial query', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ ok: 1 }] });

    await checkDatabaseConnection({ query });

    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('rejects when the database is unreachable', async () => {
    const pool = createPool({ connectionString, connectionTimeoutMillis: 500 }, vi.fn());

    await expect(checkDatabaseConnection(pool)).rejects.toThrow('ECONNREFUSED');
    await pool.end();
  });
});
