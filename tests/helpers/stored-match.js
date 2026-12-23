// Plays chosen deliveries through the real database code, without the clock.
import { findMatch, loadMatch } from '../../server/db/store.js';
import { playDelivery, withActiveRun } from '../../server/simulator/play.js';
import { bowlerFor, current, delivery } from './cricket.js';

export async function addMatch(pool, id, teams) {
  await pool.query('INSERT INTO matches (id, teams) VALUES ($1, $2)', [id, JSON.stringify(teams)]);
}

// Each ball is a description for `delivery`, or a function of the match state
// that returns one. The bowler is filled in if it is not given.
// Returns the stored balls.
export async function playBalls(pool, matchId, balls) {
  const client = await pool.connect();
  try {
    let match = await loadMatch(client, await findMatch(client, matchId));
    const stored = [];
    for (const ball of balls) {
      match = withActiveRun(match);
      const what = typeof ball === 'function' ? ball(match.state) : ball;
      const full = delivery({ bowler: bowlerFor(match.state), ...what });
      const played = await playDelivery(client, match, full);
      match = played.match;
      stored.push(played.ball);
    }
    return stored;
  } finally {
    client.release(true); // close it, as saveBall asks after an error
  }
}

export function strikerBowled(state) {
  const innings = current(state);
  const { players } = state.teams.find((team) => team.name === innings.batting_team);
  return {
    wicket: { kind: 'bowled', player_out: innings.striker, fielder: null },
    next_batter: players[innings.batting.length] ?? null,
  };
}

export const allOut = Array(10).fill(strikerBowled);

// The shortest possible run, 11 balls: all out for 0, then 1 run wins it.
export const SHORT_RUN = [...allOut, { batter_runs: 1 }];
