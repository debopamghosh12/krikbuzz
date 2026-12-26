// Picks what the summary of an innings says: its total and three highlights.
// This is code, not AI. The AI may only word these facts, one line for each.
import { count } from '../commentary/facts.js';

// innings: one of scorecard.innings (SPEC B4). balls: its balls (SPEC B2).
// Returns four facts, the total first. A fact is { data, template }: the data
// goes to the AI, and the template is shown if the AI has no good line for it.
export function summaryFacts(innings, balls) {
  return [total(innings), topScorer(innings), bestBowler(innings), biggestOver(balls)];
}

function total({ batting_team: team, runs, wickets, overs, run_rate }) {
  const score = wickets === 10 ? `${runs} all out` : `${runs}/${wickets}`;
  return {
    data: { about: 'total', team, runs, wickets, overs, run_rate },
    template: `${team} made ${score} in ${overs} overs, at ${run_rate} runs an over.`,
  };
}

function topScorer({ batting }) {
  const [{ name: batter, runs, balls, fours, sixes }] = [...batting]
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  return {
    data: { about: 'top_scorer', batter, runs, balls, fours, sixes },
    template: `${batter} made the most runs: ${runs} off ${count(balls, 'ball')}, `
      + `with ${count(fours, 'four')} and ${sixes} ${sixes === 1 ? 'six' : 'sixes'}.`,
  };
}

function bestBowler({ bowling }) {
  const [{ name: bowler, wickets, runs, overs }] = [...bowling]
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || b.legal_balls - a.legal_balls);
  return {
    data: { about: 'best_bowler', bowler, wickets, runs, overs },
    template: `${bowler} had the best bowling figures: ${count(wickets, 'wicket')} for ${count(runs, 'run')} in ${overs} overs.`,
  };
}

function biggestOver(balls) {
  const overs = new Map();
  for (const { over, runs } of balls) overs.set(over, (overs.get(over) ?? 0) + runs);
  const [[over, runs]] = [...overs].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const { bowler } = balls.find((ball) => ball.over === over);
  return {
    data: { about: 'biggest_over', over, runs, bowler },
    template: `Over ${over}, bowled by ${bowler}, brought ${count(runs, 'run')}. No other over had more.`,
  };
}
