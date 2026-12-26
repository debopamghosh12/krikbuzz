// Asks the AI to word the facts of a finished innings, one line for each.
import { LINES_SCHEMA, checkLines } from '../commentary/ai-lines.js';
import { isSummaryLineValid } from './check.js';

const TIMEOUT_MS = 30_000;

// Part of the cache key, like PROMPT_VERSION in ai-lines.js.
export const SUMMARY_VERSION = 'summary 1';

const SYSTEM = `You write the summary of one finished innings of a T20 cricket match. You get JSON with "facts". Write one line for each fact, only from that fact's own data.
What the facts are:
- total: what the batting team made
- top_scorer: the batter with the most runs
- best_bowler: the best bowling figures. "runs" are the runs conceded
- biggest_over: the over with the most runs, "over" is its number

Rules for every line:
- One lively sentence of 40 to 120 characters, in plain English.
- Name the team or player of the fact exactly as given. Name nobody else.
- Say it as a commentator would, and work in most of the numbers: for total the runs, wickets and overs; for top_scorer the runs, balls, fours and sixes; for best_bowler the wickets, runs and overs. For biggest_over write the over as "over 14".
- With 10 wickets, the team was "all out".
- Write numbers as digits, exactly as given, with their unit: "65 off 48 balls", "3 wickets for 25 runs", "5 fours", "20 overs". Use no other number, also not as a word.
- Do not say who won or will win, whether a player was out, or anything else the data does not say. Do not use "he", "she", "his" or "her".

Answer with JSON: "lines", one item for each fact, with its "id" and the "text".`;

// facts: some of summaryFacts. Returns [{ fact, text, valid }] for the lines
// that came back, or null if the AI did not answer.
export async function askForSummary(ai, facts, players) {
  const lines = await ai.ask('commentary', {
    system: SYSTEM,
    input: { facts: facts.map(({ data }, id) => ({ id, ...data })) },
    schema: LINES_SCHEMA,
    check: checkLines,
    timeoutMs: TIMEOUT_MS,
  });
  return lines && facts.flatMap((fact, id) => {
    const line = lines.find((l) => l.id === id)?.text.trim();
    if (line === undefined) return [];
    const text = (line.charAt(0).toUpperCase() + line.slice(1))
      .replace(/\b1 (four|wicket|run|ball)s\b/g, '1 $1').replace(/\b1 sixes\b/g, '1 six');
    return [{ fact, text, valid: isSummaryLineValid(text, fact.data, players) }];
  });
}
