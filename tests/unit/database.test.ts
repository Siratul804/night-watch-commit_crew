import { describe, expect, it, vi } from 'vitest';
import {
  checkDatabaseConnectivity,
  createDatabasePoolOptions,
  type DatabaseQueryable,
} from '../../src/plugins/database.js';

describe('PostgreSQL configuration', () => {
  it('creates a pg Pool configuration from environment values', () => {
    expect(
      createDatabasePoolOptions({
        connectionString: 'postgresql://example.invalid/night_watch',
        poolMax: 12,
        idleTimeoutMillis: 20000,
        connectionTimeoutMillis: 4000,
      }),
    ).toEqual({
      connectionString: 'postgresql://example.invalid/night_watch',
      max: 12,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 4000,
    });
  });

  it('passes a live database connectivity query', async () => {
    const database: DatabaseQueryable = {
      query: vi.fn(() => Promise.resolve({ rows: [{ ok: 1 }] })),
    };

    await expect(checkDatabaseConnectivity(database)).resolves.toBeUndefined();
    expect(database.query).toHaveBeenCalledWith('SELECT 1 AS ok');
  });

  it('fails when the database query returns no expected result', async () => {
    const database: DatabaseQueryable = {
      query: vi.fn(() => Promise.resolve({ rows: [] })),
    };

    await expect(checkDatabaseConnectivity(database)).rejects.toThrow(
      'Database connectivity check failed',
    );
  });
});
