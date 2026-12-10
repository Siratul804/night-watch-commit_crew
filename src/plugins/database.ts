import type { FastifyPluginCallback } from 'fastify';
import fp from 'fastify-plugin';
import type { Pool, PoolConfig } from 'pg';
import { createPool } from '../db/pool.js';

declare module 'fastify' {
  interface FastifyInstance {
    database: Pool;
  }
}

const databasePluginImpl: FastifyPluginCallback<PoolConfig> = (app, options, done) => {
  const pool = createPool(options, (error) => {
    // Log the message only: pg attaches the whole client object to this error.
    app.log.error({ reason: error.message }, 'Idle database client error');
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
