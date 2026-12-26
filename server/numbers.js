// Number words in English text, as digits: "forty-five" -> "45", "third" -> "3rd".
const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth',
  'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth',
  'eighteenth', 'nineteenth', 'twentieth'];

const TENS_PATTERN = new RegExp(`\\b(${TENS.join('|')})(?:[- ](${SMALL.slice(1, 10).join('|')}))?\\b`, 'g');
const SMALL_PATTERN = new RegExp(`\\b(${SMALL.join('|')})\\b`, 'g');
const ORDINAL_PATTERN = new RegExp(`\\b(${ORDINALS.join('|')})\\b`, 'g');

// text must be in lower case.
export function wordsToDigits(text) {
  return text
    .replace(TENS_PATTERN, (_all, tens, unit) =>
      String((TENS.indexOf(tens) + 2) * 10 + (unit ? SMALL.indexOf(unit) : 0)))
    .replace(ORDINAL_PATTERN, (word) => `${ORDINALS.indexOf(word) + 1}th`)
    .replace(SMALL_PATTERN, (word) => String(SMALL.indexOf(word)))
    .replace(/\b(\d+)(?:st|nd|rd)\b/g, '$1th');
}
