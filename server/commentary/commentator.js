// Gives every ball one line of commentary, without ever making a ball wait.
//
// The simulator emits 'bowled' after a ball is stored and sent, and only on the
// server that holds its lock. It does not wait for us: we work on the
// connection pool, one step at a time.
//
//   known facts -> the AI line from the cache, saved and sent at once
//   new facts   -> a template line, saved and sent at once, and the ball joins
//                  a queue. Every 40 s the AI gets the 16 oldest balls of the
//                  queue. Lines that pass our checks replace the templates.
//
// If the AI hangs, fails or answers nonsense, the templates simply stay.
import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  findBallsWithoutLine, getCachedLines, saveAiLines, saveLines,
} from '../db/commentary.js';
import { findMatch } from '../db/store.js';
import { PROMPT_VERSION, askForLines } from './ai-lines.js';
import { factsOf, hashOf, templateLine } from './facts.js';

const BATCH_SIZE = 16;
const MAX_QUEUE = 64;
// A pass looks for all balls without a line, not only the newest, so it also
// repairs what a crash left behind. A few at a time, to keep each pass short.
const BALLS_PER_PASS = 10;

export function createCommentator({ pool, events, hub, ai, batchEveryMs = 40_000 }) {
  let queue = []; // { match_id, seq, facts, hash }, oldest first
  let work = Promise.resolve();
  let batchInFlight = false;
  let stopped = false;
  let timer;

  // position: { match_id, run_id }
  function onBowled(position) {
    enqueue(() => addLines(position));
  }

  // Another server writes the commentary now. Our waiting balls keep their template.
  function onLockLost() {
    queue = [];
  }

  function enqueue(job) {
    work = work.then(job).catch((err) =>
      console.error('Could not save commentary, the next ball will retry:', err.message));
    return work;
  }

  async function addLines(position) {
    const { match_id } = position;
    const rows = await findBallsWithoutLine(pool, position, BALLS_PER_PASS);
    if (rows.length === 0) return;
    const balls = rows.map(({ seq, outcome }) => {
      const facts = factsOf(outcome);
      return { match_id, seq, facts, hash: hashOf(facts, PROMPT_VERSION) };
    });
    const cached = await getCachedLines(pool, balls.map((ball) => ball.hash));
    const lines = balls.map(({ seq, facts, hash }) => (cached.has(hash)
      ? { seq, text: cached.get(hash), source: 'ai' }
      : { seq, text: templateLine(facts), source: 'template' }));
    await announce(match_id, await saveLines(pool, match_id, lines));

    queue.push(...balls.filter((ball) => !cached.has(ball.hash)));
    queue = queue.slice(-MAX_QUEUE); // drops the oldest
  }

  // One call at a time, at most one every batchEveryMs. Balls of a failed call
  // are not asked again now: the script repeats, so they get another chance.
  async function sendBatch() {
    if (batchInFlight || queue.length === 0) return;
    batchInFlight = true;
    try {
      const { match_id } = queue[0];
      const batch = queue.splice(0, BATCH_SIZE);
      const { teams } = await findMatch(pool, match_id);
      const answers = await askForLines(ai, batch, teams.flatMap((team) => team.players));
      if (!answers || stopped) return;
      const lines = answers.filter((a) => a.valid)
        .map(({ ball: { seq, hash }, text }) => ({ seq, hash, text }));
      console.log(`AI commentary: ${lines.length} of ${batch.length} lines accepted`);
      if (lines.length === 0) return;
      await enqueue(async () => announce(match_id, await saveAiLines(pool, match_id, lines)));
    } catch (err) {
      console.error('AI commentary failed:', err.message);
    } finally {
      batchInFlight = false;
    }
  }

  async function announce(matchId, lines) {
    for (const line of lines) {
      hub.broadcast(matchId, { type: 'commentary', ...line });
      await nextTurn(); // let a live ball go first
    }
  }

  return {
    start() {
      events.on('bowled', onBowled);
      events.on('lock_lost', onLockLost);
      timer = setInterval(sendBatch, batchEveryMs);
    },
    // Resolves once the database work in progress has finished. A running AI
    // call is not waited for, and its answer is ignored.
    async stop() {
      stopped = true;
      clearInterval(timer);
      events.off('bowled', onBowled);
      events.off('lock_lost', onLockLost);
      await work;
    },
  };
}
