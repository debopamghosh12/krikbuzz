// Turns engine state into the JSON shapes in SPEC.md B2 to B4.

// SPEC B2, without the fields that come from storage (seq, run_id and so on).
export function ballView(inningsNumber, before, after, delivery) {
  const { bowler, batter_runs, wicket } = delivery;
  const { wides, no_balls, byes, leg_byes } = delivery.extras;
  return {
    innings: inningsNumber,
    over: Math.floor(before.legal_balls / 6) + 1,
    delivery: before.deliveries_this_over + 1,
    is_legal: wides === 0 && no_balls === 0,
    batter: before.striker,
    non_striker: before.non_striker,
    bowler,
    runs: after.runs - before.runs,
    batter_runs,
    extras: { wides, no_balls, byes, leg_byes },
    wicket: wicket
      ? { kind: wicket.kind, player_out: wicket.player_out, fielder: wicket.fielder }
      : null,
    score: scoreView(after),
  };
}

// The over in progress. Between overs, the one about to start.
export function currentOver(state) {
  // Once the match is over there is no next over, so stay on the last one.
  if (state.result) return { innings: state.innings.length, over: state.last_ball.over };
  return {
    innings: state.innings.length,
    over: Math.floor(state.innings.at(-1).legal_balls / 6) + 1,
  };
}

// SPEC B3 and B4, again without the fields that come from storage.
export function matchView(state) {
  const current = state.innings.at(-1);
  return {
    teams: state.teams.map((team) => team.name),
    ...currentOver(state),
    batting_team: current.batting_team,
    score: scoreView(current),
    target: state.target,
    result: state.result,
    scorecard: { innings: state.innings.map(inningsView) },
  };
}

function scoreView({ runs, wickets, legal_balls }) {
  return {
    runs,
    wickets,
    overs: oversText(legal_balls),
    run_rate: ratio(runs * 6, legal_balls),
  };
}

function inningsView(innings, index) {
  const { wides, no_balls, byes, leg_byes } = innings.extras;
  return {
    innings: index + 1,
    batting_team: innings.batting_team,
    bowling_team: innings.bowling_team,
    runs: innings.runs,
    wickets: innings.wickets,
    legal_balls: innings.legal_balls,
    overs: oversText(innings.legal_balls),
    run_rate: ratio(innings.runs * 6, innings.legal_balls),
    extras: { wides, no_balls, byes, leg_byes, total: wides + no_balls + byes + leg_byes },
    batting: innings.batting.map(({ name, runs, balls, fours, sixes, dismissal }) => ({
      name,
      runs,
      balls,
      fours,
      sixes,
      strike_rate: ratio(runs * 100, balls),
      out: dismissal !== null,
      dismissal: dismissal && dismissalText(dismissal),
    })),
    bowling: innings.bowling.map(({ name, legal_balls, runs, wickets }) => ({
      name,
      legal_balls,
      overs: oversText(legal_balls),
      runs,
      wickets,
      economy: ratio(runs * 6, legal_balls),
    })),
    fall_of_wickets: innings.fall_of_wickets.map(({ wicket, runs, legal_balls, player }) => ({
      wicket,
      runs,
      overs: oversText(legal_balls),
      player,
    })),
    striker: innings.striker,
    non_striker: innings.non_striker,
    bowler: innings.bowler,
  };
}

// 87 legal balls is 14 overs and 3 balls: "14.3".
function oversText(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

// a / b rounded to 2 decimals, and 0 when there is nothing to divide by.
function ratio(a, b) {
  return b === 0 ? 0 : Math.round((a * 100) / b) / 100;
}

function dismissalText({ kind, bowler, fielder }) {
  switch (kind) {
    case 'bowled':
      return `b ${bowler}`;
    case 'lbw':
      return `lbw b ${bowler}`;
    case 'caught':
      return fielder === bowler ? `c & b ${bowler}` : `c ${fielder} b ${bowler}`;
    case 'stumped':
      return `st ${fielder} b ${bowler}`;
    case 'run_out':
      return `run out (${fielder})`;
  }
}
