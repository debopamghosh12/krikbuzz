// The production entry point (npm start): run migrations, then start the
// server and the simulator.
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { warmUpAi } from './ai/client.js';
import { setUpAdmin } from './auth/admin.js';
import { loadConfig } from './config.js';
import { runMigrations } from './db/migrate.js';
import { createPool } from './db/pool.js';
import { createServer } from './server.js';
import { createSimulator } from './simulator/simulator.js';

async function main() {
  // Hosts set real environment variables; .env is for local development.
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = loadConfig();
  warmUpAi(config.ai); // not awaited: a slow provider must not hold up the start

  const applied = await runMigrations(config.databaseUrl);
  console.log(`Migrations done, ${applied.length} applied`);

  const pool = createPool(config.databaseUrl);
  await setUpAdmin(pool, config);
  const events = new EventEmitter(); // carries each stored ball to the WebSocket hub
  const simulator = createSimulator({
    databaseUrl: config.databaseUrl,
    pool,
    events,
    tickMs: config.ballIntervalMs,
    teamVariety: config.teamVariety,
  });
  const server = createServer(config, pool, events, simulator);
  const port = await server.listen(config.port);
  console.log(`Krikbuzz Live is listening on port ${port}`);
  simulator.start();
  // The match reports take a small CPU a moment, so do not leave that to the first visitor.
  fetch(`http://localhost:${port}/api/home`).catch(() => {});

  let shuttingDown = false;
  async function shutDown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down`);
    await simulator.stop(); // first, so another instance can take over quickly
    await server.close();
    await pool.end();
    process.exit(0);
  }
  process.on('SIGTERM', shutDown);
  process.on('SIGINT', shutDown);
}

main().catch((err) => {
  console.error('Failed to start:', err.message || err);
  process.exit(1);
});
