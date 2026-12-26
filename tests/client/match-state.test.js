import { describe, expect, it } from 'vitest';
import {
  BALLS_KEPT, addBall, ballLabel, chaseOf, eventOf, groupByOver, heroOf, ownerOf, needsDetail, updateDetail,
} from '../../client/src/matchState.js';

const match = {
  teams: ['Comets', 'Mariners'], batting_team: 'Comets', result: null,
  run_id: 1, innings: 1, target: null, last_seq: 10, score: { runs: 50, wickets: 1, overs: '6.2' },
  scorecard: { innings: [] },
};
const extras = { wides: 0, no_balls: 0, byes: 0, leg_byes: 0 };
const ball = (seq, rest) => ({
  seq, run_id: 1, innings: 1, over: 7, is_legal: true, wicket: null, runs: 1, batter_runs: 1, extras,
  score: { runs: 51, wickets: 1, overs: '6.3' }, ...rest,
});

it('a new ball brings its own score', () => {
  const next = addBall({ match, balls: [] }, ball(11));
  expect(next.match).toMatchObject({ last_seq: 11, score: { runs: 51 } });
  expect(next.balls.map((b) => b.seq)).toEqual([11]);
});

describe('a new match has other teams, so everything changes together', () => {
  const finished = {
    match: {
      ...match, innings: 2, batting_team: 'Mariners', target: 60, result: { text: 'Comets won' },
    },
    balls: [ball(10)],
  };
  const next = (last_seq) => ({
    ...match, run_id: 2, last_seq, teams: ['Jackals', 'Cyclones'], batting_team: 'Jackals', score: { runs: 3 },
  });
  const seqs = (state) => state.balls.map((b) => b.seq);

  it('its balls wait, and the old match stays whole, until its detail is here', () => {
    const waiting = [11, 12].reduce((state, seq) => addBall(state, ball(seq, { run_id: 2 })), finished);
    expect(waiting.match).toBe(finished.match);
    expect(waiting.balls).toBe(finished.balls);
    expect(needsDetail(waiting.match, ball(12, { run_id: 2 }))).toBe(true); // every ball asks again

    const started = updateDetail(waiting, next(12));
    expect(started.match).toEqual(next(12));
    expect(seqs(started)).toEqual([10, 11, 12]);
    expect(started.waiting).toBeUndefined();
  });

  it('balls that are newer than the detail are added to the new teams', () => {
    const waiting = [11, 12].reduce((state, seq) => addBall(state, ball(seq, { run_id: 2 })), finished);
    const started = updateDetail(waiting, next(11));
    expect(started.match).toMatchObject({
      last_seq: 12, teams: ['Jackals', 'Cyclones'], batting_team: 'Jackals', result: null, score: { runs: 51 },
    });
    expect(seqs(started)).toEqual([10, 11, 12]);
  });

  it('a detail that is there before the ball waits for it', () => {
    expect(updateDetail(finished, next(11))).toBe(finished);
  });

  it('a late detail of the old match changes nothing afterwards', () => {
    const started = updateDetail(addBall(finished, ball(11, { run_id: 2 })), next(11));
    expect(updateDetail(started, finished.match)).toBe(started);
  });
});

it('the first ball of innings 2 changes the batting team and keeps the target', () => {
  const next = addBall({ match: { ...match, target: 60 }, balls: [] }, ball(11, { innings: 2 }));
  expect(next.match).toMatchObject({ innings: 2, batting_team: 'Mariners', target: 60 });
});

it('a ball older than the fetched detail is listed without moving the score back', () => {
  const next = addBall({ match: { ...match, last_seq: 12 }, balls: [] }, ball(11));
  expect(next.match).toMatchObject({ last_seq: 12, score: { runs: 50 } });
  expect(next.balls).toHaveLength(1);
});

it('keeps only the newest balls', () => {
  let state = { match, balls: [] };
  for (let seq = 11; seq <= 100; seq += 1) state = addBall(state, ball(seq));
  expect(state.balls).toHaveLength(BALLS_KEPT);
  expect(state.balls.at(-1).seq).toBe(100);
});

it('a detail is used unless balls have overtaken it', () => {
  const state = { match, balls: [] };
  expect(updateDetail(state, { ...match, innings: 2, last_seq: 10 }).match.innings).toBe(2);
  expect(updateDetail(state, { ...match, innings: 2, last_seq: 9 })).toBe(state);
});

describe('the detail is fetched again', () => {
  const chase = { ...match, innings: 2, target: 60 };
  const score = (runs, overs) => ({ runs, wickets: 1, overs });
  it.each([
    ['after an ordinary ball', match, ball(11), false],
    ['after a wicket', match, ball(11, { wicket: { kind: 'bowled' } }), true],
    ['at the end of an over', match, ball(11, { score: score(51, '7.0') }), true],
    ['after a wide between overs', match, ball(11, { is_legal: false, score: score(51, '7.0') }), false],
    ['in a new innings', match, ball(11, { innings: 2 }), true],
    ['in a new run', match, ball(11, { run_id: 2 }), true],
    ['when the target is passed', chase, ball(11, { innings: 2, score: score(60, '6.3') }), true],
    ['before that', chase, ball(11, { innings: 2, score: score(59, '6.3') }), false],
  ])('%s: %#', (_name, before, next, expected) => {
    expect(needsDetail(before, next)).toBe(expected);
  });
});

it('groups balls by over, newest first', () => {
  const groups = groupByOver([
    ball(1, { over: 20 }), ball(2, { over: 20 }), ball(3, { innings: 2, over: 1 }),
    ball(4, { run_id: 2, over: 1 }), ball(5, { run_id: 2, over: 1 }),
  ]);
  expect(groups.map((g) => [g.innings, g.over, g.balls.map((b) => b.seq)])).toEqual([
    [1, 1, [5, 4]], [2, 1, [3]], [1, 20, [2, 1]],
  ]);
});

it('works out what the chasing team needs', () => {
  const chase = (runs, overs) => chaseOf({ innings: 2, target: 156, score: { runs, overs } });
  expect(chase(95, '12.3')).toEqual({ runs: 61, balls: 45 });
  expect(chase(0, '0.0')).toEqual({ runs: 156, balls: 120 });
  expect(chase(158, '19.2').runs).toBe(0);
  expect(chaseOf({ innings: 1, target: null, score: { runs: 5, overs: '1.0' } })).toBeNull();
});

it.each([
  ['0', null, {}],
  ['4', 'four', { runs: 4, batter_runs: 4 }],
  ['6', 'six', { runs: 6, batter_runs: 6 }],
  ['W', 'wicket', { wicket: { kind: 'bowled' } }],
  ['W+1', 'wicket', { runs: 1, batter_runs: 1, wicket: { kind: 'run_out' } }],
  ['5wd', null, { runs: 5, extras: { ...extras, wides: 5 } }],
  ['5nb', 'four', { runs: 5, batter_runs: 4, extras: { ...extras, no_balls: 1 } }],
  ['4lb', null, { runs: 4, extras: { ...extras, leg_byes: 4 } }],
])('a ball is shown as %s, event %s', (label, event, fields) => {
  const shown = { runs: 0, batter_runs: 0, wicket: null, extras, ...fields };
  expect(ballLabel(shown)).toBe(label);
  expect(eventOf(shown)).toBe(event);
});

describe('who a big moment belongs to', () => {
  const batting = [{ name: 'D. Ghosh', runs: 29, balls: 20 }, { name: 'K. Menon', runs: 6, balls: 3 }];
  const now = { ...match, scorecard: { innings: [{ batting }] } };

  it('a six: the batter and the new score', () => {
    expect(heroOf(now, ball(11, { batter: 'K. Menon', batter_runs: 6 }))).toBe('K. Menon 6 (3)');
  });

  it('a wicket: the player who is out, also if it is not the batter who faced the ball', () => {
    const wicket = { kind: 'run_out', player_out: 'D. Ghosh' };
    expect(heroOf(now, ball(11, { batter: 'K. Menon', wicket }))).toBe('D. Ghosh 29 (20)');
  });

  it('leaves out figures the page does not know', () => {
    expect(heroOf(now, ball(11, { batter: 'V. Nair', batter_runs: 4 }))).toBe('V. Nair');
    expect(heroOf(now, ball(11, { run_id: 2, batter: 'K. Menon', batter_runs: 4 }))).toBe('K. Menon');
  });
});

it('the page wears the colours of the batting team, and at the end of the winner', () => {
  const teams = { batting_team: 'Mumbai Mariners' };
  expect(ownerOf(undefined)).toBeUndefined();
  expect(ownerOf({ ...teams, result: null })).toBe('Mumbai Mariners');
  expect(ownerOf({ ...teams, result: { winner: 'Kolkata Comets' } })).toBe('Kolkata Comets');
  expect(ownerOf({ ...teams, result: { winner: null } })).toBe('Mumbai Mariners'); // a tie
});
