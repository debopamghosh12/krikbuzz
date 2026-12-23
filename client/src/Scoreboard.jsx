import { groupByOver } from './matchState.js';

export default function Scoreboard({ match, balls }) {
  const { teams, batting_team, score, target, result } = match;
  return (
    <section className="card">
      <h2>{teams.join(' v ')}</h2>
      <p>{batting_team}</p>
      <p className="score">
        {score.runs}/{score.wickets} <small>({score.overs} overs)</small>
      </p>
      <p>
        Run rate {score.run_rate.toFixed(2)}
        {target !== null && ` · Target ${target}`}
      </p>
      {result && <p className="result">{result.text}</p>}

      <h3>Ball by ball, newest first</h3>
      {balls.length === 0 && <p>Waiting for the first ball…</p>}
      {groupByOver(balls).map((over) => (
        <div key={over.key} className="over">
          <h4>Innings {over.innings}, over {over.over}</h4>
          <ol className="balls">
            {over.balls.map((ball) => (
              <li key={ball.seq} data-seq={ball.seq} className={ball.wicket ? 'wicket' : undefined}>
                {ballLabel(ball)}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}

// Short scorecard text: "4", "W", "1wd", "5nb", "2lb".
function ballLabel({ runs, extras, wicket }) {
  if (wicket) return runs > 0 ? `W+${runs}` : 'W';
  if (extras.wides) return `${runs}wd`;
  if (extras.no_balls) return `${runs}nb`;
  if (extras.byes) return `${runs}b`;
  if (extras.leg_byes) return `${runs}lb`;
  return String(runs);
}
