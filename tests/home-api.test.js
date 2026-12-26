// GET /api/home on real Postgres.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { teamsOfScript } from '../server/simulator/fixtures.js';
import { BALLS_PER_MATCH, upcomingMatches } from '../server/simulator/upcoming.js';
import { createServer } from '../server/server.js';
import { createMigratedDatabase } from './helpers/db.js';
import { aiSettings } from './helpers/fake-ai.js';
import { createApi } from './helpers/http.js';
import { oneTo, playScript, startSimulator, waitFor } from './helpers/simulators.js';
import { SHORT_RUN, allOut, playBalls } from './helpers/stored-match.js';

const SINGLE = { batter_runs: 1 };
let db;
let server;
let events;
let get;
beforeEach(async () => {
  db = await createMigratedDatabase();
  await start(true);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await server.close();
  await db.drop();
});

async function start(teamVariety) {
  await server?.close();
  events = new EventEmitter();
  server = createServer({ wsPingIntervalMs: 30_000, ai: aiSettings(), ballIntervalMs: 2_500, teamVariety }, db.pool, events);
  get = createApi(`http://localhost:${await server.listen(0)}`);
}
async function play(...matches) {
  const balls = await playBalls(db.pool, 'demo', matches.flat());
  balls.forEach((ball) => events.emit('ball', ball));
}
const home = async () => (await get('/api/home')).body;
const names = (script) => teamsOfScript(script).map((team) => team.name);
const isQuiet = () => waitFor(async () => db.pool.idleCount === db.pool.totalCount, 'the work after the last ball');

it('before the first ball, and with one match being played', async () => {
  expect(await home()).toMatchObject({ live: { run_id: 1, last_seq: 0, balls: [] }, recent: [], reports: [] });
  await play(SINGLE);
  const { live, recent, reports, upcoming } = await home();
  expect(recent).toEqual([]);
  expect(reports).toEqual([]);
  const { balls, ...match } = live;
  expect(match).toEqual((await get('/api/matches/demo')).body);
  expect(balls).toEqual((await get('/api/matches/demo/balls')).body.balls);
  expect(upcoming.map((next) => next.teams)).toEqual([2, 3, 4].map(names));
  for (const next of upcoming) expect(Object.keys(next)).toEqual(['teams', 'estimated_start']); // nothing about scores
});

it('live follows every ball, with the last 6', async () => {
  await play(Array(8).fill(SINGLE));
  expect((await home()).live.balls.map((ball) => ball.seq)).toEqual([3, 4, 5, 6, 7, 8]);
  await play(SINGLE);
  const { live } = await home();
  expect(live).toMatchObject({ last_seq: 9, score: { runs: 9 } });
  expect(live.balls.map((ball) => ball.seq)).toEqual([4, 5, 6, 7, 8, 9]);
});

it('recent is the history, with a report for each, and a finished match only counts when the next begins', async () => {
  await play(SHORT_RUN, allOut);
  await home();
  await play(SINGLE); // run 2 has its result
  let now = await home();
  expect(now.live.result).not.toBeNull();
  expect(now.recent.map((run) => run.run_id)).toEqual([1]);
  await play(SINGLE);
  now = await home();
  expect(now.recent).toEqual((await get('/api/matches/demo/history')).body.history);
  expect(now.recent.map((run) => run.run_id)).toEqual([2, 1]);
  expect(now.reports.map(({ run_id: runId, finished_at: at }) => [runId, at]))
    .toEqual(now.recent.map((run) => [run.run_id, run.finished_at]));
  expect(now.reports[0].headline).toBe('Kolkata Comets all out for 0');
  expect(Object.keys(now.reports[0])).toEqual(['run_id', 'headline', 'text', 'finished_at']);
});

it('a full match of the simulator: the report is that of its script', async () => {
  await play(SHORT_RUN);
  const simulator = startSimulator(db, { tickMs: 1 });
  simulator.events.on('ball', (ball) => events.emit('ball', ball));
  await waitFor(async () => (await home()).recent.length === 2, 'the end of run 2');
  await simulator.stop();
  const { recent, reports, upcoming } = await home();
  expect(recent[0].teams).toEqual(names(2));
  expect(recent[0].result).toEqual(playScript(2, teamsOfScript(2)).state.result);
  expect(reports[0].headline).toBe('Jaipur Jackals defend 172');
  expect(upcoming.map((next) => next.teams)).toEqual([4, 5, 6].map(names));
});

it('50 requests at once share the work, and later ones read nothing', async () => {
  await play(SHORT_RUN, SHORT_RUN, SINGLE);
  await isQuiet();
  const query = vi.spyOn(db.pool, 'query');
  const answers = await Promise.all(Array.from({ length: 50 }, home));
  expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
  const texts = query.mock.calls.map(([sql, values]) => JSON.stringify([sql, values]));
  expect(new Set(texts).size).toBe(texts.length); // nothing was read twice
  expect(texts).toHaveLength(8); // live 4, history 1, balls of 2 matches, current run 1
  await home();
  expect(query).toHaveBeenCalledTimes(8);
});

it('after a database error the next request tries again', async () => {
  await play(SHORT_RUN, SINGLE);
  await isQuiet();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(db.pool, 'query').mockRejectedValueOnce(new Error('connection lost'));
  expect(await get('/api/home')).toEqual({ status: 500, body: { error: 'Internal server error' } });
  expect((await get('/api/home')).status).toBe(200);
});

it('without team variety, the original teams play all coming matches', async () => {
  await start(false);
  await play(SINGLE);
  expect((await home()).upcoming.map((next) => next.teams)).toEqual([names(1), names(1), names(1)]);
});

const ask = (scriptId, ballsBowled = 0) => upcomingMatches({
  scriptId, ballsBowled, defaultTeams: teamsOfScript(1), teamVariety: true, tickMs: 2_500, now: 0,
});

it.each(oneTo(12))('during script %i, the next three are right, also past script 12', (script) => {
  const next = [script + 1, script + 2, script + 3].map((n) => (n > 12 ? n - 12 : n));
  expect(ask(script).map((match) => match.teams)).toEqual(next.map(names));
});

it('the estimate counts the balls that are left, with an average match after that', () => {
  const minutes = (matches) => matches.map((match) => Date.parse(match.estimated_start) / 60_000);
  const whole = (BALLS_PER_MATCH * 2.5) / 60;
  expect(minutes(ask(1, 110))).toEqual([5, 5 + whole, 5 + 2 * whole].map((n) => expect.closeTo(n, 3)));
  expect(minutes(ask(1, 250))[0]).toBe(0); // longer than usual: any moment now
  const lengths = oneTo(12).map((script) => playScript(script, teamsOfScript(script)).balls.length);
  expect(Math.abs(lengths.reduce((a, b) => a + b) / 12 - BALLS_PER_MATCH)).toBeLessThan(5);
});
