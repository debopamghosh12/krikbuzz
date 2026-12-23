// Plays a whole match with seeded random balls, including rare ones.
// It only aims for variety. Realistic scores are the simulator's job.
import { applyBall, createMatch } from '../../server/engine/match.js';
import { COMETS, MARINERS, current, delivery } from './cricket.js';

// mulberry32: a tiny generator that gives the same numbers for the same seed.
function seededRandom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// Frozen objects throw when written to, so any mutation fails the test.
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

// Returns every delivery and the state after each one.
export function playRandomMatch(seed) {
  const random = seededRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const wicketChance = pick([0.02, 0.05, 0.15]); // some long innings, some collapses

  let state = deepFreeze(createMatch([COMETS, MARINERS]));
  const deliveries = [];
  const states = [];
  while (!state.result) {
    const ball = deepFreeze(randomDelivery(state, random, pick, wicketChance));
    state = deepFreeze(applyBall(state, ball));
    deliveries.push(ball);
    states.push(state);
  }
  return { deliveries, states, final: state };
}

function randomDelivery(state, random, pick, wicketChance) {
  const innings = current(state);
  const playersOf = (name) => state.teams.find((team) => team.name === name).players;
  const fielders = playersOf(innings.bowling_team);
  const bowler = chooseBowler(innings, fielders.slice(5), pick);

  if (random() >= wicketChance) return delivery({ bowler, ...pick(RUN_BALLS) });

  const next_batter = playersOf(innings.batting_team)[innings.batting.length] ?? null;
  const kind = pick(['bowled', 'lbw', 'caught', 'stumped', 'stumped off a wide', 'run_out']);
  if (kind === 'run_out') {
    const player_out = pick([innings.striker, innings.non_striker]);
    const wicket = { kind, player_out, fielder: pick(fielders) };
    return delivery({ bowler, ...pick(RUN_OUT_BALLS), wicket, next_batter });
  }
  const offWide = kind === 'stumped off a wide';
  const wicket = {
    kind: offWide ? 'stumped' : kind,
    player_out: innings.striker,
    fielder: ['bowled', 'lbw'].includes(kind) ? null : pick(fielders),
  };
  return delivery({ bowler, extras: { wides: offWide ? 1 : 0 }, wicket, next_batter });
}

// Six bowlers. Using the least-bowled one never runs out of legal choices.
function chooseBowler(innings, bowlers, pick) {
  if (innings.deliveries_this_over > 0) return innings.bowler;
  const bowled = (name) => innings.bowling.find((b) => b.name === name)?.legal_balls ?? 0;
  const allowed = bowlers.filter((name) => name !== innings.bowler);
  const fewest = Math.min(...allowed.map(bowled));
  return pick(allowed.filter((name) => bowled(name) === fewest));
}

const RUN_BALLS = [
  {}, {}, {}, {}, {}, {},
  { batter_runs: 1 }, { batter_runs: 1 }, { batter_runs: 1 }, { batter_runs: 1 },
  { batter_runs: 2 }, { batter_runs: 3 }, { batter_runs: 4 }, { batter_runs: 5 }, { batter_runs: 6 },
  { extras: { wides: 1 } }, { extras: { wides: 2 } }, { extras: { wides: 5 } },
  { extras: { byes: 1 } }, { extras: { byes: 4 } },
  { extras: { leg_byes: 1 } }, { extras: { leg_byes: 2 } },
  { extras: { no_balls: 1 } },
  { batter_runs: 1, extras: { no_balls: 1 } }, { batter_runs: 6, extras: { no_balls: 1 } },
  { extras: { no_balls: 1, byes: 1 } }, { extras: { no_balls: 1, leg_byes: 2 } },
];

const RUN_OUT_BALLS = [
  {}, { batter_runs: 1 }, { batter_runs: 2 },
  { extras: { wides: 1 } }, { extras: { wides: 2 } },
  { extras: { byes: 1 } }, { extras: { leg_byes: 1 } },
  { extras: { no_balls: 1 } }, { batter_runs: 1, extras: { no_balls: 1 } },
];
