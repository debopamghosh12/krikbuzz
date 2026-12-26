// The 12 scripts repeat, so the AI is needed only once for each ball.
import { expect, it, vi } from 'vitest';
import { applyBall, createMatch } from '../../server/engine/match.js';
import { SCRIPT_SEEDS, nextDelivery } from '../../server/simulator/script.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { goodLines, startFakeAi } from '../helpers/fake-ai.js';
import { startApp } from '../helpers/live-app.js';
import { waitFor } from '../helpers/simulators.js';
import { playBalls } from '../helpers/stored-match.js';

function wholeScript(teams, seed) {
  const deliveries = [];
  let state = createMatch(teams);
  while (!state.result) {
    deliveries.push(nextDelivery(state, seed, deliveries.length));
    state = applyBall(state, deliveries.at(-1));
  }
  return deliveries;
}

it('a second run of the same script makes no AI calls', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const db = await createMigratedDatabase();
  const fake = await startFakeAi(goodLines);
  const app = await startApp(db.pool, 30_000, undefined, fake.settings, 5);
  try {
    const { rows } = await db.pool.query("SELECT teams FROM matches WHERE id = 'demo'");
    const script = wholeScript(rows[0].teams, SCRIPT_SEEDS[3]);
    const aiLines = async () =>
      (await db.pool.query("SELECT count(*)::int AS n FROM commentary WHERE source = 'ai'")).rows[0].n;
    // Plays the script. A pass writes 10 lines at most, so play 10 balls at a time.
    const play = async (run) => {
      for (let i = 0; i < script.length; i += 10) {
        await playBalls(db.pool, 'demo', script.slice(i, i + 10));
        app.events.emit('bowled', { match_id: 'demo', run_id: run });
        const count = (run - 1) * script.length + Math.min(i + 10, script.length);
        await waitFor(async () => (await aiLines()) === count, `${count} AI lines`);
      }
    };
    await play(1);
    expect(fake.requests.length).toBeGreaterThan(5);
    fake.requests.length = 0;
    await play(2);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.requests).toHaveLength(0);
    expect(await aiLines()).toBe(script.length * 2);
  } finally {
    await app.server.close();
    await fake.close();
    await db.drop();
    vi.restoreAllMocks();
  }
});
