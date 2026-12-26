// GET /api/matches, /api/matches/:id, and its /balls, /commentary and /summaries, and POST /api/matches/:id/simulate
import { Router } from 'express';
import { requireAdmin, requireUser } from '../auth/middleware.js';
import { getLinesSince } from '../db/commentary.js';
import { findMatch, getBallsSince, listMatchIds } from '../db/store.js';
import { getSummaries } from '../db/summaries.js';
import { parseSince } from '../validate.js';

const MAX_EXTRA_BALLS = 6;

export function createMatchRoutes({ pool, jwtSecret, simulator, getDetail }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const ids = await listMatchIds(pool);
    const details = await Promise.all(ids.map(getDetail));
    res.json({ matches: details.map(({ detail }) => listItem(detail)) });
  });

  router.get('/:id', async (req, res) => {
    const found = await getDetail(req.params.id);
    if (!found) return res.status(404).json({ error: 'Unknown match' });
    res.json(found.detail);
  });

  router.get('/:id/balls', async (req, res) => {
    const since = await readSince(req, res);
    if (since !== null) res.json({ balls: await getBallsSince(pool, req.params.id, since) });
  });

  router.get('/:id/commentary', async (req, res) => {
    const since = await readSince(req, res);
    if (since !== null) res.json({ commentary: await getLinesSince(pool, req.params.id, since) });
  });

  router.get('/:id/summaries', async (req, res) => {
    if (!(await findMatch(pool, req.params.id))) {
      return res.status(404).json({ error: 'Unknown match' });
    }
    res.json({ summaries: await getSummaries(pool, req.params.id) });
  });

  // Returns null if it has already answered with an error.
  async function readSince(req, res) {
    const since = parseSince(req.query.since ?? '0');
    if (since === null) {
      res.status(400).json({ error: 'since must be an integer of 0 or more' });
      return null;
    }
    if (!(await findMatch(pool, req.params.id))) {
      res.status(404).json({ error: 'Unknown match' });
      return null;
    }
    return since;
  }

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

// SPEC B3.
function listItem({ id, status, teams, run_id, innings, batting_team, score, target, last_seq }) {
  return { id, status, teams, run_id, innings, batting_team, score, target, last_seq };
}
