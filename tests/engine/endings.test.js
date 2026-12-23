import { describe, expect, it } from 'vitest';
import { matchView } from '../../server/engine/views.js';
import { bowl, bowlOutStriker, dots, newMatch } from '../helpers/cricket.js';

const OPEN_ENDS = { striker: null, non_striker: null, bowler: null };

// Innings 1: Comets score `runs` off the first ball, then block out 20 overs.
const afterFirstInnings = (runs) => bowl(newMatch(), { batter_runs: runs }, ...dots(119));

function bowlOutTeam(state) {
  for (let i = 0; i < 10; i += 1) state = bowlOutStriker(state);
  return state;
}

describe('end of innings 1', () => {
  it('20 overs: the second innings starts at once, with a target', () => {
    const view = matchView(afterFirstInnings(4));
    expect(view).toMatchObject({
      innings: 2, over: 1, batting_team: 'Mumbai Mariners', target: 5, result: null,
      score: { runs: 0, wickets: 0, overs: '0.0', run_rate: 0 },
    });
    expect(view.scorecard.innings[0]).toMatchObject({ runs: 4, overs: '20.0', ...OPEN_ENDS });
    expect(view.scorecard.innings[1]).toMatchObject({ striker: 'G. Iyer', non_striker: 'R. Roy' });
  });

  it('there is no target before that', () => {
    expect(matchView(bowl(newMatch(), ...dots(119))).target).toBeNull();
  });

  it('a wide after 119 legal balls does not end it', () => {
    const state = bowl(newMatch(), ...dots(119), { extras: { wides: 1 } });
    expect(matchView(state)).toMatchObject({ innings: 1, over: 20, score: { overs: '19.5' } });
  });

  it('all out in the middle of an over', () => {
    const state = bowlOutTeam(newMatch());
    const first = matchView(state).scorecard.innings[0];
    expect(first).toMatchObject({ runs: 0, wickets: 10, overs: '1.4', ...OPEN_ENDS });
    expect(first.batting).toHaveLength(11);
    // C2 came in on the last ball of over 1, so the change of ends kept C2 off
    // strike and K. Menon was out next.
    expect(first.batting.filter((b) => !b.out).map((b) => b.name)).toEqual(['C2']);
    expect(matchView(state)).toMatchObject({ innings: 2, target: 1 });
  });

  it('rejects another ball from the old bowling team', () => {
    expect(() => bowl(afterFirstInnings(4), { bowler: 'S. Pillai' })).toThrow('Innings 1 has ended');
  });
});

describe('end of the match', () => {
  it('target passed on a wide', () => {
    const state = bowl(afterFirstInnings(4), { batter_runs: 4 }, { extras: { wides: 1 } });
    expect(matchView(state)).toMatchObject({
      innings: 2, over: 1, target: 5,
      score: { runs: 5, wickets: 0, overs: '0.1', run_rate: 30 },
      result: { winner: 'Mumbai Mariners', text: 'Mumbai Mariners won by 10 wickets' },
    });
  });

  it('level scores do not end the chase', () => {
    expect(bowl(afterFirstInnings(4), { batter_runs: 4 }).result).toBeNull();
  });

  it('all out in the middle of an over', () => {
    const state = bowlOutTeam(afterFirstInnings(4));
    expect(matchView(state)).toMatchObject({
      over: 2,
      score: { wickets: 10, overs: '1.4' },
      result: { winner: 'Kolkata Comets', text: 'Kolkata Comets won by 4 runs' },
    });
  });

  it('20 overs completed without reaching the target', () => {
    const state = bowl(afterFirstInnings(4), { batter_runs: 3 }, ...dots(119));
    expect(matchView(state)).toMatchObject({
      over: 20,
      score: { runs: 3, overs: '20.0' },
      result: { winner: 'Kolkata Comets', text: 'Kolkata Comets won by 1 run' },
    });
  });

  it('a tie after 20 overs', () => {
    const state = bowl(afterFirstInnings(4), { batter_runs: 4 }, ...dots(119));
    expect(state.result).toEqual({ winner: null, text: 'Match tied' });
  });

  it('a tie when the last wicket falls with the scores level', () => {
    const state = bowlOutTeam(bowl(afterFirstInnings(4), { batter_runs: 4 }));
    expect(state.result).toEqual({ winner: null, text: 'Match tied' });
  });

  it('a wicket on the winning ball needs no next batter', () => {
    const state = bowl(afterFirstInnings(0), {
      batter_runs: 1, wicket: { kind: 'run_out', player_out: 'G. Iyer', fielder: 'V. Rao' },
    });
    expect(state.result.text).toBe('Mumbai Mariners won by 9 wickets');
  });

  it('rejects a ball after the match has ended', () => {
    const state = bowl(afterFirstInnings(0), { batter_runs: 1 });
    expect(() => bowl(state, {})).toThrow('The match has ended');
  });
});
