import { buildApp } from './app.js';
import { readEnvironment } from './config/env.js';
import { toPoolConfig } from './db/pool.js';
import { registerShutdown } from './shutdown.js';

async function start(): Promise<void> {
  const env = readEnvironment();
  const app = await buildApp({ database: toPoolConfig(env) });
  registerShutdown(app);

  try {
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    await app.close();
    throw error;
  }
}

await start();
