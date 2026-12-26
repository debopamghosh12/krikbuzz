// Decides whether an AI line about an innings may be shown. As with commentary,
// the AI is never trusted. Every number must be one of the fact's own, used for
// the right thing: "65 off 48" is fine, "48 off 65" is not. Strict on purpose,
// because the template is always there.
import { hasOtherNames, plainText, replaceWord, surname } from '../commentary/check.js';
import { wordsToDigits } from '../numbers.js';

const MAX_LENGTH = 160;

// Things the facts do not say, or that only our own code may say (who won).
const NOT_IN_FACTS = /\b(he|she|his|her|him|out|unbeaten|dismiss\w*|century|half|hundred|ducks?|hat-?trick|maiden|average|career|season|record|milestone|partnership|stand|opener|opening|captain|powerplay|death|spinner|pacer|seamer|fast|fastest|win|wins|won|winning|lose|loses|lost|beat|chase|chasing|target|defend\w*|victory|defeat)\b/;

const OTHER_UNITS = '(?!\\.\\d|/| (?:balls?|deliveries|overs?|wickets?|fours?|sixes|six|boundar))';

// For each kind of fact: the name that must be there, and how its numbers may
// be written. The patterns marked with `must` have to be found.
const KINDS = {
  total: ({ team, runs, wickets, overs, run_rate }) => ({
    name: team,
    numbers: [
      { find: `${run_rate}(?: runs)?(?: an| per) over` },
      { find: `${number(overs)} overs` },
      { find: `${runs}/${wickets}|${runs}(?: runs?)?${OTHER_UNITS}`, must: true },
      { find: `${wickets} (?:wickets?|down)` },
    ],
  }),
  top_scorer: ({ batter, runs, balls, fours, sixes }) => ({
    name: batter,
    numbers: [
      { find: `(?:off|from|in)(?: just| only)? ${balls}(?: balls?| deliveries)?${OTHER_UNITS}|${balls}(?: balls?| deliveries|-ball)` },
      { find: `${fours} fours?` },
      { find: `${sixes} (?:sixes|six)` },
      { find: `${runs}(?: runs?)?${OTHER_UNITS}`, must: true },
    ],
  }),
  best_bowler: ({ bowler, wickets, runs, overs }) => ({
    name: bowler,
    numbers: [
      { find: `${wickets}/${runs}|${wickets} wickets?`, must: true },
      { find: `${number(overs)} overs?` },
      { find: `${runs}(?: runs?)?${OTHER_UNITS}` },
    ],
  }),
  biggest_over: ({ over, runs, bowler }) => ({
    name: null, // the bowler may be named, but need not be
    also: bowler,
    numbers: [
      { find: `over ${over}|${over}th over`, must: true },
      { find: `${runs}(?: runs?)?${OTHER_UNITS}`, must: true },
    ],
  }),
};

// "20.0" may also be written "20".
const number = (overs) => (overs.endsWith('.0') ? `${overs.slice(0, -2)}(?:\\.0)?` : overs.replace('.', '\\.'));

// data: from summaryFacts. players: the names of both teams.
export function isSummaryLineValid(line, data, players) {
  const text = plainText(line);
  if (text === '' || line.length > MAX_LENGTH || /[^ -~]/.test(text)) return false;

  const { name, also, numbers } = KINDS[data.about](data);
  let marked = text;
  for (const known of [name, also].filter(Boolean)) {
    marked = replaceWord(marked.replaceAll(known, '§'), surname(known), '§');
  }
  if (name && !marked.includes('§')) return false;
  if (hasOtherNames(marked, players)) return false;

  let words = wordsToDigits(marked.toLowerCase())
    .replace(/\b(\d+) 4\b/g, '$1 four').replace(/\b(\d+) 6\b/g, '$1 six')
    .replace(/\b(\d+)(?:-| for )(\d+)\b/g, '$1/$2');
  // "All out" is for a total only, and only with ten wickets.
  if (data.about === 'total' && data.wickets === 10) words = words.replace(/\b(all|bowled) out\b/g, '');
  if (NOT_IN_FACTS.test(words)) return false;

  for (const { find, must } of numbers) {
    const rest = words.replace(new RegExp(`(?<![\\d./])\\b(?:${find.replace(/(\d)\.(\d)/g, '$1\\.$2')})(?!\\d)`, 'g'), ' ');
    if (must && rest === words) return false;
    words = rest;
  }
  return !/\d/.test(words); // a number that is left over is not from the fact
}
