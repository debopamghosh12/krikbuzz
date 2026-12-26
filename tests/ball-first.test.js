import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBallFirst } from '../server/ball-first.js';

let events;
let ballFirst;
let done;
beforeEach(() => {
  vi.useFakeTimers();
  events = new EventEmitter();
  ballFirst = createBallFirst(events);
  done = 0;
});
afterEach(() => vi.useRealTimers());
const work = async () => {
  await ballFirst();
  done += 1;
};

it('work goes straight on when no ball is due', async () => {
  await work();
  expect(done).toBe(1);
});

it('work waits from the warning until the ball has been sent', async () => {
  events.emit('ball_soon');
  work();
  work();
  await vi.advanceTimersByTimeAsync(300);
  expect(done).toBe(0);
  events.emit('ball', { seq: 1 });
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toBe(2);
  await work();
  expect(done).toBe(3);
});

it('waits a second at most if the ball never comes, also after repeated warnings', async () => {
  events.emit('ball_soon');
  work();
  await vi.advanceTimersByTimeAsync(900);
  events.emit('ball_soon'); // the simulator tries again: earlier work may go
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toBe(1);
  work();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(done).toBe(2);
  expect(vi.getTimerCount()).toBe(0);
});
