import { expect, it } from 'vitest';
import { initialsOf, mergeMessages } from '../../client/src/chatState.js';

const messages = (...ids) => ids.map((id) => ({ id }));

it('joins reloaded and live messages without duplicates, oldest first', () => {
  expect(mergeMessages(messages(3, 5), messages(1, 3, 4, 5))).toEqual(messages(1, 3, 4, 5));
  expect(mergeMessages(messages(5), messages(4))).toEqual(messages(4, 5)); // arrived out of order
});

it('keeps the newest 200', () => {
  const many = messages(...Array.from({ length: 250 }, (_, i) => i + 1));
  const kept = mergeMessages(many, messages(251));
  expect([kept.length, kept[0].id, kept.at(-1).id]).toEqual([200, 52, 251]);
});

it.each([['Asha Roy', 'AR'], ['zoya', 'Z'], ['  A  B  C ', 'AC'], ['राधा शर्मा', 'रश'], ['😀 fan', '😀F']])(
  'the initials of "%s" are %s', (name, initials) => expect(initialsOf(name)).toBe(initials),
);
