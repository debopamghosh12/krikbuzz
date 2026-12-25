// The rules of the prediction game. Pure functions.

export const BUCKETS = ['0-5', '6-10', '11+']; // in order, so neighbours are next to each other

export function bucketOf(runs) {
  if (runs <= 5) return '0-5';
  return runs <= 10 ? '6-10' : '11+';
}

// 10 for the right bucket, 3 for the one next to it, otherwise 0.
export function pointsFor(bucket, runs) {
  const distance = Math.abs(BUCKETS.indexOf(bucket) - BUCKETS.indexOf(bucketOf(runs)));
  return [10, 3, 0][distance];
}

// Returns { value } or { error: 'a message to show' }.
export function checkPrediction(body) {
  const { innings, over, bucket } = body ?? {};
  if (innings !== 1 && innings !== 2) return { error: 'innings must be 1 or 2' };
  if (!Number.isInteger(over) || over < 1 || over > 20) {
    return { error: 'over must be an integer from 1 to 20' };
  }
  if (!BUCKETS.includes(bucket)) return { error: `bucket must be one of ${BUCKETS.join(', ')}` };
  return { value: { innings, over, bucket } };
}
