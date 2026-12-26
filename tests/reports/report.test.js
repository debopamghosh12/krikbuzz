// Every name and number in a report, checked against the scorecard. The
// expected values are worked out here, not with the code that writes reports.
import { describe, expect, it } from 'vitest';
import { matchView } from '../../server/engine/views.js';
import { reportFacts } from '../../server/reports/facts.js';
import { writeReport } from '../../server/reports/report.js';
import { TEAMS, teamsOfScript } from '../../server/simulator/fixtures.js';
import { oneTo, playScript } from '../helpers/simulators.js';

function played(script) {
  const { balls, state } = playScript(script, teamsOfScript(script));
  const match = matchView(state);
  return { balls, match, report: writeReport(reportFacts(match, balls)) };
}

// Each pattern reads one claim out of the text, and checks it.
function claims({ match, balls }) {
  const [first, second] = match.scorecard.innings;
  const batters = [first, second].flatMap((innings) => innings.batting);
  const bowlers = [first, second].flatMap((innings) => innings.bowling);
  const mostRuns = Math.max(...batters.map((b) => b.runs));
  const bestFigures = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const overRuns = {};
  for (const ball of balls) {
    const key = `${ball.bowler}/${ball.over}/${match.teams[ball.innings - 1]}`;
    overRuns[key] = (overRuns[key] ?? 0) + ball.runs;
  }
  const inningsOf = (team) => (team === first.batting_team ? first : second);
  const { winner } = match.result;
  const loser = match.teams.find((team) => team !== winner);
  const margin = match.result.text.split(' won by ')[1];
  const wicketsLeft = 10 - second.wickets;
  const ballsLeft = 120 - second.legal_balls;
  const T = '(\\w+ \\w+)'; // a team
  const P = '([A-Z]\\. \\w+)'; // a player
  const own = "(?:'s|')";
  const scoreOf = (team) => `${inningsOf(team).runs}/${inningsOf(team).wickets}`;
  return [
    [`${P} top-scored with (\\d+) off (\\d+) balls?`, (name, runs, faced) => {
      expect(+runs).toBe(mostRuns);
      expect(batters.find((b) => b.name === name)).toMatchObject({ runs: +runs, balls: +faced });
    }],
    [`Nobody made more than ${P}${own} (\\d+) off (\\d+) balls?`, (name, runs, faced) => {
      expect(+runs).toBe(mostRuns);
      expect(batters.find((b) => b.name === name)).toMatchObject({ runs: +runs, balls: +faced });
    }],
    [`${P} had the best bowling figures, (\\d+) for (\\d+)`, (name, wickets, runs) => {
      expect([+wickets, +runs]).toEqual([bestFigures.wickets, bestFigures.runs]);
      expect(bowlers.find((b) => b.name === name)).toMatchObject({ wickets: +wickets, runs: +runs });
    }],
    [`no bowler did better than ${P}${own} (\\d+) for (\\d+)`, (name, wickets, runs) => {
      expect([+wickets, +runs]).toEqual([bestFigures.wickets, bestFigures.runs]);
      expect(bowlers.find((b) => b.name === name)).toMatchObject({ wickets: +wickets, runs: +runs });
    }],
    [`(The biggest over was|No over cost more than) ${P}${own} over (\\d+): ${T} took (\\d+) runs? from it`, (how, name, over, team, runs) => {
      const most = Math.max(...Object.values(overRuns));
      expect(+runs).toBe(most);
      expect(overRuns[`${name}/${over}/${team}`]).toBe(most);
      const sharers = Object.values(overRuns).filter((n) => n === most).length;
      expect(how === 'The biggest over was').toBe(sharers === 1);
    }],
    // The kinds of match: headline or first sentence.
    [`Nothing between ${T} and ${T}`, (a, b) => { expect([a, b]).toEqual(match.teams); expect(winner).toBeNull(); }],
    [`${T} made (\\d+/\\d+), and ${T} finished level on (\\d+/\\d+)`, (a, scoreA, b, scoreB) => {
      expect([scoreA, scoreB]).toEqual([scoreOf(a), scoreOf(b)]);
      expect(first.runs).toBe(second.runs);
    }],
    [`${T} scrape home by (\\d+ wickets?)`, (team, by) => expect([team, by]).toEqual([winner, margin])],
    [`Chasing (\\d+), ${T} got there with (\\d+) wickets? and (\\d+) balls? left`, (target, team, wickets, left) => {
      expect([+target, team, +wickets, +left]).toEqual([first.runs + 1, winner, wicketsLeft, ballsLeft]);
    }],
    [`${T} hold on to win by (\\d+ runs?)`, (team, by) => expect([team, by]).toEqual([winner, margin])],
    [`${T} needed (\\d+) and ended on (\\d+/\\d+), just (\\d+ runs?) behind`, (team, target, score, by) => {
      expect([team, +target, score, by]).toEqual([loser, first.runs + 1, scoreOf(loser), margin]);
    }],
    [`${T} all out for (\\d+)`, (team, runs) => {
      expect([team, +runs, inningsOf(team).wickets]).toEqual([loser, inningsOf(loser).runs, 10]);
    }],
    [`${T} lost all 10 wickets in ([\\d.]+) overs, and ${T} won by (\\d+ \\w+)`, (team, overs, other, by) => {
      expect([team, overs, other, by]).toEqual([loser, inningsOf(loser).overs, winner, margin]);
    }],
    [`${T} cruise past ${T}`, (a, b) => expect([a, b]).toEqual([winner, loser])],
    [`It was never close: ${T} made (\\d+/\\d+) to ${T}${own} (\\d+/\\d+), and won by (\\d+ \\w+)`, (a, scoreA, b, scoreB, by) => {
      expect([a, scoreA, b, scoreB, by]).toEqual([winner, scoreOf(winner), loser, scoreOf(loser), margin]);
    }],
    [`${T} chase down (\\d+)`, (team, target) => expect([team, +target]).toEqual([winner, first.runs + 1])],
    [`${T} passed ${T}${own} (\\d+/\\d+) with (\\d+) wickets? and (\\d+) balls? to spare`, (a, b, score, wickets, left) => {
      expect([a, b, score, +wickets, +left]).toEqual([winner, loser, scoreOf(loser), wicketsLeft, ballsLeft]);
    }],
    [`${T} defend (\\d+)`, (team, runs) => expect([team, +runs]).toEqual([winner, first.runs])],
    [`${T} replied with (\\d+/\\d+), which left them (\\d+ runs?) short`, (team, score, by) => {
      expect([team, score, by]).toEqual([loser, scoreOf(loser), margin]);
    }],
  ];
}

it.each(oneTo(12))('script %i: every name and number is right', (script) => {
  const { match, balls, report } = played(script);
  const check = claims({ match, balls });
  // Read out every claim. Nothing with a name or number in it may be left over.
  const readAll = (text) => check.reduce((rest, [pattern, verify]) => rest.replace(new RegExp(pattern, 'g'), (_all, ...found) => {
    verify(...found.slice(0, -2));
    return '';
  }), text);
  expect(readAll(report.headline)).toBe('');
  expect(readAll(report.text)).toMatch(/^[., ]*(and[., ]*)*$/);
  const sentences = report.text.match(/[a-z0-9]\.(?= |$)/g);
  expect(sentences).toHaveLength(3);
  expect(played(script).report).toEqual(report); // the same again
});

it('the tie, written by hand', () => {
  expect(played(5).report).toEqual({
    kind: 'tie',
    headline: 'Nothing between Guwahati Gharials and Mumbai Mariners',
    text: 'Guwahati Gharials made 165/5, and Mumbai Mariners finished level on 165/2. '
      + 'H. Desai top-scored with 79 off 64 balls, and K. Phukan had the best bowling figures, 1 for 15. '
      + "The biggest over was F. Ansari's over 10: Guwahati Gharials took 17 runs from it.",
  });
});

it('the 12 scripts use every kind of report', () => {
  const kinds = new Set(oneTo(12).map((script) => played(script).report.kind));
  expect([...kinds].sort()).toEqual(
    ['big win', 'chase', 'close chase', 'close defence', 'collapse', 'defence', 'tie'],
  );
});

describe('a shared first place', () => {
  const batter = (name, runs) => ({ name, runs, balls: 10 });
  const bowler = (name) => ({ name, runs: 20, wickets: 2 });
  const innings = (runs, names) => ({
    runs, wickets: 3, overs: '20.0', legal_balls: 120,
    batting: names.map((name) => batter(name, 30)), bowling: [bowler(`${names[0]}s`)],
  });
  it('is not given to one player', () => {
    const teams = TEAMS.slice(0, 2).map((team) => team.name);
    const result = { winner: teams[0], text: '' };
    const ball = (over) => ({ innings: 1, over, runs: 6, bowler: 'X. Yz' });
    const facts = reportFacts({ teams, result, scorecard: { innings: [innings(150, ['A. B']), innings(130, ['C. D'])] } }, [ball(1), ball(2)]);
    expect(writeReport(facts).text).toMatch(/Nobody made more than .* no bowler did better than .* No over cost more than /);
  });
});
