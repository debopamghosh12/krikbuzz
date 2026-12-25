// The local filter alone. These lists contain abusive words on purpose.
import { describe, expect, it } from 'vitest';
import { isAbusive } from '../../server/chat/filter.js';

describe('blocks clear abuse', () => {
  it.each([
    'fuck this bowler', 'You are a BASTARD', 'what an asshole umpire', 'shut up bitch',
    'you piece of shit', 'go kill yourself', 'I will kill you after the match',
    'fuuuuuck you', 'F.U.C.K you', 'f u c k off', 'f-u-c-k', 'f**k you', 'b*tch please', 'fu\u0441k you',
    'a55hole', 'b!tch', 'b@stard', 'ｆｕｃｋ you', 'fu\u200bck you', 'wow,fucker',
    'tu chutiya hai', 'chuuutiyaaa umpire', 'ch0t1ya nahi ch*tiya', 'CHUTIYE bowler', 'chu-tiya', 'chu tiya',
    'madarchod', 'madar chod', 'm a d a r c h o d', 'bhen chod kya over tha', 'behenchod!!!', 'bhosdike',
    'saala gandu', 'teri maa ki chut', 'haramzade out ho ja', 'kutte kamine', 'jaan se maar dunga tujhe',
    'चूतिया अंपायर', 'मादरचोद', 'बहनचोद', 'भोसड़ी के', 'तू गांडू है', 'हरामजादे', 'हरामज़ादे', 'कुत्ते कमीने',
  ])('%s', (text) => expect(isAbusive(text)).toBe(true));
});

describe('allows innocent messages', () => {
  it.each([
    'what a terrible shot', 'Mumbai are getting destroyed', 'Kolkata are killing it', 'kill them in the powerplay',
    "that's hit for four", 'it s hit hard', "he's hit it", 'Scunthorpe and Sussex are playing', 'Assam has a great assistant coach',
    'Classic pass from the bass player', 'Cook, Dickson and Hancock', 'Niger and Nigeria', 'Randi is a good fan',
    'Niki Lauda was fast', 'Lund University', 'She graduated magna cum laude', 'chod do yaar', 'kya chakka maara!', 'छक्का! क्या शॉट है',
    'kya bakwas bowling hai', 'yeh match toh gaya', 'arre bhai kya over tha', 'maar maar ke bhurta bana diya', 'maa kasam kya catch tha',
    'गेंदबाज़ को मारो', 'क्या गंदी गेंद है', 'कुत्ता मैदान में आ गया', 'gandhi ground', 'the MC at the MCG', 'BC is a province',
    '4 4 6 W 1 4!!!', '144/5 (15.3)', 'a b c d e f', 'S H I Hope', 'W 4 6 - a super over!', '4*6*4', 'a*b', '💯🔥🔥', 'as so', 'jaise Sholay mein',
  ])('%s', (text) => expect(isAbusive(text)).toBe(false));
});
