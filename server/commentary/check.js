// Decides whether an AI line may be shown. The AI is never trusted: whatever we
// cannot match with the facts is rejected, and the template line stays. So this
// is strict on purpose, and rejects some lines that are fine.
import { wordsToDigits } from '../numbers.js';

const MAX_LENGTH = 140;

// Words that may have a capital letter. Any other one could be a name.
const CAPITAL_WORDS = new Set(`a an and after another at back beaten big boundary bowled brilliant but
  caught clean cleared crunched defended dot down driven edged excellent extra extras fine finds flicked
  four full gone good great he here in it just leg lbw lovely maximum no nothing off on out over played
  pushed quick quiet run runs she short single six smart smashed solid straight strikes strong stumped
  superb that the there they this three tidy tight two up well what wicket wide with worked`.split(/\s+/));

// Things one ball's data cannot tell.
const NOT_IN_FACTS = /\b(twice|thrice|hundred|century|half(?!-volley)|dozen|ducks?|hat-?trick|maiden|average|career|season|record|milestone|target|chase|win|wins|winning|lead|partnership|drop|drops|dropped|review|umpire)\b/;

const WICKET_WORDS = /\b(out|gone|wicket|departs?|dismiss\w*|falls|fallen|bowled|castled|caught|catch|catches|lbw|leg before|stumped|stumping|stumps|pavilion)\b/;
const KINDS = {
  bowled: /\b(bowled|castled)\b/,
  caught: /\b(caught|catch|catches)\b/,
  lbw: /\b(lbw|leg before)\b/,
  stumped: /\b(stumped|stumping)\b/,
  run_out: /\brun[- ]out\b/,
};

// facts: from factsOf. players: the names of both teams.
export function isLineValid(line, facts, players) {
  const text = plainText(line);
  if (text === '' || line.length > MAX_LENGTH || /[^ -~]/.test(text)) return false;

  const marked = markNames(text, facts, players);
  if (marked === null) return false;
  const words = wordsToDigits(marked.toLowerCase())
    .replace(/\bsingle\b/g, '1').replace(/\b(couple|double|brace)\b/g, '2').replace(/\bmaximum\b/g, '6');

  return !NOT_IN_FACTS.test(words)
    && numbersFit(words, facts)
    && extrasFit(words, facts)
    && wicketFits(words, facts)
    && rolesFit(words);
}

export const plainText = (line) =>
  line.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s*[–—]\s*/g, ', ').trim();

// ---- Names ----

// Replaces the players of this ball by §bowler, §batter, §out and §fielder, so
// the other checks can see who does what. Returns null if any other name is there.
function markNames(text, { bowler, batter, wicket }, players) {
  const roles = new Map([[bowler, '§bowler'], [batter, '§batter']]);
  for (const [name, role] of [[wicket?.player_out, '§out'], [wicket?.fielder, '§fielder']]) {
    if (name && !roles.has(name)) roles.set(name, role);
  }
  let marked = text;
  for (const [name, role] of roles) marked = marked.replaceAll(name, role);
  for (const [name, role] of roles) marked = replaceWord(marked, surname(name), role);

  return hasOtherNames(marked, players) ? null : marked;
}

// Is there a name left in a text whose allowed names were replaced by §...?
export function hasOtherNames(marked, players) {
  if (players.some((name) => replaceWord(marked, surname(name), '') !== marked)) return true;
  const capitals = marked.match(/(?<!§)\b[A-Za-z']*[A-Z][A-Za-z']*/g) ?? [];
  return !capitals.every((word) => CAPITAL_WORDS.has(word.toLowerCase()));
}

export const surname = (name) => name.split(' ').at(-1);
export const replaceWord = (text, word, by) => text.replace(new RegExp(`(?<![\\w§])${word}(?!\\w)`, 'gi'), by);

// ---- Numbers ----

function numbersFit(words, facts) {
  const { over, runs, batter_runs, extras, score, overs } = facts;
  const [teamRuns, wickets] = score.split('/');
  let fits = true;
  // Takes out every match of the pattern, and notes whether its numbers are right.
  const take = (text, pattern, isRight) => text.replace(pattern, (_all, ...found) => {
    if (!isRight(...found)) fits = false;
    return ' ';
  });

  // The team's score, only as "45/2" or "45 for 2".
  let rest = take(words, /(\d+)(?:\/|-| for )(\d+)/g, (r, w) => r === teamRuns && w === wickets);
  rest = take(rest, /(\d+\.\d+)(?: overs?)?/g, (o) => o === overs);
  rest = take(rest, /\bover (\d+)|(\d+)th over\b/g, (a, b) => Number(a ?? b) === over);
  rest = take(rest, /(\d+)th wicket\b|(\d+) (?:wickets?|down)\b/g, (a, b) => (a ?? b) === wickets);
  if (!fits) return false;

  // Any number left must be about this ball.
  const allowed = [runs, batter_runs, ...Object.values(extras)].map(String);
  const left = rest.match(/\w*\d\w*/g) ?? [];
  if (!left.every((number) => allowed.includes(number))) return false;

  // The line must say what the batter scored, and must not deny it.
  const saysBoundary = /\b(boundary|fence|ropes?)\b/.test(rest);
  if (saysBoundary && Math.max(batter_runs, ...Object.values(extras)) < 4) return false;
  if (batter_runs > 0 && !left.includes(String(batter_runs)) && !(batter_runs === 4 && saysBoundary)) return false;
  const saysNoRun = /\b(no runs?|dot|scoreless|nothing)\b/.test(rest);
  if (runs > 0) return !saysNoRun;
  return !/\bruns?\b/.test(rest.replace(/\bno runs?\b|\brun[- ]out\b/g, ''));
}

// Each kind of extra is named if there was one, and only then.
function extrasFit(words, { extras }) {
  const withoutLegByes = words.replace(/\bleg[- ]?byes?\b/g, '');
  return /\bwides?\b/.test(words) === Boolean(extras.wides)
    && /\bno[- ]?ball\b/.test(words) === Boolean(extras.no_balls)
    && (withoutLegByes !== words) === Boolean(extras.leg_byes)
    && /\bbyes?\b/.test(withoutLegByes) === Boolean(extras.byes);
}

// ---- Wickets and roles ----

function wicketFits(words, { wicket, batter, bowler }) {
  if (!wicket) return !WICKET_WORDS.test(words);
  for (const [kind, pattern] of Object.entries(KINDS)) {
    if (pattern.test(words) !== (kind === wicket.kind)) return false;
  }
  if (/\b(not out|survives?)\b/.test(words)) return false;
  // "Out for 0" is about the batter's whole innings, and we only know this ball.
  if (/\b(for|on|without|scored?|scores|makes|made) (0|\d+|nothing|no runs?|scoring)\b(?!\/)|\bscoreless\b/.test(words.replace(/\d+ for \d+/g, ''))) return false;

  // Who is out: named, and nobody else is said to be out.
  const out = wicket.player_out === batter ? '§batter' : '§out';
  if (!words.includes(out)) return false;
  const saidOut = words.matchAll(/(§\w+),? (?:(?:is|was|has been|has|goes) )?(?:run[- ]out|out|gone|departs?|dismissed|falls|lbw|stumped|castled|caught by|bowled by)\b/g);
  const named = [...saidOut].map(([, who]) => who);
  if (named.some((who) => who !== out)) return false;
  // With two batters in the line, it must be clear which one is out.
  if (out === '§out' && words.includes('§batter') && !named.includes('§out')) return false;

  const fielder = wicket.fielder === bowler ? '§bowler' : '§fielder';
  const by = words.matchAll(/\b(caught|catch|stumped|run[- ]out|bowled|lbw|dismissed) by (§\w+)/g);
  return [...by].every(([, how, who]) => (/^(caught|catch|stumped|run)/.test(how)
    ? who === fielder
    : who === '§bowler'));
}

function rolesFit(words) {
  const pairs = [...words.matchAll(/(§\w+) to (§\w+)/g)];
  return pairs.every(([, from, to]) => from === '§bowler' && to === '§batter')
    && !/§bowler (hits|smashes|drives|pushes|launches|clears|scores|takes (a )?\d|runs)\b/.test(words)
    && !/§batter (bowls|delivers|concedes|strikes with|beats)\b/.test(words);
}
