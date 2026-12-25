import { expect, it } from 'vitest';
import { bucketOf, checkPrediction, pointsFor } from '../../server/predictions/rules.js';

it.each([
  ['0-5', 3, 10], ['0-5', 8, 3], ['0-5', 14, 0],
  ['6-10', 3, 3], ['6-10', 8, 10], ['6-10', 14, 3],
  ['11+', 3, 0], ['11+', 8, 3], ['11+', 14, 10],
])('predicting %s when %i runs are made gives %i points', (bucket, runs, points) => {
  expect(pointsFor(bucket, runs)).toBe(points);
});

it.each([[0, '0-5'], [5, '0-5'], [6, '6-10'], [10, '6-10'], [11, '11+'], [37, '11+']])(
  '%i runs is bucket %s', (runs, bucket) => expect(bucketOf(runs)).toBe(bucket),
);

it('accepts the first and last over of both innings', () => {
  for (const value of [
    { innings: 1, over: 1, bucket: '0-5' }, { innings: 2, over: 20, bucket: '11+' },
  ]) expect(checkPrediction({ ...value, points: 10 })).toEqual({ value });
});

it.each([
  undefined, [], {},
  { innings: 0, over: 1, bucket: '0-5' }, { innings: 3, over: 1, bucket: '0-5' },
  { innings: '1', over: 1, bucket: '0-5' }, { innings: 1, over: 0, bucket: '0-5' },
  { innings: 1, over: 21, bucket: '0-5' }, { innings: 1, over: 1.5, bucket: '0-5' },
  { innings: 1, over: '2', bucket: '0-5' }, { innings: 1, over: 1, bucket: '0-6' },
  { innings: 1, over: 1, bucket: ['0-5'] }, { innings: 1, over: 1 },
])('rejects %j', (body) => expect(checkPrediction(body).error).toEqual(expect.any(String)));
