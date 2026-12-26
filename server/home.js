// Puts together what the home page shows (SPEC B20). Everything is kept in
// memory: the live match until the next ball, the rest until a new run starts.
// Keeping the promise lets requests that arrive together share the work.
import { getBallsSince, getCurrentRun } from './db/store.js';
import { upcomingMatches } from './simulator/upcoming.js';

const LIVE_BALLS = 6;

// getDetail: see match-detail.js. history: see match-history.js.
export function createHomeReader({ pool, events, getDetail, history, tickMs, teamVariety, matchId = 'demo' }) {
  let live = null; // a promise
  let rest = null; // a promise of { recent, upcoming, reports }
  let currentRun = null; // run id of the newest ball

  events.on('ball', (ball) => {
    if (ball.match_id !== matchId) return;
    live = null;
    if (ball.run_id !== currentRun) rest = null;
    currentRun = ball.run_id;
  });

  async function readLive() {
    const { detail } = await getDetail(matchId);
    const balls = await getBallsSince(pool, matchId, Math.max(0, detail.last_seq - LIVE_BALLS), LIVE_BALLS);
    // A ball stored between the two reads comes over the WebSocket instead.
    return { ...detail, balls: balls.filter((ball) => ball.seq <= detail.last_seq) };
  }

  async function readRest() {
    const recent = await history.getHistory(matchId);
    const reports = await history.getReports(matchId);
    const run = await getCurrentRun(pool, matchId);
    const upcoming = upcomingMatches({
      scriptId: run.script_id,
      ballsBowled: run.balls_bowled,
      defaultTeams: run.default_teams,
      teamVariety,
      tickMs,
      now: Date.now(),
    });
    return { recent, upcoming, reports };
  }

  return async function getHome() {
    if (!live) {
      const loading = readLive();
      live = loading;
      loading.catch(() => { if (live === loading) live = null; }); // so the next request tries again
    }
    if (!rest) {
      const loading = readRest();
      rest = loading;
      loading.catch(() => { if (rest === loading) rest = null; });
    }
    const [liveNow, others] = await Promise.all([live, rest]);
    return { live: liveNow, ...others };
  };
}
