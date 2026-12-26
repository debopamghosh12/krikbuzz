import { useState } from 'react';
import Badge from './Badge.jsx';
import Summary from './Summary.jsx';
import { summaryKey } from './summaryState.js';

// One innings at a time: the one being played, until the user picks the other.
export default function Scorecard({ match, summaries }) {
  const { teams, run_id: runId, innings: current, result } = match;
  const scene = `${runId}-${current}`;
  const [choice, setChoice] = useState({ scene, innings: current });
  const shown = choice.scene === scene ? choice.innings : current; // a new innings starts afresh
  const innings = match.scorecard.innings[shown - 1];
  const summary = summaries[summaryKey({ run_id: runId, innings: shown })];
  return (
    <section className="innings">
      <div className="switch" role="group" aria-label="Innings">
        {teams.map((team, i) => {
          const { runs, wickets } = match.scorecard.innings[i] ?? {};
          return (
            <button
              key={team}
              type="button"
              aria-pressed={shown === i + 1}
              onClick={() => setChoice({ scene, innings: i + 1 })}
            >
              {team} <b>{runs === undefined ? 'Yet to bat' : `${runs}/${wickets}`}</b>
            </button>
          );
        })}
      </div>
      <h2>
        <span><Badge team={teams[shown - 1]} solid /> {teams[shown - 1]}</span>
        {innings && <small>{innings.runs}/{innings.wickets} ({innings.overs} ov)</small>}
      </h2>
      {summary && <Summary summary={summary} />}
      {innings
        ? <Innings innings={innings} isNow={current === shown && !result} />
        : <p className="empty">Yet to bat. Their innings starts when this one ends.</p>}
    </section>
  );
}

function Innings({ innings, isNow }) {
  const { batting, bowling, extras, fall_of_wickets: falls } = innings;
  return (
    <>
      <table className="figures">
        <caption className="visually-hidden">{innings.batting_team} batting</caption>
        <Head cells={[['Batter'], ['R', 'Runs'], ['B', 'Balls'], ['4s', 'Fours'], ['6s', 'Sixes'], ['SR', 'Strike rate']]} />
        <tbody>
          {batting.map((b) => (
            <tr key={b.name} className={isNow && !b.out ? 'now' : undefined}>
              <th scope="row">{b.name}<small>{b.out ? b.dismissal ?? 'out' : 'not out'}</small></th>
              <td><b>{b.runs}</b></td>
              <td>{b.balls}</td>
              <td>{b.fours}</td>
              <td>{b.sixes}</td>
              <td>{b.strike_rate.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="extras">
        <b>Extras {extras.total}</b> (wides {extras.wides}, no-balls {extras.no_balls}, byes {extras.byes},
        leg-byes {extras.leg_byes})
      </p>

      {bowling.length > 0 ? (
        <table className="figures">
          <caption className="visually-hidden">{innings.bowling_team} bowling</caption>
          <Head cells={[['Bowler'], ['O', 'Overs'], ['R', 'Runs'], ['W', 'Wickets'], ['Econ', 'Economy']]} />
          <tbody>
            {bowling.map((b) => (
              <tr key={b.name}>
                <th scope="row">{b.name}</th>
                <td>{b.overs}</td>
                <td>{b.runs}</td>
                <td><b>{b.wickets}</b></td>
                <td>{b.economy.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="empty">Nobody has bowled yet.</p>}

      <h3>Fall of wickets</h3>
      {falls.length === 0 && <p>None yet.</p>}
      <ul className="falls">
        {falls.map((f) => (
          <li key={f.wicket}><b>{f.runs}/{f.wicket}</b> {f.player} ({f.overs})</li>
        ))}
      </ul>
    </>
  );
}

// cells: [short text, full name for screen readers]
function Head({ cells }) {
  return (
    <thead>
      <tr>
        {cells.map(([text, full]) => (
          <th key={text} scope="col">{full ? <abbr title={full}>{text}</abbr> : text}</th>
        ))}
      </tr>
    </thead>
  );
}
