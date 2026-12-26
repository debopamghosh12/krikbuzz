// Moves a stored match forward by one ball. `match` is what loadMatch returns.
import { saveBall } from '../db/store.js';
import { applyBall, createMatch } from '../engine/match.js';
import { currentOver } from '../engine/views.js';
import { teamsOfScript } from './fixtures.js';
import { SCRIPT_SEEDS } from './script.js';

// Returns the match unchanged while its run is in progress. Before the first
// ball, or after a result, returns it with the next run ready to start.
// Nothing is stored until that run's first ball is.
// teamVariety: whether a new run gets the teams of its script. Without it, the
// run gets the match's own teams. A run in progress always keeps its teams.
export function withActiveRun(match, teamVariety) {
  if (match.run && !match.state.result) return match;
  const run_id = match.run ? match.run.run_id + 1 : 1;
  const script_id = match.run ? (match.run.script_id % SCRIPT_SEEDS.length) + 1 : 1;
  const runTeams = teamVariety ? teamsOfScript(script_id) : null; // null in the database too
  const teams = runTeams ?? match.default_teams;
  return {
    ...match,
    teams,
    run: { run_id, script_id, start_seq: match.last_seq + 1, teams: runTeams },
    state: createMatch(teams),
  };
}

// Where the match is: every over before this one is finished, and so is this
// one if `finished` is true. match.run must not be null.
export function positionOf({ id, run, state }) {
  return {
    match_id: id,
    run_id: run.run_id,
    ...currentOver(state),
    finished: state.result !== null,
  };
}

// Applies the delivery and stores it. Returns the match after the ball, and the
// ball in the SPEC B2 shape.
export async function playDelivery(client, match, delivery) {
  const { id, run, last_seq } = match;
  const state = applyBall(match.state, delivery);
  const seq = last_seq + 1;
  const ball = await saveBall(client, {
    matchId: id,
    seq,
    run,
    delivery,
    outcome: state.last_ball, // from the innings it was bowled in, even if that just ended
    result: state.result,
  });
  return { match: { ...match, last_seq: seq, state }, ball };
}
