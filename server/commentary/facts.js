// What a commentary line may be about: the data of one ball and nothing else.
import { createHash } from 'node:crypto';

// ball: the SPEC B2 fields that come from the engine.
export function factsOf(ball) {
  const { over, bowler, batter, runs, batter_runs, extras, wicket, score } = ball;
  return {
    over,
    bowler,
    batter,
    runs, // all runs from the ball
    batter_runs, // the part of them that came off the bat
    extras: Object.fromEntries(['wides', 'no_balls', 'byes', 'leg_byes']
      .filter((type) => extras[type] > 0).map((type) => [type, extras[type]])),
    wicket: wicket && { kind: wicket.kind, player_out: wicket.player_out, fielder: wicket.fielder },
    score: `${score.runs}/${score.wickets}`,
    overs: score.overs,
  };
}

// The same facts and the same prompt always give the same hash.
export function hashOf(facts, promptVersion) {
  return createHash('sha256').update(`${promptVersion}:${JSON.stringify(facts)}`).digest('hex');
}

// The line we show until, or instead of, an AI line.
export function templateLine(facts) {
  const { bowler, batter, wicket, score } = facts;
  const what = whatHappened(facts);
  const parts = [`${bowler} to ${batter}${what ? `: ${what}` : ''}.`];
  if (wicket) parts.push(`${wicketText(wicket)}.`);
  return `${parts.join(' ')} ${score}.`;
}

// "FOUR", "no-ball and 2 runs", or nothing for a wicket without runs.
export function whatHappened({ batter_runs, extras, wicket }) {
  const parts = [];
  if (extras.wides) parts.push(extras.wides === 1 ? 'wide' : `${extras.wides} wides`);
  if (extras.no_balls) parts.push('no-ball');
  if (batter_runs === 4) parts.push('FOUR');
  else if (batter_runs === 6) parts.push('SIX');
  else if (batter_runs > 0) parts.push(count(batter_runs, 'run'));
  if (extras.byes) parts.push(count(extras.byes, 'bye'));
  if (extras.leg_byes) parts.push(count(extras.leg_byes, 'leg bye'));
  if (parts.length === 0 && !wicket) return 'no run';
  return parts.join(' and ');
}

export function wicketText({ kind, player_out, fielder }) {
  switch (kind) {
    case 'caught': return `${player_out} is caught by ${fielder}`;
    case 'stumped': return `${player_out} is stumped by ${fielder}`;
    case 'run_out': return `${player_out} is run out by ${fielder}`;
    default: return `${player_out} is ${kind}`; // bowled or lbw
  }
}

export const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
