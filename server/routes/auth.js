// POST /api/auth/signup, POST /api/auth/login and GET /api/auth/me
import { Router } from 'express';
import { checkLogin, checkSignup } from '../auth/input.js';
import { createLoginLimit } from '../auth/login-limit.js';
import { requireUser } from '../auth/middleware.js';
import { hashPassword, judgeLogin } from '../auth/passwords.js';
import { createToken } from '../auth/tokens.js';
import { createFan, emailExists, findLogin } from '../db/users.js';

const EMAIL_USED = { error: 'This email is already used' };

export function createAuthRoutes(pool, jwtSecret) {
  const router = Router();
  const loginLimit = createLoginLimit();

  router.post('/signup', async (req, res) => {
    const { value, error } = checkSignup(req.body);
    if (error) return res.status(400).json({ error });

    // Look first, because hashing is expensive. createFan has the final say.
    if (await emailExists(pool, value.email)) return res.status(409).json(EMAIL_USED);
    const passwordHash = await hashPassword(value.password);
    const user = await createFan(pool, { email: value.email, name: value.name, passwordHash });
    if (!user) return res.status(409).json(EMAIL_USED);
    res.status(201).json({ token: createToken(user, jwtSecret), user });
  });

  router.post('/login', async (req, res) => {
    const { value, error } = checkLogin(req.body);
    if (error) return res.status(400).json({ error });

    // An unknown email takes the same path as a wrong password, hash included,
    // so neither the answer nor its timing tells whether an account exists.
    const login = value.possible ? await findLogin(pool, value.email) : null;
    const verdict = await judgeLogin(
      loginLimit, value.email, value.password, login?.password_hash ?? null);
    if (verdict === 'blocked') {
      return res.status(429).json({ error: 'Too many failed logins. Try again in 15 minutes' });
    }
    if (verdict === 'wrong') return res.status(401).json({ error: 'Wrong email or password' });
    res.json({ token: createToken(login.user, jwtSecret), user: login.user });
  });

  router.get('/me', requireUser(pool, jwtSecret), (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
