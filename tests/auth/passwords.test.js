import { afterEach, expect, it, vi } from 'vitest';

// A fake bcrypt that records how many hashes run at the same moment.
const state = vi.hoisted(() => ({ running: 0, most: 0, order: [] }));
vi.mock('bcrypt', () => ({
  default: {
    async hash(password) {
      state.running += 1;
      state.most = Math.max(state.most, state.running);
      state.order.push(password);
      await new Promise((resolve) => setTimeout(resolve, 2));
      state.running -= 1;
      if (password === 'fails') throw new Error('hash failed');
      return `hash of ${password}`;
    },
  },
}));
const { hashPassword } = await import('../../server/auth/passwords.js');
const { TooBusyError } = await import('../../server/queue.js');
const { createLoginLimit } = await import('../../server/auth/login-limit.js');

it('runs one hash at a time, in order, and survives a failure', async () => {
  const results = await Promise.allSettled(['a', 'fails', 'b', 'c'].map(hashPassword));
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
  expect(state.order).toEqual(['a', 'fails', 'b', 'c']);
  expect(state.most).toBe(1);
});

it('refuses more than 100 waiting, and recovers', async () => {
  const jobs = Array.from({ length: 101 }, (_, i) => hashPassword(`p${i}`));
  await expect(jobs.pop()).rejects.toThrow(TooBusyError);
  await Promise.all(jobs);
  expect(await hashPassword('later')).toBe('hash of later');
});

afterEach(() => vi.useRealTimers());

it('failed logins are forgotten after 15 minutes', () => {
  vi.useFakeTimers();
  const limit = createLoginLimit();
  for (let i = 0; i < 10; i += 1) {
    expect(limit.isBlocked('a@b.cd')).toBe(false);
    limit.addFailure('a@b.cd');
  }
  vi.advanceTimersByTime(15 * 60 * 1000 - 1);
  expect(limit.isBlocked('a@b.cd')).toBe(true);
  vi.advanceTimersByTime(1);
  expect(limit.isBlocked('a@b.cd')).toBe(false);
});
