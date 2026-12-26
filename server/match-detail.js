// Reads the match detail (SPEC B4) for the match and ask routes.
import { findMatch, loadMatch } from './db/store.js';
import { matchView } from './engine/views.js';

// Returns getDetail(matchId), which resolves with null for an unknown match.
export function createDetailReader(pool) {
  const cache = new Map(); // match id -> { last_seq, detail: a promise }

  // Replaying a run costs CPU, so do it once per new ball however many people
  // ask. Caching the promise lets requests that arrive together share the work.
  return async function getDetail(matchId) {
    const match = await findMatch(pool, matchId);
    if (!match) return null;

    let cached = cache.get(matchId);
    if (cached?.last_seq !== match.last_seq) {
      cached = { last_seq: match.last_seq, detail: loadMatch(pool, match).then(detailView) };
      cache.set(matchId, cached);
      const entry = cached;
      entry.detail.catch(() => {
        if (cache.get(matchId) === entry) cache.delete(matchId); // so the next request retries
      });
    }
    // Old balls are deleted between balls too, so oldest_seq is never cached.
    return { ...(await cached.detail), oldest_seq: match.oldest_seq };
  };
}

// SPEC B4, apart from oldest_seq.
function detailView({ id, last_seq, run, state }) {
  return {
    id,
    status: 'live',
    // Before the very first ball, describe the run that is about to start.
    run_id: run ? run.run_id : 1,
    last_seq,
    run_start_seq: run ? run.start_seq : 1,
    ...matchView(state),
  };
}
