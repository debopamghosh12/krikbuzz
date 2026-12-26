// The Express app: the JSON API plus the built React client.
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createClientFiles } from './client-files.js';
import { createHomeReader } from './home.js';
import { createDetailReader } from './match-detail.js';
import { createHistoryReader } from './match-history.js';
import { TRUSTED_PROXIES } from './proxies.js';
import { TooBusyError } from './queue.js';
import { createAskRoutes } from './routes/ask.js';
import { createAuthRoutes } from './routes/auth.js';
import { createChatRoutes } from './routes/chat.js';
import { createHistoryRoutes } from './routes/history.js';
import { createHomeRoutes } from './routes/home.js';
import { createMatchRoutes } from './routes/matches.js';
import { createPredictionRoutes } from './routes/predictions.js';

const CLIENT_DIR = fileURLToPath(new URL('../client/dist', import.meta.url));

// ballFirst: see ball-first.js. tickMs and teamVariety: see simulator.js.
export function createApp({ pool, jwtSecret, simulator, events, hub, ai, ballFirst, tickMs, teamVariety }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', TRUSTED_PROXIES); // makes req.ip the visitor's address
  const getDetail = createDetailReader(pool);
  const history = createHistoryReader({ pool, events, ballFirst });
  const getHome = createHomeReader({ pool, events, getDetail, history, tickMs, teamVariety });

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api', (req, res, next) => ballFirst().then(next));
  app.use('/api', express.json({ limit: '10kb' }));
  app.use('/api/auth', createAuthRoutes(pool, jwtSecret));
  app.use('/api/home', createHomeRoutes(getHome));
  app.use('/api/matches', createMatchRoutes({ pool, jwtSecret, simulator, getDetail }));
  app.use('/api/matches', createHistoryRoutes(history));
  app.use('/api/matches', createPredictionRoutes(pool, jwtSecret));
  app.use('/api/matches', createChatRoutes({ pool, jwtSecret, hub, ai, ballFirst }));
  app.use('/api/matches', createAskRoutes({ pool, jwtSecret, ai, getDetail, ballFirst }));

  // An unknown /api route must be a JSON 404, so it never reaches the client files.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use(createClientFiles(CLIENT_DIR));

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Express recognises an error handler by its four arguments.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: 'Invalid request' });
    }
    if (err instanceof TooBusyError) {
      return res.status(503).json({ error: 'The server is busy. Try again in a minute' });
    }
    console.error('Unexpected error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
