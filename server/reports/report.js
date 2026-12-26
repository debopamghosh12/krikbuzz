// Writes the report of a finished match. No AI and no chance: the kind of match
// picks the sentences, and every name and number comes from reportFacts. So the
// same match always gives the same report.

// Checked from top to bottom: the first one that fits is the kind of the match.
const KINDS = [
  {
    kind: 'tie',
    fits: (f) => !f.winner,
    headline: (f) => `Nothing between ${f.teams[0]} and ${f.teams[1]}`,
    story: (f) => `${f.teams[0]} made ${score(f.first)}, and ${f.teams[1]} finished level on ${score(f.second)}.`,
  },
  {
    kind: 'close chase',
    fits: (f) => f.hasChased && (f.wicketsLeft <= 2 || f.ballsLeft <= 6),
    headline: (f) => `${f.winner} scrape home by ${count(f.wicketsLeft, 'wicket')}`,
    story: (f) => `Chasing ${f.first.runs + 1}, ${f.winner} got there with ${count(f.wicketsLeft, 'wicket')} and ${count(f.ballsLeft, 'ball')} left.`,
  },
  {
    kind: 'close defence',
    fits: (f) => !f.hasChased && f.runsShort <= 10,
    headline: (f) => `${f.winner} hold on to win by ${count(f.runsShort, 'run')}`,
    story: (f) => `${f.loser} needed ${f.first.runs + 1} and ended on ${score(f.second)}, just ${count(f.runsShort, 'run')} behind.`,
  },
  {
    kind: 'collapse',
    fits: (f) => inningsOf(f, f.loser).wickets === 10,
    headline: (f) => `${f.loser} all out for ${inningsOf(f, f.loser).runs}`,
    story: (f) => `${f.loser} lost all 10 wickets in ${inningsOf(f, f.loser).overs} overs, and ${f.winner} won by ${margin(f)}.`,
  },
  {
    kind: 'big win',
    fits: (f) => (f.hasChased ? f.wicketsLeft >= 8 : f.runsShort >= 40),
    headline: (f) => `${f.winner} cruise past ${f.loser}`,
    story: (f) => `It was never close: ${f.winner} made ${score(inningsOf(f, f.winner))} to ${own(f.loser)} ${score(inningsOf(f, f.loser))}, and won by ${margin(f)}.`,
  },
  {
    kind: 'chase',
    fits: (f) => f.hasChased,
    headline: (f) => `${f.winner} chase down ${f.first.runs + 1}`,
    story: (f) => `${f.winner} passed ${own(f.loser)} ${score(f.first)} with ${count(f.wicketsLeft, 'wicket')} and ${count(f.ballsLeft, 'ball')} to spare.`,
  },
  {
    kind: 'defence',
    fits: () => true,
    headline: (f) => `${f.winner} defend ${f.first.runs}`,
    story: (f) => `${f.loser} replied with ${score(f.second)}, which left them ${count(f.runsShort, 'run')} short.`,
  },
];

export function writeReport(facts) {
  const { kind, headline, story } = KINDS.find((k) => k.fits(facts));
  const text = [story(facts), players(facts), biggestOver(facts)].join(' ');
  return { kind, headline: headline(facts), text };
}

// With a shared first place, only say what is true of all who share it.
function players({ topScorers, bestBowlers }) {
  const [batter] = topScorers;
  const [bowler] = bestBowlers;
  const batting = topScorers.length === 1
    ? `${batter.name} top-scored with ${batter.runs} off ${count(batter.balls, 'ball')}`
    : `Nobody made more than ${own(batter.name)} ${batter.runs} off ${count(batter.balls, 'ball')}`;
  const figures = `${bowler.wickets} for ${bowler.runs}`;
  const bowling = bestBowlers.length === 1
    ? `${bowler.name} had the best bowling figures, ${figures}`
    : `no bowler did better than ${own(bowler.name)} ${figures}`;
  return `${batting}, and ${bowling}.`;
}

function biggestOver({ biggestOvers }) {
  const [{ team, over, bowler, runs }] = biggestOvers;
  return biggestOvers.length === 1
    ? `The biggest over was ${own(bowler)} over ${over}: ${team} took ${count(runs, 'run')} from it.`
    : `No over cost more than ${own(bowler)} over ${over}: ${team} took ${count(runs, 'run')} from it.`;
}

const inningsOf = (f, team) => (team === f.teams[0] ? f.first : f.second);
const margin = (f) => (f.hasChased ? count(f.wicketsLeft, 'wicket') : count(f.runsShort, 'run'));
const score = ({ runs, wickets }) => `${runs}/${wickets}`;
const own = (name) => (name.endsWith('s') ? `${name}'` : `${name}'s`);
const count = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
