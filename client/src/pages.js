// Which page a path shows. server/client-files.js knows the same paths.
export const HOME = '/';
export const LIVE_MATCH = '/match/demo';
export const finishedMatch = (runId) => `${LIVE_MATCH}/history/${runId}`;

// Returns { name: 'home' | 'match' | 'finished' | 'missing', runId? }.
export function pageOf(path) {
  if (path === HOME) return { name: 'home' };
  const found = path.match(/^\/match\/demo(?:\/history\/(\d+))?\/?$/);
  if (!found) return { name: 'missing' };
  return found[1] ? { name: 'finished', runId: Number(found[1]) } : { name: 'match' };
}
