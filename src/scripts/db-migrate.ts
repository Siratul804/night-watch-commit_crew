import { readEnvironment } from '../config/env.js';
import { migrate } from '../db/migrate.js';
import { createPool, toPoolConfig } from '../db/pool.js';

const pool = createPool(toPoolConfig(readEnvironment()), (error) => {
  console.error(`Idle database client error: ${error.message}`);
});

try {
  const applied = await migrate(pool);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'No pending migrations');
} catch (error) {
  console.error(`Migration failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
