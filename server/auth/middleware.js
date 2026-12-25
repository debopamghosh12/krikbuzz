// Express middleware for routes that need a login.
import { findUserById } from '../db/users.js';
import { readToken } from './tokens.js';

// Sets req.user, or answers 401. The user is loaded each time, so a changed
// role or a deleted account counts at once, whatever an old token was made for.
export function requireUser(pool, jwtSecret) {
  return async (req, res, next) => {
    const [, token] = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '') ?? [];
    const userId = token ? readToken(token, jwtSecret) : null;
    const user = userId === null ? null : await findUserById(pool, userId);
    if (!user) return res.status(401).json({ error: 'Please log in' });
    req.user = user;
    next();
  };
}

// Use it after requireUser.
export function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  next();
}
