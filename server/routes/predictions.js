// POST /api/matches/:id/predictions, GET /api/matches/:id/predictions/me
// and GET /api/matches/:id/leaderboard
import { Router } from 'express';
import { requireUser } from '../auth/middleware.js';
import {
  createPrediction, getCurrentRunId, getLeaderboard, getUserPredictions,
} from '../db/predictions.js';
import { checkPrediction } from '../predictions/rules.js';

const LEADERBOARD_ROWS = 50;

const PROBLEMS = {
  unknown_match: [404, 'Unknown match'],
  locked: [409, 'This over is locked. Predict an over that has not started'],
  duplicate: [409, 'You have already predicted this over'],
};

export function createPredictionRoutes(pool, jwtSecret) {
  const router = Router();
  const loggedIn = requireUser(pool, jwtSecret);

  router.post('/:id/predictions', loggedIn, async (req, res) => {
    const { value, error } = checkPrediction(req.body);
    if (error) return res.status(400).json({ error });
    const { prediction, problem } = await createPrediction(pool, {
      matchId: req.params.id, userId: req.user.id, ...value,
    });
    if (problem) return refuse(res, problem);
    res.status(201).json({ prediction });
  });

  router.get('/:id/predictions/me', loggedIn, async (req, res) => {
    const run_id = await getCurrentRunId(pool, req.params.id);
    if (run_id === null) return refuse(res, 'unknown_match');
    const predictions = await getUserPredictions(pool, req.params.id, run_id, req.user.id);
    res.json({ run_id, predictions });
  });

  router.get('/:id/leaderboard', async (req, res) => {
    const { run } = req.query;
    if (run !== undefined && run !== 'current') {
      return res.status(400).json({ error: 'run must be "current", or left out for all runs' });
    }
    const currentRunId = await getCurrentRunId(pool, req.params.id);
    if (currentRunId === null) return refuse(res, 'unknown_match');
    const runId = run === 'current' ? currentRunId : null;
    res.json({
      leaderboard: await getLeaderboard(pool, req.params.id, { runId, limit: LEADERBOARD_ROWS }),
    });
  });

  return router;
}

function refuse(res, problem) {
  const [status, error] = PROBLEMS[problem];
  res.status(status).json({ error });
}
