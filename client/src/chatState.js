const MESSAGES_KEPT = 200;

// Joins messages from the server and the live feed: each id once, oldest first.
export function mergeMessages(known, added) {
  const byId = new Map([...known, ...added].map((message) => [message.id, message]));
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-MESSAGES_KEPT);
}
