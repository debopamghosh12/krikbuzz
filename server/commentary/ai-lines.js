// Asks the AI for commentary lines, up to 16 balls in one call.
import { isLineValid } from './check.js';

const TIMEOUT_MS = 30_000;

// Part of the cache key. Change it whenever the prompt changes, or the old
// lines stay in use.
export const PROMPT_VERSION = 1;

const SYSTEM = `You write live cricket commentary. You get JSON with "balls". Write one line for each ball, only from that ball's own data.
"batter_runs" are the runs off the bat, "runs" all runs of the ball, "extras" the wides, no-balls, byes and leg byes. "score" is the team's score after the ball, as runs/wickets.

Rules for every line:
- One lively sentence, 40 to 100 characters, like an excited TV commentator: praise, tension, relief. Use a different verb and shape for each ball.
- The page already shows the score, so give it in at most one line of five.
- Begin with the name of the bowler or the batter. Use surnames as given, and name nobody else except the fielder of a wicket. No team names.
- Say what happened: the batter's runs as a number or "four" or "six", "wide", "no-ball", "byes" or "leg byes" if there were any, and "no run" or "dot ball" if there were none.
- For a wicket, name the player who is out and say how with exactly one of: "bowled", "lbw", "caught by <fielder>", "stumped by <fielder>", "run out by <fielder>". Never say how many runs that batter made: you do not know it. If the ball itself had no runs, do not mention runs. Without a wicket, never write "out", "wicket" or "bowled".
- Use no number that is not in the ball's data, and do not use "one" for anything but a run. If you give the score, write it exactly as "score" has it.
- Do not invent where the ball went, the kind of shot or delivery, the crowd, or anything about earlier or later balls.

Answer with JSON: "lines", one item for each ball, with its "id" and the "text".`;

// Also used for innings summaries: a line of text for each id.
export const LINES_SCHEMA = {
  type: 'object',
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'integer' }, text: { type: 'string' } },
        required: ['id', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['lines'],
  additionalProperties: false,
};

export function checkLines(answer) {
  const lines = answer?.lines;
  const isLine = (line) => Number.isInteger(line?.id) && typeof line.text === 'string';
  return Array.isArray(lines) && lines.every(isLine) ? lines : null;
}

// balls: [{ facts, players, ... }], players: both teams of that ball's match. Returns [{ ball, text, valid }] for the lines that
// came back, or null if the AI did not answer.
export async function askForLines(ai, balls) {
  const lines = await ai.ask('commentary', {
    system: SYSTEM,
    input: { balls: balls.map(({ facts }, id) => ({ id, ...facts })) },
    schema: LINES_SCHEMA,
    check: checkLines,
    timeoutMs: TIMEOUT_MS,
  });
  return lines && balls.flatMap((ball, id) => {
    const text = lines.find((line) => line.id === id)?.text.trim();
    return text === undefined ? [] : [{ ball, text, valid: isLineValid(text, ball.facts, ball.players) }];
  });
}
