import { expect, test } from 'vitest';
import { createFreshness } from '../../client/src/freshness.js';

const START = Date.parse('2026-12-26T12:00:00.000Z');
const bowledAt = (seconds) => ({ created_at: new Date(START + seconds * 1_000).toISOString() });

test.each([
  ['the same as', 0], ['an hour ahead of', 3_600_000], ['an hour behind', -3_600_000],
])('our clock is %s the server: live balls are fresh, replayed ones are not', (_, offset) => {
  const isFresh = createFreshness();
  const arrives = (bowled, at) => isFresh(bowledAt(bowled), START + at * 1_000 + offset);
  expect(arrives(0, 0.1)).toBe(false); // nothing to compare with yet
  expect(arrives(2.5, 2.6)).toBe(true);
  expect(arrives(5, 5.9)).toBe(true); // a bit slow, but live
  // Gone for 10 seconds, and back at 17.
  expect(arrives(7.5, 17)).toBe(false);
  expect(arrives(10, 17)).toBe(false);
  expect(arrives(12.5, 17)).toBe(false);
  expect(arrives(15, 17)).toBe(false);
  expect(arrives(17.5, 17.6)).toBe(true);
});
