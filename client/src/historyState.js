// What "Recent matches" shows. Pure functions.

// The cards after loading the list again, newest first. The oldest match drops
// out when a new one comes in. But a card that somebody is reading stays, and so
// do all of them while they are on screen: without the last one, there may be too
// little left to scroll, and then the others jump.
// known: the cards until now, or null. isRead(run): whether it must stay.
export function nextCards(known, loaded, isRead) {
  const isLoaded = (run) => loaded.some(({ run_id }) => run_id === run.run_id);
  return [...loaded, ...(known ?? []).filter((run) => !isLoaded(run) && isRead(run))];
}

// "just now", "12 min ago", "3 h ago", "2 days ago". now: ms.
export function timeAgo(time, now) {
  const minutes = Math.floor((now - Date.parse(time)) / 60_000);
  if (minutes < 1) return 'just now'; // also if this device's clock is behind
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}
