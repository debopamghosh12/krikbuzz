// One line for every ball, on real Postgres with a fake AI.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { factsOf, templateLine } from '../../server/commentary/facts.js';
import { deleteBallsBefore, getBallsSince } from '../../server/db/store.js';
import { createSimulator } from '../../server/simulator/simulator.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { aiSettings, goodLines, startFakeAi } from '../helpers/fake-ai.js';
import { createApi } from '../helpers/http.js';
import { connect, startApp } from '../helpers/live-app.js';
import { expectedDeliveries, storedBalls, waitFor, waitForSeq } from '../helpers/simulators.js';
import { SHORT_RUN, playBalls } from '../helpers/stored-match.js';

let db;
let fake;
let app;
let simulator;
beforeEach(async () => {
  db = await createMigratedDatabase();
  fake = await startFakeAi(goodLines);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await simulator?.stop();
  simulator = null;
  await app?.server.close();
  app = null;
  await fake.close();
  await db.drop();
});

const start = async (ai = fake.settings, batchMs = 50) => {
  app = await startApp(db.pool, 30_000, undefined, ai, batchMs);
};
const startSimulator = (tickMs) => {
  simulator = createSimulator({ databaseUrl: db.url, pool: db.pool, events: app.events, tickMs });
  simulator.start();
};
const announce = (run_id = 1) => app.events.emit('bowled', { match_id: 'demo', run_id });
const lines = async (since = 0) =>
  (await createApi(app.httpUrl)(`/api/matches/demo/commentary?since=${since}`)).body.commentary;
const allAi = async (count) => {
  const all = await lines();
  return all.length === count && all.every((line) => line.source === 'ai');
};
const messagesOf = (client) => client.messages.filter((m) => m.type === 'commentary');

it('a new ball gets a template at once, then an AI line in its place', async () => {
  await start(fake.settings, 300);
  const client = await connect(app);
  const [ball] = await playBalls(db.pool, 'demo', [{ batter_runs: 4 }]);
  announce();
  await waitFor(() => messagesOf(client).length === 2, 'both lines');
  const template = templateLine(factsOf(ball));
  expect(template).toBe('S. Pillai to A. Rao: FOUR. 4/0.');
  expect(messagesOf(client)).toEqual([
    { type: 'commentary', seq: 1, text: template, source: 'template' },
    { type: 'commentary', seq: 1, text: `Well, ${template}`, source: 'ai' },
  ]);
  expect(await lines()).toEqual([{ seq: 1, text: `Well, ${template}`, source: 'ai' }]);
  expect(await lines(1)).toEqual([]);
  const { rows } = await db.pool.query('SELECT outcome FROM balls');
  expect(JSON.stringify(rows)).not.toContain('Well'); // the ball itself never changes

  const api = createApi(app.httpUrl);
  expect((await api('/api/matches/demo/commentary?since=x')).status).toBe(400);
  expect((await api('/api/matches/nope/commentary')).status).toBe(404);
});

it('the AI gets only the facts, at most 16 balls a call, one call at a time', async () => {
  let open = 0;
  let mostOpen = 0;
  fake.answer = (body) => {
    open += 1;
    mostOpen = Math.max(mostOpen, open);
    open -= 1;
    return goodLines(body);
  };
  await start(fake.settings, 100);
  const deliveries = await expectedDeliveries(db, 40);
  for (let i = 0; i < 40; i += 10) {
    await playBalls(db.pool, 'demo', deliveries.slice(i, i + 10));
    announce();
    await waitFor(async () => (await lines()).length === i + 10, 'templates');
  }
  await waitFor(() => allAi(40), 'AI lines');
  const sizes = fake.requests.map((r) => JSON.parse(r.body.messages[1].content).balls.length);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(16);
  expect(sizes.reduce((a, b) => a + b)).toBe(40);
  expect(fake.requests.every((r) => r.provider === 'gemini' && r.body.model === 'flash-lite')).toBe(true);
  const [ball] = JSON.parse(fake.requests[0].body.messages[1].content).balls;
  expect(Object.keys(ball).sort()).toEqual(
    ['batter', 'batter_runs', 'bowler', 'extras', 'id', 'over', 'overs', 'runs', 'score', 'wicket']);
});

it('waits for a slow batch before sending the next one', async () => {
  fake.answer = () => 'hang';
  await start(fake.settings, 20);
  await playBalls(db.pool, 'demo', SHORT_RUN.slice(0, 9));
  announce();
  await waitFor(() => fake.requests.length === 1, 'the first call');
  await playBalls(db.pool, 'demo', SHORT_RUN.slice(9));
  announce();
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(fake.requests).toHaveLength(1);
});

it('wrong lines are rejected and their templates stay', async () => {
  fake.answer = (body) => {
    const good = goodLines(body).lines;
    return { lines: [
      { id: 0, text: 'Kohli hits it for four!' }, // a wrong player
      { id: 1, text: 'Pillai is hit for six!' }, // a wrong result
      { id: 2, text: `${good[2].text} That is 87 now.` }, // an invented number
      good[3],
      { id: 99, text: 'no such ball' },
    ] };
  };
  await start();
  await playBalls(db.pool, 'demo', [{ batter_runs: 4 }, {}, {}, { batter_runs: 1 }]);
  announce();
  await waitFor(async () => (await lines()).some((l) => l.source === 'ai'), 'the good line');
  expect((await lines()).map((l) => l.source)).toEqual(['template', 'template', 'template', 'ai']);
  const cache = await db.pool.query('SELECT text FROM commentary_cache');
  expect(cache.rows).toEqual([{ text: 'Well, S. Pillai to A. Rao: 1 run. 5/0.' }]);
});

it('gives up on a ball after 3 rejected lines, but not because of timeouts', async () => {
  const askedFor = () => fake.requests.flatMap((r) => JSON.parse(r.body.messages[1].content).balls).length;
  const playRun = async (run) => {
    await playBalls(db.pool, 'demo', SHORT_RUN); // 11 balls, the same facts each time
    announce(run);
    announce(run); // 10 lines a pass
    await waitFor(async () => (await lines()).length === 11 * run, 'templates');
  };
  await start(fake.settings, 40);
  fake.answer = () => ({ status: 500 }); // an outage does not count
  await playRun(1);
  await waitFor(() => askedFor() === 11, 'the call that fails');
  fake.answer = (body) => ({ lines: goodLines(body).lines.map(({ id }) => ({ id, text: 'Kohli hits a six!' })) });
  for (const run of [2, 3, 4]) {
    await playRun(run);
    await waitFor(async () => {
      const { rows } = await db.pool.query('SELECT min(attempts) AS n, count(*)::int AS balls FROM commentary_failures');
      return rows[0].n === run - 1 && rows[0].balls === 11;
    }, `${run - 1} failed attempts`);
  }
  expect(askedFor()).toBe(44);
  await playRun(5);
  await new Promise((resolve) => setTimeout(resolve, 300)); // longer than the longest wait
  expect(askedFor()).toBe(44);
  expect((await lines()).every((line) => line.source === 'template')).toBe(true);
});

it('waits for 8 balls, or until the oldest has waited for 3 batches', async () => {
  await start(fake.settings, 600);
  await playBalls(db.pool, 'demo', SHORT_RUN.slice(0, 7));
  const queuedAt = performance.now();
  announce();
  await new Promise((resolve) => setTimeout(resolve, 1_200));
  expect(fake.requests).toHaveLength(0); // 7 balls, and a batch was possible long ago
  await playBalls(db.pool, 'demo', SHORT_RUN.slice(7, 8));
  announce();
  await waitFor(() => allAi(8), 'AI lines');
  expect(performance.now() - queuedAt).toBeLessThan(1_800); // did not wait for the limit
  expect(fake.requests).toHaveLength(1);

  await playBalls(db.pool, 'demo', SHORT_RUN.slice(8, 9)); // one ball alone
  const aloneAt = performance.now();
  announce();
  await waitFor(() => fake.requests.length === 2, 'the call for one ball');
  expect(performance.now() - aloneAt).toBeGreaterThanOrEqual(1_780);
});

it.each([
  ['hangs', () => { fake.answer = () => 'hang'; return fake.settings; }],
  ['says 429', () => { fake.answer = () => ({ status: 429 }); return fake.settings; }],
  ['answers garbage', () => { fake.answer = () => '}{ 42'; return fake.settings; }],
  ['is off', () => aiSettings()],
  ['works', () => fake.settings],
])('the feed keeps its rhythm when the AI %s, and every ball has a line', async (_name, setUp) => {
  await start(setUp(), 100);
  const client = await connect(app);
  const arrivals = [];
  client.socket.on('message', (data) => {
    const message = JSON.parse(data);
    if (message.type === 'ball') arrivals.push(performance.now());
  });
  const started = Date.now();
  startSimulator(100);
  await waitForSeq(db, 25);
  const took = Date.now() - started;
  await simulator.stop();
  expect(took).toBeLessThan(25 * 100 + 1_000); // 100 ms a ball, plus the start
  // The time between two balls on our own clock. created_at comes from Postgres,
  // whose clock can differ when it runs in Docker.
  const gaps = arrivals.slice(1).map((time, i) => time - arrivals[i]);
  expect(Math.max(...gaps)).toBeLessThan(250);
  const balls = await storedBalls(db);
  await waitFor(async () => (await lines()).length === balls.length, 'a line for every ball');
});

it('after a restart, balls without a line get one, and only the lock holder writes', async () => {
  await start();
  await playBalls(db.pool, 'demo', SHORT_RUN.slice(0, 5)); // a server that died before writing
  app.announce(await getBallsSince(db.pool, 'demo', 0));
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(await lines()).toEqual([]); // balls of another server are only passed on
  startSimulator(60_000);
  await waitFor(async () => (await lines()).length >= 5, 'the missing lines');
});

it('commentary is deleted with its balls, and the cache stays', async () => {
  await start();
  await playBalls(db.pool, 'demo', SHORT_RUN);
  announce();
  announce(); // 10 lines a pass, this run has 11 balls
  await waitFor(() => allAi(11), 'AI lines');
  await playBalls(db.pool, 'demo', [{}]);
  await deleteBallsBefore(db.pool, 'demo', 2);
  expect(await lines()).toEqual([]);
  expect((await db.pool.query('SELECT 1 FROM commentary_cache')).rowCount).toBe(11);
});

it('a database error does not stop the match, and the next ball makes up for it', async () => {
  await start(aiSettings());
  await db.pool.query('ALTER TABLE commentary RENAME TO hidden');
  startSimulator(60_000);
  await waitForSeq(db, 1);
  await waitFor(() => console.error.mock.calls.length > 0, 'the error');
  await db.pool.query('ALTER TABLE hidden RENAME TO commentary');
  await simulator.bowlNow(1);
  await waitFor(async () => (await lines()).length === 2, 'both lines');
});
