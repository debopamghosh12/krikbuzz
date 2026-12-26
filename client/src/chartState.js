// Turns the balls of a match into what the two charts draw. Pure functions.

// The balls of one run, complete from its first ball: { runId, balls }.
// Adds the live balls to what we have. Returns null if balls are missing in
// between, for instance because the page was opened mid-match: then load them.
export function addToRun(run, { run_id: runId, run_start_seq: firstSeq, last_seq: lastSeq }, liveBalls) {
  const known = run?.runId === runId ? run.balls : [];
  const newestSeq = known.at(-1)?.seq ?? firstSeq - 1;
  const added = liveBalls.filter((ball) => ball.run_id === runId && ball.seq > newestSeq);
  if (added.length === 0) return newestSeq < lastSeq ? null : run;
  if (added[0].seq !== newestSeq + 1) return null;
  return { runId, balls: [...known, ...added] };
}

// [{ over, runs, wickets }] of one innings
export function oversOf(balls, innings) {
  const overs = [];
  for (const ball of balls) {
    if (ball.innings !== innings) continue;
    if (overs.at(-1)?.over !== ball.over) overs.push({ over: ball.over, runs: 0, wickets: 0 });
    const over = overs.at(-1);
    over.runs += ball.runs;
    if (ball.wicket) over.wickets += 1;
  }
  return overs;
}

// [{ at, runs, wickets, isWicket }] of one innings, from 0. at: overs, 14.5 is
// half-way through the 15th.
export function lineOf(balls, innings) {
  const line = [{ at: 0, runs: 0, wickets: 0, isWicket: false }];
  for (const { innings: of, score, wicket } of balls) {
    if (of !== innings) continue;
    const [overs, legal] = score.overs.split('.').map(Number);
    line.push({ at: overs + legal / 6, runs: score.runs, wickets: score.wickets, isWicket: wicket !== null });
  }
  return line;
}

// The score of an innings after that many overs, or null if it did not get there.
export function scoreAfter(line, overs) {
  if (line.at(-1).at < overs) return null;
  const { runs, wickets } = line.findLast((point) => point.at <= overs);
  return `${runs}/${wickets}`;
}

// The top of an axis: the next multiple of step, with a little air.
export const axisTop = (highest, step, least) => Math.max(least, Math.ceil((highest + 1) / step) * step);
