// The hard cases: balls stored at the worst moment, slow clients and clean-up.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDatabase } from './helpers/db.js';
import { connect, range, startApp, storeBalls } from './helpers/live-app.js';
import { waitFor } from './helpers/simulators.js';

let db;
let app;
beforeEach(async () => {
  db = await createMigratedDatabase();
});
afterEach(async () => {
  await app?.server.close();
  await db.drop();
});

// A pool whose replay queries (the only ones with a limit of 100) wait until
// `release` is called, after the database has already answered.
function poolWithSlowReplays() {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const pool = {
    waiting: 0,
    release,
    async query(sql, params) {
      const result = await db.pool.query(sql, params);
      if (params?.[2] === 100) {
        pool.waiting += 1;
        await gate;
      }
      return result;
    },
  };
  return pool;
}

describe('races', () => {
  it('balls stored during a database replay arrive once and in order', async () => {
    await storeBalls(db.pool, 400);
    const pool = poolWithSlowReplays();
    app = await startApp(pool);
    const client = await connect(app, 50); // 51 to 100 are only in the database
    await waitFor(() => pool.waiting === 1, 'the replay query');

    // The first replay query has its result but has not returned. Now bowl.
    app.announce(await storeBalls(db.pool, 3));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(client.seqs()).toEqual([]); // the live balls wait behind the replay

    pool.release();
    await client.waitForSeq(403);
    await app.bowl();
    await client.waitForSeq(404);
    expect(client.seqs()).toEqual(range(51, 404));
  });

  it('a ball that is both in the replay and in the queue is sent once', async () => {
    await storeBalls(db.pool, 5);
    app = await startApp(db.pool);
    // Stored by another server, so not in memory here: hello knows about it from
    // the database, the replay fetches it, and then it is announced as well.
    const extra = await storeBalls(db.pool, 2);
    const client = await connect(app, 4);
    app.announce(extra);
    await app.bowl();
    await client.waitForSeq(8);
    expect(client.messages[0].last_seq).toBe(7);
    expect(client.seqs()).toEqual([5, 6, 7, 8]);
  });

  it('a deploy: balls stored by the old server are filled in before the next live ball', async () => {
    await storeBalls(db.pool, 5);
    app = await startApp(db.pool); // the new server, which does not have the lock yet
    const early = await connect(app, 5);
    const live = await connect(app);
    await storeBalls(db.pool, 6); // by the old server: 6 to 11, never announced here
    const late = await connect(app, 8);
    await app.bowl(); // the new server takes over with ball 12
    for (const client of [early, live, late]) await client.waitForSeq(12);
    expect(early.seqs()).toEqual(range(6, 12));
    expect(live.seqs()).toEqual(range(6, 12));
    expect(late.seqs()).toEqual(range(9, 12));
  });

  it('the same gap, when the first attempt to fetch it fails', async () => {
    let failNext = false;
    const pool = {
      async query(sql, params) {
        if (failNext && sql.includes('FROM balls')) {
          failNext = false;
          throw new Error('database is away');
        }
        return db.pool.query(sql, params);
      },
    };
    await storeBalls(db.pool, 5);
    app = await startApp(pool);
    const client = await connect(app, 5);
    await storeBalls(db.pool, 6);
    const next = await storeBalls(db.pool, 1);
    failNext = true;
    app.announce(next);
    await client.waitForSeq(12);
    expect(client.seqs()).toEqual(range(6, 12));
  });
});

describe('cleaning up', () => {
  it('a client that stops reading is dropped, and nobody else waits', async () => {
    app = await startApp(db.pool);
    const good = await connect(app);
    const slow = await connect(app);
    slow.socket.pause();
    const filler = 'x'.repeat(20_000);
    let longestWait = 0;
    for (let seq = 1; app.server.hub.clientCount() === 2; seq += 1) {
      expect(seq).toBeLessThan(2_000);
      for (let i = 0; i < 10; i += 1) app.server.hub.broadcast('demo', { type: 'filler', filler });
      const start = Date.now();
      await app.bowl();
      await good.waitForSeq(seq);
      longestWait = Math.max(longestWait, Date.now() - start);
    }
    expect(longestWait).toBeLessThan(1_000);
    await app.bowl();
    await good.waitForSeq(good.seqs().at(-1) + 1);
    expect(good.seqs()).toEqual(range(1, good.seqs().length));
    slow.socket.terminate();
  });

  it('nothing is left after everyone disconnects, even during a replay', async () => {
    // The database pool runs one timer of its own for each idle connection.
    const timers = () =>
      process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length
      - db.pool.idleCount;
    await storeBalls(db.pool, 400);
    const pool = poolWithSlowReplays();
    app = await startApp(pool);
    const before = timers();
    const clients = [
      ...await Promise.all(range(1, 5).map(() => connect(app))),
      ...await Promise.all(range(1, 5).map(() => connect(app, 0))), // held in the replay
    ];
    await waitFor(() => pool.waiting === 5, 'the replays');
    await app.bowl(); // so the replaying clients have a queue
    expect(app.server.hub.clientCount()).toBe(10);

    await Promise.all(clients.map((client) => client.drop()));
    await waitFor(() => app.server.hub.clientCount() === 0, 'the hub to forget them');
    pool.release();
    await waitFor(() => app.server.wss.clients.size === 0, 'the sockets to go');
    await waitFor(() => timers() <= before, 'the timers to go', 5_000);
    expect(pool.waiting).toBe(5); // the abandoned replays asked for nothing more
    await app.bowl(); // and a ball for nobody is fine
  });
});
