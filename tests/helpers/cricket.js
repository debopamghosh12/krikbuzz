// Shared teams and shortcuts for the engine tests.
import { applyBall, createMatch } from '../../server/engine/match.js';

export const COMETS = {
  name: 'Kolkata Comets',
  players: ['V. Rao', 'K. Menon', 'S. Nair', 'I. Khan', 'P. Sen', 'T. Bose',
    'C1', 'C2', 'C3', 'C4', 'C5'],
};
export const MARINERS = {
  name: 'Mumbai Mariners',
  players: ['G. Iyer', 'R. Roy', 'M3', 'M4', 'M5', 'M6',
    'S. Pillai', 'A. Das', 'M9', 'M10', 'M11'],
};

export const newMatch = () => createMatch([COMETS, MARINERS]);
export const current = (state) => state.innings.at(-1);

// Fills in everything not mentioned: a dot ball with no extras.
export function delivery({ extras, ...rest }) {
  return {
    batter_runs: 0,
    wicket: null,
    next_batter: null,
    ...rest,
    extras: { wides: 0, no_balls: 0, byes: 0, leg_byes: 0, ...extras },
  };
}

// Players 7 to 11 bowl in turn, which gives each of them exactly 4 legal overs.
export function bowlerFor(state) {
  const innings = current(state);
  const team = state.teams.find((t) => t.name === innings.bowling_team);
  return team.players[6 + (Math.floor(innings.legal_balls / 6) % 5)];
}

// Bowls each described ball with the right bowler for the over.
export function bowl(state, ...balls) {
  for (const ball of balls) {
    state = applyBall(state, delivery({ bowler: bowlerFor(state), ...ball }));
  }
  return state;
}

export const dots = (count) => Array.from({ length: count }, () => ({}));

// Bowls the striker out and sends in the next player on the team sheet.
export function bowlOutStriker(state) {
  const innings = current(state);
  const team = state.teams.find((t) => t.name === innings.batting_team);
  return bowl(state, {
    wicket: { kind: 'bowled', player_out: innings.striker, fielder: null },
    next_batter: team.players[innings.batting.length] ?? null,
  });
}
