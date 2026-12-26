// How each team looks. All names, badges and colours are made up for this site.
//
// flood:  the team's colour, behind the scoreboard and on buttons and tabs
// on:     text on the flood
// accent: the second colour, and onAccent the text on it
// base:   the scoreboard's background. The floodlight beams light it up to glow.
// shade:  the big faint badge on the scoreboard
// link:   the flood as text on a neutral page, in the light and the dark theme
// badge:  the outline of the badge in a 48 x 48 box
// Tests check that every text colour has a contrast of at least 4.5:1.

const TEAMS = {
  'Kolkata Comets': {
    letters: 'KC',
    flood: '#5b2be0', on: '#ffffff', accent: '#ffc93c', onAccent: '#1d0c55',
    base: '#4f24c6', glow: '#5b2be0', shade: '#00000024',
    link: ['#5b2be0', '#b29aff'],
    badge: 'M2 2L24 10.4A18 18 0 1 1 10.4 24Z', // a comet with its tail
    lettersAt: [28, 28],
  },
  'Mumbai Mariners': {
    letters: 'MM',
    flood: '#0b4fd9', on: '#ffffff', accent: '#7de3ff', onAccent: '#04205c',
    base: '#0a45bf', glow: '#0b4fd9', shade: '#00000024',
    link: ['#0b4fd9', '#8ab4ff'],
    badge: 'M4 8Q9 2 14 8T24 8T34 8T44 8V26C44 38 34 43 24 47C14 43 4 38 4 26Z', // waves on a shield
    lettersAt: [24, 26],
  },
  'Jaipur Jackals': {
    letters: 'JJ',
    flood: '#c2185b', on: '#ffffff', accent: '#ffdfae', onAccent: '#4a0621',
    base: '#a8144f', glow: '#c2185b', shade: '#00000024',
    link: ['#b51553', '#ff8dba'],
    badge: 'M4 1L17 12H31L44 1V28L24 47L4 28Z', // two ears
    lettersAt: [24, 25],
  },
  'Chennai Cyclones': {
    letters: 'CC',
    flood: '#ffb800', on: '#1b1400', accent: '#1b1400', onAccent: '#ffb800',
    base: '#ffb800', glow: '#ffd75e', shade: '#ffffff40',
    link: ['#7a5600', '#ffb800'],
    badge: 'M24 2C34 2 36 9 36 12C43 12 46 18 46 24C46 34 39 36 36 36C36 43 30 46 24 46C14 46 12 39 12 36C5 36 2 30 2 24C2 14 9 12 12 12C12 5 18 2 24 2Z', // four arms that turn
    lettersAt: [24, 24],
  },
  'Lucknow Lynx': {
    letters: 'LL',
    flood: '#c93f0a', on: '#ffffff', accent: '#fff3e2', onAccent: '#4d1500',
    base: '#b03608', glow: '#c93f0a', shade: '#00000024',
    link: ['#b53607', '#ff9a70'],
    badge: 'M24 1L44 12.5V35.5L24 47L4 35.5V12.5Z', // a hexagon
    lettersAt: [24, 24],
  },
  'Guwahati Gharials': {
    letters: 'GG',
    flood: '#16181d', on: '#ffffff', accent: '#c6f432', onAccent: '#16181d',
    base: '#16181d', glow: '#2c313b', shade: '#ffffff0d',
    link: ['#16181d', '#c6f432'],
    darkBorder: '#c6f432', // around the flood on a dark card, which is nearly the same colour
    badge: 'M24 1L30 9L39 9L39 18L47 24L39 30L39 39L30 39L24 47L18 39L9 39L9 30L1 24L9 18L9 9L18 9Z', // a scaly star
    lettersAt: [24, 24],
  },
};

// While the match loads, and for a team we do not know.
const NO_TEAM = {
  letters: '',
  flood: '#2a2d37', on: '#ffffff', accent: '#ffffff', onAccent: '#0c0d12',
  base: '#1e2028', glow: '#2a2d37', shade: '#ffffff0d',
  link: ['#0c0d12', '#f4f1eb'],
  badge: 'M24 2A22 22 0 1 1 24 46A22 22 0 1 1 24 2Z',
  lettersAt: [24, 24],
};

export const lookOf = (team) => TEAMS[team] ?? NO_TEAM;

// The colours as CSS variables, for the style of an element with class "themed".
export function themeOf(team) {
  const { flood, on, accent, onAccent, base, glow, shade, link, darkBorder } = lookOf(team);
  return {
    '--flood': flood, '--on': on, '--accent': accent, '--on-accent': onAccent,
    '--base': base, '--glow': glow, '--shade': shade,
    '--link-light': link[0], '--link-dark': link[1],
    '--dark-border': darkBorder ?? 'transparent',
  };
}
