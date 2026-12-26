const MESSAGES_KEPT = 200;

// Joins messages from the server and the live feed: each id once, oldest first.
export function mergeMessages(known, added) {
  const byId = new Map([...known, ...added].map((message) => [message.id, message]));
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-MESSAGES_KEPT);
}

// "Asha Roy" -> "AR", "zoya" -> "Z". Whole characters, also in other scripts.
export function initialsOf(name) {
  const words = name.trim().split(/\s+/);
  const first = words.length > 1 ? [words[0], words.at(-1)] : words;
  return first.map((word) => [...word][0] ?? '').join('').toUpperCase();
}
