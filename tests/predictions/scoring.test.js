// Scoring, the leaderboard and the over_result message, on real Postgres.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPrediction } from '../../server/db/predictions.js';
import { findMatch, loadMatch } from '../../server/db/store.js';
import { bucketOf, pointsFor } from '../../server/predictions/rules.js';
import { positionOf } from '../../server/simulator/play.js';
import { createSimulator } from '../../server/simulator/simulator.js';
import { dots } from '../helpers/cricket.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { addFan } from '../helpers/fans.js';
import { JWT_SECRET, createApi } from '../helpers/http.js';
import { connect, startApp } from '../helpers/live-app.js';
import { oneTo, startSimulator, storedBalls, waitFor, waitForSeq } from '../helpers/simulators.js';
import { SHORT_RUN, allOut, playBalls } from '../helpers/stored-match.js';

let db;
let app;
let api;
let asha;
let ravi;
let simulator;
beforeEach(async () => {
  db = await createMigratedDatabase();
  app = await startApp(db.pool, 30_000, JWT_SECRET);
  api = createApi(app.httpUrl);
  asha = await addFan(db.pool, 'Asha');
  ravi = await addFan(db.pool, 'Ravi');
  simulator = null;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await simulator?.stop();
  await app.server.close();
  await db.drop();
});

const play = (...balls) => playBalls(db.pool, 'demo', balls);
const predict = async (fan, innings, over, bucket) => {
  const { problem } = await createPrediction(db.pool, {
    matchId: 'demo', userId: fan.id, innings, over, bucket,
  });
  expect(problem).toBeUndefined();
};
const mine = async (fan) => {
  const { body } = await api('/api/matches/demo/predictions/me', { token: fan.token });
  return body.predictions.map((p) => [p.innings, p.over, p.status, p.runs, p.points]);
};
const leaderboard = async (query = '') =>
  (await api(`/api/matches/demo/leaderboard${query}`)).body.leaderboard;

// What the simulator does after a ball that ends an over, and on taking the lock.
async function announceOverEnd() {
  const match = await loadMatch(db.pool, await findMatch(db.pool, 'demo'));
  app.events.emit('over_end', positionOf(match));
}
const results = (client) => client.messages.filter((m) => m.type === 'over_result');
const waitForResults = (client, count) =>
  waitFor(() => results(client).length >= count, `${count} over results`);

// The real simulator, connected to the app, bowling only when asked.
function startAppSimulator() {
  simulator = createSimulator({
    databaseUrl: db.url, pool: db.pool, events: app.events, tickMs: 60_000,
  });
  simulator.start();
}

it('scores all nine combinations and broadcasts each over', async () => {
  const client = await connect(app);
  // Over 1 makes 5 runs (4 and a wide), over 2 makes 10, over 3 makes 11.
  const overs = [
    [{ batter_runs: 4 }, { extras: { wides: 1 } }, ...dots(5)],
    [{ batter_runs: 6 }, { batter_runs: 4 }, ...dots(4)],
    [{ batter_runs: 6 }, { batter_runs: 4 }, { extras: { byes: 1 } }, ...dots(3)],
  ];
  const kiran = await addFan(db.pool, 'Kiran');
  for (const over of [1, 2, 3]) {
    await predict(asha, 1, over, '0-5');
    await predict(ravi, 1, over, '6-10');
    await predict(kiran, 1, over, '11+');
  }
  for (const [i, balls] of overs.entries()) {
    await play(...balls);
    await announceOverEnd();
    await waitForResults(client, i + 1);
  }
  expect(await mine(asha)).toEqual([[1, 1, 'scored', 5, 10], [1, 2, 'scored', 10, 3], [1, 3, 'scored', 11, 0]]);
  expect(await mine(ravi)).toEqual([[1, 1, 'scored', 5, 3], [1, 2, 'scored', 10, 10], [1, 3, 'scored', 11, 3]]);
  expect(await mine(kiran)).toEqual([[1, 1, 'scored', 5, 0], [1, 2, 'scored', 10, 3], [1, 3, 'scored', 11, 10]]);

  const row = (rank, fan, points) =>
    ({ rank, user_id: fan.id, name: fan.name, points, correct: 1, predictions: 3 });
  const final = [row(1, ravi, 16), row(2, asha, 13), row(2, kiran, 13)]; // a shared rank
  expect(results(client).map(({ over, runs, bucket }) => [over, runs, bucket]))
    .toEqual([[1, 5, '0-5'], [2, 10, '6-10'], [3, 11, '11+']]);
  expect(results(client)[2]).toEqual({
    type: 'over_result', run_id: 1, innings: 1, over: 3, runs: 11, bucket: '11+', leaderboard: final,
  });
  expect(await leaderboard()).toEqual(final);
  expect(await leaderboard('?run=current')).toEqual(final);
});

it('an innings ending mid-over is scored on the runs made, and later overs are void', async () => {
  const client = await connect(app);
  for (const [innings, over] of [[1, 2], [1, 3], [1, 20], [2, 1], [2, 2]]) {
    await predict(asha, innings, over, '0-5');
  }
  // All out in over 2, after a six in that over.
  await play(...allOut.slice(0, 6), { batter_runs: 6 }, ...allOut.slice(6));
  await announceOverEnd();
  await waitForResults(client, 1);
  expect(results(client)[0]).toMatchObject({ innings: 1, over: 2, runs: 6, bucket: '6-10' });
  expect(await mine(asha)).toEqual([
    [1, 2, 'scored', 6, 3], [1, 3, 'void', null, 0], [1, 20, 'void', null, 0],
    [2, 1, 'pending', null, null], [2, 2, 'pending', null, null],
  ]);

  await play({ batter_runs: 6 }, { batter_runs: 1 }); // 7 to win, two balls into over 1
  await announceOverEnd();
  await waitForResults(client, 2);
  expect(results(client)[1]).toMatchObject({ innings: 2, over: 1, runs: 7, bucket: '6-10' });
  expect((await mine(asha)).slice(3)).toEqual([[2, 1, 'scored', 7, 3], [2, 2, 'void', null, 0]]);
  // Void overs are not counted as predictions.
  expect(await leaderboard()).toEqual([
    { rank: 1, user_id: asha.id, name: 'Asha', points: 6, correct: 0, predictions: 2 },
  ]);
});

it('scoring twice changes nothing', async () => {
  await predict(asha, 1, 1, '0-5');
  await predict(asha, 1, 2, '0-5');
  await play(...dots(6));
  const client = await connect(app);
  await announceOverEnd();
  await waitForResults(client, 1);
  const read = () => db.pool.query('SELECT *, xmin FROM predictions ORDER BY id'); // xmin changes on any write
  const before = (await read()).rows;
  expect(before.map((p) => p.points)).toEqual([10, null]);
  await announceOverEnd();
  await announceOverEnd();
  await waitForResults(client, 3);
  expect((await read()).rows).toEqual(before);
  expect(await leaderboard()).toHaveLength(1);
});

it('an over that ended just before a restart is scored after it', async () => {
  for (const over of oneTo(20)) await predict(asha, 1, over, '6-10');
  // This simulator has nobody to score for it, like a server that dies right
  // after the ball that ends an over.
  const first = startSimulator(db);
  await waitForSeq(db, 20);
  await first.stop();
  expect((await mine(asha)).every(([, , status]) => status === 'pending')).toBe(true);

  const client = await connect(app);
  startAppSimulator();
  await waitForResults(client, 1);
  const balls = await storedBalls(db);
  const { innings, over } = positionOf(await loadMatch(db.pool, await findMatch(db.pool, 'demo')));
  expect(innings).toBe(1);
  expect(over).toBeGreaterThan(2);
  for (const [, o, status, runs, points] of await mine(asha)) {
    const made = balls.filter((b) => b.over === o).reduce((sum, b) => sum + b.outcome.runs, 0);
    expect([o, status, runs, points]).toEqual(
      o < over ? [o, 'scored', made, pointsFor('6-10', made)] : [o, 'pending', null, null]);
  }
});

it('a whole simulated match: every over is scored correctly and announced once', async () => {
  const client = await connect(app);
  for (const innings of [1, 2]) {
    for (const over of oneTo(20)) await predict(asha, innings, over, '6-10');
  }
  simulator = createSimulator({ databaseUrl: db.url, pool: db.pool, events: app.events, tickMs: 5 });
  simulator.start();
  await waitFor(async () => (await db.pool.query('SELECT 1 FROM match_runs WHERE run_id = 2')).rowCount > 0, 'run 2');
  await simulator.stop();
  await app.server.close(); // finishes the scoring in progress

  const made = new Map(); // "innings-over" -> runs
  for (const { run_id, innings, over, outcome } of await storedBalls(db)) {
    if (run_id !== 1) continue;
    made.set(`${innings}-${over}`, (made.get(`${innings}-${over}`) ?? 0) + outcome.runs);
  }
  const { rows } = await db.pool.query('SELECT * FROM predictions ORDER BY innings, "over"');
  expect(rows).toHaveLength(40);
  for (const { innings, over, runs, points } of rows) {
    const expected = made.get(`${innings}-${over}`) ?? null;
    expect([runs, points]).toEqual([expected, expected === null ? 0 : pointsFor('6-10', expected)]);
  }
  const announced = results(client).filter((r) => r.run_id === 1);
  expect(announced.map((r) => [`${r.innings}-${r.over}`, r.runs, r.bucket]))
    .toEqual([...made].map(([key, runs]) => [key, runs, bucketOf(runs)]));
});

it('a database error while scoring does not stop the match, and the next over makes up for it', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await predict(asha, 1, 1, '0-5');
  await db.pool.query('ALTER TABLE predictions RENAME TO hidden');
  startAppSimulator();
  await waitForSeq(db, 1);
  await simulator.bowlNow(6);
  await waitForSeq(db, 7);
  await waitFor(() => console.error.mock.calls.length > 0, 'the scoring error');
  await db.pool.query('ALTER TABLE hidden RENAME TO predictions');
  await simulator.bowlNow(6);
  await simulator.bowlNow(3);
  await waitFor(async () => (await mine(asha))[0][2] === 'scored', 'over 1 to be scored');
});

it('the leaderboard covers all runs or only this one, shows 50 people and no emails', async () => {
  expect(await leaderboard()).toEqual([]);
  const client = await connect(app);
  await predict(asha, 2, 1, '0-5');
  await play(...SHORT_RUN); // Asha 10 points
  await announceOverEnd();
  await waitForResults(client, 1);
  await play({});
  expect(await leaderboard('?run=current')).toEqual([]); // a new match, a new board
  await predict(ravi, 1, 2, '6-10');
  await predict(asha, 1, 2, '0-5');
  const crowd = await Promise.all(oneTo(52).map((n) => addFan(db.pool, `Fan${n}`)));
  for (const fan of crowd) await predict(fan, 1, 2, '11+');
  await play(...dots(11));
  await announceOverEnd();
  await waitForResults(client, 2);

  const all = await leaderboard();
  expect(all).toHaveLength(50);
  expect(all[0]).toEqual({ rank: 1, user_id: asha.id, name: 'Asha', points: 20, correct: 2, predictions: 2 });
  expect(all[1]).toMatchObject({ rank: 2, name: 'Ravi', points: 3, correct: 0 });
  expect(all[2]).toMatchObject({ rank: 3, points: 0 });
  expect(all[49]).toMatchObject({ rank: 3, points: 0 });
  expect(JSON.stringify(all)).not.toContain('@');
  expect((await leaderboard('?run=current'))[0]).toMatchObject({ name: 'Asha', points: 10 });
  expect(results(client)[1].leaderboard).toHaveLength(10);
  expect(results(client)[1].leaderboard[0]).toMatchObject({ name: 'Asha', points: 10 });

  expect((await api('/api/matches/demo/leaderboard?run=3')).status).toBe(400);
  expect((await api('/api/matches/nope/leaderboard')).status).toBe(404);
});
