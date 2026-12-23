// Decides what happens on each ball. Pure: the same seed, position and match
// state always give the same delivery, so a restart continues the same match.

// The 12 match scripts, played in rotation. Script 1 uses the first seed.
export const SCRIPT_SEEDS = [101, 202, 303, 404, 505, 606, 707, 808, 909, 1010, 1111, 1212];

const FIRST_BOWLER = 5; // players 6 to 11 bowl
const FIRST_TAIL_ENDER = 7; // players 8 to 11 are weak batters
const KEEPER = 2; // player 3 keeps wicket

// [weight, what happens]. Weights in a list do not need to add up to 100.
const SPECIALIST_BALLS = [
  [32, {}],
  [37, { batter_runs: 1 }],
  [7, { batter_runs: 2 }],
  [0.5, { batter_runs: 3 }],
  [11, { batter_runs: 4 }],
  [5, { batter_runs: 6 }],
  [3, { wides: 1 }],
  [0.4, { wides: 5 }],
  [0.4, { no_balls: 1 }],
  [0.2, { batter_runs: 4, no_balls: 1 }],
  [0.4, { byes: 1 }],
  [1.2, { leg_byes: 1 }],
  [4.6, 'wicket'],
];
const TAIL_BALLS = [
  [45, {}],
  [33, { batter_runs: 1 }],
  [5, { batter_runs: 2 }],
  [6, { batter_runs: 4 }],
  [2, { batter_runs: 6 }],
  [3, { wides: 1 }],
  [1, { leg_byes: 1 }],
  [9, 'wicket'],
];
const WICKETS = [
  [58, 'caught'],
  [20, 'bowled'],
  [10, 'lbw'],
  [7, 'run_out'],
  [5, 'stumped'],
];

// position: 0 for the first delivery of the match, 1 for the next, and so on.
export function nextDelivery(state, seed, position) {
  const random = seededRandom(seed * 10_000 + position);
  const innings = state.innings.at(-1);
  const batters = playersOf(state, innings.batting_team);
  const fielders = playersOf(state, innings.bowling_team);

  const isTailEnder = batters.indexOf(innings.striker) >= FIRST_TAIL_ENDER;
  const bowler = chooseBowler(innings, fielders.slice(FIRST_BOWLER), random);
  const event = pickWeighted(isTailEnder ? TAIL_BALLS : SPECIALIST_BALLS, random);
  if (event !== 'wicket') return delivery(bowler, event);

  const next_batter = batters[innings.batting.length] ?? null;
  const kind = pickWeighted(WICKETS, random);
  const player_out = innings.striker;
  switch (kind) {
    case 'caught':
      return delivery(bowler, {}, { kind, player_out, fielder: pick(fielders, random) }, next_batter);
    case 'stumped': {
      const wides = random() < 0.2 ? 1 : 0;
      const wicket = { kind, player_out, fielder: fielders[KEEPER] };
      return delivery(bowler, { wides }, wicket, next_batter);
    }
    case 'run_out': {
      const batter_runs = pick([0, 1], random);
      const wicket = {
        kind,
        player_out: pick([innings.striker, innings.non_striker], random),
        fielder: pick(fielders, random),
      };
      return delivery(bowler, { batter_runs }, wicket, next_batter);
    }
    default: // bowled or lbw
      return delivery(bowler, {}, { kind, player_out, fielder: null }, next_batter);
  }
}

function playersOf(state, teamName) {
  return state.teams.find((team) => team.name === teamName).players;
}

// Between overs, pick one of the least-used bowlers who did not bowl the last
// over. With 6 bowlers sharing 20 overs, nobody can be forced past 4.
function chooseBowler(innings, bowlers, random) {
  if (innings.deliveries_this_over > 0) return innings.bowler;
  const bowled = (name) => innings.bowling.find((b) => b.name === name)?.legal_balls ?? 0;
  const allowed = bowlers.filter((name) => name !== innings.bowler);
  const fewest = Math.min(...allowed.map(bowled));
  return pick(allowed.filter((name) => bowled(name) === fewest), random);
}

function delivery(bowler, runs, wicket = null, next_batter = null) {
  const { batter_runs = 0, wides = 0, no_balls = 0, byes = 0, leg_byes = 0 } = runs;
  return { bowler, batter_runs, extras: { wides, no_balls, byes, leg_byes }, wicket, next_batter };
}

function pick(list, random) {
  return list[Math.floor(random() * list.length)];
}

function pickWeighted(table, random) {
  let roll = random() * table.reduce((total, [weight]) => total + weight, 0);
  for (const [weight, value] of table) {
    roll -= weight;
    if (roll < 0) return value;
  }
  return table[0][1]; // only reachable through rounding
}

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
