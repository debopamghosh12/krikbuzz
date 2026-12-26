import Badge from './Badge.jsx';
import { timeAgo } from './historyState.js';
import { themeOf } from './teams.js';

// A finished match on a card: both sides with their scores, the winner's in its
// own colour, and the result. run: an item of SPEC B19.
export default function MatchResult({ run: { teams, innings, result, finished_at: finishedAt } }) {
  return (
    <>
      {teams.map((team, i) => {
        const hasWon = !result.winner || result.winner === team; // after a tie, both
        return (
          <span key={team} className={`side themed ${hasWon ? 'won' : ''}`} style={themeOf(team)}>
            <Badge team={team} solid={hasWon} />
            <span className="side-name">{team}</span>{' '}
            <b>{innings[i].runs}/{innings[i].wickets}</b>{' '}
            <small>({innings[i].overs}<span className="visually-hidden"> overs</span>)</small>{' '}
          </span>
        );
      })}
      <span className="recent-result">
        <span>{result.text}</span> <small>{timeAgo(finishedAt, Date.now())}</small>
      </span>
    </>
  );
}
