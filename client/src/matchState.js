// What the page knows: { match, balls }. Pure functions, no React or network.
// match is GET /api/matches/:id. match.last_seq says how recent its score is.
// balls are the newest ones, oldest first.

export const BALLS_KEPT = 60;

export function addBall({ match, balls }, ball) {
  return {
    balls: [...balls, ball].slice(-BALLS_KEPT),
    // A detail we fetched may already be ahead of this ball. Never go back.
    match: ball.seq > match.last_seq ? withBall(match, ball) : match,
  };
}

function withBall(match, ball) {
  const next = {
    ...match,
    last_seq: ball.seq,
    run_id: ball.run_id,
    innings: ball.innings,
    batting_team: match.teams[ball.innings - 1], // the first team always bats first
    score: ball.score,
  };
  // A new match has started, so the old result must not stay beside its score.
  return ball.run_id === match.run_id ? next : { ...next, target: null, result: null };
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

// [{ key, innings, over, balls }], newest over first, newest ball first.
export function groupByOver(balls) {
  const overs = [];
  for (const ball of balls) {
    const key = `${ball.run_id}-${ball.innings}-${ball.over}`;
    if (overs[0]?.key !== key) {
      overs.unshift({ key, innings: ball.innings, over: ball.over, balls: [] });
    }
    overs[0].balls.unshift(ball);
  }
  return overs;
}
