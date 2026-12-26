import { describe, expect, it } from 'vitest';
import { addToRun, axisTop, lineOf, oversOf, scoreAfter } from '../../client/src/chartState.js';
import { playScript } from '../helpers/simulators.js';

const ball = (seq, rest) => ({ seq, run_id: 2, innings: 1, over: 1, runs: 1, wicket: null, ...rest });
const match = { run_id: 2, run_start_seq: 11, last_seq: 13 };
const seqs = (run) => run && run.balls.map((b) => b.seq);

describe('the balls of the run being played', () => {
  it('needs no request if the live feed goes back to the first ball', () => {
    expect(seqs(addToRun(null, match, [ball(10, { run_id: 1 }), ball(11), ball(12), ball(13)]))).toEqual([11, 12, 13]);
  });

  it('is null if the page was opened later in the match', () => {
    expect(addToRun(null, match, [ball(12), ball(13)])).toBeNull();
    expect(addToRun(null, match, [])).toBeNull();
  });

  it('follows the live feed, each ball once', () => {
    const run = { runId: 2, balls: [ball(11), ball(12)] };
    expect(seqs(addToRun(run, match, [ball(12), ball(13)]))).toEqual([11, 12, 13]);
    const whole = { runId: 2, balls: [ball(11), ball(12), ball(13)] };
    expect(addToRun(whole, match, [ball(13)])).toBe(whole); // nothing new
  });

  it('is null if more balls were missed than the page keeps', () => {
    expect(addToRun({ runId: 2, balls: [ball(11)] }, match, [ball(13)])).toBeNull();
  });

  it('starts again with a new match', () => {
    const old = { runId: 1, balls: [ball(9, { run_id: 1 })] };
    expect(seqs(addToRun(old, { ...match, last_seq: 11 }, [ball(11)]))).toEqual([11]);
  });
});

it('overs add up runs, extras and wickets of one innings', () => {
  const balls = [
    ball(1, { runs: 4 }), ball(2, { runs: 5 }), ball(3, { over: 2, runs: 0, wicket: {} }),
    ball(4, { over: 2, runs: 0, wicket: {} }), ball(5, { innings: 2, runs: 6 }),
  ];
  expect(oversOf(balls, 1)).toEqual([{ over: 1, runs: 9, wickets: 0 }, { over: 2, runs: 0, wickets: 2 }]);
  expect(oversOf(balls, 2)).toEqual([{ over: 1, runs: 6, wickets: 0 }]);
});

it('the line follows the score, and tells it after whole overs', () => {
  const scored = (overs, runs, wickets = 0) => ball(1, { score: { overs, runs, wickets }, wicket: wickets ? {} : null });
  const line = lineOf([scored('0.3', 4), scored('1.0', 10), scored('1.0', 11), scored('1.3', 11, 1)], 1);
  expect(line.map((p) => [p.at, p.runs])).toEqual([[0, 0], [0.5, 4], [1, 10], [1, 11], [1.5, 11]]);
  expect(line.at(-1)).toMatchObject({ wickets: 1, isWicket: true });
  expect(scoreAfter(line, 1)).toBe('11/0');
  expect(scoreAfter(line, 2)).toBeNull();
});

it('the axis ends at a round number above the highest value', () => {
  expect(axisTop(14, 5, 15)).toBe(15);
  expect(axisTop(15, 5, 15)).toBe(20);
  expect(axisTop(0, 50, 100)).toBe(100);
});
