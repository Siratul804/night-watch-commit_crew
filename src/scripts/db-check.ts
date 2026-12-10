import { readEnvironment } from '../config/env.js';
import { checkDatabaseConnection } from '../db/check.js';
import { createPool, toPoolConfig } from '../db/pool.js';

const pool = createPool(toPoolConfig(readEnvironment()), (error) => {
  console.error(`Idle database client error: ${error.message}`);
});

try {
  await checkDatabaseConnection(pool);
  console.log('Database connection OK');
} catch (error) {
  console.error(
    `Database connection failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
