import { buildApp } from './app.js';
import { readEnvironment } from './config/env.js';

async function start(): Promise<void> {
  const env = readEnvironment();
  const app = await buildApp({ databaseUrl: env.DATABASE_URL });

  try {
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    await app.close();
    throw error;
  }
}

await start();
