// Tells a ball that was just bowled from one that is replayed after a
// reconnect, because only a new ball may play a big moment.
//
// A ball says when it was bowled, but by the server's clock, which can differ
// from ours. The shortest delay we have seen is that difference plus the
// quickest delivery. A ball that took clearly longer than that is a replay.

const LATE_MS = 1_500;

export function createFreshness() {
  let shortest = null;
  return function isFresh(ball, now) {
    const delay = now - Date.parse(ball.created_at);
    const fresh = shortest !== null && delay - shortest < LATE_MS; // the first one has nothing to compare with
    shortest = Math.min(shortest ?? delay, delay);
    return fresh;
  };
}
