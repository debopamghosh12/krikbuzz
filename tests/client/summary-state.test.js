import { expect, it } from 'vitest';
import { addSummaries } from '../../client/src/summaryState.js';

const summary = (run_id, innings, source = 'template') => ({ run_id, innings, source });

it('better words replace a template, never the other way round', () => {
  let known = addSummaries({}, [summary(1, 1)]);
  known = addSummaries(known, [summary(1, 1, 'mixed')]);
  expect(known['1-1'].source).toBe('mixed');
  known = addSummaries(known, [summary(1, 1, 'ai')]);
  expect(addSummaries(known, [summary(1, 1)])['1-1'].source).toBe('ai');
});

it('keeps the newest two matches', () => {
  const known = [9, 10, 11].reduce((all, run) => addSummaries(all, [summary(run, 2), summary(run, 1)]), {});
  expect(Object.keys(known)).toEqual(['10-1', '10-2', '11-1', '11-2']);
});
