// Commentary lines by the seq of their ball: { 41: { text, source }, ... }.
// They come apart from the balls, in any order. Pure functions.

const LINES_KEPT = 200;

export function addLines(known, added) {
  const lines = { ...known };
  for (const { seq, text, source } of added) {
    // An AI line replaces a template, never the other way round.
    if (lines[seq]?.source !== 'ai') lines[seq] = { text, source };
  }
  const old = Object.keys(lines).slice(0, -LINES_KEPT); // number keys are in order
  for (const seq of old) delete lines[seq];
  return lines;
}

// The seq to load from, if a ball on the page has no line. The newest ball does
// not count: its line is on the way. Returns null if nothing is missing.
export function missingSince(balls, lines) {
  const first = balls.slice(0, -1).find((ball) => !lines[ball.seq]);
  return first ? first.seq - 1 : null;
}
