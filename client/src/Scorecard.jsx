import Summary from './Summary.jsx';
import { summaryKey } from './summaryState.js';

// Both innings in full.
export default function Scorecard({ match, summaries }) {
  const { teams, innings: current, result } = match;
  return teams.map((team, index) => {
    const innings = match.scorecard.innings[index];
    const summary = summaries[summaryKey({ run_id: match.run_id, innings: index + 1 })];
    return (
      <section key={team} className="innings">
        <h2>
          {team}
          {innings && <small>{innings.runs}/{innings.wickets} ({innings.overs} ov)</small>}
        </h2>
        {summary && <Summary summary={summary} />}
        {innings
          ? <Innings innings={innings} isNow={current === index + 1 && !result} />
          : <p className="empty">Yet to bat. Their innings starts when this one ends.</p>}
      </section>
    );
  });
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
