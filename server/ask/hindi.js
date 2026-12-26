// Speech recognition writes Hindi in Devanagari: "मेनन ने कितने रन बनाए?".
// The AI understands that, but player names and over numbers are read by our own
// code, which works with Latin letters. This file bridges the gap.

const CONSONANTS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
};
const VOWELS = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'ai', ऑ: 'o', ओ: 'o', औ: 'au',
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ॉ': 'o', 'ो': 'o', 'ौ': 'au',
};
const SILENT = '\u094d'; // virama: the consonant before it has no vowel
const NUKTA = /\u093c/g; // the dot below, as in ड़. Close enough without it.
const DEVANAGARI = /[\u0900-\u097f]/;

// Names that the letters alone do not get close enough to.
const NAMES = {
  गहलोत: 'gehlot', बैरवा: 'bairwa', अयंगर: 'iyengar', वर्गीज: 'varghese', श्रीवास्तव: 'srivastava',
  रिजवी: 'rizvi', बाजपेयी: 'bajpai', बाजपेई: 'bajpai', किदवई: 'kidwai', फुकन: 'phukan',
};

export const isHindi = (text) => DEVANAGARI.test(text);

// "मेनन" -> "menan". Rough: findPlayer allows for a few wrong letters.
export function toLatin(text) {
  return text.normalize('NFD').replace(NUKTA, '')
    .replace(/[\u0900-\u097f]+/g, (word) => NAMES[word] ?? tidy(letters(word)));
}

function letters(word) {
  const all = [...word];
  return all.map((letter, i) => {
    if (letter in CONSONANTS) {
      const next = all[i + 1];
      // A consonant carries an "a", unless a vowel sign follows or the word ends.
      const bare = next === undefined || next === SILENT || (next in VOWELS && next >= '\u093e');
      return CONSONANTS[letter] + (bare ? '' : 'a');
    }
    if (letter === '\u0902' || letter === '\u0901') return 'n';
    if (letter >= '\u0966' && letter <= '\u096f') return String(letter.charCodeAt(0) - 0x966);
    return VOWELS[letter] ?? '';
  }).join('');
}

// Endings that English spells differently: Rao, Naidu, Nair, Mathew.
const tidy = (word) => word.replace(/av$/, 'ao').replace(/aya/g, 'ai').replace(/aith?yu$/, 'athew');

const OVER_NUMBERS = [
  /^पह?ला$|^पहले$/, /^दूसर/, /^तीसर/, /^चौथ/, /^पा[ंँ]चव/, /^छठ/, /^सातव/, /^आठव/, /^नौ?व/, /^दसव/,
  /^ग्यारहव/, /^बारहव/, /^तेरहव/, /^चौदहव/, /^पंद्रहव|^पन्द्रहव/, /^सोलहव/, /^सत्रहव/, /^अठारहव/, /^उन्नीसव/, /^बीसव/,
];

// "तीसरे ओवर" -> 3, "ओवर 12" -> 12, otherwise null.
export function hindiOver(question) {
  const words = question.split(/[\s,?।]+/);
  const at = words.findIndex((word) => word.startsWith('ओवर'));
  if (at === -1) return null;
  for (const word of [words[at - 1], words[at + 1]].filter(Boolean)) {
    const digits = Number(isHindi(word) ? toLatin(word) : word);
    if (Number.isInteger(digits)) return digits;
    const index = OVER_NUMBERS.findIndex((pattern) => pattern.test(word));
    if (index !== -1) return index + 1;
  }
  return null;
}

// The most common questions, for when the AI is unavailable. Like RULES in
// keywords.js: the first one that fits wins.
export const HINDI_RULES = [
  ['top_scorer', /सबसे (ज्यादा|ज़्यादा|अधिक) रन|टॉप स्कोरर/],
  ['best_bowler', /सबसे (ज्यादा|ज़्यादा|अधिक) विकेट|सबसे अच्छा गेंदबाज/],
  ['last_ball', /(पिछली|आखिरी|आख़िरी) (गेंद|बॉल)/],
  ['last_over', /(पिछले|पिछला|आखिरी|आख़िरी) ओवर/],
  ['target_and_required', /टारगेट|लक्ष्य|जीतने के लिए|(चाहिए|चाहिये)/],
  ['run_rate', /रन ?रेट/],
  ['result', /(कौन|किसने).*(जीता|जीती)/],
  ['over_summary', /ओवर/],
  ['PLAYER', null],
  ['wickets', /विकेट/],
  ['score', /स्कोर|कितने रन/],
];
