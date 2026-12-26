// What the page knows: { match, balls }. Pure functions, no React or network.
// match is GET /api/matches/:id. match.last_seq says how recent its score is.
// balls are the newest ones, oldest first.
import { addToScorecard } from './scorecardState.js';

export const BALLS_KEPT = 60;

export function addBall({ match, balls }, ball) {
  return {
    balls: [...balls, ball].slice(-BALLS_KEPT),
    // A detail we fetched may already be ahead of this ball. Never go back.
    match: ball.seq > match.last_seq ? withBall(match, ball) : match,
  };
}

function withBall(match, ball) {
  const isNewRun = ball.run_id !== match.run_id;
  const scorecard = isNewRun ? { innings: [] } : match.scorecard;
  const next = {
    ...match,
    last_seq: ball.seq,
    run_id: ball.run_id,
    innings: ball.innings,
    batting_team: match.teams[ball.innings - 1], // the first team always bats first
    score: ball.score,
    scorecard: addToScorecard(scorecard, match.teams, ball),
  };
  // A new match has started, so the old result must not stay beside its score.
  return isNewRun ? { ...next, target: null, result: null } : next;
}

// Takes in a freshly fetched match detail, unless balls have overtaken it.
export function updateDetail(state, detail) {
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
