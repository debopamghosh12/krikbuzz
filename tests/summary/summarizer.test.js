// The summary of an innings, on real Postgres with a fake AI.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { COMETS, MARINERS } from '../helpers/cricket.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { aiSettings, startFakeAi } from '../helpers/fake-ai.js';
import { DELIVERIES } from '../helpers/handwritten.js';
import { createApi } from '../helpers/http.js';
import { connect, startApp } from '../helpers/live-app.js';
import { waitFor } from '../helpers/simulators.js';
import { addMatch, playBalls, strikerBowled } from '../helpers/stored-match.js';

// Comets make 43 by hand, then lose their last six wickets for nothing.
const INNINGS_1 = [...DELIVERIES, ...Array(6).fill(strikerBowled)];
const CHASE = Array(8).fill({ batter_runs: 6 }); // 48, the target was 44

// Typed in from the paper scorecard in helpers/handwritten.js.
const TEMPLATE_1 = {
  run_id: 1,
  innings: 1,
  batting_team: 'Kolkata Comets',
  text: 'Kolkata Comets made 43 all out in 4.0 overs, at 10.75 runs an over. Mumbai Mariners need 44 to win.',
  highlights: [
    'P. Sen made the most runs: 13 off 8 balls, with 0 fours and 1 six.',
    'M10 had the best bowling figures: 6 wickets for 0 runs in 1.0 overs.',
    'Over 2, bowled by A. Das, brought 17 runs. No other over had more.',
  ],
  source: 'template',
};

let db;
let fake;
let app;
beforeEach(async () => {
  db = await createMigratedDatabase();
  await addMatch(db.pool, 'hand', [COMETS, MARINERS]);
  fake = await startFakeAi(good);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await app?.server.close();
  app = null;
  await fake.close();
  await db.drop();
});

const factsIn = (body) => JSON.parse(body.messages[1].content).facts;
// An AI that words every fact correctly.
function good(body) {
  return { lines: factsIn(body).map((f) => ({ id: f.id, text: {
    total: `${f.team} put ${f.runs} on the board.`,
    top_scorer: `${f.batter} starred with ${f.runs} off ${f.balls} balls.`,
    best_bowler: `${f.bowler} took ${f.wickets} wickets for ${f.runs} runs.`,
    biggest_over: `Over ${f.over} was the biggest: ${f.runs} runs.`,
  }[f.about] })) };
}
const start = async (ai = fake.settings) => { app = await startApp(db.pool, 30_000, undefined, ai); };
const overEnd = (fields) => app.events.emit('over_end', {
  match_id: 'hand', run_id: 1, innings: 2, over: 1, finished: false, ...fields,
});
const summaries = async () => (await createApi(app.httpUrl)('/api/matches/hand/summaries')).body.summaries;
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

it('without AI: a template summary with exactly 3 highlights, for each innings', async () => {
  await start(aiSettings());
  await playBalls(db.pool, 'hand', DELIVERIES);
  overEnd({ innings: 1, over: 4 });
  await settle();
  expect(await summaries()).toEqual([]); // innings 1 is still being played

  await playBalls(db.pool, 'hand', Array(6).fill(strikerBowled));
  overEnd();
  await waitFor(async () => (await summaries()).length === 1, 'summary 1');
  expect(await summaries()).toEqual([TEMPLATE_1]);

  await playBalls(db.pool, 'hand', CHASE);
  overEnd({ over: 2, finished: true });
  await waitFor(async () => (await summaries()).length === 2, 'summary 2');
  const second = (await summaries())[1];
  expect(second.text).toBe('Mumbai Mariners made 48/0 in 1.2 overs, at 36 runs an over. Mumbai Mariners won by 10 wickets.');
  expect(second.highlights).toHaveLength(3);
});

it('with AI: the template goes out at once, then the better words, and they are cached', async () => {
  await start();
  const client = await connect({ wsUrl: app.wsUrl.replace('demo', 'hand') });
  const received = () => client.messages.filter((m) => m.type === 'innings_summary');
  await playBalls(db.pool, 'hand', INNINGS_1);
  overEnd();
  await waitFor(() => received().length === 2, 'both messages');
  expect(received()[0]).toEqual({ type: 'innings_summary', ...TEMPLATE_1 });
  expect(received()[1]).toMatchObject({
    source: 'ai',
    text: 'Kolkata Comets put 43 on the board. Mumbai Mariners need 44 to win.',
    highlights: ['P. Sen starred with 13 off 8 balls.', 'M10 took 6 wickets for 0 runs.', 'Over 2 was the biggest: 17 runs.'],
  });
  const { type: _type, ...sent } = received()[1];
  expect(await summaries()).toEqual([sent]);
  expect(fake.requests.every((r) => r.body.model === 'flash-lite')).toBe(true);
  expect(factsIn(fake.requests[0].body)[1]).toEqual(
    { id: 1, about: 'top_scorer', batter: 'P. Sen', runs: 13, balls: 8, fours: 0, sixes: 1 });

  overEnd({ over: 2 }); // later overs do nothing
  await settle();
  expect(fake.requests).toHaveLength(1);

  await playBalls(db.pool, 'hand', [...CHASE, ...INNINGS_1]); // the same innings in the next run
  overEnd({ run_id: 2 });
  await waitFor(async () => (await summaries())[0]?.run_id === 2, 'summary of run 2');
  expect(await summaries()).toEqual([{ ...sent, run_id: 2 }]);
  expect(fake.requests).toHaveLength(1); // from the cache
});

it('a wrong line keeps its template, and is given up after 3 attempts', async () => {
  fake.answer = (body) => ({ lines: good(body).lines.map((line, i) =>
    (factsIn(body)[i].about === 'top_scorer' ? { ...line, text: 'P. Sen smashed 99 off 8 balls.' } : line)) });
  await start();
  for (let run = 1; run <= 5; run += 1) {
    await playBalls(db.pool, 'hand', INNINGS_1);
    overEnd({ run_id: run });
    await waitFor(async () => (await summaries())[0]?.source === 'mixed', `summary ${run}`);
    await settle();
    expect((await summaries())[0].highlights[0]).toBe(TEMPLATE_1.highlights[0]);
    await playBalls(db.pool, 'hand', CHASE);
  }
  expect(fake.requests).toHaveLength(3);
  expect(factsIn(fake.requests[1].body)).toHaveLength(1); // only the line that failed
});

it.each([
  ['hangs', () => 'hang'], ['says 429', () => ({ status: 429 })], ['answers garbage', () => '}{'],
])('when the AI %s, the template stays, and closing does not wait', async (_name, answer) => {
  fake.answer = answer;
  await start();
  await playBalls(db.pool, 'hand', INNINGS_1);
  overEnd();
  await waitFor(async () => (await summaries()).length === 1, 'the template');
  await settle();
  expect(await summaries()).toEqual([TEMPLATE_1]);
  const closing = Date.now();
  await app.server.close();
  app = null;
  expect(Date.now() - closing).toBeLessThan(3_000);
});

it('a restart after the innings makes up for a missing summary, once', async () => {
  await start(aiSettings());
  await playBalls(db.pool, 'hand', [...INNINGS_1, { batter_runs: 1 }]);
  overEnd(); // the simulator says this when it takes the lock
  overEnd();
  await waitFor(async () => (await summaries()).length === 1, 'the summary');
  expect((await createApi(app.httpUrl)('/api/matches/nope/summaries')).status).toBe(404);
});
