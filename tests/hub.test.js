// Live broadcast and replay. Every test uses its own database and server.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDatabase } from './helpers/db.js';
import { connect, range, startApp, storeBalls } from './helpers/live-app.js';
import { waitFor } from './helpers/simulators.js';
import { SHORT_RUN, playBalls } from './helpers/stored-match.js';

let db;
let app;
beforeEach(async () => {
  db = await createMigratedDatabase();
});
afterEach(async () => {
  await app?.server.close();
  await db.drop();
});

describe('live balls', () => {
  it('reach every client, with the same JSON as GET /balls', async () => {
    app = await startApp(db.pool);
    const clients = await Promise.all([connect(app), connect(app), connect(app, 0)]);
    const balls = await playBalls(db.pool, 'demo', SHORT_RUN); // real balls
    app.announce(balls);
    const body = await (await fetch(`${app.httpUrl}/api/matches/demo/balls`)).text();
    for (const client of clients) {
      await client.waitForSeq(11);
      expect(`{"balls":[${client.texts.slice(1).join(',')}]}`).toBe(body);
    }
  });

  it('broadcast sends any message to everyone watching the match', async () => {
    app = await startApp(db.pool);
    const clients = await Promise.all([connect(app), connect(app)]);
    app.server.hub.broadcast('demo', { type: 'chat', text: 'hi' });
    app.server.hub.broadcast('another match', { type: 'chat', text: 'not for them' });
    for (const client of clients) {
      await waitFor(() => client.messages.length === 2, 'the message');
      expect(client.messages[1]).toEqual({ type: 'chat', text: 'hi' });
    }
  });
});

describe('since', () => {
  // 20 balls stored, the oldest 5 deleted, then ball 21 is bowled live.
  it.each([
    ['missing', undefined, range(21, 21)],
    ['0, older than the oldest stored ball', 0, range(6, 21)],
    ['just before the oldest', 5, range(6, 21)],
    ['one behind', 19, range(20, 21)],
    ['the latest', 20, range(21, 21)],
    ['in the future', 500, range(21, 21)],
  ])('%s', async (_name, since, expected) => {
    await storeBalls(db.pool, 20);
    await db.pool.query('DELETE FROM balls WHERE seq <= 5');
    app = await startApp(db.pool);
    const client = await connect(app, since);
    expect(client.messages[0]).toEqual({ type: 'hello', last_seq: 20, oldest_seq: 6 });
    await app.bowl();
    await client.waitForSeq(21);
    expect(client.seqs()).toEqual(expected);
  });
});

describe('reconnecting', () => {
  it('after missing 1 ball', async () => {
    app = await startApp(db.pool);
    const before = await connect(app);
    await app.bowl(3);
    await before.waitForSeq(3);
    await before.drop();
    await app.bowl();
    const after = await connect(app, 3);
    await app.bowl();
    await after.waitForSeq(5);
    expect(after.seqs()).toEqual([4, 5]);
  });

  it('after missing more than the 300 balls in memory', async () => {
    app = await startApp(db.pool);
    await app.bowl(750);
    const client = await connect(app, 10);
    await app.bowl();
    await client.waitForSeq(751);
    expect(client.seqs()).toEqual(range(11, 751));
  });

  it('across a change of innings and of match', async () => {
    app = await startApp(db.pool);
    app.announce(await playBalls(db.pool, 'demo', [...SHORT_RUN, ...SHORT_RUN]));
    const client = await connect(app, 8);
    await client.waitForSeq(22);
    const balls = client.messages.slice(1);
    expect(client.seqs()).toEqual(range(9, 22));
    // Each run is 10 balls of innings 1, then 1 ball of innings 2.
    expect(balls.map((b) => `${b.run_id}.${b.innings}`)).toEqual(
      ['1.1', '1.1', '1.2', ...Array(10).fill('2.1'), '2.2']);
  });
});
