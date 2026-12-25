// The scoring engine. Pure functions: the same input always gives the same
// output, and nothing outside the returned value changes.
import { checkDelivery, checkTeams } from './checks.js';
import { ballView, matchView } from './views.js';

const BALLS_PER_OVER = 6;
const BALLS_PER_INNINGS = 120;
export const WICKETS_PER_INNINGS = 10;

// teams: [{ name, players: [11 names in batting order] }, ...].
// The first team bats first, and players 1 and 2 of each team open.
export function createMatch(teams) {
  checkTeams(teams);
  const [first, second] = structuredClone(teams);
  return {
    teams: [first, second],
    innings: [newInnings(first, second)],
    target: null,
    result: null,
    last_ball: null, // the latest ball in the SPEC B2 shape
  };
}

// delivery: { bowler, batter_runs, extras: { wides, no_balls, byes, leg_byes },
//             wicket: null | { kind, player_out, fielder }, next_batter }
export function applyBall(state, delivery) {
  checkDelivery(state, delivery);

  const before = state.innings.at(-1);
  const innings = structuredClone(before); // only this copy is changed below

  addRuns(innings, delivery);
  if (delivery.wicket) addWicket(innings, delivery.wicket, delivery.bowler);

  const ended = isInningsOver(innings, state.target);
  if (delivery.wicket && !ended && !delivery.next_batter) {
    throw new Error('next_batter is required after a wicket');
  }

  const last_ball = ballView(state.innings.length, before, innings, delivery);

  if (ended) {
    Object.assign(innings, { striker: null, non_striker: null, bowler: null });
  } else {
    moveBatters(innings, delivery);
  }
  if (isOverComplete(innings, delivery)) innings.deliveries_this_over = 0;

  const next = { ...state, last_ball, innings: [...state.innings.slice(0, -1), innings] };
  if (!ended) return next;

  if (state.innings.length === 1) {
    const [first, second] = state.teams;
    next.innings.push(newInnings(second, first));
    next.target = innings.runs + 1;
  } else {
    next.result = decideResult(next.innings);
  }
  return next;
}

// Replays every delivery from zero. Returns the SPEC B4 fields the engine knows.
export function buildScorecard(deliveries, teams) {
  return matchView(replay(deliveries, teams));
}

// The state after every delivery has been applied, starting from zero.
export function replay(deliveries, teams) {
  return deliveries.reduce(applyBall, createMatch(teams));
}

function newInnings(battingTeam, bowlingTeam) {
  const [striker, nonStriker] = battingTeam.players;
  return {
    batting_team: battingTeam.name,
    bowling_team: bowlingTeam.name,
    runs: 0,
    wickets: 0,
    legal_balls: 0,
    deliveries_this_over: 0,
    extras: { wides: 0, no_balls: 0, byes: 0, leg_byes: 0 },
    batting: [newBatter(striker), newBatter(nonStriker)],
    bowling: [],
    fall_of_wickets: [],
    striker,
    non_striker: nonStriker,
    bowler: null, // between overs, whoever bowled the last one
  };
}

function newBatter(name) {
  return { name, runs: 0, balls: 0, fours: 0, sixes: 0, dismissal: null };
}

function addRuns(innings, { bowler: bowlerName, batter_runs, extras }) {
  const { wides, no_balls, byes, leg_byes } = extras;
  const isLegal = wides === 0 && no_balls === 0;

  innings.runs += batter_runs + wides + no_balls + byes + leg_byes;
  for (const type of Object.keys(innings.extras)) innings.extras[type] += extras[type];
  innings.deliveries_this_over += 1;
  if (isLegal) innings.legal_balls += 1;

  const batter = innings.batting.find((b) => b.name === innings.striker);
  batter.runs += batter_runs;
  if (wides === 0) batter.balls += 1; // a no-ball is faced, a wide is not
  if (batter_runs === 4) batter.fours += 1;
  if (batter_runs === 6) batter.sixes += 1;

  let bowler = innings.bowling.find((b) => b.name === bowlerName);
  if (!bowler) {
    bowler = { name: bowlerName, legal_balls: 0, runs: 0, wickets: 0 };
    innings.bowling.push(bowler);
  }
  bowler.runs += batter_runs + wides + no_balls; // byes and leg-byes are not theirs
  if (isLegal) bowler.legal_balls += 1;
  innings.bowler = bowlerName;
}

function addWicket(innings, wicket, bowlerName) {
  innings.wickets += 1;
  if (wicket.kind !== 'run_out') {
    innings.bowling.find((b) => b.name === bowlerName).wickets += 1;
  }
  innings.batting.find((b) => b.name === wicket.player_out).dismissal = {
    ...wicket,
    bowler: bowlerName,
  };
  innings.fall_of_wickets.push({
    wicket: innings.wickets,
    runs: innings.runs,
    legal_balls: innings.legal_balls,
    player: wicket.player_out,
  });
}

// The order matters (SPEC B5): completed runs, then the new batter, then the
// change of ends when the over is complete.
function moveBatters(innings, delivery) {
  if (runsCompleted(delivery) % 2 === 1) swapEnds(innings);

  if (delivery.wicket) {
    const end = innings.striker === delivery.wicket.player_out ? 'striker' : 'non_striker';
    innings[end] = delivery.next_batter;
    innings.batting.push(newBatter(delivery.next_batter));
  }

  if (isOverComplete(innings, delivery)) swapEnds(innings);
}

function swapEnds(innings) {
  [innings.striker, innings.non_striker] = [innings.non_striker, innings.striker];
}

// The one-run penalty for a wide or no-ball is not run by the batters.
function runsCompleted({ batter_runs, extras }) {
  const ranOnWide = extras.wides > 0 ? extras.wides - 1 : 0;
  return batter_runs + ranOnWide + extras.byes + extras.leg_byes;
}

function isOverComplete(innings, { extras }) {
  const isLegal = extras.wides === 0 && extras.no_balls === 0;
  return isLegal && innings.legal_balls % BALLS_PER_OVER === 0;
}

function isInningsOver(innings, target) {
  return (
    innings.wickets === WICKETS_PER_INNINGS ||
    innings.legal_balls === BALLS_PER_INNINGS ||
    (target !== null && innings.runs >= target)
  );
}

function decideResult([first, second]) {
  if (first.runs === second.runs) return { winner: null, text: 'Match tied' };
  if (first.runs > second.runs) {
    return win(first.batting_team, first.runs - second.runs, 'run');
  }
  return win(second.batting_team, WICKETS_PER_INNINGS - second.wickets, 'wicket');
}

function win(winner, margin, unit) {
  return { winner, text: `${winner} won by ${margin} ${unit}${margin === 1 ? '' : 's'}` };
}
