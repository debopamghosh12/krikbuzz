// Understands the common questions without AI. Returns a list of queries like
// the AI does, or null. The first rule that fits wins.

import { HINDI_RULES, isHindi } from './hindi.js';
import { findPlayer, playersElsewhere } from './players.js';

// Never answerable from the scorecard, so these do not even go to the AI.
const HOPELESS = /\b(will|going to|gonna|wanna) (win|lose)\b|\bwho wins\b|\bpredict|\bchances? of\b|\bprobability\b|\b(batting|bowling|career) average\b|['’]s average\b|\bcareer\b|\ball[- ]time\b/;

const RULES = [
  ['top_scorer', /\btop[- ]?scor|\b(highest|leading|best) (run )?(scorer|batter|batsman)|\bmost runs\b/],
  ['best_bowler', /\b(best|top|leading) bowl|\bmost wickets\b/],
  ['last_ball', /\b(last|previous) (ball|delivery)\b|\bjust happened\b/],
  ['last_over', /\b(last|previous) over\b/],
  ['over_summary', /\bover (number )?\d|\b\d+(st|nd|rd|th) over\b/],
  ['target_and_required', /\btarget\b|\bneed(ed)?\b|\brequired?\b|\bto win\b/],
  ['run_rate', /\brun[- ]?rate\b/],
  ['extras', /\bextras?\b|\bwides?\b|\bno[- ]?balls?\b|\bbyes?\b/],
  ['result', /\bwho (has )?won\b|\bresult\b|\bwinner\b/],
  ['current_players', /\bon strike\b|\bat the crease\b|\bwho('s| is| are) (batting|bowling)\b|\b(batting|bowling) (right )?now\b/],
  ['PLAYER', null],
  ['boundaries', /\bboundar|\bfours?\b|\bsix(es)?\b/],
  ['wickets', /\bwickets?\b|\bwho (is|got) out\b/],
  ['score', /\bscore\b|\btotal\b|\bhow many runs\b/],
];

export const isHopeless = (question) => HOPELESS.test(question.toLowerCase());

export function matchKeywords(question, players) {
  const text = question.toLowerCase();
  let innings = null;
  if (/\b(first|1st) innings\b/.test(text)) innings = 1;
  if (/\b(second|2nd) innings\b/.test(text)) innings = 2;

  const hindi = isHindi(text);
  if (/पहली पारी/.test(text)) innings = 1;
  if (/दूसरी पारी/.test(text)) innings = 2;

  for (const [name, pattern] of hindi ? HINDI_RULES : RULES) {
    if (pattern?.test(text)) return [{ name, innings, player: null }];
    if (name === 'PLAYER') {
      const find = hindi ? hindiPlayerIn : playerIn;
      const player = find(text, players) ?? find(text, playersElsewhere(players));
      const isBowling = /विकेट|गेंदबाज/.test(text) || /\bwickets?\b|\bbowl|\beconomy\b|\bconced/.test(text);
      if (player) return [{ name: isBowling ? 'bowler_stats' : 'batter_stats', innings: null, player }];
    }
  }
  return null;
}

// The full name if it is there, otherwise the surname, which may be ambiguous.
function playerIn(text, players) {
  const full = players.find((name) => text.includes(name.toLowerCase()));
  if (full) return full;
  const words = text.split(/[^a-z0-9]+/);
  return players.map((name) => name.split(' ').at(-1)).find((name) => words.includes(name.toLowerCase()));
}

// The first word that can only be one player. Very short words are too likely
// to be something else.
function hindiPlayerIn(text, players) {
  const words = text.split(/[\s,?।]+/).filter((word) => word.length > 2);
  return words.map((word) => findPlayer(word, players).player).find(Boolean);
}
