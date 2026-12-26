// Finds the player someone means: "K. Menon", "Menon", "menon's" or "Mennon".
// A name in Hindi letters works too.
// It never guesses: with no match or several, the caller must say so.
import { TEAMS } from '../simulator/fixtures.js';
import { toLatin } from './hindi.js';

// Everyone we know who does not play in this match. Recognising them lets us
// say so, instead of misreading the question.
export const playersElsewhere = (players) =>
  TEAMS.flatMap((team) => team.players).filter((name) => !players.includes(name));

const lettersOnly = (text) => text.toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9 ]+/g, ' ')
  .split(' ').filter(Boolean);

// players: names such as "K. Menon". Returns { player } or { problem }, a sentence.
export function findPlayer(text, players) {
  const found = closest(text, players);
  if (found.length === 1) return { player: found[0] };
  const asked = text.trim().slice(0, 40);
  if (found.length > 1) return { problem: `"${asked}" could be ${found.join(' or ')}. Please give the full name.` };
  const elsewhere = closest(text, playersElsewhere(players));
  if (elsewhere.length !== 1) return { problem: `There is no player called "${asked}" in this match.` };
  const team = TEAMS.find((t) => t.players.includes(elsewhere[0]));
  return { problem: `${elsewhere[0]} plays for ${team.name} and is not in this match.` };
}

// The players whose name is nearest to the text, if it is near enough.
function closest(text, players) {
  const words = lettersOnly(toLatin(text));
  const surname = words.at(-1) ?? '';
  const candidates = players.map((player) => {
    const [initial, last] = [lettersOnly(player)[0], lettersOnly(player).at(-1)];
    // "Shubman Gill" is not "T. Gill".
    const initialFits = words.length < 2 || words[0][0] === initial[0];
    return { player, distance: initialFits ? typos(surname, last) : Infinity };
  }).filter(({ player, distance }) => distance <= allowedTypos(lettersOnly(player).at(-1)));

  const best = Math.min(...candidates.map((c) => c.distance));
  return candidates.filter((c) => c.distance === best).map((c) => c.player);
}

// Short names are too close to each other for typos.
const allowedTypos = (name) => (name.length <= 3 ? 0 : name.length <= 6 ? 1 : 2);

// How many letters to add, drop, change or swap with a neighbour.
function typos(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const change = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + change);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}
