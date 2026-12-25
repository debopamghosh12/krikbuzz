// GET /api/matches, /api/matches/:id and /api/matches/:id/balls,
// and POST /api/matches/:id/simulate
import { Router } from 'express';
import { requireAdmin, requireUser } from '../auth/middleware.js';
import { findMatch, getBallsSince, listMatchIds, loadMatch } from '../db/store.js';
import { matchView } from '../engine/views.js';
import { parseSince } from '../validate.js';

const MAX_EXTRA_BALLS = 6;

export function createMatchRoutes({ pool, jwtSecret, simulator }) {
  const router = Router();
  const cache = new Map(); // match id -> { last_seq, detail: a promise }

  // Replaying a run costs CPU, so do it once per new ball however many people
  // ask. Caching the promise lets requests that arrive together share the work.
  async function getDetail(matchId) {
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
  }

  router.get('/', async (req, res) => {
    const ids = await listMatchIds(pool);
    const details = await Promise.all(ids.map(getDetail));
    res.json({ matches: details.map(listItem) });
  });

  router.get('/:id', async (req, res) => {
    const detail = await getDetail(req.params.id);
    if (!detail) return res.status(404).json({ error: 'Unknown match' });
    res.json(detail);
  });

  router.get('/:id/balls', async (req, res) => {
    const since = parseSince(req.query.since ?? '0');
    if (since === null) {
      return res.status(400).json({ error: 'since must be an integer of 0 or more' });
    }
    if (!(await findMatch(pool, req.params.id))) {
      return res.status(404).json({ error: 'Unknown match' });
    }
    res.json({ balls: await getBallsSince(pool, req.params.id, since) });
  });

  // Bowls extra balls now. The simulator's own loop does it, so they can never
  // collide with the regular ball.
  router.post('/:id/simulate', requireUser(pool, jwtSecret), requireAdmin, async (req, res) => {
    const { balls: count = 1 } = req.body ?? {};
    if (!Number.isInteger(count) || count < 1 || count > MAX_EXTRA_BALLS) {
      return res.status(400).json({ error: `balls must be an integer from 1 to ${MAX_EXTRA_BALLS}` });
    }
    if (!(await findMatch(pool, req.params.id))) {
      return res.status(404).json({ error: 'Unknown match' });
    }
    const balls = simulator?.matchId === req.params.id ? await simulator.bowlNow(count) : null;
    if (!balls) {
      return res.status(503).json({ error: 'This server is not bowling right now. Try again' });
    }
    res.json({ balls });
  });

  return router;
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

// SPEC B3.
function listItem({ id, status, teams, run_id, innings, batting_team, score, target, last_seq }) {
  return { id, status, teams, run_id, innings, batting_team, score, target, last_seq };
}
