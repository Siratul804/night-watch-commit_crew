import type { FastifyPluginCallback } from 'fastify';
import fp from 'fastify-plugin';
import pg, { type Pool } from 'pg';

declare module 'fastify' {
  interface FastifyInstance {
    database: Pool;
  }
}

export interface DatabasePluginOptions {
  connectionString: string;
}

const databasePluginImpl: FastifyPluginCallback<DatabasePluginOptions> = (app, options, done) => {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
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
