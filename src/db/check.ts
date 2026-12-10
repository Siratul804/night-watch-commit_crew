import type { Pool } from 'pg';

/** Resolves when the database answers a trivial query, rejects otherwise. */
export async function checkDatabaseConnection(database: Pick<Pool, 'query'>): Promise<void> {
  await database.query('SELECT 1');
}
