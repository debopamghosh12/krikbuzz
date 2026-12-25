// Decides whether we may call one AI model right now: requests per minute, per
// day, and a pause while the model is failing. Kept in memory, so a restart
// forgets it. If the provider then says 429, the pause takes over.

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const FAILURES_BEFORE_PAUSE = 3; // in a row
const MAX_PAUSE_MS = 60 * MINUTE_MS;

export function createBudget({ perMinute, perDay }) {
  let calls = []; // times of the calls in the last 24 hours
  let failures = 0; // in a row
  let pauses = 0; // since the last success
  let pausedUntil = 0;

  return {
    // Takes one call from the budget, or returns false if there is none.
    take() {
      const now = Date.now();
      if (now < pausedUntil) return false;
      calls = calls.filter((time) => time > now - DAY_MS);
      const lastMinute = calls.filter((time) => time > now - MINUTE_MS).length;
      if (calls.length >= perDay || lastMinute >= perMinute) return false;
      calls.push(now);
      return true;
    },
    succeeded() {
      failures = 0;
      pauses = 0;
    },
    // Returns how long the model is now paused, in ms, or 0.
    failed({ rateLimited, retryAfterMs = 0 }) {
      failures += 1;
      if (!rateLimited && failures < FAILURES_BEFORE_PAUSE) return 0;
      // 1 minute, then 2, 4 ... so a used-up daily quota is not asked in vain.
      const pause = Math.max(retryAfterMs, MINUTE_MS * 2 ** pauses);
      pauses += 1;
      failures = 0;
      pausedUntil = Date.now() + Math.min(pause, MAX_PAUSE_MS);
      return Math.min(pause, MAX_PAUSE_MS);
    },
  };
}
