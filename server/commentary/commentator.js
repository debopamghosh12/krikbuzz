// Gives every ball one line of commentary, without ever making a ball wait.
//
// The simulator emits 'bowled' after a ball is stored and sent, and only on the
// server that holds its lock. It does not wait for us: we work on the
// connection pool, one step at a time.
//
//   known facts -> the AI line from the cache, saved and sent at once
//   new facts   -> a template line, saved and sent at once, and the ball joins
//                  a queue. The AI gets up to 16 balls of the queue in one call.
//                  Lines that pass our checks replace the templates.
//
// If the AI hangs, fails or answers nonsense, the templates simply stay.
import {
  countFailures, findBallsWithoutLine, getCachedLines, getHopeless, saveAiLines, saveLines,
} from '../db/commentary.js';
import { getRunTeams } from '../db/store.js';
import { PROMPT_VERSION, askForLines } from './ai-lines.js';
import { factsOf, hashOf, templateLine } from './facts.js';

const BATCH_SIZE = 16;
// A call for one or two balls costs as much quota as one for 16. So wait until
// this many are there, or until the oldest has waited for three batches (2 min).
const MIN_BATCH = 8;
const MAX_WAIT_BATCHES = 3;
export const MAX_ATTEMPTS = 3; // rejected lines for the same facts, then the template stays
const MAX_QUEUE = 64;
// A pass looks for all balls without a line, not only the newest, so it also
// repairs what a crash left behind. A few at a time, to keep each pass short.
const BALLS_PER_PASS = 10;

export function createCommentator({ pool, events, hub, ai, batchEveryMs = 40_000 }) {
  let queue = []; // { match_id, seq, facts, hash, players, queuedAt }, oldest first
  let work = Promise.resolve();
  let batchInFlight = false;
  let lastBatchAt = Date.now();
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
    const hashes = balls.map((ball) => ball.hash);
    const cached = await getCachedLines(pool, hashes);
    const lines = balls.map(({ seq, facts, hash }) => (cached.has(hash)
      ? { seq, text: cached.get(hash), source: 'ai' }
      : { seq, text: templateLine(facts), source: 'template' }));
    announce(match_id, await saveLines(pool, match_id, lines));

    const hopeless = await getHopeless(pool, hashes, MAX_ATTEMPTS);
    const open = balls.filter(({ hash }) => !cached.has(hash) && !hopeless.has(hash));
    if (open.length === 0) return;
    // Each ball remembers who played: a batch may hold balls of two matches.
    const teams = await getRunTeams(pool, match_id, position.run_id);
    const players = teams.flatMap((team) => team.players);
    const queuedAt = Date.now();
    queue.push(...open.map((ball) => ({ ...ball, players, queuedAt })));
    queue = queue.slice(-MAX_QUEUE); // drops the oldest
  }

  function isBatchDue() {
    const now = Date.now();
    if (batchInFlight || queue.length === 0 || now - lastBatchAt < batchEveryMs) return false;
    return queue.length >= MIN_BATCH || now - queue[0].queuedAt >= MAX_WAIT_BATCHES * batchEveryMs;
  }

  // One call at a time, at most one every batchEveryMs. Balls of a failed call
  // are not asked again now: the script repeats, so they get another chance.
  async function sendBatch() {
    if (!isBatchDue()) return;
    batchInFlight = true;
    lastBatchAt = Date.now();
    try {
      const { match_id } = queue[0];
      const batch = queue.splice(0, BATCH_SIZE);
      const answers = await askForLines(ai, batch);
      if (!answers || stopped) return;
      const lines = answers.filter((a) => a.valid)
        .map(({ ball: { seq, hash }, text }) => ({ seq, hash, text }));
      console.log(`AI commentary: ${lines.length} of ${batch.length} lines accepted`);
      await enqueue(async () => {
        announce(match_id, await saveAiLines(pool, match_id, lines));
        // Only lines we rejected count. A timeout or a 429 says nothing about a ball.
        const accepted = new Set(lines.map((line) => line.hash));
        const failed = batch.map((ball) => ball.hash).filter((hash) => !accepted.has(hash));
        await countFailures(pool, failed);
      });
    } catch (err) {
      console.error('AI commentary failed:', err.message);
    } finally {
      batchInFlight = false;
    }
  }

  function announce(matchId, lines) {
    if (lines.length > 0) hub.broadcast(matchId, ...lines.map((line) => ({ type: 'commentary', ...line })));
  }

  return {
    start() {
      events.on('bowled', onBowled);
      events.on('lock_lost', onLockLost);
      timer = setInterval(sendBatch, Math.min(1_000, batchEveryMs / 4));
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
