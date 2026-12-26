// Writes a short summary with three highlights when an innings ends.
//
// It works like the commentator: only on the server with the simulator lock,
// after the ball is stored and sent, on the connection pool. Code picks the
// facts, and a template summary goes out at once. If the AI's wording passes
// our checks, it replaces the template lines. The 12 scripts repeat, so after
// one rotation every line comes from the cache.
import { MAX_ATTEMPTS } from '../commentary/commentator.js';
import { hashOf } from '../commentary/facts.js';
import { cacheLines, countFailures, getCachedLines, getHopeless } from '../db/commentary.js';
import { getRunTeams } from '../db/store.js';
import { getRunBalls, replaceSummary, saveSummary } from '../db/summaries.js';
import { replay } from '../engine/match.js';
import { matchView } from '../engine/views.js';
import { SUMMARY_VERSION, askForSummary } from './ai-summary.js';
import { summaryFacts } from './facts.js';

export function createSummarizer({ pool, events, hub, ai }) {
  let work = Promise.resolve();
  let stopped = false;
  const done = new Set(); // innings we have handled, so that later overs cost nothing

  // position: from positionOf in simulator/play.js. It also comes when a server
  // takes the lock, so a summary that a crash prevented is made up for.
  function onOverEnd({ match_id, run_id, innings, finished }) {
    for (const ended of [1, 2].filter((n) => n < innings || finished)) {
      const key = `${match_id} ${run_id} ${ended}`;
      if (done.has(key)) continue;
      done.add(key);
      enqueue(() => summarize(match_id, run_id, ended)).then((ok) => ok || done.delete(key));
    }
  }

  // Resolves with false if the job failed.
  function enqueue(job) {
    const result = work.then(job).then(() => true, (err) => {
      console.error('Could not save a summary, the next over will retry:', err.message);
      return false;
    });
    work = result;
    return result;
  }

  async function summarize(matchId, runId, number) {
    const teams = await getRunTeams(pool, matchId, runId);
    const balls = await getRunBalls(pool, matchId, runId);
    const { scorecard, result, target } = matchView(replay(balls.map((b) => b.delivery), teams));
    const innings = scorecard.innings[number - 1];
    const facts = summaryFacts(innings, balls.map((b) => b.outcome).filter((b) => b.innings === number))
      .map((fact) => ({ ...fact, hash: hashOf(fact.data, SUMMARY_VERSION) }));

    // Our own words: the AI never says who won or what is needed.
    const after = number === 1
      ? `${innings.bowling_team} need ${target} to win.`
      : `${result.text}.`;
    const compose = (lines) => {
      const [total, ...highlights] = facts.map((f) => lines.get(f.hash) ?? f.template);
      const fromAi = facts.filter((f) => lines.has(f.hash)).length;
      return {
        run_id: runId,
        innings: number,
        batting_team: innings.batting_team,
        text: `${total} ${after}`,
        highlights,
        source: { 0: 'template', [facts.length]: 'ai' }[fromAi] ?? 'mixed',
      };
    };

    const hashes = facts.map((f) => f.hash);
    const cached = await getCachedLines(pool, hashes);
    const summary = compose(cached);
    if (!(await saveSummary(pool, matchId, summary))) return;
    announce(matchId, summary);

    const hopeless = await getHopeless(pool, hashes, MAX_ATTEMPTS);
    const open = facts.filter((f) => !cached.has(f.hash) && !hopeless.has(f.hash));
    // Not awaited: the AI may take 30 s, and nothing should wait for it.
    if (open.length > 0) improve(matchId, open, cached, compose, teams.flatMap((t) => t.players));
  }

  async function improve(matchId, facts, cached, compose, players) {
    const answers = await askForSummary(ai, facts, players);
    if (!answers || stopped) return;
    const good = answers.filter((a) => a.valid).map(({ fact, text }) => ({ hash: fact.hash, text }));
    console.log(`AI summary: ${good.length} of ${facts.length} lines accepted`);
    await enqueue(async () => {
      const accepted = new Map(good.map(({ hash, text }) => [hash, text]));
      await countFailures(pool, facts.map((f) => f.hash).filter((hash) => !accepted.has(hash)));
      if (good.length === 0) return;
      await cacheLines(pool, good);
      const summary = compose(new Map([...cached, ...accepted]));
      await replaceSummary(pool, matchId, summary);
      announce(matchId, summary);
    });
  }

  function announce(matchId, summary) {
    hub.broadcast(matchId, { type: 'innings_summary', ...summary });
  }

  return {
    start() {
      events.on('over_end', onOverEnd);
    },
    // Resolves once the database work in progress has finished. A running AI
    // call is not waited for, and its answer is ignored.
    async stop() {
      stopped = true;
      events.off('over_end', onOverEnd);
      await work;
    },
  };
}
