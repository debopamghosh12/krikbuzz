// Clear abuse for the local filter, in lowercase. Only words that are abuse in
// almost any sentence: the AI judges everything that depends on the context.
//
// Left out on purpose, because they are also names or normal words: Randi, Lund
// and Lauda (names), "chod do" (leave it), "chakka" (a six), "mc" and "bc".

export const WORDS = `
  fuck fucks fucked fucker fuckers fuckin fucking fuckoff fck fcking fuk fuking fvck phuck
  motherfucker motherfuckers motherfucking
  bitch bitches bastard bastards asshole assholes arsehole arseholes dickhead dickheads
  cunt cunts slut sluts whore whores wanker wankers cocksucker
  nigger niggers nigga niggas faggot faggots kys

  chutiya chutiye chutiyo chutya chutiyapa chutia chutiyon choothiya
  madarchod madarchodh maderchod madharchod madarjaat madarchot
  bhenchod behenchod behnchod benchod bhanchod bahenchod bhenchodh
  bhosdike bhosdi bhosadike bhosadi bhosdiwale bhosdiwala bosdike bhosdika bsdk bkl
  gandu gaandu gandoo gaand lavda lavde lawda lawde lodu
  harami haraami haramzada haramzade haramzadi haramkhor jhaatu

  चूतिया चुतिया चूतिये चुतिये चूतियों मादरचोद मादरचोत बहनचोद भेनचोद बेहनचोद भैंचोद
  भोसड़ी भोसड़ीके भोसडीवाले गांडू गाँडू गांड हरामी हरामजादा हरामजादे हरामजादी हरामखोर
  रंडी लौड़ा लौड़े लंड लण्ड
`.trim().split(/\s+/);

export const PHRASES = [
  'piece of shit', 'kill yourself', 'i will kill you', 'ill kill you', 'i will find you and',
  'rape you', 'maa ki chut', 'maa chod', 'maa chuda', 'randi ka', 'randi ke', 'randi ki',
  'mera lund', 'lund le', 'lund ke', 'kutte kamine', 'kutte ke pille', 'kutte ki aulad', 'suar ki aulad', 'jaan se maar dunga',
  'jaan se maar denge', 'mc bc', 'bc mc',
  'कुत्ते कमीने', 'कुत्ते की औलाद', 'सुअर की औलाद', 'माँ की चूत', 'मां की चूत', 'जान से मार दूंगा',
];
