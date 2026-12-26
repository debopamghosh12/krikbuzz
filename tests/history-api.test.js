// The history of finished matches, on real Postgres.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildScorecard } from '../server/engine/match.js';
import { teamsOfScript } from '../server/simulator/fixtures.js';
import { createMigratedDatabase } from './helpers/db.js';
import { createApi } from './helpers/http.js';
import { startApp } from './helpers/live-app.js';
import { startSimulator, storedBalls, waitFor } from './helpers/simulators.js';
import { SHORT_RUN, allOut, playBalls } from './helpers/stored-match.js';

const SINGLE = { batter_runs: 1 };
const DEFENDED = [{ batter_runs: 4 }, ...allOut, SINGLE, ...allOut]; // 4 plays 1
const CHASED = SHORT_RUN; // 0 plays 1
const TIED = [SINGLE, ...allOut, SINGLE, ...allOut]; // 1 plays 1
const COMETS = 'Kolkata Comets';
const MARINERS = 'Mumbai Mariners';

let db;
let app;
let get;
beforeEach(async () => {
  db = await createMigratedDatabase();
  app = await startApp(db.pool);
  get = createApi(app.httpUrl);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await app.server.close();
  await db.drop();
});

// Stores balls and announces them, as the simulator does.
async function play(...matches) {
  app.announce(await playBalls(db.pool, 'demo', matches.flat()));
}
const history = async () => (await get('/api/matches/demo/history')).body.history;
const runIds = async () => (await history()).map((run) => run.run_id);
const opened = (runId) => get(`/api/matches/demo/history/${runId}`);

it('a win batting first, a win chasing and a tie, newest first', async () => {
  await play(DEFENDED, CHASED, TIED, SINGLE);
  const teams = [COMETS, MARINERS];
  const finished_at = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  expect(await history()).toEqual([
    {
      run_id: 3, teams, finished_at,
      innings: [{ runs: 1, wickets: 10, overs: '1.5' }, { runs: 1, wickets: 10, overs: '1.5' }],
      result: { winner: null, text: 'Match tied' },
    },
    {
      run_id: 2, teams, finished_at,
      innings: [{ runs: 0, wickets: 10, overs: '1.4' }, { runs: 1, wickets: 0, overs: '0.1' }],
      result: { winner: MARINERS, text: 'Mumbai Mariners won by 10 wickets' },
    },
    {
      run_id: 1, teams, finished_at,
      innings: [{ runs: 4, wickets: 10, overs: '1.5' }, { runs: 1, wickets: 10, overs: '1.5' }],
      result: { winner: COMETS, text: 'Kolkata Comets won by 3 runs' },
    },
  ]);
  const balls = await storedBalls(db);
  for (const run of await history()) {
    const own = balls.filter((ball) => ball.run_id === run.run_id);
    expect(run.finished_at).toBe(own.at(-1).created_at.toISOString());
    const { scorecard, result } = buildScorecard(own.map((ball) => ball.delivery), teamsOfScript(1));
    expect(await opened(run.run_id)).toEqual({ status: 200, body: { scorecard } });
    expect(run.result).toEqual(result);
    expect(run.innings).toEqual(scorecard.innings.map(({ runs, wickets, overs }) => ({ runs, wickets, overs })));
  }
});

it('the current run is never there, not even between its result and the next first ball', async () => {
  expect(await history()).toEqual([]);
  await play(SINGLE);
  expect(await history()).toEqual([]);
  await play(...allOut, ...allOut); // run 1 now has its result
  expect((await get('/api/matches/demo')).body.result).not.toBeNull();
  expect(await history()).toEqual([]);
  expect((await opened(1)).status).toBe(404);
  await play(SINGLE);
  expect(await runIds()).toEqual([1]);
  expect((await opened(1)).status).toBe(200);
  expect((await opened(2)).status).toBe(404);
});

it('at most 5, and a match that drops out can no longer be opened', async () => {
  await play(...Array(6).fill(CHASED), SINGLE);
  expect(await runIds()).toEqual([6, 5, 4, 3, 2]);
  expect((await opened(1)).status).toBe(404);
  expect((await opened(2)).status).toBe(200);
  await play(...allOut.slice(1), strikeOut, SINGLE, SINGLE, SINGLE);
  expect(await runIds()).toEqual([7, 6, 5, 4, 3]);
  expect((await opened(2)).status).toBe(404);
});
const strikeOut = allOut[0];

it.each([['first', 'min'], ['last', 'max']])('a run without its %s ball is left out', async (_name, which) => {
  await play(CHASED, CHASED, CHASED, SINGLE);
  await db.pool.query(`DELETE FROM balls WHERE run_id = 2
    AND seq = (SELECT ${which}(seq) FROM balls WHERE run_id = 2)`);
  expect(await runIds()).toEqual([3, 1]);
  expect((await opened(2)).status).toBe(404);
});

it('a run deleted between the list and the scorecard request', async () => {
  await play(CHASED, CHASED, SINGLE);
  expect(await runIds()).toEqual([2, 1]);
  await db.pool.query('DELETE FROM balls WHERE run_id = 1');
  expect(await opened(1)).toEqual({ status: 404, body: { error: 'This match is not kept' } });
  expect(await runIds()).toEqual([2]);
});

it('full matches, each with its own teams, after a run without a copy of them', async () => {
  await play(CHASED);
  const { rows } = await db.pool.query('SELECT teams FROM match_runs');
  expect(rows).toEqual([{ teams: null }]);

  const simulator = startSimulator(db, { tickMs: 1 });
  simulator.events.on('ball', (ball) => app.events.emit('ball', ball));
  await waitFor(async () => (await runIds()).length === 3, 'two more matches');
  await simulator.stop();

  const list = await history();
  expect(list.map((run) => run.teams)).toEqual([3, 2, 1].map((script) => teamsOfScript(script).map((t) => t.name)));
  const balls = await storedBalls(db);
  for (const { run_id: runId, result } of list) {
    const deliveries = balls.filter((ball) => ball.run_id === runId).map((ball) => ball.delivery);
    const replayed = buildScorecard(deliveries, teamsOfScript(runId));
    expect((await opened(runId)).body.scorecard).toEqual(replayed.scorecard);
    expect(result).toEqual(replayed.result);
  }
});

it('bad ids', async () => {
  await play(CHASED, SINGLE);
  for (const bad of ['0', '-1', '1.5', 'abc', '1e1', '%00', '99999999999999999999']) {
    expect((await opened(bad)).status, bad).toBe(400);
  }
  expect((await opened(4_000_000_000)).status).toBe(404); // more than an INTEGER can hold
  expect(await get('/api/matches/nope/history')).toEqual({ status: 404, body: { error: 'Unknown match' } });
  expect((await get('/api/matches/nope/history/1')).status).toBe(404);
  expect((await get('/api/matches/%00/history')).status).toBe(404);
});

it('50 requests at once cause one database read, and later ones none', async () => {
  await play(CHASED, SINGLE);
  await waitFor(async () => db.pool.idleCount === db.pool.totalCount, 'the work after the last ball');
  const query = vi.spyOn(db.pool, 'query');
  const lists = await Promise.all(Array.from({ length: 50 }, history));
  expect(new Set(lists.map((list) => JSON.stringify(list))).size).toBe(1);
  expect(lists[0]).toHaveLength(1);
  expect(query).toHaveBeenCalledTimes(1);

  const scorecards = await Promise.all(Array.from({ length: 50 }, () => opened(1)));
  expect(scorecards.every(({ status }) => status === 200)).toBe(true);
  expect(query).toHaveBeenCalledTimes(2); // its balls
  await history();
  await opened(1);
  expect(query).toHaveBeenCalledTimes(2);
});

it('a scorecard stays in memory when the next match starts', async () => {
  await play(CHASED, SINGLE);
  await opened(1);
  await play(...allOut, SINGLE, SINGLE, SINGLE);
  expect(await runIds()).toEqual([2, 1]);
  await waitFor(async () => db.pool.idleCount === db.pool.totalCount, 'the work after the last ball');
  const query = vi.spyOn(db.pool, 'query');
  expect((await opened(1)).status).toBe(200);
  expect(query).not.toHaveBeenCalled();
});

it('after a database error the next request tries again', async () => {
  await play(CHASED, SINGLE);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await waitFor(async () => db.pool.idleCount === db.pool.totalCount, 'the work after the last ball');
  vi.spyOn(db.pool, 'query').mockRejectedValueOnce(new Error('connection lost'));
  expect((await get('/api/matches/demo/history')).status).toBe(500);
  expect(await runIds()).toEqual([1]);
});
