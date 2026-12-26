// At most `max` actions per key in any `windowMs`. Kept in memory. It uses the
// steady clock, because the wall clock can be set back while we run, and then
// Retry-After would be too short.

const CLEAN_UP_AT = 1_000; // keys

export function createRateLimit({ max, windowMs }) {
  const actions = new Map(); // key -> times of the recent actions

  const recent = (key, now) => (actions.get(key) ?? []).filter((time) => time > now - windowMs);

  // Counts one action and returns 0. Or returns after how many seconds to try
  // again, and counts nothing. There is no await in here, so requests that
  // arrive together are counted one by one.
  return function take(key) {
    const now = performance.now();
    const times = recent(key, now);
    if (times.length >= max) return Math.ceil((times[0] + windowMs - now) / 1_000);
    if (actions.size >= CLEAN_UP_AT) {
      for (const old of actions.keys()) if (recent(old, now).length === 0) actions.delete(old);
    }
    actions.set(key, [...times, now]);
    return 0;
  };
}
