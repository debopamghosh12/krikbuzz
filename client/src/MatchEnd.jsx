// The end of a match fills the scoreboard: the winner in their own colour, or
// after a tie both teams side by side, each in theirs.
import Badge from './Badge.jsx';
import { themeOf } from './teams.js';

// isWaiting: online, so the next match starts with the next ball.
export default function MatchEnd({ match, isWaiting }) {
  const { teams, result, scorecard } = match;
  const scoreOf = (i) => {
    const { runs, wickets } = scorecard.innings[i];
    return `${runs}/${wickets}`;
  };
  const next = isWaiting && <span>Next match starting</span>;

  if (!result.winner) {
    return (
      <div className="match-end tie">
        {teams.map((team, i) => (
          <p key={team} className="half themed" style={themeOf(team)}>
            <Badge team={team} solid />
            <span className="end-name">{team}</span>
            <b>{scoreOf(i)}</b>
          </p>
        ))}
        <p className="tie-text"><b>{result.text}</b> {next}</p>
      </div>
    );
  }
  return (
    <div className="match-end">
      <Badge team={result.winner} solid />
      <p>
        <span className="end-name">{result.winner}</span>{' '}
        <b>{result.text.replace(`${result.winner} `, '')}</b>
      </p>
      <p className="end-scores">
        {teams.map((team, i) => <span key={team}>{team} <b>{scoreOf(i)}</b></span>)}
      </p>
      <p className="end-next">{next}</p>
    </div>
  );
}
