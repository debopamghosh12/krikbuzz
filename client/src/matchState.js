// What the page knows: { match, balls, waiting }. Pure functions, no React or network.
// match is GET /api/matches/:id. match.last_seq says how recent its score is.
// balls are the newest ones, oldest first.
// waiting: balls of the next match, or left out if there are none. The next
// match has other teams, and a ball does not say which. So the finished match
// stays on the page until its successor's detail is here, and then the teams,
// players, score and balls all change together.
import { addToScorecard } from './scorecardState.js';

export const BALLS_KEPT = 60;

export function addBall(state, ball) {
  const { match, balls, waiting = [] } = state;
  if (ball.run_id > match.run_id) return { ...state, waiting: [...waiting, ball].slice(-BALLS_KEPT) };
  return {
    ...state,
    balls: [...balls, ball].slice(-BALLS_KEPT),
    // A detail we fetched may already be ahead of this ball. Never go back.
    match: ball.seq > match.last_seq ? withBall(match, ball) : match,
  };
}

function withBall(match, ball) {
  return {
    ...match,
    last_seq: ball.seq,
    innings: ball.innings,
    batting_team: match.teams[ball.innings - 1], // the first team always bats first
    score: ball.score,
    scorecard: addToScorecard(match.scorecard, match.teams, ball),
  };
}

// Takes in a freshly fetched match detail, unless balls have overtaken it.
export function updateDetail(state, detail) {
  if (detail.run_id > state.match.run_id) {
    // Its first ball is still on the way, and will make the page ask again.
    if (!state.waiting) return state;
    const { waiting, balls } = state;
    return waiting.reduce(addBall, { match: detail, balls });
  }
  return detail.last_seq >= state.match.last_seq ? { ...state, match: detail } : state;
}

// A ball carries the score, but not the target or the result.
export function needsDetail(match, ball) {
  const newInnings = ball.run_id !== match.run_id || ball.innings !== match.innings;
  const overEnded = ball.is_legal && ball.score.overs.endsWith('.0');
  const chaseWon = ball.innings === 2 && ball.score.runs >= match.target;
  return newInnings || overEnded || chaseWon || ball.wicket !== null;
}

// What the chasing team still needs, or null in innings 1.
export function chaseOf({ innings, target, score }) {
  if (innings !== 2 || target === null) return null;
  const [overs, balls] = score.overs.split('.').map(Number);
  return { runs: Math.max(0, target - score.runs), balls: 120 - overs * 6 - balls };
}

// The state of the match in a few words.
export function situation(match) {
  if (match.result) return match.result.text;
  const chase = chaseOf(match);
  if (!chase) return 'Batting first';
  if (chase.runs === 0) return 'Target reached';
  return `Need ${count(chase.runs, 'run')} from ${count(chase.balls, 'ball')}`;
}

// Whose colours the page wears: the team that is batting, and at the end the winner.
export const ownerOf = (match) => match?.result?.winner ?? match?.batting_team;

// Short scorecard text: "4", "W", "1wd", "5nb", "2lb".
export function ballLabel({ runs, extras, wicket }) {
  if (wicket) return runs > 0 ? `W+${runs}` : 'W';
  if (extras.wides) return `${runs}wd`;
  if (extras.no_balls) return `${runs}nb`;
  if (extras.byes) return `${runs}b`;
  if (extras.leg_byes) return `${runs}lb`;
  return String(runs);
}

// "1 run", "2 runs"
export const count = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;

// 'wicket', 'six', 'four', or null for an ordinary ball.
export function eventOf({ wicket, batter_runs }) {
  if (wicket) return 'wicket';
  return { 4: 'four', 6: 'six' }[batter_runs] ?? null;
}

// [{ key, inningsKey, innings, over, balls }], newest over first, newest ball first.
export function groupByOver(balls) {
  const overs = [];
  for (const ball of balls) {
    const key = `${ball.run_id}-${ball.innings}-${ball.over}`;
    if (overs[0]?.key !== key) {
      const inningsKey = `${ball.run_id}-${ball.innings}`;
      overs.unshift({ key, inningsKey, innings: ball.innings, over: ball.over, balls: [] });
    }
    overs[0].balls.unshift(ball);
  }
  return overs;
}

// Who made the big moment and their score: "D. Ghosh 29 (20)". The batter who
// is out, or who hit the four or six. match already includes the ball. What the
// page does not know is left out.
export function heroOf(match, ball) {
  const name = ball.wicket ? ball.wicket.player_out : ball.batter;
  const innings = match.run_id === ball.run_id ? match.scorecard.innings[ball.innings - 1] : undefined;
  const figures = innings?.batting.find((batter) => batter.name === name);
  return figures ? `${name} ${figures.runs} (${figures.balls})` : name;
}
