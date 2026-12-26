// The six teams, and who plays whom in the 12 scripts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { findPlayer } from '../../server/ask/players.js';
import { isAbusive } from '../../server/chat/filter.js';
import { TEAMS, teamsOfScript } from '../../server/simulator/fixtures.js';
import { oneTo, playScript } from '../helpers/simulators.js';

const SCRIPTS = oneTo(12);
const PLAYERS = TEAMS.flatMap((team) => team.players);
const surname = (name) => name.split(' ')[1];

it('6 teams of 11, and script 1 has the two teams of migration 002', () => {
  expect(TEAMS.map((team) => team.players.length)).toEqual(Array(6).fill(11));
  const sql = readFileSync('server/db/migrations/002_seed_demo_match.sql', 'utf8');
  expect(teamsOfScript(1)).toEqual(JSON.parse(/'(\[[\s\S]*\])'/.exec(sql)[1]));
});

it('every team plays 4 matches and bats first in 2', () => {
  for (const team of TEAMS) {
    const fixtures = SCRIPTS.map(teamsOfScript).filter((teams) => teams.includes(team));
    expect([team.name, fixtures.length]).toEqual([team.name, 4]);
    expect(fixtures.filter(([first]) => first === team)).toHaveLength(2);
  }
});

it('the same two teams never meet twice in a row, also from script 12 to script 1', () => {
  const pairs = SCRIPTS.map((id) => teamsOfScript(id).map((team) => team.name).sort().join());
  pairs.forEach((pair, i) => expect(pair).not.toBe(pairs[(i + 1) % 12]));
});

it('every surname is unique, and not a typo away from another one', () => {
  expect(new Set(PLAYERS.map(surname)).size).toBe(66);
  for (const player of PLAYERS) expect(findPlayer(surname(player), PLAYERS)).toEqual({ player });
});

it('the chat filter allows every name', () => {
  for (const name of [...PLAYERS, ...TEAMS.map((team) => team.name)]) expect([name, isAbusive(name)]).toEqual([name, false]);
});

// Written down before the teams changed. The last column is a hash of the runs,
// extras, wicket and score of every ball.
it.each([
  [1, '155/5', '131/10', 247, 'first won by 24 runs', 'd11b164e6b54'],
  [2, '172/4', '155/4', 250, 'first won by 17 runs', '596f5d704849'],
  [3, '104/10', '105/1', 191, 'second won by 9 wickets', '1b2e3f380737'],
  [4, '89/10', '90/8', 172, 'second won by 2 wickets', 'f5b63e94a911'],
  [5, '165/5', '165/2', 249, 'Match tied', '6e70eee0326a'],
  [6, '136/8', '137/2', 221, 'second won by 8 wickets', 'a864eaf6aef4'],
  [7, '209/3', '150/9', 253, 'first won by 59 runs', '86eb7751df8a'],
  [8, '187/5', '142/5', 252, 'first won by 45 runs', '35d1d7ef39f1'],
  [9, '121/10', '120/5', 230, 'first won by 1 run', '589776237fc4'],
  [10, '200/4', '192/5', 251, 'first won by 8 runs', 'b28e2158905f'],
  [11, '133/5', '134/3', 212, 'second won by 7 wickets', '57431d5ae127'],
  [12, '144/6', '145/4', 224, 'second won by 6 wickets', 'd6b872ae2b4a'],
])('script %i gives the same match as before: %s and %s', (id, first, second, count, result, hash) => {
  const teams = teamsOfScript(id);
  const { balls, state } = playScript(id, teams);
  expect(state.innings.map((i) => `${i.runs}/${i.wickets}`)).toEqual([first, second]);
  expect(balls).toHaveLength(count);
  expect(state.result.text.replace(teams[0].name, 'first').replace(teams[1].name, 'second')).toBe(result);
  const all = createHash('sha256');
  for (const { runs, batter_runs, extras, wicket, score } of balls) {
    all.update(JSON.stringify([runs, batter_runs, extras, wicket?.kind ?? null, score.runs, score.wickets, score.overs]));
  }
  expect(all.digest('hex').slice(0, 12)).toBe(hash);
});
