// Gives a test file its own empty database on the docker-compose Postgres,
// so tests never touch development data or each other.
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const ADMIN_URL =
  process.env.TEST_DATABASE_URL || 'postgres://krikbuzz:krikbuzz@localhost:15432/krikbuzz';

export async function createTestDatabase() {
  const name = `krikbuzz_test_${randomUUID().replaceAll('-', '')}`;
  await runAsAdmin(`CREATE DATABASE ${name}`);

  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return {
    url: url.href,
    drop: () => runAsAdmin(`DROP DATABASE ${name} WITH (FORCE)`),
  };
}

async function runAsAdmin(sql) {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  try {
    await client.connect();
  } catch (err) {
    throw new Error('Tests need Postgres. Run "npm run db:up" first.', { cause: err });
  }
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
