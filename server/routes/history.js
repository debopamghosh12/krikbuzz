// GET /api/matches/:id/history and /api/matches/:id/history/:runId
import { Router } from 'express';
import { parseRunId } from '../validate.js';

// history: see match-history.js.
export function createHistoryRoutes({ getHistory, getScorecard }) {
  const router = Router();

  router.get('/:id/history', async (req, res) => {
    const history = await getHistory(req.params.id);
    if (!history) return res.status(404).json({ error: 'Unknown match' });
    res.json({ history });
  });

  router.get('/:id/history/:runId', async (req, res) => {
    const runId = parseRunId(req.params.runId);
    if (runId === null) {
      return res.status(400).json({ error: 'runId must be an integer of 1 or more' });
    }
    const scorecard = await getScorecard(req.params.id, runId);
    if (!scorecard) return res.status(404).json({ error: 'This match is not kept' });
    res.json({ scorecard });
  });

  return router;
}
