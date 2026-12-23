// 50 clients against a real simulator, dropping and reconnecting at random.
import { expect, it } from 'vitest';
import { createSimulator } from '../server/simulator/simulator.js';
import { createMigratedDatabase } from './helpers/db.js';
import { connect, range, startApp } from './helpers/live-app.js';
import { lastSeq, waitForSeq } from './helpers/simulators.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

it('50 clients with random drops each get every ball once, in order', async () => {
  const db = await createMigratedDatabase();
  const app = await startApp(db.pool);
  const simulator = createSimulator({
    databaseUrl: db.url, pool: db.pool, events: app.events, tickMs: 20,
  });
  simulator.start();

  let running = true;
  let drops = 0;
  // Behaves like a fan on a bad connection. Returns every seq it ever got.
  async function fan() {
    const received = [];
    while (running) {
      const client = await connect(app, received.at(-1) ?? 0);
      await pause(Math.random() * 1_500);
      if (running) drops += 1;
      else await client.waitForSeq(await lastSeq(db));
      await client.drop();
      received.push(...client.seqs());
      await pause(Math.random() * 500);
    }
    const client = await connect(app, received.at(-1) ?? 0);
    const end = client.messages[0].last_seq;
    if ((received.at(-1) ?? 0) < end) await client.waitForSeq(end);
    await client.drop();
    return [...received, ...client.seqs()];
  }

  const fans = range(1, 50).map(fan);
  await waitForSeq(db, 270); // more than one whole match
  await simulator.stop();
  running = false;
  const results = await Promise.all(fans);

  const end = await lastSeq(db);
  console.log(`${drops} drops over ${end} balls`);
  for (const received of results) expect(received).toEqual(range(1, end));
  expect(drops).toBeGreaterThan(50);
  expect(app.server.hub.clientCount()).toBe(0);
  await app.server.close();
  await db.drop();
});
