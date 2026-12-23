import { expect, it } from 'vitest';
import { applyBall, buildScorecard } from '../../server/engine/match.js';
import { COMETS, MARINERS, newMatch } from '../helpers/cricket.js';
import { BALLS, DELIVERIES, EXPECTED } from '../helpers/handwritten.js';

it('has the right striker and score at every ball', () => {
  let state = newMatch();
  const actual = DELIVERIES.map((ball) => {
    state = applyBall(state, ball);
    const { bowler, batter, score } = state.last_ball;
    return [bowler, batter, `${score.runs}/${score.wickets}`, score.overs];
  });
  expect(actual).toEqual(BALLS.map(([bowler, striker, , score, overs]) => [bowler, striker, score, overs]));
});

it('gives the scorecard worked out by hand', () => {
  expect(buildScorecard(DELIVERIES, [COMETS, MARINERS])).toEqual(EXPECTED);
});
