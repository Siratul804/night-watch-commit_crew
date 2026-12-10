import Fastify, { type FastifyInstance } from 'fastify';
import { databasePlugin } from './plugins/database.js';
import { decideRoute } from './routes/decide.route.js';
import { healthRoute } from './routes/health.route.js';

export interface AppOptions {
  databaseUrl: string;
  databasePoolMax?: number;
  databaseIdleTimeoutMs?: number;
  databaseConnectionTimeoutMs?: number;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: true,
  });

  await app.register(databasePlugin, {
    connectionString: options.databaseUrl,
    poolMax: options.databasePoolMax,
    idleTimeoutMillis: options.databaseIdleTimeoutMs,
    connectionTimeoutMillis: options.databaseConnectionTimeoutMs,
  });
  await app.register(healthRoute);
  await app.register(decideRoute);

  return app;
}
