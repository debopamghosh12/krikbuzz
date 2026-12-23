import { expect, it } from 'vitest';
import { applyBall, createMatch } from '../../server/engine/match.js';
import { SCRIPT_SEEDS, nextDelivery } from '../../server/simulator/script.js';
import { COMETS, MARINERS } from '../helpers/cricket.js';

function playScript(seed) {
  let state = createMatch([COMETS, MARINERS]);
  const deliveries = [];
  while (!state.result) {
    const delivery = nextDelivery(state, seed, deliveries.length);
    deliveries.push(delivery);
    state = applyBall(state, delivery);
  }
  return { deliveries, state };
}

it('has 12 different scripts', () => {
  const matches = SCRIPT_SEEDS.map((seed) => JSON.stringify(playScript(seed).deliveries));
  expect(new Set(matches).size).toBe(12);
});

it('the same script always gives the same deliveries', () => {
  for (const seed of SCRIPT_SEEDS) expect(playScript(seed)).toEqual(playScript(seed));
});

it('most innings totals are between 120 and 200', () => {
  const totals = SCRIPT_SEEDS.map((seed) => playScript(seed).state.innings.map((i) => i.runs));
  console.log(totals.map(([a, b], i) => `Script ${i + 1}: ${a} and ${b}`).join('\n'));
  const usual = totals.flat().filter((runs) => runs >= 120 && runs <= 200);
  expect(usual.length).toBeGreaterThanOrEqual(18); // of 24
});
