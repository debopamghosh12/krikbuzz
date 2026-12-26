// POST /api/matches/:id/ask
import { isDeepStrictEqual } from 'node:util';
import { Router } from 'express';
import { answerQuestion } from '../ask/answer.js';
import { BALL_QUERIES } from '../ask/queries.js';
import { createUnderstanding } from '../ask/understand.js';
import { optionalUser } from '../auth/middleware.js';
import { findMatch, getBallsSince } from '../db/store.js';
import { createRateLimit } from '../rate-limit.js';

const MAX_LENGTH = 300;

export function createAskRoutes({ pool, jwtSecret, ai, getDetail, ballFirst }) {
  const router = Router();
  const understand = createUnderstanding(ai);
  const rateLimit = createRateLimit({ max: 20, windowMs: 60_000 });

  router.post('/:id/ask', optionalUser(pool, jwtSecret), async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question === '' || [...question].length > MAX_LENGTH) {
      return res.status(400).json({ error: `question must be 1 to ${MAX_LENGTH} characters` });
    }
    const match = await findMatch(pool, req.params.id);
    if (!match) return res.status(404).json({ error: 'Unknown match' });

    const retryAfter = rateLimit(req.user ? `user ${req.user.id}` : `ip ${req.ip}`);
    if (retryAfter > 0) {
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ error: `Too many questions. Try again in ${retryAfter} s` });
    }

    let queries = await understand(question, match.teams);
    await ballFirst(); // the AI may have answered just as a ball is due
    // Read the match after the AI has answered, so the numbers are fresh.
    let { detail, teams } = await getDetail(match.id);
    if (!isDeepStrictEqual(teams, match.teams)) {
      // Another match started meanwhile. "Innings 1" may now be another team's.
      queries = await understand(question, teams);
      ({ detail, teams } = await getDetail(match.id));
    }
    const balls = queries?.some((query) => BALL_QUERIES.includes(query.name))
      ? await getBallsSince(pool, match.id, detail.run_start_seq - 1) : [];
    res.json(answerQuestion(queries, {
      detail,
      balls: balls.filter((ball) => ball.seq <= detail.last_seq), // the same moment as detail
      teams,
      question,
    }));
  });

  return router;
}
