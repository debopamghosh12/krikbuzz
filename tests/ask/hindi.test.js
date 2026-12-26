import { describe, expect, it } from 'vitest';
import { hindiOver, toLatin } from '../../server/ask/hindi.js';
import { matchKeywords } from '../../server/ask/keywords.js';
import { findPlayer } from '../../server/ask/players.js';

// The players of the demo match, as in migration 002.
const PLAYERS = ['A. Rao', 'V. Nair', 'K. Menon', 'D. Ghosh', 'R. Bedi', 'J. Thomas', 'M. Sheikh',
  'S. Lahiri', 'P. Kulkarni', 'T. Gill', 'N. Barua', 'H. Desai', 'I. Fernandes', 'R. Das', 'Y. Chauhan',
  'B. Naidu', 'O. Mathew', 'S. Pillai', 'C. Sawant', 'F. Ansari', 'L. Dogra', 'G. Hegde'];
const IN_HINDI = ['राव', 'नायर', 'मेनन', 'घोष', 'बेदी', 'थॉमस', 'शेख', 'लाहिड़ी', 'कुलकर्णी', 'गिल', 'बरुआ',
  'देसाई', 'फर्नांडिस', 'दास', 'चौहान', 'नायडू', 'मैथ्यू', 'पिल्लई', 'सावंत', 'अंसारी', 'डोगरा', 'हेगड़े'];

it.each(PLAYERS.map((name, i) => [IN_HINDI[i], name]))('%s is %s', (hindi, name) => {
  expect([toLatin(hindi), findPlayer(hindi, PLAYERS)]).toEqual([toLatin(hindi), { player: name }]);
});

it('an unknown name in Hindi is not guessed', () => {
  expect(findPlayer('त्रिपाठी', PLAYERS).problem).toContain('no player called');
});

it.each([
  ['तीसरे ओवर में क्या हुआ?', 3], ['ओवर 12 में कितने रन बने', 12], ['ओवर १४ में क्या हुआ', 14],
  ['पहले ओवर में क्या हुआ', 1], ['बीसवें ओवर में', 20], ['पांचवें ओवर में', 5], ['इस ओवर में क्या हुआ', null], ['स्कोर क्या है', null],
])('%s: over %s', (question, over) => {
  expect(hindiOver(question)).toBe(over);
});

describe('without AI, the common questions work in Hindi', () => {
  it.each([
    ['सबसे ज्यादा रन किसने बनाए?', 'top_scorer', null],
    ['सबसे ज़्यादा विकेट किसने लिए', 'best_bowler', null],
    ['स्कोर क्या है', 'score', null],
    ['रन रेट क्या है', 'run_rate', null],
    ['जीतने के लिए कितने रन चाहिए', 'target_and_required', null],
    ['पिछले ओवर में क्या हुआ', 'last_over', null],
    ['तीसरे ओवर में क्या हुआ', 'over_summary', null],
    ['मेनन ने कितने रन बनाए', 'batter_stats', 'K. Menon'],
    ['पिल्लई ने कितने विकेट लिए', 'bowler_stats', 'S. Pillai'],
    ['कौन जीता', 'result', null],
  ])('%s: %s', (question, name, player) => {
    expect(matchKeywords(question, PLAYERS)).toEqual([{ name, innings: null, player }]);
  });
  it('but not others', () => {
    expect(matchKeywords('मौसम कैसा है', PLAYERS)).toBeNull();
  });
});
