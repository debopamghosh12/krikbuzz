// What a match report may say, taken from the scorecard and the balls of a
// finished match. Pure functions.

const WICKETS = 10;
const BALLS = 120;

// balls: in the SPEC B2 shape. match: { teams: two names, result, scorecard }.
export function reportFacts({ teams, result, scorecard }, balls) {
  const [first, second] = scorecard.innings;
  const winner = result.winner;
  return {
    teams,
    winner,
    loser: winner && teams.find((team) => team !== winner),
    first,
    second,
    hasChased: winner === teams[1],
    runsShort: first.runs - second.runs,
    wicketsLeft: WICKETS - second.wickets,
    ballsLeft: BALLS - second.legal_balls,
    topScorers: best(scorecard.innings.flatMap((innings) => innings.batting), (a, b) =>
      b.runs - a.runs || a.balls - b.balls),
    bestBowlers: best(scorecard.innings.flatMap((innings) => innings.bowling), (a, b) =>
      b.wickets - a.wickets || a.runs - b.runs),
    biggestOvers: best(oversOf(balls, teams), (a, b) => b.runs - a.runs),
  };
}

// All that share the first place.
function best(list, compare) {
  const sorted = [...list].sort(compare);
  return sorted.filter((item) => compare(item, sorted[0]) === 0);
}

function oversOf(balls, teams) {
  const overs = new Map();
  for (const { innings, over, runs, bowler } of balls) {
    const key = `${innings}-${over}`;
    if (!overs.has(key)) overs.set(key, { team: teams[innings - 1], over, bowler, runs: 0 });
    overs.get(key).runs += runs;
  }
  return [...overs.values()];
}
