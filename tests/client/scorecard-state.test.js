// The page's own scorecard must agree with the engine after every ball.
import { expect, it } from 'vitest';
import { addToScorecard } from '../../client/src/scorecardState.js';
import { applyBall } from '../../server/engine/match.js';
import { matchView } from '../../server/engine/views.js';
import { SCRIPT_SEEDS, nextDelivery } from '../../server/simulator/script.js';
import { newMatch } from '../helpers/cricket.js';

// Only the server knows these after a wicket: the page fetches them.
const known = (innings, afterWicket) => ({
  ...innings,
  fall_of_wickets: undefined,
  batting: innings.batting.map((b) => ({ ...b, dismissal: undefined })),
  ...(afterWicket && { striker: undefined, non_striker: undefined }),
});

it('agrees with the engine for every ball of all 12 scripts', () => {
  let compared = 0;
  for (const seed of SCRIPT_SEEDS) {
    let state = newMatch();
    const { teams } = matchView(state);
    let own = { innings: [] };
    for (let position = 0; !state.result; position += 1) {
      state = applyBall(state, nextDelivery(state, seed, position));
      const ball = state.last_ball;
      own = addToScorecard(own, teams, ball);
      const official = matchView(state).scorecard;
      const theirs = official.innings[ball.innings - 1];
      const mine = own.innings[ball.innings - 1];
      const inningsEnded = theirs.striker === null;
      if (inningsEnded) {
        Object.assign(mine, { striker: null, non_striker: null, bowler: null });
      }
      if (ball.wicket) {
        // The new batter is not in our list yet, and one end is empty.
        const shown = known(theirs, true);
        shown.batting = shown.batting.filter((b) => mine.batting.some((m) => m.name === b.name));
        expect(known(mine, true)).toEqual(shown);
        if (!inningsEnded) {
          const ends = [[mine.striker, theirs.striker], [mine.non_striker, theirs.non_striker]];
          expect(ends.filter(([a, b]) => a === b)).toHaveLength(1);
          expect(ends.some(([a]) => a === null)).toBe(true);
        }
        own = official; // what the page does: it fetches the detail
      } else {
        expect(known(mine)).toEqual(known(theirs));
      }
      if (inningsEnded) own = official;
      compared += 1;
    }
  }
  expect(compared).toBeGreaterThan(2_500);
});

it('a batter or bowler we have not heard of is added', () => {
  const ball = {
    innings: 2, batter: 'New', non_striker: 'Other', bowler: 'Fresh', batter_runs: 1, is_legal: true,
    extras: { wides: 0, no_balls: 0, byes: 0, leg_byes: 0 }, wicket: null,
    score: { runs: 9, wickets: 3, overs: '2.1', run_rate: 4.15 },
  };
  const known2 = addToScorecard({ innings: [{}] }, ['A', 'B'], ball).innings[1];
  const next = addToScorecard({ innings: [{}, known2] }, ['A', 'B'], { ...ball, batter: 'Third' }).innings[1];
  expect(next.batting.map((b) => [b.name, b.runs])).toEqual([['New', 1], ['Other', 0], ['Third', 1]]);
  expect(next.bowling).toMatchObject([{ name: 'Fresh', runs: 2, overs: '0.2' }]);
  expect(next).toMatchObject({ batting_team: 'B', bowling_team: 'A', striker: 'Other', non_striker: 'Third' });
});
