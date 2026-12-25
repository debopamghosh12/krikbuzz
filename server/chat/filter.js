// The local abuse filter: finds the words and phrases of words.js, also when
// they are disguised. It compares whole words, so "Scunthorpe" is fine.
import { PHRASES, WORDS } from './words.js';

const SWAPS = {
  0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i', '|': 'i',
  // Cyrillic letters that look like Latin ones.
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', к: 'k',
};
const LONG_WORD = 6; // letters

const isWord = matcher(WORDS, (pattern) => `^(?:${pattern})$`);
const isLongWord = matcher(WORDS.filter((w) => w.length >= LONG_WORD), (pattern) => `^(?:${pattern})$`);
const containsWord = matcher(WORDS.filter((w) => w.length >= 4), (pattern) => pattern);
const containsPhrase = matcher(PHRASES, (pattern) => `(?:^| )(?:${pattern})(?= |$)`);

export function isAbusive(text) {
  const chunks = simplify(text).split(/\s+/).filter(Boolean).map(undoSwaps);
  if (chunks.some(isMaskedWord)) return true;
  // Punctuation can separate words ("wow,gandu") or hide one ("gan-du").
  const separated = chunks.join(' ').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const joined = chunks.map((chunk) => chunk.replace(/[^\p{L}\p{M}\p{N}]/gu, '')).filter(Boolean);
  return [separated, joined].some(hasAbuse) || spelledOut(separated).some(containsWord);
}

function hasAbuse(tokens) {
  return tokens.some(isWord)
    || containsPhrase(tokens.join(' '))
    // "madar chod". Only for long words: "that's hit" must not become a short one.
    || tokens.some((token, i) => i > 0 && isLongWord(tokens[i - 1] + token));
}

// Removes case, accents, invisible characters and different ways to write the
// same letter, such as full-width ones.
function simplify(text) {
  return text.toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff\u00ad\u093c]/g, '')
    .replaceAll('\u0901', '\u0902'); // Devanagari chandrabindu, often typed as anusvara
}

// "ch0t1ya". Only next to letters, so that scores stay numbers, and not at the
// end of a word, where "!" is just an exclamation mark.
function undoSwaps(chunk) {
  if (!/\p{L}/u.test(chunk)) return chunk;
  const end = /[!|]*$/.exec(chunk).index;
  return [...chunk.slice(0, end)].map((char) => SWAPS[char] ?? char).join('');
}

// "f**k": the visible letters must fit a word of the same length.
function isMaskedWord(chunk) {
  const word = chunk.replace(/^[^\p{L}]+|[^\p{L}*]+$/gu, '');
  if (word.length < 4 || !/^\p{L}+\*+[\p{L}*]*\p{L}$/u.test(word)) return false;
  const pattern = new RegExp(`^${word.replaceAll('*', '.')}$`, 'u');
  return WORDS.some((w) => pattern.test(w));
}

// "f u c k" or "f.u.c.k": runs of 3 or more single letters, joined.
function spelledOut(tokens) {
  const runs = [''];
  for (const token of tokens) {
    if ([...token].length === 1) runs[runs.length - 1] += token;
    else runs.push('');
  }
  return runs.filter((run) => run.length >= 3);
}

// Each letter may be repeated ("fuuuck"), but a double letter must stay at
// least double: Niger is a country.
function matcher(entries, wrap) {
  const patterns = entries.map((entry) =>
    simplify(entry).replace(/(\S)\1*/gu, (run, char) => `${char}{${[...run].length},}`));
  const regex = new RegExp(wrap(patterns.join('|')), 'u');
  return (text) => regex.test(text);
}
