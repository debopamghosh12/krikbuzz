import { describe, expect, it } from 'vitest';
import {
  BALLS_KEPT, addBall, groupByOver, needsDetail, updateDetail,
} from '../../client/src/matchState.js';

const match = {
  teams: ['Comets', 'Mariners'], batting_team: 'Comets', result: null,
  run_id: 1, innings: 1, target: null, last_seq: 10, score: { runs: 50, wickets: 1, overs: '6.2' },
};
const ball = (seq, rest) => ({
  seq, run_id: 1, innings: 1, over: 7, is_legal: true, wicket: null,
  score: { runs: 51, wickets: 1, overs: '6.3' }, ...rest,
});

it('a new ball brings its own score', () => {
  const next = addBall({ match, balls: [] }, ball(11));
  expect(next.match).toMatchObject({ last_seq: 11, score: { runs: 51 } });
  expect(next.balls.map((b) => b.seq)).toEqual([11]);
});

it('the first ball of a new match clears the old result and target', () => {
  const finished = {
    ...match, innings: 2, batting_team: 'Mariners', target: 60, result: { text: 'Comets won' },
  };
  expect(addBall({ match: finished, balls: [] }, ball(11, { run_id: 2 })).match).toMatchObject({
    run_id: 2, innings: 1, batting_team: 'Comets', target: null, result: null, score: { runs: 51 },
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
