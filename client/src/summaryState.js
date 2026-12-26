// Innings summaries, by "run-innings". Pure functions.
const SUMMARIES_KEPT = 4; // two matches

export const summaryKey = ({ run_id, innings }) => `${run_id}-${innings}`;

// Joins summaries from the server and the live feed. A later one for the same
// innings has better words, except that nothing replaces the AI's.
export function addSummaries(known, added) {
  const next = { ...known };
  for (const summary of added) {
    const key = summaryKey(summary);
    if (next[key]?.source !== 'ai') next[key] = summary;
  }
  const byAge = Object.values(next)
    .sort((a, b) => a.run_id - b.run_id || a.innings - b.innings).slice(-SUMMARIES_KEPT);
  return Object.fromEntries(byAge.map((summary) => [summaryKey(summary), summary]));
}
