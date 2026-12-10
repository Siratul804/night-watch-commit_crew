import type { FastifyPluginCallback } from 'fastify';
import fp from 'fastify-plugin';
import pg, { type Pool, type PoolConfig } from 'pg';

declare module 'fastify' {
  interface FastifyInstance {
    database: Pool;
  }
}

export interface DatabasePluginOptions {
  connectionString: string;
  poolMax?: number | undefined;
  idleTimeoutMillis?: number | undefined;
  connectionTimeoutMillis?: number | undefined;
}

export interface DatabasePoolConfig {
  connectionString: string;
  poolMax: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
}

export interface DatabaseQueryable {
  query: (text: string) => Promise<{ rows: Array<{ ok: number }> }>;
}

export function createDatabasePoolOptions(config: DatabasePoolConfig): PoolConfig {
  return {
    connectionString: config.connectionString,
    max: config.poolMax,
    idleTimeoutMillis: config.idleTimeoutMillis,
    connectionTimeoutMillis: config.connectionTimeoutMillis,
  };
}

export function createDatabasePool(config: DatabasePoolConfig): Pool {
  return new pg.Pool(createDatabasePoolOptions(config));
}

export async function checkDatabaseConnectivity(database: DatabaseQueryable): Promise<void> {
  const result = await database.query('SELECT 1 AS ok');
  if (result.rows[0]?.ok !== 1) {
    throw new Error('Database connectivity check failed');
  }
}

const databasePluginImpl: FastifyPluginCallback<DatabasePluginOptions> = (app, options, done) => {
  const pool = createDatabasePool({
    connectionString: options.connectionString,
    poolMax: options.poolMax ?? 10,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30000,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5000,
  });

  app.decorate('database', pool);
  app.addHook('onClose', async () => {
    await pool.end();
  });
  done();
};

export const databasePlugin = fp(databasePluginImpl, {
  name: 'database',
});
