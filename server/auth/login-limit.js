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
    // Counts the attempt as failed straight away, so that many guesses sent at
    // the same moment cannot all slip through before the first one is judged.
    // Returns false if the email has used up its attempts.
    tryAttempt(email) {
      const times = recent(email);
      if (times.length >= MAX_FAILURES) return false;
      if (failures.size >= CLEAN_UP_AT) cleanUp();
      failures.set(email, [...times, Date.now()]);
      return true;
    },
    // The password was right.
    reset(email) {
      failures.delete(email);
    },
  };
}
