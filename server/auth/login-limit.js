// Stops password guessing: at most 10 failed logins per email in 15 minutes.
// Kept in memory, so a restart forgets it.

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const CLEAN_UP_AT = 1_000; // emails

export function createLoginLimit() {
  const failures = new Map(); // email -> times of recent failures

  function recent(email) {
    const since = Date.now() - WINDOW_MS;
    return (failures.get(email) ?? []).filter((time) => time > since);
  }

  // Forget old emails now and then, so the map cannot grow for ever.
  function cleanUp() {
    for (const email of failures.keys()) {
      if (recent(email).length === 0) failures.delete(email);
    }
  }

  return {
    isBlocked(email) {
      return recent(email).length >= MAX_FAILURES;
    },
    addFailure(email) {
      if (failures.size >= CLEAN_UP_AT) cleanUp();
      failures.set(email, [...recent(email), Date.now()]);
    },
    // After a successful login.
    clear(email) {
      failures.delete(email);
    },
  };
}
