// The questions we can answer. Each query reads the stored scorecard and fills
// in a fixed sentence. This is the only place where an answer gets its numbers,
// and no AI is involved, so a number cannot be invented.
import { count, wicketText, whatHappened, factsOf } from '../commentary/facts.js';
import { wordsToDigits } from '../numbers.js';
import { hindiOver } from './hindi.js';
import { findPlayer } from './players.js';

export const REFUSAL = "I can only answer from this match's scorecard. You can ask about the score, "
  + "the top scorer, a player's batting or bowling, the run rate, the target, extras, wickets or an over.";

// query: { name, innings: 1 | 2 | null, player: text | null }
// context: { detail (SPEC B4), balls (this run's, in order), teams (with players), question }
// Returns { source, text }.
export function runQuery(query, context) {
  const { detail } = context;
  if (query.name === 'unsupported') return refuse(REFUSAL);
  if (query.innings > detail.innings) {
    return { source: query.name, text: 'The second innings has not started yet.' };
  }
  const answer = QUERIES[query.name](context, query);
  return typeof answer === 'string' ? { source: query.name, text: answer } : answer;
}

const refuse = (text) => ({ source: 'refused', text });

const QUERIES = {
  score({ detail }, { innings }) {
    const chosen = inningsOf(detail, innings);
    const text = `${chosen.batting_team} ${isOver(detail, chosen) ? 'made' : 'are'} ${scoreText(chosen)}.`;
    if (detail.result) return `${text} ${detail.result.text}.`;
    return chosen.innings === 2 ? `${text} The target is ${detail.target}.` : text;
  },

  top_scorer({ detail }, { innings }) {
    const batters = started(detail, innings).flatMap((i) => i.batting);
    const most = Math.max(...batters.map((b) => b.runs));
    if (most === 0) return 'No batter has scored a run yet.';
    const top = batters.filter((b) => b.runs === most);
    if (top.length === 1) return `${top[0].name} is the top scorer${where(innings)} with ${count(most, 'run')} off ${count(top[0].balls, 'ball')}.`;
    return `${names(top)} are the joint top scorers${where(innings)} with ${count(most, 'run')} each.`;
  },

  batter_stats: (context, { player }) => aboutPlayer(context, player, (name) => {
    const batter = context.detail.scorecard.innings.flatMap((i) => i.batting).find((b) => b.name === name);
    if (!batter) return `${name} has not batted in this match.`;
    const { runs, balls, fours, sixes, strike_rate, dismissal } = batter;
    return `${name} has made ${count(runs, 'run')} off ${count(balls, 'ball')}, with ${count(fours, 'four')} `
      + `and ${sixes} ${sixes === 1 ? 'six' : 'sixes'}. Strike rate ${strike_rate}. `
      + `${dismissal ? `Out: ${dismissal}` : 'Not out'}.`;
  }),

  bowler_stats: (context, { player }) => aboutPlayer(context, player, (name) => {
    const bowler = context.detail.scorecard.innings.flatMap((i) => i.bowling).find((b) => b.name === name);
    if (!bowler) return `${name} has not bowled in this match.`;
    return `${name} has ${figures(bowler)}. Economy ${bowler.economy}.`;
  }),

  best_bowler({ detail }, { innings }) {
    const bowlers = started(detail, innings).flatMap((i) => i.bowling);
    const wickets = Math.max(0, ...bowlers.map((b) => b.wickets));
    if (wickets === 0) return 'No bowler has taken a wicket yet.';
    const withMost = bowlers.filter((b) => b.wickets === wickets);
    const runs = Math.min(...withMost.map((b) => b.runs));
    const best = withMost.filter((b) => b.runs === runs);
    if (best.length === 1) return `${best[0].name} has the best bowling figures${where(innings)}: ${figures(best[0])}.`;
    return `${names(best)} share the best bowling figures${where(innings)}: ${count(wickets, 'wicket')} for ${count(runs, 'run')} each.`;
  },

  run_rate({ detail }, { innings }) {
    const chosen = inningsOf(detail, innings);
    if (chosen.legal_balls === 0) return `${chosen.batting_team} have not faced a legal ball yet, so there is no run rate.`;
    const verb = isOver(detail, chosen) ? 'scored' : 'are scoring';
    return `${chosen.batting_team} ${verb} at ${chosen.run_rate} runs an over (${scoreText(chosen)}).`;
  },

  target_and_required({ detail }) {
    if (detail.innings === 1) return 'There is no target yet: the first innings is still being played.';
    const { batting_team, runs, legal_balls } = detail.scorecard.innings[1];
    if (detail.result) return `The target was ${detail.target}. ${detail.result.text}.`;
    const needed = detail.target - runs;
    const left = 120 - legal_balls;
    const rate = Math.round((needed * 600) / left) / 100;
    return `The target is ${detail.target}. ${batting_team} need ${count(needed, 'run')} from ${count(left, 'ball')}, `
      + `a required rate of ${rate}.`;
  },

  current_players({ detail }) {
    if (detail.result) return `Nobody is batting: the match is over. ${detail.result.text}.`;
    const { striker, non_striker, bowler } = inningsOf(detail, null);
    const batting = `${striker} is on strike and ${non_striker} is at the other end.`;
    return bowler ? `${batting} ${bowler} bowled the last ball.` : `${batting} No ball has been bowled in this innings yet.`;
  },

  last_ball({ detail, balls }) {
    const ball = balls.at(-1);
    if (!ball) return NO_BALL;
    const { over, score, bowler, batter, innings, wicket } = ball;
    const what = whatHappened(factsOf(ball));
    return `Last ball, in over ${over}: ${bowler} to ${batter}${what ? `, ${what}` : ''}. `
      + `${wicket ? `${wicketText(wicket)}. ` : ''}`
      + `${detail.teams[innings - 1]} ${score.runs}/${score.wickets} after ${score.overs} overs.`;
  },

  last_over({ detail, balls }) {
    // The newest ball's over is finished if the match has moved past it.
    const ball = balls.at(-1);
    const movedOn = detail.result || ball?.innings !== detail.innings || ball?.over !== detail.over;
    const last = movedOn ? ball : balls.findLast((b) => b.over !== ball.over || b.innings !== ball.innings);
    if (!last) return 'No over has been finished yet.';
    return overText(detail, balls, last.innings, last.over);
  },

  over_summary({ detail, balls, question }, { innings }) {
    const over = overIn(question);
    if (over === null) return 'Which over do you mean? For example: "What happened in over 3?"';
    return overText(detail, balls, innings ?? detail.innings, over);
  },

  extras: ({ detail }, { innings }) => started(detail, innings).map(({ batting_team, extras }) => {
    const { wides, no_balls, byes, leg_byes, total } = extras;
    if (total === 0) return `${batting_team} have had no extras.`;
    return `${batting_team} have had ${count(total, 'extra')}: ${count(wides, 'wide')}, ${count(no_balls, 'no-ball')}, `
      + `${count(byes, 'bye')} and ${count(leg_byes, 'leg bye')}.`;
  }).join(' '),

  boundaries: ({ detail }, { innings }) => started(detail, innings).map(({ batting_team, batting }) => {
    const sum = (field) => batting.reduce((total, batter) => total + batter[field], 0);
    return `${batting_team} have hit ${count(sum('fours'), 'four')} and ${sum('sixes')} ${sum('sixes') === 1 ? 'six' : 'sixes'}.`;
  }).join(' '),

  wickets: ({ detail }, { innings }) => started(detail, innings).map(({ batting_team, fall_of_wickets: fallen }) => {
    if (fallen.length === 0) return `${batting_team} have not lost a wicket.`;
    const list = fallen.map((w) => `${w.player} (${w.runs}/${w.wicket}, ${w.overs} overs)`).join(', ');
    return `${batting_team} have lost ${count(fallen.length, 'wicket')}: ${list}.`;
  }).join(' '),

  result: ({ detail }) => (detail.result
    ? `${detail.result.text}.`
    : 'There is no result yet: the match is still being played.'),
};

export const QUERY_NAMES = Object.keys(QUERIES);
// Only these read context.balls.
export const BALL_QUERIES = ['last_ball', 'last_over', 'over_summary'];
const NO_BALL = 'No ball has been bowled yet.';

// ---- Pieces of answers ----

function aboutPlayer({ teams }, asked, describe) {
  if (!asked) return refuse('Which player do you mean? Please give a name.');
  const { player, problem } = findPlayer(asked, teams.flatMap((team) => team.players));
  return problem ? refuse(problem) : describe(player);
}

function overText(detail, balls, innings, over) {
  const inOver = balls.filter((b) => b.innings === innings && b.over === over);
  const team = detail.teams[innings - 1];
  if (inOver.length === 0) return `Over ${over} with ${team} batting has not been bowled.`;
  const inProgress = !detail.result && innings === detail.innings && over === detail.over;
  const runs = inOver.reduce((total, ball) => total + ball.runs, 0);
  const wickets = inOver.filter((ball) => ball.wicket).length;
  const list = inOver.map((ball) => {
    const what = whatHappened(factsOf(ball));
    return ball.wicket ? `WICKET${what ? ` and ${what}` : ''}` : what;
  });
  return `Over ${over}${inProgress ? ' so far' : ''}, ${inOver[0].bowler} bowling to ${team}: `
    + `${count(runs, 'run')} and ${count(wickets, 'wicket')} (${list.join(', ')}).`;
}

// The over number comes from the question itself, not from the AI.
function overIn(question) {
  const text = wordsToDigits(question.toLowerCase());
  const [, a, b] = /\bover (?:number |no\.? ?)?(\d+)\b|\b(\d+)th over\b/.exec(text) ?? [];
  const over = Number(a ?? b ?? hindiOver(question));
  return over >= 1 && over <= 20 ? over : null;
}

const inningsOf = (detail, innings) => detail.scorecard.innings[(innings ?? detail.innings) - 1];
const started = (detail, innings) => (innings ? [inningsOf(detail, innings)] : detail.scorecard.innings);
const isOver = (detail, { innings }) => detail.result !== null || innings < detail.innings;
const scoreText = ({ runs, wickets, overs }) => `${runs}/${wickets} after ${overs} overs`;
const figures = ({ wickets, runs, overs }) => `${count(wickets, 'wicket')} for ${count(runs, 'run')} in ${overs} overs`;
const where = (innings) => (innings ? ` of innings ${innings}` : ' of the match');
const names = (people) => {
  const all = people.map((p) => p.name);
  return `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
};
