// The production entry point (npm start): run migrations, then start the server.
import { existsSync } from 'node:fs';
import { loadConfig } from './config.js';
import { runMigrations } from './db/migrate.js';
import { createServer } from './server.js';

async function main() {
  // Hosts set real environment variables; .env is for local development.
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = loadConfig();

  if (config.databaseUrl) {
    const applied = await runMigrations(config.databaseUrl);
    console.log(`Migrations done, ${applied.length} applied`);
  } else {
    console.log('DATABASE_URL is not set: skipping migrations, running without a database');
  }

  const server = createServer(config);
  const port = await server.listen(config.port);
  console.log(`Krikbuzz Live is listening on port ${port}`);

  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, async () => {
      console.log(`${signal} received, shutting down`);
      await server.close();
      process.exit(0);
    });
  }
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
