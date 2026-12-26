// Express middleware for routes that need a login.
import { findUserById } from '../db/users.js';
import { readToken } from './tokens.js';

// Sets req.user, or answers 401. The user is loaded each time, so a changed
// role or a deleted account counts at once, whatever an old token was made for.
export function requireUser(pool, jwtSecret) {
  return async (req, res, next) => {
    req.user = await findUser(pool, jwtSecret, req);
    if (!req.user) return res.status(401).json({ error: 'Please log in' });
    next();
  };
}

// For routes that work with and without a login. req.user is null without one.
export function optionalUser(pool, jwtSecret) {
  return async (req, res, next) => {
    req.user = await findUser(pool, jwtSecret, req);
    next();
  };
}

async function findUser(pool, jwtSecret, req) {
  const [, token] = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '') ?? [];
  const userId = token ? readToken(token, jwtSecret) : null;
  return userId === null ? null : findUserById(pool, userId);
}

// Use it after requireUser.
export function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  next();
}
