import { expect, test } from 'vitest';
import { lookOf, themeOf } from '../../client/src/teams.js';
import { TEAMS } from '../../server/simulator/fixtures.js';

const LIGHT = ['#faf7f2', '#ffffff']; // page and card in styles.css
const DARK = ['#0c0d12', '#15171e', '#20232d']; // and the tint
const SOFT = '#5b5a60'; // the quiet text in the light theme

// --tint in the light theme: 9% of the team's colour in white.
const tintOf = (flood) => `#${[1, 3, 5].map((i) =>
  Math.round(parseInt(flood.slice(i, i + 2), 16) * 0.09 + 255 * 0.91).toString(16)).join('')}`;

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

test('every team has a look of its own', () => {
  const looks = TEAMS.map(({ name }) => lookOf(name));
  expect(new Set(looks.map((look) => look.flood)).size).toBe(TEAMS.length);
  expect(new Set(looks.map((look) => look.badge)).size).toBe(TEAMS.length);
  expect(new Set(looks.map((look) => look.letters)).size).toBe(TEAMS.length);
});

test.each([...TEAMS.map(({ name }) => name), 'an unknown team'])('%s: all text is at least 4.5:1', (team) => {
  const { flood, on, accent, onAccent, base, glow, link } = lookOf(team);
  for (const background of [flood, base, glow]) {
    expect(contrast(on, background), `text on ${background}`).toBeGreaterThanOrEqual(4.5);
  }
  expect(contrast(accent, base), 'the accent on the scoreboard').toBeGreaterThanOrEqual(4.5);
  expect(contrast(accent, glow), 'the accent in a beam').toBeGreaterThanOrEqual(4.5);
  expect(contrast(onAccent, accent), 'text on the accent').toBeGreaterThanOrEqual(4.5);
  expect(contrast(SOFT, tintOf(flood)), 'quiet text on the tint').toBeGreaterThanOrEqual(4.5);
  for (const page of [...LIGHT, tintOf(flood)]) expect(contrast(link[0], page), `link on ${page}`).toBeGreaterThanOrEqual(4.5);
  for (const page of DARK) expect(contrast(link[1], page), `link on ${page}`).toBeGreaterThanOrEqual(4.5);
});

test('the Gharials have a border that shows their highlighted row on a dark card', () => {
  const border = themeOf('Guwahati Gharials')['--dark-border'];
  expect(border).toBe('#c6f432');
  for (const colour of ['#15171e', lookOf('Guwahati Gharials').flood]) {
    expect(contrast(border, colour)).toBeGreaterThanOrEqual(3);
  }
  expect(themeOf('Kolkata Comets')['--dark-border']).toBe('transparent');
});

test('the theme gives every colour a value', () => {
  expect(Object.values(themeOf('Kolkata Comets'))).not.toContain(undefined);
  expect(themeOf(undefined)['--flood']).toBe(lookOf('an unknown team').flood);
});
