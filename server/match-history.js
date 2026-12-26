// Reads finished matches for the history routes, and remembers them. A finished
// match never changes, so the list is read once per run, and each scorecard is
// built once, however many people ask. Keeping the promise, and not its result,
// lets requests that arrive together share the work.
import { setImmediate as nextTurn } from 'node:timers/promises';
import { getFinishedRuns, getRunDeliveries } from './db/history.js';
import { applyBall, createMatch } from './engine/match.js';
import { matchView } from './engine/views.js';

const MATCHES_SHOWN = 5;
const BALLS_PER_STEP = 20;

// events: gets a 'ball' event for each stored ball. ballFirst: see ball-first.js.
export function createHistoryReader({ pool, events, ballFirst }) {
  const lists = new Map(); // match id -> a promise of its finished runs
  const scorecards = new Map(); // 'match id/run id' -> a promise
  const currentRuns = new Map(); // match id -> run id of its newest ball

  // The first ball of a run means that the one before it is finished.
  events.on('ball', ({ match_id: matchId, run_id: runId }) => {
    if (currentRuns.get(matchId) === runId) return;
    currentRuns.set(matchId, runId);
    lists.delete(matchId);
  });

  function getRuns(matchId) {
    if (!lists.has(matchId)) {
      const loading = getFinishedRuns(pool, matchId, MATCHES_SHOWN);
      lists.set(matchId, loading);
      loading.then((runs) => {
        if (!runs) forget(lists, matchId, loading); // no such match
        else forgetDeleted(matchId, runs);
      }, () => forget(lists, matchId, loading)); // so the next request tries again
    }
    return lists.get(matchId);
  }

  // Runs that are no longer in the list have lost their balls, or soon will.
  function forgetDeleted(matchId, runs) {
    const kept = new Set(runs.map((run) => `${matchId}/${run.run_id}`));
    for (const key of scorecards.keys()) {
      if (key.startsWith(`${matchId}/`) && !kept.has(key)) scorecards.delete(key);
    }
  }

  // SPEC B19. Returns null for an unknown match.
  async function getHistory(matchId) {
    const runs = await getRuns(matchId);
    return runs && runs.map(listItem);
  }

  // Returns null if there is no such finished match, or no longer.
  async function getScorecard(matchId, runId) {
    const list = getRuns(matchId);
    const run = (await list)?.find((r) => r.run_id === runId);
    if (!run) return null;
    const key = `${matchId}/${runId}`;
    if (!scorecards.has(key)) {
      const loading = buildScorecard(matchId, run);
      scorecards.set(key, loading);
      const failed = () => {
        forget(scorecards, key, loading);
        forget(lists, matchId, list); // its balls may be gone, so the list is old too
      };
      loading.then((scorecard) => scorecard ?? failed(), failed);
    }
    return scorecards.get(key);
  }

  // Replaying a whole match is a lot of work for a small CPU. So do it in small
  // steps, and stop for a ball that is due.
  async function buildScorecard(matchId, run) {
    const deliveries = await getRunDeliveries(pool, matchId, run);
    if (!deliveries) return null;
    let state = createMatch(run.teams);
    for (let i = 0; i < deliveries.length; i += BALLS_PER_STEP) {
      await nextTurn();
      await ballFirst();
      for (const delivery of deliveries.slice(i, i + BALLS_PER_STEP)) state = applyBall(state, delivery);
    }
    return matchView(state).scorecard;
  }

  return { getHistory, getScorecard };
}

// Only if it is still the same one: a newer one may have taken its place.
function forget(map, key, promise) {
  if (map.get(key) === promise) map.delete(key);
}

function listItem({ run_id, teams, first, second, result, finished_at }) {
  return {
    run_id,
    teams: teams.map((team) => team.name),
    innings: [first, second].map(({ runs, wickets, overs }) => ({ runs, wickets, overs })),
    result,
    finished_at,
  };
}
