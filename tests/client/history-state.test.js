import { expect, it } from 'vitest';
import { nextCards, timeAgo, timeUntil } from '../../client/src/historyState.js';

const run = (id) => ({ run_id: id });

const ids = (cards) => cards.map((card) => card.run_id);

it('the oldest match makes room for the new one, unless somebody is reading it', () => {
  const loaded = [run(7), run(6), run(5), run(4), run(3)];
  const known = [run(6), run(5), run(4), run(3), run(2)];
  expect(ids(nextCards(null, loaded, () => true))).toEqual([7, 6, 5, 4, 3]);
  expect(ids(nextCards(known, loaded, () => false))).toEqual([7, 6, 5, 4, 3]);
  expect(ids(nextCards(known, loaded, (r) => r.run_id === 2))).toEqual([7, 6, 5, 4, 3, 2]);
  expect(ids(nextCards(known, loaded, (r) => r.run_id === 4))).toEqual([7, 6, 5, 4, 3]);
});

it.each([
  [-90, 'just now'], [59, 'just now'], [60, '1 min ago'], [12 * 60 + 30, '12 min ago'],
  [3600, '1 h ago'], [23 * 3600, '23 h ago'], [86_400, '1 day ago'], [3 * 86_400, '3 days ago'],
])('%i seconds later: %s', (seconds, text) => {
  const time = '2026-12-26T12:00:00.000Z';
  expect(timeAgo(time, Date.parse(time) + seconds * 1000)).toBe(text);
});

it.each([
  [-300, 'any moment now'], [20, 'any moment now'], [31, 'in about 1 min'], [8 * 60 + 10, 'in about 8 min'],
])('a match that starts in %i seconds: %s', (seconds, text) => {
  const now = Date.parse('2026-12-26T12:00:00.000Z');
  expect(timeUntil(new Date(now + seconds * 1000).toISOString(), now)).toBe(text);
});
