// Scores predictions when an over ends, and tells everyone watching.
//
// The simulator emits 'over_end' only on the server that holds its lock, so one
// server does the scoring. It runs after the ball is stored, on the connection
// pool, and the simulator does not wait for it: scoring can never delay a ball.
//
// Each pass scores every unscored prediction whose over is finished, not only
// the last over. So whatever a crash or a database error left behind is picked
// up by the next pass, and repeating a pass changes nothing.
import {
  findUnscoredOvers, getLastFinishedOver, getLeaderboard, scoreOver,
} from '../db/predictions.js';
import { bucketOf } from './rules.js';

const BROADCAST_ROWS = 10;

export function createScorer(pool, events, hub) {
  let work = Promise.resolve();

  // position: where the match is now, from positionOf in simulator/play.js.
  function onOverEnd(position) {
    work = work // one pass at a time
      .then(() => scoreAndAnnounce(position))
      .catch((err) => console.error('Could not score predictions, the next over will retry:', err.message));
  }

  async function scoreAndAnnounce(position) {
    const { match_id, run_id } = position;
    for (const over of await findUnscoredOvers(pool, position)) {
      await scoreOver(pool, match_id, over);
    }

    const last = await getLastFinishedOver(pool, position);
    if (!last) return; // the first over of the match is still being bowled
    hub.broadcast(match_id, {
      type: 'over_result',
      run_id,
      innings: last.innings,
      over: last.over,
      runs: last.runs,
      bucket: bucketOf(last.runs),
      leaderboard: await getLeaderboard(pool, match_id, { runId: run_id, limit: BROADCAST_ROWS }),
    });
  }

  return {
    start() {
      events.on('over_end', onOverEnd);
    },
    // Resolves once the pass in progress has finished.
    async stop() {
      events.off('over_end', onOverEnd);
      await work;
    },
  };
}
