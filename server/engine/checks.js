// Rejects input that cannot happen in a match, with a message saying why.

const PLAYERS_PER_TEAM = 11;
const BALLS_PER_BOWLER = 24; // 4 overs
const EXTRA_TYPES = ['wides', 'no_balls', 'byes', 'leg_byes'];
const NEEDS_FIELDER = { bowled: false, lbw: false, caught: true, stumped: true, run_out: true };

function check(condition, message) {
  if (!condition) throw new Error(message);
}

export function checkTeams(teams) {
  check(teams?.length === 2, 'A match needs exactly 2 teams');
  check(teams[0].name !== teams[1].name, 'Team names must be different');
  for (const team of teams) {
    check(team.players?.length === PLAYERS_PER_TEAM, `${team.name} must have 11 players`);
  }
  const names = teams.flatMap((team) => team.players);
  check(new Set(names).size === names.length, 'Player names must be unique within a match');
}

export function checkDelivery(state, delivery) {
  check(state.result === null, 'The match has ended');
  const innings = state.innings.at(-1);
  const battingPlayers = playersOf(state, innings.batting_team);
  const bowlingPlayers = playersOf(state, innings.bowling_team);

  checkBowler(state, innings, bowlingPlayers, delivery.bowler);
  checkRuns(delivery);
  if (delivery.wicket) checkWicket(innings, bowlingPlayers, delivery);
  if (delivery.next_batter) checkNextBatter(innings, battingPlayers, delivery);
}

function playersOf(state, teamName) {
  return state.teams.find((team) => team.name === teamName).players;
}

function checkBowler(state, innings, bowlingPlayers, bowler) {
  if (!bowlingPlayers.includes(bowler)) {
    // The usual cause is a ball meant for the innings that has just finished.
    const justStarted = state.innings.length === 2 && innings.bowling.length === 0;
    const reason = justStarted ? 'Innings 1 has ended: ' : '';
    throw new Error(`${reason}${bowler} is not in the bowling team, ${innings.bowling_team}`);
  }
  if (innings.deliveries_this_over > 0) {
    check(bowler === innings.bowler, `${innings.bowler} must finish the over, not ${bowler}`);
    return;
  }
  check(bowler !== innings.bowler, `${bowler} cannot bowl consecutive overs`);
  const figures = innings.bowling.find((b) => b.name === bowler);
  check(!figures || figures.legal_balls < BALLS_PER_BOWLER, `${bowler} has already bowled 4 overs`);
}

function checkRuns({ batter_runs, extras }) {
  const isCount = (n) => Number.isInteger(n) && n >= 0;
  check(isCount(batter_runs), 'batter_runs must be an integer of 0 or more');
  for (const type of EXTRA_TYPES) {
    check(isCount(extras?.[type]), `extras.${type} must be an integer of 0 or more`);
  }

  const { wides, no_balls, byes, leg_byes } = extras;
  check(no_balls <= 1, 'no_balls is the 1-run penalty only; other runs go to the batter or byes');
  check(
    wides === 0 || batter_runs + no_balls + byes + leg_byes === 0,
    'All runs from a wide are wides',
  );
  const sources = [batter_runs, byes, leg_byes].filter((runs) => runs > 0);
  check(sources.length <= 1, 'Runs must be off the bat, byes or leg-byes, not a mix');
}

function checkWicket(innings, bowlingPlayers, { batter_runs, extras, wicket }) {
  const { kind, player_out, fielder } = wicket;
  check(Object.hasOwn(NEEDS_FIELDER, kind), `Unknown wicket kind: ${kind}`);

  if (NEEDS_FIELDER[kind]) {
    check(bowlingPlayers.includes(fielder), `${kind} needs a fielder from the bowling team`);
  } else {
    check(fielder === null, `fielder must be null for ${kind}`);
  }

  if (kind === 'run_out') {
    const atCrease = [innings.striker, innings.non_striker];
    check(atCrease.includes(player_out), `${player_out} is not batting`);
    return;
  }

  check(extras.no_balls === 0, `A batter cannot be out ${kind} on a no-ball`);
  check(extras.wides === 0 || kind === 'stumped', `A batter cannot be out ${kind} on a wide`);
  check(player_out === innings.striker, `Only the striker can be out ${kind}`);
  const noRunsTaken = batter_runs + extras.byes + extras.leg_byes === 0 && extras.wides <= 1;
  check(noRunsTaken, `No runs can be completed when a batter is out ${kind}`);
}

// next_batter may be sent with a wicket that ends the innings; it is not used.
function checkNextBatter(innings, battingPlayers, { wicket, next_batter }) {
  check(wicket, 'next_batter is only allowed with a wicket');
  check(battingPlayers.includes(next_batter), `${next_batter} is not in ${innings.batting_team}`);
  const earlier = innings.batting.find((b) => b.name === next_batter);
  check(!earlier?.dismissal, `${next_batter} is already out and cannot bat again`);
  check(!earlier, `${next_batter} is already batting`);
}
