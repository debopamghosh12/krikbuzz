// POST and GET /api/matches/:id/chat
import { Router } from 'express';
import { requireUser } from '../auth/middleware.js';
import { createModerator } from '../chat/moderate.js';
import { deleteOldMessages, getMessages, saveMessage } from '../db/chat.js';
import { findMatch } from '../db/store.js';
import { createRateLimit } from '../rate-limit.js';

const MAX_LENGTH = 300;
const MESSAGES_SHOWN = 50;

export function createChatRoutes({ pool, jwtSecret, hub, ai, ballFirst }) {
  const router = Router();
  const moderator = createModerator(ai);
  const rateLimit = createRateLimit({ max: 5, windowMs: 10_000 }); // per user

  router.get('/:id/chat', async (req, res) => {
    if (!(await findMatch(pool, req.params.id))) {
      return res.status(404).json({ error: 'Unknown match' });
    }
    res.json({ messages: await getMessages(pool, req.params.id, MESSAGES_SHOWN) });
  });

  router.post('/:id/chat', requireUser(pool, jwtSecret), async (req, res) => {
    const text = cleanText(req.body?.text);
    if (text === null) {
      return res.status(400).json({ error: `text must be 1 to ${MAX_LENGTH} characters` });
    }
    const matchId = req.params.id;
    if (!(await findMatch(pool, matchId))) return res.status(404).json({ error: 'Unknown match' });

    // Before moderation, so nobody can use up the AI quota.
    const retryAfter = rateLimit(req.user.id);
    if (retryAfter > 0) {
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ error: `You are sending too fast. Try again in ${retryAfter} s` });
    }
    if (!(await moderator.isAllowed(text))) {
      return res.status(422).json({ error: 'Message blocked. Please keep the chat friendly' });
    }

    await ballFirst(); // the AI may have answered just as a ball is due
    const message = await saveMessage(pool, { matchId, user: req.user, text });
    hub.broadcast(matchId, { type: 'chat', message });
    res.status(201).json({ message });
    // The sender does not have to wait for this. The next message tries again.
    deleteOldMessages(pool, matchId).catch((err) =>
      console.error('Could not delete old chat messages:', err.message));
  });

  return router;
}

// Returns the text to store, or null if it is not a valid message.
function cleanText(text) {
  if (typeof text !== 'string') return null;
  const clean = text
    .replace(/\p{Cc}+/gu, ' ') // control characters, such as line breaks
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '') // these can make other text run backwards
    .trim();
  const isVisible = /[\p{L}\p{N}\p{P}\p{S}]/u.test(clean);
  return isVisible && [...clean].length <= MAX_LENGTH ? clean : null;
}
