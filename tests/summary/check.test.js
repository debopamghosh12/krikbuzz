import { describe, expect, it } from 'vitest';
import { isSummaryLineValid } from '../../server/summary/check.js';
import { summaryFacts } from '../../server/summary/facts.js';
import { matchView } from '../../server/engine/views.js';
import { applyBall } from '../../server/engine/match.js';
import { SCRIPT_SEEDS, nextDelivery } from '../../server/simulator/script.js';
import { COMETS, MARINERS, newMatch } from '../helpers/cricket.js';

const PLAYERS = [...COMETS.players, ...MARINERS.players];
const TOTAL = { about: 'total', team: 'Kolkata Comets', runs: 155, wickets: 5, overs: '20.0', run_rate: 7.75 };
const ALL_OUT = { ...TOTAL, runs: 104, wickets: 10, overs: '17.3', run_rate: 5.94 };
const BATTER = { about: 'top_scorer', batter: 'K. Menon', runs: 65, balls: 48, fours: 5, sixes: 3 };
const BOWLER = { about: 'best_bowler', bowler: 'S. Pillai', wickets: 3, runs: 25, overs: '4.0' };
const OVER = { about: 'biggest_over', over: 14, runs: 18, bowler: 'A. Das' };

describe('good lines are accepted', () => {
  it.each([
    [TOTAL, 'Kolkata Comets powered their way to 155/5 in 20 overs, going at 7.75 runs an over.'],
    [TOTAL, 'Kolkata Comets made 155 for 5 in 20.0 overs.'],
    [TOTAL, 'Kolkata Comets posted 155 runs for 5 wickets in 20 overs.'],
    [ALL_OUT, 'Kolkata Comets were bowled out for 104 in 17.3 overs.'],
    [BATTER, 'K. Menon smashed 65 off 48 balls with 5 fours and 3 sixes.'],
    [BATTER, 'Menon led the way with a superb 65 runs from just 48 deliveries.'],
    [BATTER, 'A 48-ball 65 from K. Menon, with three sixes, lit up the innings.'],
    [BOWLER, 'S. Pillai was superb, taking 3 wickets for 25 runs in 4 overs.'],
    [BOWLER, 'Pillai finished with 3 for 25 from 4.0 overs.'],
    [BOWLER, 'Three wickets for S. Pillai, who gave away only 25.'],
    [OVER, 'Over 14 went for 18 runs, the biggest of the innings.'],
    [OVER, 'The 14th over, bowled by Das, cost 18 runs.'],
  ])('%o: %s', (fact, line) => {
    expect(isSummaryLineValid(line, fact, PLAYERS)).toBe(true);
  });
});

describe('bad lines are rejected', () => {
  it.each([
    ['swapped numbers', BATTER, 'K. Menon smashed 48 off 65 balls.'],
    ['fours and sixes swapped', BATTER, 'K. Menon made 65 with 3 fours and 5 sixes.'],
    ['an invented number', BATTER, 'K. Menon smashed 65 off 48 balls, reaching 50 in style.'],
    ['an invented number as a word', BATTER, 'K. Menon made 65, one of the finest knocks.'],
    ['a milestone', BATTER, 'K. Menon made a brilliant half century of 65.'],
    ['how the batter got out', BATTER, 'K. Menon was unbeaten on 65.'],
    ['no runs given', BATTER, 'K. Menon was simply superb.'],
    ['the wrong player', BATTER, 'T. Bose smashed 65 off 48 balls.'],
    ['a second player', BATTER, 'K. Menon made 65, well supported by Bose.'],
    ['a player from another world', BATTER, 'K. Menon made 65 like Tendulkar.'],
    ['no player', BATTER, 'A superb 65 off 48 balls.'],
    ['a pronoun', BATTER, 'K. Menon made 65 and he hit 5 fours.'],
    ['wickets and runs swapped', BOWLER, 'S. Pillai took 25 wickets for 3 runs.'],
    ['figures reversed', BOWLER, 'S. Pillai finished with 25/3.'],
    ['no wickets given', BOWLER, 'S. Pillai gave away only 25 runs.'],
    ['who won', TOTAL, 'Kolkata Comets made 155/5 and won easily.'],
    ['the other team', TOTAL, 'Mumbai Mariners made 155/5.'],
    ['a second team', TOTAL, 'Kolkata Comets made 155/5 against Mumbai.'],
    ['all out, but it was not', TOTAL, 'Kolkata Comets were all out for 155.'],
    ['the wrong rate', TOTAL, 'Kolkata Comets made 155/5 at 8.75 an over.'],
    ['part of a longer number', TOTAL, 'Kolkata Comets made 1155/5.'],
    ['the wrong over', OVER, 'Over 15 went for 18 runs.'],
    ['over and runs swapped', OVER, 'Over 18 went for 14 runs.'],
    ['HTML', OVER, 'Over 14 went for 18 runs.<script>alert(9)</script>'],
    ['too long', OVER, `Over 14 went for 18 runs, a ${'very '.repeat(30)}big one.`],
    ['nothing', OVER, '   '],
  ])('%s', (_name, fact, line) => {
    expect(isSummaryLineValid(line, fact, PLAYERS)).toBe(false);
  });
});

it('every template line of all 12 scripts passes the same check', () => {
  let lines = 0;
  for (const seed of SCRIPT_SEEDS) {
    let state = newMatch();
    const balls = [];
    for (let i = 0; !state.result; i += 1) {
      state = applyBall(state, nextDelivery(state, seed, i));
      balls.push(state.last_ball);
    }
    for (const innings of matchView(state).scorecard.innings) {
      const facts = summaryFacts(innings, balls.filter((b) => b.innings === innings.innings));
      expect(facts).toHaveLength(4);
      for (const { data, template } of facts) {
        expect([template, isSummaryLineValid(template, data, PLAYERS)]).toEqual([template, true]);
        lines += 1;
      }
    }
  }
  expect(lines).toBe(96);
});
