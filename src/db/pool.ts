import pg, { type Pool, type PoolConfig } from 'pg';
import type { Environment } from '../config/env.js';

export function toPoolConfig(
  env: Pick<Environment, 'DATABASE_URL' | 'DATABASE_POOL_MAX' | 'DATABASE_CONNECTION_TIMEOUT_MS'>,
): PoolConfig {
  return {
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
  };
}

/** Creates a lazy pool: no connection is opened until the first query. */
export function createPool(config: PoolConfig, onIdleError: (error: Error) => void): Pool {
  const pool = new pg.Pool(config);
  // Without a listener, an idle connection dropped by the server crashes the process.
  pool.on('error', onIdleError);
  return pool;
}
