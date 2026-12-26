// Moves the scorecard along with every ball, so the batters and the bowler on
// the scoreboard are never behind the score. Pure functions.
//
// This is only a bridge to the next GET /api/matches/:id, which the page makes
// after each over and wicket. It leaves out what only the server knows: the
// next batter, and the wording of a dismissal. Tested against the real engine.

export function addToScorecard(scorecard, teams, ball) {
  const innings = [...scorecard.innings];
  const index = ball.innings - 1;
  innings[index] = addToInnings(innings[index] ?? newInnings(teams, ball), ball);
  return { innings };
}

function newInnings(teams, ball) {
  const index = ball.innings - 1; // the first team always bats first
  return {
    innings: ball.innings,
    batting_team: teams[index],
    bowling_team: teams[1 - index],
    legal_balls: 0,
    extras: { wides: 0, no_balls: 0, byes: 0, leg_byes: 0, total: 0 },
    batting: [newBatter(ball.batter), newBatter(ball.non_striker)],
    bowling: [],
    fall_of_wickets: [],
  };
}

const newBatter = (name) => ({
  name, runs: 0, balls: 0, fours: 0, sixes: 0, strike_rate: 0, out: false, dismissal: null,
});
const newBowler = (name) => ({ name, legal_balls: 0, overs: '0.0', runs: 0, wickets: 0, economy: 0 });

function addToInnings(innings, ball) {
  const { batter, non_striker, bowler, batter_runs, extras, wicket, is_legal, score } = ball;
  const legal = is_legal ? 1 : 0;

  let batting = change(innings.batting, batter, newBatter, (b) => {
    const runs = b.runs + batter_runs;
    const balls = b.balls + (extras.wides ? 0 : 1); // a wide is not faced
    return {
      ...b,
      runs,
      balls,
      fours: b.fours + (batter_runs === 4 ? 1 : 0),
      sixes: b.sixes + (batter_runs === 6 ? 1 : 0),
      strike_rate: ratio(runs * 100, balls),
    };
  });
  if (wicket) batting = change(batting, wicket.player_out, newBatter, (b) => ({ ...b, out: true }));

  const bowling = change(innings.bowling, bowler, newBowler, (b) => {
    const runs = b.runs + batter_runs + extras.wides + extras.no_balls;
    const legalBalls = b.legal_balls + legal;
    return {
      ...b,
      runs,
      legal_balls: legalBalls,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      wickets: b.wickets + (wicket && wicket.kind !== 'run_out' ? 1 : 0),
      economy: ratio(runs * 6, legalBalls),
    };
  });

  const total = { ...innings.extras };
  for (const [type, runs] of Object.entries(extras)) {
    total[type] += runs;
    total.total += runs;
  }
  return {
    ...innings,
    ...score, // runs, wickets, overs and run_rate
    legal_balls: innings.legal_balls + legal,
    extras: total,
    batting,
    bowling,
    bowler,
    ...ends(batter, non_striker, ball),
  };
}

// Who is at which end after the ball. A batter who is out leaves an empty end.
function ends(batter, nonStriker, { batter_runs, extras, wicket, is_legal, score }) {
  const run = batter_runs + extras.byes + extras.leg_byes + Math.max(0, extras.wides - 1);
  const overEnded = is_legal && score.overs.endsWith('.0');
  const [striker, other] = (run % 2 === 1) !== overEnded ? [nonStriker, batter] : [batter, nonStriker];
  const stillIn = (name) => (name === wicket?.player_out ? null : name);
  return { striker: stillIn(striker), non_striker: stillIn(other) };
}

// Changes one player's row, adding it first if this is their first ball.
function change(rows, name, create, update) {
  const known = rows.some((row) => row.name === name) ? rows : [...rows, create(name)];
  return known.map((row) => (row.name === name ? update(row) : row));
}

const ratio = (a, b) => (b === 0 ? 0 : Math.round((a * 100) / b) / 100);
