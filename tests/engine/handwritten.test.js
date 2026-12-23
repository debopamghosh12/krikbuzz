// Three overs scored by hand on paper. Every expected value is typed in, never
// taken from the engine, so a wrong rule in the engine cannot hide here.
import { expect, it } from 'vitest';
import { applyBall, buildScorecard } from '../../server/engine/match.js';
import { COMETS, MARINERS, delivery, newMatch } from '../helpers/cricket.js';

const PILLAI = 'S. Pillai';
const DAS = 'A. Das';

// [bowler, striker, what happened, score after the ball, overs after the ball]
const BALLS = [
  // Over 1
  [PILLAI, 'V. Rao', { batter_runs: 1 }, '1/0', '0.1'],
  [PILLAI, 'K. Menon', { batter_runs: 4 }, '5/0', '0.2'],
  [PILLAI, 'K. Menon', { extras: { wides: 2 } }, '7/0', '0.2'], // wide, and they ran 1
  [PILLAI, 'V. Rao', {}, '7/0', '0.3'],
  [PILLAI, 'V. Rao', { extras: { byes: 2 } }, '9/0', '0.4'],
  [PILLAI, 'V. Rao', {
    wicket: { kind: 'bowled', player_out: 'V. Rao', fielder: null }, next_batter: 'S. Nair',
  }, '9/1', '0.5'],
  [PILLAI, 'S. Nair', { batter_runs: 1 }, '10/1', '1.0'],
  // Over 2
  [DAS, 'S. Nair', { batter_runs: 4, extras: { no_balls: 1 } }, '15/1', '1.0'],
  [DAS, 'S. Nair', { // ran 1, then the non-striker was run out going for a second
    batter_runs: 1,
    wicket: { kind: 'run_out', player_out: 'K. Menon', fielder: 'G. Iyer' },
    next_batter: 'I. Khan',
  }, '16/2', '1.1'],
  [DAS, 'I. Khan', { batter_runs: 6 }, '22/2', '1.2'],
  [DAS, 'I. Khan', { extras: { leg_byes: 1 } }, '23/2', '1.3'],
  [DAS, 'S. Nair', {
    extras: { wides: 1 },
    wicket: { kind: 'stumped', player_out: 'S. Nair', fielder: 'G. Iyer' },
    next_batter: 'P. Sen',
  }, '24/3', '1.3'],
  [DAS, 'P. Sen', {}, '24/3', '1.4'],
  [DAS, 'P. Sen', { batter_runs: 3 }, '27/3', '1.5'],
  [DAS, 'I. Khan', { // last ball of the over: Bose comes in, then the ends swap
    wicket: { kind: 'caught', player_out: 'I. Khan', fielder: 'R. Roy' }, next_batter: 'T. Bose',
  }, '27/4', '2.0'],
  // Over 3
  [PILLAI, 'P. Sen', { batter_runs: 1 }, '28/4', '2.1'],
  [PILLAI, 'T. Bose', { batter_runs: 4 }, '32/4', '2.2'],
  [PILLAI, 'T. Bose', { extras: { no_balls: 1, byes: 1 } }, '34/4', '2.2'],
  [PILLAI, 'P. Sen', {}, '34/4', '2.3'],
  [PILLAI, 'P. Sen', { batter_runs: 6 }, '40/4', '2.4'],
  [PILLAI, 'P. Sen', { batter_runs: 2 }, '42/4', '2.5'],
  [PILLAI, 'P. Sen', { batter_runs: 1 }, '43/4', '3.0'],
];

const deliveries = BALLS.map(([bowler, , what]) => delivery({ bowler, ...what }));

it('has the right striker and score at every ball', () => {
  let state = newMatch();
  const actual = deliveries.map((ball) => {
    state = applyBall(state, ball);
    const { bowler, batter, score } = state.last_ball;
    return [bowler, batter, `${score.runs}/${score.wickets}`, score.overs];
  });
  expect(actual).toEqual(BALLS.map(([bowler, striker, , score, overs]) => [bowler, striker, score, overs]));
});

it('gives the scorecard worked out by hand', () => {
  expect(buildScorecard(deliveries, [COMETS, MARINERS])).toEqual({
    teams: ['Kolkata Comets', 'Mumbai Mariners'],
    innings: 1,
    batting_team: 'Kolkata Comets',
    score: { runs: 43, wickets: 4, overs: '3.0', run_rate: 14.33 },
    target: null,
    over: 4,
    result: null,
    scorecard: {
      innings: [
        {
          innings: 1,
          batting_team: 'Kolkata Comets',
          bowling_team: 'Mumbai Mariners',
          runs: 43,
          wickets: 4,
          legal_balls: 18,
          overs: '3.0',
          run_rate: 14.33,
          extras: { wides: 3, no_balls: 2, byes: 3, leg_byes: 1, total: 9 },
          batting: [
            { name: 'V. Rao', runs: 1, balls: 4, fours: 0, sixes: 0, strike_rate: 25, out: true, dismissal: 'b S. Pillai' },
            { name: 'K. Menon', runs: 4, balls: 1, fours: 1, sixes: 0, strike_rate: 400, out: true, dismissal: 'run out (G. Iyer)' },
            { name: 'S. Nair', runs: 6, balls: 3, fours: 1, sixes: 0, strike_rate: 200, out: true, dismissal: 'st G. Iyer b A. Das' },
            { name: 'I. Khan', runs: 6, balls: 3, fours: 0, sixes: 1, strike_rate: 200, out: true, dismissal: 'c R. Roy b A. Das' },
            { name: 'P. Sen', runs: 13, balls: 7, fours: 0, sixes: 1, strike_rate: 185.71, out: false, dismissal: null },
            { name: 'T. Bose', runs: 4, balls: 2, fours: 1, sixes: 0, strike_rate: 200, out: false, dismissal: null },
          ],
          bowling: [
            { name: 'S. Pillai', legal_balls: 12, overs: '2.0', runs: 23, wickets: 1, economy: 11.5 },
            { name: 'A. Das', legal_balls: 6, overs: '1.0', runs: 16, wickets: 2, economy: 16 },
          ],
          fall_of_wickets: [
            { wicket: 1, runs: 9, overs: '0.5', player: 'V. Rao' },
            { wicket: 2, runs: 16, overs: '1.1', player: 'K. Menon' },
            { wicket: 3, runs: 24, overs: '1.3', player: 'S. Nair' },
            { wicket: 4, runs: 27, overs: '2.0', player: 'I. Khan' },
          ],
          striker: 'P. Sen',
          non_striker: 'T. Bose',
          bowler: 'S. Pillai',
        },
      ],
    },
  });
});
