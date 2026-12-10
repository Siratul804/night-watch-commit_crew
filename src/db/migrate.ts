import type { Pool } from 'pg';
import { sql as sessions } from './migrations/001-sessions.js';
import { sql as banking } from './migrations/002-banking.js';
import { sql as sequencing } from './migrations/003-sequencing.js';
import { withTransaction } from './transaction.js';

// Append only: never edit a migration that has already been applied.
const migrations = [
  { name: '001-sessions', sql: sessions },
  { name: '002-banking', sql: banking },
  { name: '003-sequencing', sql: sequencing },
];

/** Applies pending migrations and returns their names. */
export async function migrate(pool: Pool): Promise<string[]> {
  return withTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('night-watch-migrations'))");
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    const done = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
    const applied = new Set(done.rows.map((row) => row.name));
    const pending = migrations.filter(({ name }) => !applied.has(name));

    for (const { name, sql } of pending) {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    return pending.map(({ name }) => name);
  });
}
