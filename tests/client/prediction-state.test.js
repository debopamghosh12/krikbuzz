import { expect, it } from 'vitest';
import {
  ballsBeforeLock, mergePredictions, overStatus, predictionStatus, resultText,
} from '../../client/src/predictionState.js';

const match = { result: null, target: null };
const ball = (innings, over, overs, fields = {}) => ({
  innings, over, is_legal: fields.is_legal ?? true,
  score: { runs: 50, wickets: 3, overs, ...fields.score },
});
const status = (lastBall, fields) => overStatus({ ...match, ...fields }, lastBall);

it('before the first ball, over 1 can be predicted', () => {
  expect(status(undefined)).toEqual({ finished: false, current: null, next: { innings: 1, over: 1 } });
});

it.each([
  ['mid-over', ball(1, 5, '4.3'), { innings: 1, over: 5, ended: false }, { innings: 1, over: 6 }],
  ['a wide starts the over', ball(1, 5, '4.0', { is_legal: false }), { innings: 1, over: 5, ended: false }, { innings: 1, over: 6 }],
  ['between overs', ball(1, 5, '5.0'), { innings: 1, over: 5, ended: true }, { innings: 1, over: 6 }],
  ['the last over of innings 1', ball(1, 20, '19.2'), { innings: 1, over: 20, ended: false }, { innings: 2, over: 1 }],
  ['all out', ball(1, 9, '8.2', { score: { wickets: 10 } }), { innings: 1, over: 9, ended: true }, { innings: 2, over: 1 }],
  ['the last over of innings 2', ball(2, 20, '19.2'), { innings: 2, over: 20, ended: false }, null],
])('%s', (_name, lastBall, current, next) => {
  expect(status(lastBall)).toEqual({ finished: false, current, next });
});

it('the match is finished with the result, or as soon as the chase ends', () => {
  const finished = { finished: true, current: null, next: null };
  expect(status(ball(2, 5, '4.3'), { result: { text: 'x' } })).toEqual(finished);
  expect(status(ball(2, 5, '4.3'), { target: 50 })).toEqual(finished);
  expect(status(ball(2, 5, '4.3', { score: { wickets: 10 } }), { target: 90 })).toEqual(finished);
  expect(status(ball(2, 20, '20.0'), { target: 90 })).toEqual(finished);
});

it('a prediction is saved, then locked, then scored or void', () => {
  const now = status(ball(1, 5, '4.3'));
  const p = (innings, over, state = 'pending') => ({ innings, over, status: state });
  expect(predictionStatus(p(1, 6), now)).toBe('saved');
  expect(predictionStatus(p(2, 1), now)).toBe('saved');
  expect(predictionStatus(p(1, 5), now)).toBe('locked');
  expect(predictionStatus(p(1, 4, 'scored'), now)).toBe('scored');
  expect(predictionStatus(p(1, 20, 'void'), status(ball(2, 1, '0.1')))).toBe('void');
});

it('a list that was on its way does not remove a newer prediction', () => {
  const p = (id, over, state) => ({ id, run_id: 1, innings: 1, over, status: state });
  expect(mergePredictions([p(1, 5, 'pending'), p(2, 6, 'pending')], [p(1, 5, 'scored')]))
    .toEqual([p(2, 6, 'pending'), p(1, 5, 'scored')]);
});

it.each([
  ['before the first ball', undefined, 0],
  ['after two legal balls', ball(1, 5, '4.2'), 4],
  ['a wide does not count', ball(1, 5, '4.0', { is_legal: false }), 6],
  ['one ball to go', ball(1, 5, '4.5'), 1],
  ['between overs', ball(1, 5, '5.0'), 0],
  ['all out mid-over', ball(1, 9, '8.2', { score: { wickets: 10 } }), 0],
])('balls before the next over locks: %s', (_name, lastBall, left) => {
  expect(ballsBeforeLock(status(lastBall), lastBall)).toBe(left);
});

it('a result names its innings only if it is not the one being played', () => {
  const pick = { innings: 1, over: 9, runs: 6 };
  expect(resultText(pick, 1)).toBe('Over 9 made 6 runs.');
  expect(resultText(pick, 2)).toBe('Innings 1, over 9 made 6 runs.');
  expect(resultText({ innings: 2, over: 1, runs: 1 }, 2)).toBe('Over 1 made 1 run.');
});
