// Which AI lines may be shown. Facts and verdicts are written by hand.
import { describe, expect, it } from 'vitest';
import { isLineValid } from '../../server/commentary/check.js';
import { factsOf, templateLine } from '../../server/commentary/facts.js';
import { SCRIPT_SEEDS, nextDelivery } from '../../server/simulator/script.js';
import { applyBall, createMatch } from '../../server/engine/match.js';
import { COMETS, MARINERS } from '../helpers/cricket.js';

const PLAYERS = [...COMETS.players, ...MARINERS.players];
const facts = (rest) => ({
  over: 14, bowler: 'S. Pillai', batter: 'K. Menon', runs: 0, batter_runs: 0, extras: {}, wicket: null,
  score: '97/3', overs: '13.2', ...rest,
});
const DOT = facts();
const ONE = facts({ runs: 1, batter_runs: 1 });
const FOUR = facts({ runs: 4, batter_runs: 4 });
const SIX = facts({ runs: 6, batter_runs: 6 });
const WIDE = facts({ runs: 1, extras: { wides: 1 } });
const NO_BALL_FOUR = facts({ runs: 5, batter_runs: 4, extras: { no_balls: 1 } });
const LEG_BYE = facts({ runs: 1, extras: { leg_byes: 1 } });
const CAUGHT = facts({ wicket: { kind: 'caught', player_out: 'K. Menon', fielder: 'R. Roy' } });
const BOWLED = facts({ wicket: { kind: 'bowled', player_out: 'K. Menon', fielder: null } });
const RUN_OUT = facts({
  runs: 1, batter_runs: 1, wicket: { kind: 'run_out', player_out: 'I. Khan', fielder: 'G. Iyer' },
});

it.each([
  ['dot', DOT, 'Pillai keeps Menon quiet, no run.'],
  ['dot', DOT, 'S. Pillai to K. Menon: a tidy dot ball in over 14.'],
  ['one', ONE, "Menon picks up a single off Pillai's bowling, 97/3."],
  ['four', FOUR, 'Menon finds the boundary, and Pillai can only watch!'],
  ['four', FOUR, 'FOUR! Menon punishes Pillai, 97 for 3 after 13.2 overs.'],
  ['four', FOUR, 'Menon takes ninety-seven for three with a superb four.'],
  ['six', SIX, 'Menon launches Pillai for a huge six!'],
  ['six', SIX, 'Menon goes big against Pillai, that is the maximum!'],
  ['wide', WIDE, 'Pillai strays and gives away a wide.'],
  ['no-ball', NO_BALL_FOUR, 'Pillai oversteps for a no-ball and Menon hits it for four!'],
  ['leg bye', LEG_BYE, 'Menon scampers through for 1 leg bye off Pillai.'],
  ['caught', CAUGHT, 'Menon is caught by Roy, and Pillai has his man!'],
  ['bowled', BOWLED, 'Pillai strikes, Menon is bowled!'],
  ['bowled', BOWLED, 'Pillai strikes, Menon is bowled, 97 for 3!'],
  ['run out', RUN_OUT, 'Menon gets 1 run but Khan is run out by Iyer!'],
])('accepts a true line: %s', (_name, ball, line) => {
  expect(isLineValid(line, ball, PLAYERS)).toBe(true);
});

describe('rejects', () => {
  it.each([
    ['a number that is not there', FOUR, 'Menon hits a four and moves to 58 off Pillai.'],
    ['a number in words', FOUR, 'Menon hits four, his fifty is up against Pillai!'],
    ['a wrong score', FOUR, 'Menon hits four off Pillai, 98/3.'],
    ['a wrong over', DOT, 'Pillai gives no run to Menon in over 15.'],
    ['the over number as runs', facts({ over: 4 }), 'Menon takes 4 off Pillai.'],
    ['the wickets as runs', facts({ score: '97/4' }), 'Menon takes four off Pillai.'],
    ['a milestone', FOUR, 'Menon hits a four to reach a century off Pillai.'],
    ['four on a dot ball', DOT, 'Menon crashes Pillai for four!'],
    ['a boundary on a single', ONE, 'Menon takes 1 and it nearly was a boundary off Pillai.'],
    ['six on a four', FOUR, 'Menon sends Pillai for six!'],
    ['a dot ball on a four', FOUR, 'Pillai beats Menon, no run, not four.'],
    ['a four without saying so', FOUR, 'Menon leans on it, and Pillai is unlucky.'],
    ['runs on a dot ball', DOT, 'Menon scampers for a run off Pillai.'],
    ['a wide that was none', DOT, 'Pillai bowls a wide to Menon.'],
    ['a wide that is not named', WIDE, 'Menon takes 1 off Pillai.'],
    ['byes for leg byes', LEG_BYE, 'Menon and Pillai see 1 bye.'],
    ['a wicket that was none', DOT, 'Pillai has Menon caught!'],
    ['a wicket that is not named', BOWLED, 'Pillai is too good for Menon, no run.'],
    ['the wrong kind of wicket', CAUGHT, 'Pillai has Menon lbw!'],
    ['the wrong fielder', CAUGHT, 'Menon is caught by Pillai!'],
    ['the wrong player out', RUN_OUT, 'Menon gets 1 but is run out by Iyer, Khan watches.'],
    ['the bowler out', BOWLED, 'Pillai is bowled, Menon wins it.'],
    ['a batter\'s total we do not know', BOWLED, 'Pillai strikes, Menon is bowled for 0!'],
    ['the same in words', CAUGHT, 'Menon is caught by Roy without scoring!'],
    ['roles swapped', ONE, 'Menon to Pillai, 1 run.'],
    ['a player of the match who was not there', FOUR, 'Rao hits Pillai for four!'],
    ['a real player', FOUR, 'Kohli hits Pillai for four!'],
    ['a wrong initial', FOUR, 'R. Menon hits Pillai for four!'],
    ['a team name', FOUR, 'Menon hits four for Kolkata off Pillai!'],
    ['141 characters', FOUR, `Menon hits Pillai for four${'!'.repeat(115)}`],
    ['nothing', FOUR, '  '],
    ['other scripts and digits', FOUR, 'Menon hits Pillai for four, ९७/३'],
    ['HTML', FOUR, '<b>Kohli</b> hits four'],
  ])('%s', (_name, ball, line) => {
    expect(isLineValid(line, ball, PLAYERS)).toBe(false);
  });
});

it('every template line of a whole match passes the same check', () => {
  let state = createMatch([COMETS, MARINERS]);
  for (let i = 0; !state.result; i += 1) {
    state = applyBall(state, nextDelivery(state, SCRIPT_SEEDS[0], i));
    const ball = factsOf(state.last_ball);
    expect([templateLine(ball), isLineValid(templateLine(ball), ball, PLAYERS)]).toEqual([templateLine(ball), true]);
  }
});
