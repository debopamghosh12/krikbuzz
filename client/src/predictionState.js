// Works out which over can be predicted, from what the page knows. Pure
// functions. The server has the final say: it may refuse a late prediction.
import { count } from './matchState.js';

// Returns { finished, current, next }.
// current: { innings, over, ended }, the over of the newest ball, or null.
// next: { innings, over }, the only over the page offers, or null.
export function overStatus(match, lastBall) {
  if (match.result) return { finished: true, current: null, next: null };
  if (!lastBall) return { finished: false, current: null, next: { innings: 1, over: 1 } };

  const { innings, over, is_legal, score } = lastBall;
  const inningsEnded = score.wickets === 10 || score.overs === '20.0'
    || (innings === 2 && match.target !== null && score.runs >= match.target);
  if (innings === 2 && inningsEnded) return { finished: true, current: null, next: null };

  const ended = inningsEnded || (is_legal && score.overs.endsWith('.0'));
  let next = { innings, over: over + 1 };
  if (inningsEnded || over === 20) next = innings === 1 ? { innings: 2, over: 1 } : null;
  return { finished: false, current: { innings, over, ended }, next };
}

// Legal balls left before the next over starts and locks. 0: the next ball
// locks it. A wide or a no-ball gives everyone a little more time.
export function ballsBeforeLock({ current }, lastBall) {
  if (!current || current.ended) return 0;
  return 6 - Number(lastBall.score.overs.split('.')[1]);
}

// 'saved' until the over starts, 'locked' while it is bowled, then 'scored' or 'void'.
export function predictionStatus(prediction, { finished, current }) {
  if (prediction.status !== 'pending') return prediction.status;
  if (finished) return 'locked'; // the points are on their way
  const started = current && (prediction.innings < current.innings
    || (prediction.innings === current.innings && prediction.over <= current.over));
  return started ? 'locked' : 'saved';
}

// Joins the server's list with what we already had, because a prediction made
// while the list was on its way is not in it. Newest over first.
export function mergePredictions(known, fetched) {
  const byId = new Map([...known, ...fetched].map((p) => [p.id, p]));
  return [...byId.values()].sort((a, b) =>
    b.run_id - a.run_id || b.innings - a.innings || b.over - a.over);
}

// "Over 9 made 6 runs.", and which innings if it is not the one being played.
export function resultText({ innings, over, runs }, currentInnings) {
  const name = innings === currentInnings ? `Over ${over}` : `Innings ${innings}, over ${over}`;
  return `${name} made ${count(runs, 'run')}.`;
}
