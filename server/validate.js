// Turns the text of a `since` parameter into a number, or null if it is not
// an integer of 0 or more.
export function parseSince(text) {
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}
