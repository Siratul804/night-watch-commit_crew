import { readEnvironment } from '../config/env.js';
import { checkDatabaseConnectivity, createDatabasePool } from '../plugins/database.js';

async function checkDatabase(): Promise<void> {
  const env = readEnvironment();
  const pool = createDatabasePool({
    connectionString: env.DATABASE_URL,
    poolMax: env.DATABASE_POOL_MAX,
    idleTimeoutMillis: env.DATABASE_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
  });

  try {
    await checkDatabaseConnectivity(pool);
    process.stdout.write('Database connectivity check passed\n');
  } finally {
    await pool.end();
  }
}

await checkDatabase();
