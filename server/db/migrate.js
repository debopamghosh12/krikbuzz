// Applies the .sql files in ./migrations in name order, each exactly once.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations', import.meta.url));

// Any fixed number works, as long as nothing else in the app uses it as a lock.
const MIGRATION_LOCK_ID = 715001;

// Returns the names of the files applied by this call.
export async function runMigrations(databaseUrl, dir = MIGRATIONS_DIR) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    // If two servers start together, the second waits here, then finds nothing
    // to do. Closing the connection releases the lock.
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((row) => row.name));
    const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
    const pending = files.filter((name) => !done.has(name));

    for (const name of pending) {
      await applyMigration(client, name, await readFile(path.join(dir, name), 'utf8'));
    }
    return pending;
  } finally {
    await client.end();
  }
}

// The SQL and its record commit together, so a failure leaves neither behind.
async function applyMigration(client, name, sql) {
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw new Error(`Migration ${name} failed: ${err.message}`, { cause: err });
  }
}
