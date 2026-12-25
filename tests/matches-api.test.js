import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildScorecard } from '../server/engine/match.js';
import { createServer } from '../server/server.js';
import { COMETS, MARINERS, dots } from './helpers/cricket.js';
import { createMigratedDatabase } from './helpers/db.js';
import { DELIVERIES, EXPECTED } from './helpers/handwritten.js';
import { startSimulator, storedBalls, waitForSeq } from './helpers/simulators.js';
import { SHORT_RUN, addMatch, allOut, playBalls } from './helpers/stored-match.js';
import { aiSettings } from './helpers/fake-ai.js';

const TEAMS = [COMETS, MARINERS];
let db;
let server;
let baseUrl;

beforeAll(async () => {
  db = await createMigratedDatabase();
  server = createServer({ wsPingIntervalMs: 30_000, ai: aiSettings() }, db.pool);
  baseUrl = `http://localhost:${await server.listen(0)}/api/matches`;
});
afterAll(async () => {
  await server?.close();
  await db?.drop();
});

async function get(path) {
  const res = await fetch(baseUrl + path);
  return { status: res.status, body: await res.json() };
}

// Adds a match, plays the balls through the database, returns the stored ones.
async function play(id, balls) {
  await addMatch(db.pool, id, TEAMS);
  return playBalls(db.pool, id, balls);
}

it('the hand-checked innings gives the same figures through the database', async () => {
  const balls = await play('hand', DELIVERIES);
  expect(balls).toHaveLength(22);
  expect((await get('/hand')).body).toEqual({
    ...EXPECTED,
    id: 'hand', status: 'live', run_id: 1, run_start_seq: 1, last_seq: 22, oldest_seq: 1,
  });
  expect((await get('/hand/balls')).body.balls).toEqual(JSON.parse(JSON.stringify(balls)));
});

it('a ball has exactly the SPEC B2 shape', async () => {
  await play('shape', [{ batter_runs: 4 }]);
  expect((await get('/shape/balls')).body).toEqual({
    balls: [{
      type: 'ball', seq: 1, match_id: 'shape', run_id: 1, innings: 1, over: 1, delivery: 1,
      is_legal: true, batter: 'V. Rao', non_striker: 'K. Menon', bowler: 'S. Pillai',
      runs: 4, batter_runs: 4, extras: { wides: 0, no_balls: 0, byes: 0, leg_byes: 0 },
      wicket: null, score: { runs: 4, wickets: 0, overs: '0.1', run_rate: 24 },
      created_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
    }],
  });
});

it('the match list has exactly the SPEC B3 shape', async () => {
  await play('list', [{ batter_runs: 4 }]);
  const { status, body } = await get('');
  expect(status).toBe(200);
  expect(body.matches.map((m) => m.id)).toContain('demo');
  expect(body.matches.find((m) => m.id === 'list')).toEqual({
    id: 'list', status: 'live', teams: ['Kolkata Comets', 'Mumbai Mariners'], run_id: 1,
    innings: 1, batting_team: 'Kolkata Comets',
    score: { runs: 4, wickets: 0, overs: '0.1', run_rate: 24 }, target: null, last_seq: 1,
  });
});

it('a match with no balls yet can be opened', async () => {
  await addMatch(db.pool, 'new', TEAMS);
  expect((await get('/new')).body).toMatchObject({
    run_id: 1, innings: 1, over: 1, last_seq: 0, run_start_seq: 1, oldest_seq: 1,
    score: { runs: 0, wickets: 0, overs: '0.0', run_rate: 0 },
  });
  expect((await get('/new/balls')).body).toEqual({ balls: [] });
});

it('the scorecard equals a replay of the stored balls, for simulated play', async () => {
  const simulator = startSimulator(db, { tickMs: 1 });
  await waitForSeq(db, 150);
  await simulator.stop();
  const { rows } = await db.pool.query("SELECT teams FROM matches WHERE id = 'demo'");
  const deliveries = (await storedBalls(db)).map((b) => b.delivery);
  expect((await get('/demo')).body).toMatchObject(buildScorecard(deliveries, rows[0].teams));
});

describe('since', () => {
  beforeAll(() => play('since', dots(8)));
  const seqs = async (query) =>
    (await get(`/since/balls${query}`)).body.balls.map((ball) => ball.seq);

  it.each([
    ['', [1, 2, 3, 4, 5, 6, 7, 8]],
    ['?since=0', [1, 2, 3, 4, 5, 6, 7, 8]],
    ['?since=5', [6, 7, 8]],
    ['?since=8', []],
    ['?since=9007199254740991', []],
  ])('"%s" returns %j', async (query, expected) => {
    expect(await seqs(query)).toEqual(expected);
  });

  it.each(['abc', '-1', '1.5', '', '99999999999999999999', '1&since=2'])(
    '"%s" is a 400', async (since) => {
      const { status, body } = await get(`/since/balls?since=${since}`);
      expect(status).toBe(400);
      expect(body).toEqual({ error: expect.any(String) });
    },
  );
});

it.each(['/nope', '/nope/balls', '/%00'])('%s is a 404', async (path) => {
  expect(await get(path)).toEqual({ status: 404, body: { error: 'Unknown match' } });
});

describe('the ball that ends innings 1', () => {
  const score = (runs, wickets, overs, run_rate) => ({ runs, wickets, overs, run_rate });

  // It belongs to innings 1, while the match has already moved on to innings 2.
  it.each([
    ['all out', [{ batter_runs: 2 }, ...allOut],
      { over: 2, delivery: 5, score: score(2, 10, '1.5', 1.09) }],
    ['20 overs', [{ batter_runs: 2 }, ...dots(119)],
      { over: 20, delivery: 6, score: score(2, 0, '20.0', 0.1) }],
  ])('%s', async (name, balls, expected) => {
    const id = `innings-1-${name}`;
    const last = (await play(id, balls)).at(-1);
    expect(last).toMatchObject({ innings: 1, ...expected });
    const stored = (await db.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1', [id])).rows[0];
    expect(stored).toMatchObject({ innings: 1, over: expected.over });

    expect((await get(`/${id}`)).body).toMatchObject({
      innings: 2, over: 1, batting_team: 'Mumbai Mariners', target: 3, result: null,
      score: { runs: 0, wickets: 0, overs: '0.0', run_rate: 0 },
    });
  });
});

describe('the ball that ends the match', () => {
  const firstInnings = [{ batter_runs: 2 }, ...allOut]; // target 3

  it.each([
    ['all out', allOut, { over: 2, delivery: 4 }, [0, 10, '1.4'], 'Kolkata Comets won by 2 runs'],
    ['20 overs', dots(120), { over: 20, delivery: 6 }, [0, 0, '20.0'], 'Kolkata Comets won by 2 runs'],
    ['target passed', [{}, { batter_runs: 4 }], { over: 1, delivery: 2 }, [4, 0, '0.2'],
      'Mumbai Mariners won by 10 wickets'],
  ])('%s', async (name, chase, position, [runs, wickets, overs], text) => {
    const id = `match-${name}`;
    const last = (await play(id, [...firstInnings, ...chase])).at(-1);
    const score = expect.objectContaining({ runs, wickets, overs });
    expect(last).toMatchObject({ innings: 2, ...position, score });

    // The final score stays until the first ball of the next run.
    expect((await get(`/${id}`)).body).toMatchObject({
      run_id: 1, innings: 2, over: position.over, score, result: { text },
    });
    const run = await db.pool.query('SELECT result FROM match_runs WHERE match_id = $1', [id]);
    expect(run.rows[0].result.text).toBe(text);

    await playBalls(db.pool, id, [{ batter_runs: 1 }]);
    expect((await get(`/${id}`)).body).toMatchObject({
      run_id: 2, run_start_seq: last.seq + 1, last_seq: last.seq + 1,
      innings: 1, over: 1, target: null, result: null,
      score: { runs: 1, wickets: 0, overs: '0.1', run_rate: 6 },
    });
  });
});

it('a short run is 11 balls', async () => {
  expect((await play('short', SHORT_RUN)).at(-1)).toMatchObject({ seq: 11, innings: 2 });
});
