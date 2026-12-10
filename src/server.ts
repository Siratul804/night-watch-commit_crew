import { buildApp } from './app.js';
import { readEnvironment } from './config/env.js';

async function start(): Promise<void> {
  const env = readEnvironment();
  const app = await buildApp({
    databaseUrl: env.DATABASE_URL,
    databasePoolMax: env.DATABASE_POOL_MAX,
    databaseIdleTimeoutMs: env.DATABASE_IDLE_TIMEOUT_MS,
    databaseConnectionTimeoutMs: env.DATABASE_CONNECTION_TIMEOUT_MS,
  });

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    app.log.info({ signal }, 'shutting down');

    try {
      await app.close();
    } finally {
      process.exitCode = 0;
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    await app.close();
    throw error;
  }
}

await start();
