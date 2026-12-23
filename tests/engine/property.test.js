// Rules that must hold for any match, checked over 200 seeded random ones.
import { beforeAll, describe, expect, it } from 'vitest';
import { buildScorecard } from '../../server/engine/match.js';
import { matchView } from '../../server/engine/views.js';
import { COMETS, MARINERS } from '../helpers/cricket.js';
import { playRandomMatch } from '../helpers/random-match.js';

const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);

describe('200 seeded matches', () => {
  let matches;
  let allInnings; // every finished innings: its scorecard and its raw deliveries

  beforeAll(() => {
    matches = Array.from({ length: 200 }, (_, seed) => playRandomMatch(seed));
    allInnings = matches.flatMap(({ deliveries, states, final }) =>
      matchView(final).scorecard.innings.map((card) => ({
        card,
        deliveries: deliveries.filter((_, i) => states[i].last_ball.innings === card.innings),
      })));
  });

  it('team total = batter runs + extras', () => {
    for (const { card, deliveries } of allInnings) {
      expect(card.runs).toBe(sum(card.batting, (b) => b.runs) + card.extras.total);
      // The same total, added up from the raw deliveries.
      expect(card.runs).toBe(sum(deliveries, (d) =>
        d.batter_runs + d.extras.wides + d.extras.no_balls + d.extras.byes + d.extras.leg_byes));
    }
  });

  it('bowler runs + byes + leg-byes = team total', () => {
    for (const { card } of allInnings) {
      const conceded = sum(card.bowling, (b) => b.runs);
      expect(conceded + card.extras.byes + card.extras.leg_byes).toBe(card.runs);
    }
  });

  it('never more than 120 legal balls or 10 wickets, after any ball', () => {
    for (const { states } of matches) {
      for (const state of states) {
        for (const innings of state.innings) {
          expect(innings.legal_balls <= 120 && innings.wickets <= 10).toBe(true);
        }
      }
    }
  });

  it('legal balls and wickets match the raw deliveries', () => {
    for (const { card, deliveries } of allInnings) {
      const legal = deliveries.filter((d) => d.extras.wides + d.extras.no_balls === 0).length;
      expect(card.legal_balls).toBe(legal);
      expect(sum(card.bowling, (b) => b.legal_balls)).toBe(legal);
      expect(card.wickets).toBe(deliveries.filter((d) => d.wicket).length);
    }
  });

  it('one ball at a time gives the same result as buildScorecard', () => {
    for (const { deliveries, states } of matches) {
      // Part-way through the match as well as at the end.
      for (const count of [1, Math.floor(deliveries.length / 2), deliveries.length]) {
        const replayed = buildScorecard(deliveries.slice(0, count), [COMETS, MARINERS]);
        expect(replayed).toEqual(matchView(states[count - 1]));
      }
    }
  });

  it('the random matches really include the rare events', () => {
    const balls = matches.flatMap((m) => m.deliveries);
    const count = (test) => balls.filter(test).length;
    const seen = {
      stumpedOffWide: count((b) => b.wicket?.kind === 'stumped' && b.extras.wides > 0),
      runOutOffNoBall: count((b) => b.wicket?.kind === 'run_out' && b.extras.no_balls > 0),
      runOutOffWide: count((b) => b.wicket?.kind === 'run_out' && b.extras.wides > 0),
      byesOffNoBall: count((b) => b.extras.no_balls > 0 && b.extras.byes > 0),
      allOut: allInnings.filter(({ card }) => card.wickets === 10).length,
      fullTwentyOvers: allInnings.filter(({ card }) => card.legal_balls === 120).length,
      chasesWon: matches.filter((m) => m.final.result.winner === MARINERS.name).length,
      defended: matches.filter((m) => m.final.result.winner === COMETS.name).length,
    };
    console.log('Rare events seen:', seen);
    for (const [name, total] of Object.entries(seen)) expect(total, name).toBeGreaterThan(0);
  });
});
