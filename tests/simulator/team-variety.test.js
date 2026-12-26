// Every run has its own teams, on real Postgres.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addBall, needsDetail, updateDetail } from '../../client/src/matchState.js';
import { buildScorecard } from '../../server/engine/match.js';
import { TEAMS, teamsOfScript } from '../../server/simulator/fixtures.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { goodLines, startFakeAi } from '../helpers/fake-ai.js';
import { createApi } from '../helpers/http.js';
import { connect, startApp } from '../helpers/live-app.js';
import {
  oneTo, playScript, startSimulator, storedBalls, waitFor, waitForSeq,
} from '../helpers/simulators.js';
import { SHORT_RUN, playBalls } from '../helpers/stored-match.js';

const ORIGINAL = teamsOfScript(1);

let db;
let fake;
let app;
let simulators;
beforeEach(async () => {
  db = await createMigratedDatabase();
  simulators = [];
  // Run 1 is over after 11 balls, so the next ball starts run 2 with script 2.
  await playBalls(db.pool, 'demo', SHORT_RUN);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(async () => {
  await Promise.all(simulators.map((s) => s.stop()));
  await app?.server.close();
  await fake?.close();
  app = fake = null;
  await db.drop();
  vi.restoreAllMocks();
});

// Bowls until `seq` is stored, then stops, as a deploy or a restart does.
async function bowlUntil(seq, teamVariety = true) {
  const simulator = startSimulator(db, { teamVariety });
  simulators.push(simulator);
  await waitForSeq(db, seq);
  await simulator.stop();
}
const runs = async () =>
  (await db.pool.query('SELECT run_id, script_id, start_seq, teams, result FROM match_runs ORDER BY run_id')).rows;
const deliveriesOf = async (runId) =>
  (await storedBalls(db)).filter((ball) => ball.run_id === runId).map((ball) => ball.delivery);
const detail = async () => (await createApi(app.httpUrl)('/api/matches/demo')).body;
const expectNoGap = async () => {
  const seqs = (await storedBalls(db)).map((ball) => ball.seq);
  expect(seqs).toEqual(oneTo(seqs.length));
};

it('a new run stores the teams of its script, and the API shows them', async () => {
  await bowlUntil(60);
  expect((await runs())[1]).toMatchObject({ script_id: 2, teams: teamsOfScript(2) });
  app = await startApp(db.pool);
  const match = await detail();
  expect(match).toMatchObject({ run_id: 2, ...buildScorecard(await deliveriesOf(2), teamsOfScript(2)) });
  expect(match.teams).toEqual(['Jaipur Jackals', 'Chennai Cyclones']);
  expect((await createApi(app.httpUrl)('/api/matches')).body.matches[0].teams).toEqual(match.teams);
});

// Without teamVariety the stored rows are those of the old code: teams is null.
it('a deploy in the middle of an old run: it finishes with its teams, the next gets its fixture', async () => {
  const old = playScript(2, ORIGINAL);
  await bowlUntil(11 + 100, false);
  app = await startApp(db.pool); // the new code replays the old run
  expect(await detail()).toMatchObject({
    teams: ['Kolkata Comets', 'Mumbai Mariners'], ...buildScorecard(await deliveriesOf(2), ORIGINAL),
  });

  await bowlUntil(11 + old.balls.length + 30);
  expect(await deliveriesOf(2)).toEqual(old.deliveries);
  const [, second, third] = await runs();
  expect(second).toMatchObject({ teams: null, result: old.state.result });
  expect(third).toMatchObject({ script_id: 3, teams: teamsOfScript(3) });
  expect((await detail()).teams).toEqual(['Guwahati Gharials', 'Lucknow Lynx']);
  await expectNoGap();
});

it('a run the old code starts after one with new teams replays with the original teams', async () => {
  const { length } = playScript(2, teamsOfScript(2)).balls;
  await bowlUntil(11 + length - 25); // it may bowl a few more before it stops
  await playBalls(db.pool, 'demo', playScript(2, teamsOfScript(2)).deliveries.slice((await deliveriesOf(2)).length));
  // The statement of the old code, which does not know the new column.
  const [first] = playScript(3, ORIGINAL).balls;
  const [delivery] = playScript(3, ORIGINAL).deliveries;
  const start = (await storedBalls(db)).length + 1;
  await db.pool.query(
    "INSERT INTO match_runs (match_id, run_id, script_id, start_seq) VALUES ('demo', 3, 3, $1)", [start]);
  await db.pool.query(
    `INSERT INTO balls (match_id, seq, run_id, innings, "over", delivery, outcome)
     VALUES ('demo', $1, 3, 1, 1, $2, $3)`, [start, delivery, first]);
  await db.pool.query("UPDATE matches SET last_seq = $1 WHERE id = 'demo'", [start]);

  await bowlUntil(start + 40); // the new code goes on with it
  expect((await runs())[2]).toMatchObject({ run_id: 3, teams: null });
  const deliveries = await deliveriesOf(3);
  expect(deliveries).toEqual(playScript(3, ORIGINAL).deliveries.slice(0, deliveries.length));
  app = await startApp(db.pool);
  expect(await detail()).toMatchObject({ run_id: 3, ...buildScorecard(deliveries, ORIGINAL) });
});

it('a restart in the middle of a run with new teams continues the same match', async () => {
  const whole = playScript(2, teamsOfScript(2));
  await bowlUntil(11 + 64);
  await bowlUntil(11 + 161);
  await bowlUntil(11 + whole.balls.length + 1);
  expect(await deliveriesOf(2)).toEqual(whole.deliveries);
  expect((await runs())[1].result).toEqual(whole.state.result);
  await expectNoGap();
});

it('TEAM_VARIETY=off in the middle of a run: it keeps its teams, the next has the original two', async () => {
  const whole = playScript(2, teamsOfScript(2));
  await bowlUntil(11 + 100);
  await bowlUntil(11 + whole.balls.length + 40, false);
  expect(await deliveriesOf(2)).toEqual(whole.deliveries);
  const [, second, third] = await runs();
  expect(second).toMatchObject({ teams: teamsOfScript(2), result: whole.state.result });
  expect(third.teams).toBeNull();
  app = await startApp(db.pool);
  expect(await detail()).toMatchObject({
    run_id: 3, teams: ['Kolkata Comets', 'Mumbai Mariners'], ...buildScorecard(await deliveriesOf(3), ORIGINAL),
  });
  await expectNoGap();
});

it('Ask knows the teams of this match, and says who is not in it', async () => {
  await bowlUntil(100);
  app = await startApp(db.pool);
  const ask = async (question) =>
    (await createApi(app.httpUrl)('/api/matches/demo/ask', { body: { question } })).body.answer;
  expect(await ask('How many runs did Ranawat make?')).toMatch(/^V\. Ranawat has made \d+ runs? off/);
  expect(await ask('राणावत ने कितने रन बनाए')).toMatch(/^V\. Ranawat has made/);
  expect(await ask('What is the score?')).toMatch(/^Jaipur Jackals are/);
  for (const question of ['How many runs did Menon make?', 'मेनन ने कितने रन बनाए']) {
    expect(await ask(question)).toBe('K. Menon plays for Kolkata Comets and is not in this match.');
  }
  expect(await ask('how many wickets has Hazarika taken'))
    .toBe('T. Hazarika plays for Guwahati Gharials and is not in this match.');

  // The same with an AI that understands the question.
  await app.server.close();
  fake = await startFakeAi(() => ({ queries: [{ name: 'batter_stats', innings: null, player: 'Menon' }] }));
  app = await startApp(db.pool, 30_000, undefined, fake.settings);
  expect(await ask('And what about Menon then?')).toBe('K. Menon plays for Kolkata Comets and is not in this match.');
});

it('a match that changes while the AI reads the question', async () => {
  const asked = [];
  fake = await startFakeAi(async (body) => {
    const { innings_1 } = JSON.parse(body.messages[1].content);
    asked.push(innings_1.bats);
    if (asked.length === 1) await bowlUntil(30); // run 2 starts
    // "Mumbai Mariners" bat in innings 2 of run 1, and do not play in run 2.
    return { queries: [{ name: 'score', innings: asked.length === 1 ? 2 : null, player: null }] };
  });
  app = await startApp(db.pool, 30_000, undefined, fake.settings);
  const { body } = await createApi(app.httpUrl)('/api/matches/demo/ask', { body: { question: 'Are they winning?' } });
  expect(asked).toEqual(['Kolkata Comets', 'Jaipur Jackals']);
  expect(body.answer).toMatch(/^Jaipur Jackals are/);
});

it('commentary: each ball is checked against the teams of its own match', async () => {
  let stranger = 'Menon';
  fake = await startFakeAi((body) => ({
    lines: goodLines(body).lines.map((line, i) => (i === 0 ? { ...line, text: `Well bowled to ${stranger}, no run.` } : line)),
  }));
  app = await startApp(db.pool, 30_000, undefined, fake.settings, 40);
  const lines = async () => (await createApi(app.httpUrl)('/api/matches/demo/commentary')).body.commentary;
  // Two balls of the Jackals' match. The AI names a Comets player for the first.
  await bowlUntil(13);
  const count = (await storedBalls(db)).length;
  app.events.emit('bowled', { match_id: 'demo', run_id: 2 });
  await waitFor(async () => (await lines()).some((line) => line.source === 'ai'), 'the AI lines');
  const [first, ...others] = await lines();
  expect(first).toMatchObject({ seq: 12, source: 'template' });
  expect(first.text).toMatch(/to V\. Ranawat/);
  expect(others.map((line) => line.source)).toEqual(Array(count - 12).fill('ai'));
  expect(others.map((line) => line.text).join()).not.toMatch(/Comets|Menon|Rao/);
});

it('a page connected across a match change never mixes two matches', async () => {
  const script = playScript(2, teamsOfScript(2)).deliveries;
  await playBalls(db.pool, 'demo', SHORT_RUN.slice(0, 5)); // run 2, the original teams
  app = await startApp(db.pool);
  let state = { match: await detail(), balls: [] };
  const client = await connect(app, state.match.last_seq);

  const checkPage = ({ match, balls }) => {
    const teams = match.teams.map((name) => TEAMS.find((team) => team.name === name).players);
    match.scorecard.innings.forEach((innings, i) => {
      expect(teams[i]).toEqual(expect.arrayContaining(innings.batting.map((b) => b.name)));
      expect(teams[1 - i]).toEqual(expect.arrayContaining(innings.bowling.map((b) => b.name)));
    });
    const newest = balls.at(-1);
    if (newest) {
      expect(newest.run_id).toBe(match.run_id);
      expect(teams.flat()).toContain(newest.batter);
      if (newest.innings === match.innings && newest.seq === match.last_seq) expect(match.score).toEqual(newest.score);
    }
  };
  const shown = [];
  let handled = 0;
  // A very slow page: it hears three balls before each answer of the API.
  async function follow() {
    const news = client.messages.filter((m) => m.type === 'ball').slice(handled);
    for (const [i, ball] of news.entries()) {
      const ask = needsDetail(state.match, ball);
      state = addBall(state, ball);
      checkPage(state);
      if (ask && i % 3 === 2) {
        state = updateDetail(state, await detail());
        checkPage(state);
      }
      shown.push(state.match.teams.join(' v '));
    }
    handled += news.length;
  }

  // The rest of run 2, then run 3 with the teams of its script.
  app.announce(await playBalls(db.pool, 'demo', SHORT_RUN.slice(5)));
  await client.waitForSeq(22);
  await follow();
  expect(script.length).toBeGreaterThan(40);
  await bowlUntil(62);
  app.announce((await storedBalls(db)).filter((b) => b.seq > 22)
    .map(({ seq, match_id, run_id, outcome, created_at }) => ({ type: 'ball', seq, match_id, run_id, ...outcome, created_at })));
  await client.waitForSeq(62);
  await follow();
  expect([...new Set(shown)]).toEqual(['Kolkata Comets v Mumbai Mariners', 'Guwahati Gharials v Lucknow Lynx']);
  await client.drop();
});
