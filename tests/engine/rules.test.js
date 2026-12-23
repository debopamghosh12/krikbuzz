import { describe, expect, it } from 'vitest';
import { applyBall, createMatch } from '../../server/engine/match.js';
import { matchView } from '../../server/engine/views.js';
import {
  COMETS, MARINERS, bowl, bowlOutStriker, bowlerFor, current, delivery, dots, newMatch,
} from '../helpers/cricket.js';

// At the start V. Rao is on strike, K. Menon is the non-striker, S. Pillai bowls.
const ends = (state) => [current(state).striker, current(state).non_striker];
const card = (state) => matchView(state).scorecard.innings.at(-1);
const batter = (state, name) => card(state).batting.find((b) => b.name === name);
const bowler = (state, name = 'S. Pillai') => card(state).bowling.find((b) => b.name === name);
const runOut = (player_out) => ({ kind: 'run_out', player_out, fielder: 'G. Iyer' });
const wicketOf = (kind, fielder = null) => ({ kind, player_out: 'V. Rao', fielder });

describe('score and run rate', () => {
  it('a new match starts at 0/0 with a run rate of 0', () => {
    expect(matchView(newMatch()).score).toEqual({ runs: 0, wickets: 0, overs: '0.0', run_rate: 0 });
  });

  it('shows overs as completed overs and balls', () => {
    expect(card(bowl(newMatch(), ...dots(5))).overs).toBe('0.5');
    expect(card(bowl(newMatch(), ...dots(6))).overs).toBe('1.0');
    expect(card(bowl(newMatch(), ...dots(87))).overs).toBe('14.3');
  });

  it('run rate uses legal balls only: runs * 6 / legal balls', () => {
    const state = bowl(newMatch(), { batter_runs: 4 }, { extras: { wides: 1 } }, {}, {}, {});
    expect(card(state).run_rate).toBe(7.5); // 5 runs from 4 legal balls
  });

  it('run rate is 0 while no legal ball has been bowled', () => {
    expect(card(bowl(newMatch(), { extras: { wides: 1 } })).run_rate).toBe(0);
  });

  it('counts fours and sixes and works out the strike rate', () => {
    const state = bowl(newMatch(), { batter_runs: 4 }, { batter_runs: 6 }, {});
    expect(batter(state, 'V. Rao')).toEqual({
      name: 'V. Rao', runs: 10, balls: 3, fours: 1, sixes: 1,
      strike_rate: 333.33, out: false, dismissal: null,
    });
  });
});

describe('extras', () => {
  it('a wide adds runs, is not legal, is not faced, and counts against the bowler', () => {
    const state = bowl(newMatch(), { extras: { wides: 1 } });
    expect(card(state)).toMatchObject({ runs: 1, legal_balls: 0, extras: { wides: 1, total: 1 } });
    expect(batter(state, 'V. Rao')).toMatchObject({ runs: 0, balls: 0 });
    expect(bowler(state)).toMatchObject({ runs: 1, legal_balls: 0 });
  });

  it('a no-ball adds runs, is not legal, is faced, and counts against the bowler', () => {
    const state = bowl(newMatch(), { batter_runs: 4, extras: { no_balls: 1 } });
    expect(card(state)).toMatchObject({ runs: 5, legal_balls: 0, extras: { no_balls: 1, total: 1 } });
    expect(batter(state, 'V. Rao')).toMatchObject({ runs: 4, balls: 1, fours: 1 });
    expect(bowler(state)).toMatchObject({ runs: 5, legal_balls: 0 });
  });

  it.each(['byes', 'leg_byes'])('%s count to the team, not the batter or bowler', (type) => {
    const state = bowl(newMatch(), { extras: { [type]: 2 } });
    expect(card(state)).toMatchObject({ runs: 2, legal_balls: 1, extras: { [type]: 2, total: 2 } });
    expect(batter(state, 'V. Rao')).toMatchObject({ runs: 0, balls: 1 });
    expect(bowler(state)).toMatchObject({ runs: 0, legal_balls: 1 });
  });

  it('byes off a no-ball are byes, and only the penalty counts against the bowler', () => {
    const state = bowl(newMatch(), { extras: { no_balls: 1, byes: 2 } });
    expect(card(state)).toMatchObject({ runs: 3, extras: { no_balls: 1, byes: 2, total: 3 } });
    expect(bowler(state).runs).toBe(1);
  });
});

describe('strike', () => {
  it.each([
    ['1 run', { batter_runs: 1 }, true],
    ['2 runs', { batter_runs: 2 }, false],
    ['3 runs', { batter_runs: 3 }, true],
    ['a four', { batter_runs: 4 }, false],
    ['1 bye', { extras: { byes: 1 } }, true],
    ['1 leg-bye', { extras: { leg_byes: 1 } }, true],
    ['a plain wide', { extras: { wides: 1 } }, false],
    ['a wide and 1 run', { extras: { wides: 2 } }, true],
    ['a plain no-ball', { extras: { no_balls: 1 } }, false],
    ['a no-ball and 1 run', { batter_runs: 1, extras: { no_balls: 1 } }, true],
  ])('after %s', (_name, ball, swapped) => {
    const expected = swapped ? ['K. Menon', 'V. Rao'] : ['V. Rao', 'K. Menon'];
    expect(ends(bowl(newMatch(), ball))).toEqual(expected);
  });

  it('changes at the end of an over', () => {
    expect(ends(bowl(newMatch(), ...dots(6)))).toEqual(['K. Menon', 'V. Rao']);
  });

  it('a single off the last ball keeps the batter on strike', () => {
    expect(ends(bowl(newMatch(), ...dots(5), { batter_runs: 1 }))).toEqual(['V. Rao', 'K. Menon']);
  });

  it('the over does not end on a wide after 5 legal balls', () => {
    const state = bowl(newMatch(), ...dots(5), { extras: { wides: 1 } });
    expect(ends(state)).toEqual(['V. Rao', 'K. Menon']);
    expect(matchView(state).over).toBe(1);
  });
});

describe('wickets', () => {
  it.each([
    ['bowled', null, 'b S. Pillai'],
    ['lbw', null, 'lbw b S. Pillai'],
    ['caught', 'R. Roy', 'c R. Roy b S. Pillai'],
    ['caught', 'S. Pillai', 'c & b S. Pillai'],
    ['stumped', 'G. Iyer', 'st G. Iyer b S. Pillai'],
  ])('%s (fielder %s) is credited to the bowler', (kind, fielder, text) => {
    const state = bowl(newMatch(), { wicket: wicketOf(kind, fielder), next_batter: 'S. Nair' });
    expect(card(state).wickets).toBe(1);
    expect(bowler(state).wickets).toBe(1);
    expect(batter(state, 'V. Rao')).toMatchObject({ out: true, balls: 1, dismissal: text });
  });

  it('a run-out is not credited to the bowler', () => {
    const state = bowl(newMatch(), { wicket: runOut('V. Rao'), next_batter: 'S. Nair' });
    expect(card(state).wickets).toBe(1);
    expect(bowler(state).wickets).toBe(0);
    expect(batter(state, 'V. Rao').dismissal).toBe('run out (G. Iyer)');
  });

  it('a run-out can happen on a no-ball', () => {
    const state = bowl(newMatch(), {
      extras: { no_balls: 1 }, wicket: runOut('K. Menon'), next_batter: 'S. Nair',
    });
    expect(card(state)).toMatchObject({ runs: 1, wickets: 1, legal_balls: 0 });
  });

  it('a stumping can happen on a wide and is credited to the bowler', () => {
    const state = bowl(newMatch(), {
      extras: { wides: 1 }, wicket: wicketOf('stumped', 'G. Iyer'), next_batter: 'S. Nair',
    });
    expect(card(state)).toMatchObject({ runs: 1, wickets: 1, legal_balls: 0 });
    expect(bowler(state)).toMatchObject({ runs: 1, wickets: 1 });
    expect(batter(state, 'V. Rao')).toMatchObject({ out: true, balls: 0 });
  });

  it('records the fall of wickets', () => {
    const state = bowl(newMatch(), { batter_runs: 4 }, {
      wicket: wicketOf('bowled'), next_batter: 'S. Nair',
    });
    expect(card(state).fall_of_wickets).toEqual([
      { wicket: 1, runs: 4, overs: '0.2', player: 'V. Rao' },
    ]);
  });
});

describe('the new batter (SPEC B5)', () => {
  it('takes the end of the player who was out', () => {
    const state = bowl(newMatch(), { wicket: wicketOf('bowled'), next_batter: 'S. Nair' });
    expect(ends(state)).toEqual(['S. Nair', 'K. Menon']);
  });

  it.each([
    [0, 'V. Rao', ['S. Nair', 'K. Menon']],
    [0, 'K. Menon', ['V. Rao', 'S. Nair']],
    [1, 'V. Rao', ['K. Menon', 'S. Nair']],
    [1, 'K. Menon', ['S. Nair', 'V. Rao']],
  ])('run-out after %i completed runs, %s out', (batter_runs, out, expected) => {
    const state = bowl(newMatch(), { batter_runs, wicket: runOut(out), next_batter: 'S. Nair' });
    expect(ends(state)).toEqual(expected);
  });

  it('comes in before the ends swap on the last ball of an over', () => {
    const state = bowl(newMatch(), ...dots(5), {
      wicket: wicketOf('bowled'), next_batter: 'S. Nair',
    });
    expect(ends(state)).toEqual(['K. Menon', 'S. Nair']);
  });
});

describe('ball and match output', () => {
  it('last_ball has the SPEC B2 fields, with names from before the ball', () => {
    const state = bowl(newMatch(), { extras: { wides: 1 } }, { batter_runs: 1 });
    expect(state.last_ball).toEqual({
      innings: 1, over: 1, delivery: 2, is_legal: true,
      batter: 'V. Rao', non_striker: 'K. Menon', bowler: 'S. Pillai',
      runs: 1, batter_runs: 1,
      extras: { wides: 0, no_balls: 0, byes: 0, leg_byes: 0 },
      wicket: null,
      score: { runs: 2, wickets: 0, overs: '0.1', run_rate: 12 },
    });
  });

  it('over is 1-based, and between overs it is the one about to start', () => {
    expect(matchView(newMatch()).over).toBe(1);
    const state = bowl(newMatch(), ...dots(6));
    expect(state.last_ball).toMatchObject({ over: 1, delivery: 6 });
    expect(matchView(state).over).toBe(2);
    expect(bowl(state, {}).last_ball).toMatchObject({ over: 2, delivery: 1 });
  });
});

describe('impossible input', () => {
  const start = newMatch();
  const play = (ball, state = start) => () => bowl(state, ball);
  const next_batter = 'S. Nair';

  it.each([
    ['bowled', null], ['lbw', null], ['caught', 'R. Roy'], ['stumped', 'G. Iyer'],
  ])('%s on a no-ball', (kind, fielder) => {
    expect(play({ extras: { no_balls: 1 }, wicket: wicketOf(kind, fielder), next_batter }))
      .toThrow(`cannot be out ${kind} on a no-ball`);
  });

  it.each([['bowled', null], ['lbw', null], ['caught', 'R. Roy']])('%s on a wide', (kind, fielder) => {
    expect(play({ extras: { wides: 1 }, wicket: wicketOf(kind, fielder), next_batter }))
      .toThrow(`cannot be out ${kind} on a wide`);
  });

  it('the same bowler in consecutive overs', () => {
    expect(play({ bowler: 'S. Pillai' }, bowl(start, ...dots(6)))).toThrow('consecutive overs');
  });

  it('a fifth over for one bowler', () => {
    // Pillai bowls overs 1, 6, 11 and 16, so over 18 would be a fifth that is
    // not also a consecutive one.
    expect(play({ bowler: 'S. Pillai' }, bowl(start, ...dots(17 * 6))))
      .toThrow('S. Pillai has already bowled 4 overs');
  });

  it('a change of bowler during an over', () => {
    expect(play({ bowler: 'A. Das' }, bowl(start, {}))).toThrow('S. Pillai must finish the over');
  });

  it('a bowler from the batting team', () => {
    expect(play({ bowler: 'V. Rao' })).toThrow('not in the bowling team');
  });

  it('a dismissed batter returning', () => {
    const state = bowlOutStriker(start); // V. Rao out, S. Nair in
    const wicket = { kind: 'bowled', player_out: 'S. Nair', fielder: null };
    expect(play({ wicket, next_batter: 'V. Rao' }, state)).toThrow('V. Rao is already out');
  });

  it('a next batter who is already batting, unknown, missing or not needed', () => {
    const wicket = wicketOf('bowled');
    expect(play({ wicket, next_batter: 'K. Menon' })).toThrow('already batting');
    expect(play({ wicket, next_batter: 'Nobody' })).toThrow('not in Kolkata Comets');
    expect(play({ wicket })).toThrow('next_batter is required');
    expect(play({ next_batter })).toThrow('only allowed with a wicket');
  });

  it('a wicket that names the wrong player, kind or fielder', () => {
    const out = (wicket) => play({ wicket, next_batter });
    expect(out({ ...wicketOf('bowled'), player_out: 'K. Menon' })).toThrow('Only the striker');
    expect(out(runOut('S. Nair'))).toThrow('S. Nair is not batting');
    expect(out(wicketOf('vanished'))).toThrow('Unknown wicket kind');
    expect(out(wicketOf('caught', null))).toThrow('needs a fielder');
    expect(out(wicketOf('bowled', 'R. Roy'))).toThrow('fielder must be null');
  });

  it('runs that cannot be scored that way', () => {
    expect(play({ batter_runs: -1 })).toThrow('batter_runs must be');
    expect(play({ extras: { byes: 1.5 } })).toThrow('extras.byes must be');
    expect(play({ extras: { no_balls: 2 } })).toThrow('1-run penalty');
    expect(play({ batter_runs: 1, extras: { wides: 1 } })).toThrow('All runs from a wide');
    expect(play({ batter_runs: 1, extras: { byes: 1 } })).toThrow('not a mix');
    expect(play({ batter_runs: 1, wicket: wicketOf('bowled'), next_batter })).toThrow('No runs');
  });

  it('teams that are not valid', () => {
    expect(() => createMatch([COMETS])).toThrow('exactly 2 teams');
    expect(() => createMatch([COMETS, { ...MARINERS, name: COMETS.name }])).toThrow('different');
    expect(() => createMatch([COMETS, { ...MARINERS, players: ['A'] }])).toThrow('11 players');
    expect(() => createMatch([COMETS, { ...COMETS, name: 'Copy' }])).toThrow('unique');
  });

  it('a rejected ball leaves the state unchanged', () => {
    const before = structuredClone(start);
    expect(play({ wicket: wicketOf('bowled') })).toThrow();
    expect(start).toEqual(before);
  });
});

it('applyBall never changes its input', () => {
  const state = bowl(newMatch(), {});
  const ball = delivery({
    bowler: bowlerFor(state), wicket: wicketOf('bowled'), next_batter: 'S. Nair',
  });
  const copies = structuredClone({ state, ball });
  applyBall(state, ball);
  expect({ state, ball }).toEqual(copies);
});
