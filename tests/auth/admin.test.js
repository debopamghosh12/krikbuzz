// The admin account, and the one thing only an admin can do.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setUpAdmin } from '../../server/auth/admin.js';
import { createServer } from '../../server/server.js';
import { createSimulator } from '../../server/simulator/simulator.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { JWT_SECRET, createApi } from '../helpers/http.js';
import { expectUnbrokenMatch, lastSeq, oneTo, waitForSeq } from '../helpers/simulators.js';
import { aiSettings } from '../helpers/fake-ai.js';

const ADMIN = { adminEmail: 'Boss@Example.com', adminPassword: 'first password' };
let db;
beforeEach(async () => {
  db = await createMigratedDatabase();
});
afterEach(() => db.drop());

describe('setUpAdmin', () => {
  const users = async () =>
    (await db.pool.query('SELECT email, role, password_hash FROM users ORDER BY id')).rows;

  it('creates the admin once, and hashes again only for a new password', async () => {
    await setUpAdmin(db.pool, ADMIN);
    const [created, ...others] = await users();
    expect(created).toMatchObject({ email: 'boss@example.com', role: 'admin' });
    expect(others).toEqual([]);

    await setUpAdmin(db.pool, ADMIN);
    expect(await users()).toEqual([created]);

    await setUpAdmin(db.pool, { ...ADMIN, adminPassword: 'second password' });
    const [updated] = await users();
    expect(updated.password_hash).not.toBe(created.password_hash);
  });

  it('gives an existing account the admin role, keeping its hash if the password is the same', async () => {
    await setUpAdmin(db.pool, ADMIN);
    const [before] = await users();
    await db.pool.query("UPDATE users SET role = 'fan'");
    await setUpAdmin(db.pool, ADMIN);
    expect(await users()).toEqual([before]);
  });

  it('without settings it creates nobody, and with unusable ones it says so', async () => {
    await setUpAdmin(db.pool, { adminEmail: null, adminPassword: null });
    await setUpAdmin(db.pool, { ...ADMIN, adminPassword: null });
    expect(await users()).toEqual([]);
    await expect(setUpAdmin(db.pool, { ...ADMIN, adminPassword: 'short' })).rejects.toThrow('at least 8');
  });
});

describe('POST /simulate', () => {
  let server;
  let simulator;
  let events;
  let api;
  let admin; // a token

  async function start(tickMs) {
    await setUpAdmin(db.pool, ADMIN);
    events = new EventEmitter();
    simulator = createSimulator({ databaseUrl: db.url, pool: db.pool, events, tickMs });
    server = createServer({ wsPingIntervalMs: 30_000, jwtSecret: JWT_SECRET, ai: aiSettings() }, db.pool, events, simulator);
    api = createApi(`http://localhost:${await server.listen(0)}`);
    const login = await api('/api/auth/login', {
      body: { email: ADMIN.adminEmail, password: ADMIN.adminPassword },
    });
    admin = login.body.token;
  }
  afterEach(async () => {
    await simulator.stop();
    await server.close();
  });
  const simulate = (token, body = {}, id = 'demo') => api(`/api/matches/${id}/simulate`, { token, body });

  it('bowls 1 to 6 extra balls at once, through the normal loop', async () => {
    await start(60_000); // so every ball after the first is an extra one
    simulator.start();
    await waitForSeq(db, 1);
    const one = await simulate(admin);
    expect(one.status).toBe(200);
    expect(one.body.balls.map((b) => b.seq)).toEqual([2]);
    const six = await simulate(admin, { balls: 6 });
    expect(six.body.balls.map((b) => b.seq)).toEqual([3, 4, 5, 6, 7, 8]);
    expect((await api('/api/matches/demo/balls?since=1')).body.balls)
      .toEqual([...one.body.balls, ...six.body.balls]);
    await expectUnbrokenMatch(db);
  });

  it('many requests during fast play cause no gap, duplicate or overlap', async () => {
    await start(10);
    const emitted = [];
    events.on('ball', (ball) => emitted.push(ball.seq));
    simulator.start();
    await waitForSeq(db, 1);
    const answers = await Promise.all(oneTo(10).map(() => simulate(admin, { balls: 6 })));
    const extra = answers.flatMap((a) => a.body.balls.map((b) => b.seq));
    expect(new Set(extra).size).toBe(60);
    await simulator.stop();
    expect(emitted).toEqual(oneTo(await lastSeq(db)));
    await expectUnbrokenMatch(db);
  });

  it('only for admins, by the role in the database now', async () => {
    await start(60_000);
    simulator.start();
    await waitForSeq(db, 1);
    const fan = (await api('/api/auth/signup', {
      body: { email: 'fan@example.com', password: 'a fan password', name: 'Fan', role: 'admin' },
    })).body.token;
    expect((await simulate(undefined)).status).toBe(401);
    expect(await simulate(fan)).toEqual({ status: 403, body: { error: 'Admins only' } });
    expect(await lastSeq(db)).toBe(1);

    await db.pool.query("UPDATE users SET role = 'admin' WHERE email = 'fan@example.com'");
    await db.pool.query("UPDATE users SET role = 'fan' WHERE email = 'boss@example.com'");
    expect((await simulate(fan)).status).toBe(200); // the old tokens, the new roles
    expect((await simulate(admin)).status).toBe(403);
  });

  it('rejects bad input and unknown matches', async () => {
    await start(60_000);
    for (const balls of [0, 7, -1, 1.5, '2', null, [1]]) {
      expect((await simulate(admin, { balls })).status, JSON.stringify(balls)).toBe(400);
    }
    expect((await simulate(admin, {}, 'nope')).status).toBe(404);
  });

  it('is a 503 without the lock, and when the server stops half-way', async () => {
    await start(60_000);
    expect((await simulate(admin)).status).toBe(503); // not started

    const holder = createSimulator({
      databaseUrl: db.url, pool: db.pool, events: new EventEmitter(), tickMs: 60_000,
    });
    holder.start();
    await waitForSeq(db, 1);
    simulator.start(); // waits for the lock
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await simulate(admin)).status).toBe(503);

    const pending = holder.bowlNow(6);
    await holder.stop();
    expect(await pending).toBeNull();
    expect(await holder.bowlNow(1)).toBeNull();
  });
});
