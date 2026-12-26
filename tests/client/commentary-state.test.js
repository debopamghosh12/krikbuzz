import { expect, it } from 'vitest';
import { addLines, missingSince } from '../../client/src/commentaryState.js';

const line = (seq, source, text = `${source} ${seq}`) => ({ seq, text, source });

it('an AI line replaces a template, never the other way round', () => {
  let lines = addLines({}, [line(5, 'template'), line(6, 'ai')]);
  lines = addLines(lines, [line(5, 'ai'), line(6, 'template')]);
  expect(lines).toEqual({ 5: { text: 'ai 5', source: 'ai' }, 6: { text: 'ai 6', source: 'ai' } });
});

it('keeps the newest 200 lines', () => {
  const lines = addLines({}, Array.from({ length: 250 }, (_, i) => line(i + 1, 'ai')));
  expect(Object.keys(lines)).toHaveLength(200);
  expect(lines[50]).toBeUndefined();
  expect(lines[250]).toBeDefined();
});

it('finds the first ball without a line, apart from the newest one', () => {
  const balls = [{ seq: 7 }, { seq: 8 }, { seq: 9 }];
  expect(missingSince(balls, addLines({}, [line(7, 'ai')]))).toBe(7);
  expect(missingSince(balls, addLines({}, [line(7, 'ai'), line(8, 'template')]))).toBeNull();
  expect(missingSince([], {})).toBeNull();
});
