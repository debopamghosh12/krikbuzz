import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from '../../server/server.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { JWT_SECRET, createApi } from '../helpers/http.js';
import { aiSettings } from '../helpers/fake-ai.js';

const PASSWORD = 'correct horse';
const UNAUTHORIZED = { status: 401, body: { error: 'Please log in' } };
let db;
let server;
let api;
const logged = [];

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error']) {
    vi.spyOn(console, method).mockImplementation((...args) => logged.push(args.map(String).join(' ')));
  }
  db = await createMigratedDatabase();
  server = createServer({ wsPingIntervalMs: 30_000, jwtSecret: JWT_SECRET, ai: aiSettings() }, db.pool);
  api = createApi(`http://localhost:${await server.listen(0)}`);
});
afterAll(async () => {
  vi.restoreAllMocks();
  await server?.close();
  await db?.drop();
});

const signUp = (fields) =>
  api('/api/auth/signup', { body: { email: 'x@example.com', password: PASSWORD, name: 'Asha', ...fields } });
const logIn = (email, password) => api('/api/auth/login', { body: { email, password } });
const me = (token) => api('/api/auth/me', { token });

describe('signup', () => {
  it('creates a fan and returns a token that works', async () => {
    const { status, body } = await signUp({ email: ' Asha@Example.com ', name: ' Asha ' });
    expect(status).toBe(201);
    expect(body).toEqual({
      token: expect.any(String),
      user: { id: expect.any(Number), email: 'asha@example.com', name: 'Asha', role: 'fan' },
    });
    expect(await me(body.token)).toEqual({ status: 200, body: { user: body.user } });

    const { rows } = await db.pool.query('SELECT * FROM users WHERE id = $1', [body.user.id]);
    expect(rows[0].password_hash).toMatch(/^\$2b\$10\$/);
  });

  it('ignores a role sent by the client', async () => {
    const { status, body } = await signUp({ email: 'sneaky@example.com', role: 'admin', id: 1 });
    expect(status).toBe(201);
    expect(body.user.role).toBe('fan');
  });

  it.each([
    ['no @', { email: 'nope' }, 'email'],
    ['no domain ending', { email: 'a@b' }, 'email'],
    ['a space in the email', { email: 'a b@c.de' }, 'email'],
    ['an email that is not text', { email: { a: 1 } }, 'email'],
    ['a zero byte in the email', { email: 'a\0@b.cd' }, 'email'],
    ['a very long email', { email: `${'a'.repeat(250)}@b.cd` }, 'email'],
    ['an empty name', { name: '   ' }, 'Name'],
    ['41 characters in the name', { name: 'n'.repeat(41) }, 'Name'],
    ['a zero byte in the name', { name: 'a\0b' }, 'Name'],
    ['7 characters in the password', { password: '1234567' }, 'at least 8'],
    ['73 bytes in the password', { password: 'p'.repeat(73) }, '72 bytes'],
    ['25 characters that are 75 bytes', { password: '€'.repeat(25) }, '72 bytes'],
    ['a password that is a number', { password: 12345678 }, 'at least 8'],
  ])('rejects %s', async (_name, fields, message) => {
    const { status, body } = await signUp(fields);
    expect(status).toBe(400);
    expect(body.error).toContain(message);
  });

  it('accepts the limits: 40 characters and 72 bytes', async () => {
    const fields = { email: 'limits@example.com', name: '🏏'.repeat(40), password: 'p'.repeat(72) };
    expect((await signUp(fields)).status).toBe(201);
    expect((await logIn(fields.email, fields.password)).status).toBe(200);
    // bcrypt would only compare the first 72 bytes
    expect((await logIn(fields.email, `${fields.password}extra`)).status).toBe(401);
  });

  it.each(['not json', '[]', '"text"', ''])('rejects the body %j', async (body) => {
    expect((await api('/api/auth/signup', { body })).status).toBe(400);
  });

  it('an email already used, in any case, is a 409', async () => {
    await signUp({ email: 'taken@example.com' });
    expect(await signUp({ email: 'TAKEN@example.com' })).toEqual({
      status: 409, body: { error: 'This email is already used' },
    });
  });

  it('two signups with one email at the same moment: exactly one succeeds', async () => {
    const both = await Promise.all([1, 2].map(() => signUp({ email: 'race@example.com' })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const { rowCount } = await db.pool.query("SELECT 1 FROM users WHERE email = 'race@example.com'");
    expect(rowCount).toBe(1);
  });
});

describe('login', () => {
  beforeAll(() => signUp({ email: 'login@example.com' }));

  it('works with the email in any case', async () => {
    const { status, body } = await logIn('LOGIN@example.com', PASSWORD);
    expect(status).toBe(200);
    expect(body.user).toMatchObject({ email: 'login@example.com', role: 'fan' });
    expect((await me(body.token)).status).toBe(200);
  });

  it('a wrong password and an unknown email look the same and take similar time', async () => {
    async function timed(email) {
      const start = performance.now();
      const answer = await logIn(email, 'wrong password');
      return { answer, ms: performance.now() - start };
    }
    const wrong = [];
    const unknown = [];
    for (let i = 0; i < 4; i += 1) {
      wrong.push(await timed('login@example.com'));
      unknown.push(await timed('unknown@example.com'));
    }
    expect(wrong[0].answer).toEqual({ status: 401, body: { error: 'Wrong email or password' } });
    expect(unknown[0].answer).toEqual(wrong[0].answer);
    const fastest = (list) => Math.min(...list.map((t) => t.ms));
    expect(fastest(unknown) / fastest(wrong)).toBeGreaterThan(0.6);
    expect(fastest(unknown) / fastest(wrong)).toBeLessThan(1.7);
  });

  it.each([[undefined, PASSWORD], ['a@b.cd', undefined], ['', ''], [['a@b.cd'], PASSWORD]])(
    'missing or wrong types (%j, %j) are a 400', async (email, password) => {
      expect((await logIn(email, password)).status).toBe(400);
    },
  );

  // Sends 50 logins at once. Returns how often each status came back, and how
  // many passwords were really compared.
  async function logIn50(email, password) {
    const compare = vi.spyOn(bcrypt, 'compare');
    const answers = await Promise.all(Array.from({ length: 50 }, () => logIn(email, password)));
    const compared = compare.mock.calls.length;
    compare.mockRestore();
    const count = (status) => answers.filter((a) => a.status === status).length;
    return { ok: count(200), wrong: count(401), blocked: count(429), compared };
  }

  it('50 correct logins at once all succeed', async () => {
    await signUp({ email: 'popular@example.com' });
    expect(await logIn50('popular@example.com', PASSWORD))
      .toEqual({ ok: 50, wrong: 0, blocked: 0, compared: 50 });
  });

  it('50 wrong logins at once: 10 are judged, the rest are a 429 without hashing', async () => {
    await signUp({ email: 'target@example.com' });
    expect(await logIn50('Target@example.com', 'wrong guess'))
      .toEqual({ ok: 0, wrong: 10, blocked: 40, compared: 10 });
    expect((await logIn('target@example.com', PASSWORD)).status).toBe(429);
    expect((await logIn('login@example.com', PASSWORD)).status).toBe(200); // others are fine
  });

  it('a successful login resets the count', async () => {
    await signUp({ email: 'clumsy@example.com' });
    for (let round = 0; round < 2; round += 1) {
      for (let i = 0; i < 9; i += 1) await logIn('clumsy@example.com', 'wrong guess');
      expect((await logIn('clumsy@example.com', PASSWORD)).status).toBe(200);
    }
  });
});

describe('tokens', () => {
  let user;
  beforeAll(async () => {
    user = (await signUp({ email: 'token@example.com' })).body.user;
  });
  const sign = (secret, options, payload = {}) =>
    jwt.sign(payload, secret, { subject: String(user.id), expiresIn: '7d', ...options });

  it('is HS256, lasts 7 days and holds no role or email', async () => {
    const { token } = (await logIn('token@example.com', PASSWORD)).body;
    const { header, payload } = jwt.decode(token, { complete: true });
    expect(header.alg).toBe('HS256');
    expect(payload.exp - payload.iat).toBe(7 * 24 * 60 * 60);
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'sub']);
  });

  it('a properly signed one is accepted, so the next tests fail for the right reason', async () => {
    expect((await me(sign(JWT_SECRET))).status).toBe(200);
  });

  it('rejects forged, expired, unsigned, other-algorithm and malformed tokens', async () => {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const none = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: String(user.id) })}.`;
    const [header, , signature] = sign(JWT_SECRET).split('.');
    const changed = `${header}.${encode({ sub: '1', exp: 9_999_999_999 })}.${signature}`;
    for (const token of [
      sign('another-secret-another-secret-another'), sign(JWT_SECRET, { expiresIn: -1 }),
      none, changed, sign(JWT_SECRET, { algorithm: 'HS512' }),
      sign(JWT_SECRET, { subject: 'abc' }), 'garbage', undefined,
    ]) {
      expect(await me(token)).toEqual(UNAUTHORIZED);
    }
  });

  it('the token of a deleted user stops working', async () => {
    const { body } = await signUp({ email: 'gone@example.com' });
    await db.pool.query("DELETE FROM users WHERE email = 'gone@example.com'");
    expect(await me(body.token)).toEqual(UNAUTHORIZED);
  });
});

it('passwords, hashes and tokens are never logged or returned', async () => {
  const { body } = await signUp({ email: 'quiet@example.com', password: 'very secret words' });
  await logIn('quiet@example.com', 'other secret words');
  await api('/api/auth/signup', { body: '{"password":"broken secret words"' });
  const { rows } = await db.pool.query('SELECT password_hash FROM users');
  const everything = logged.join('\n');
  for (const secret of ['secret words', PASSWORD, body.token, ...rows.map((r) => r.password_hash)]) {
    expect(everything).not.toContain(secret);
  }
  expect(JSON.stringify(body)).not.toContain('$2b$');
});
