import Scoreboard from './Scoreboard.jsx';
import { useLiveMatch } from './useLiveMatch.js';

const STATUS_TEXT = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  error: 'Disconnected',
};

export default function App() {
  const { data, status, problem, news } = useLiveMatch('demo');

  return (
    <main>
      <h1>Krikbuzz Live</h1>
      {problem && <p className="error" role="alert">{problem}</p>}
      {!data && !problem && <p>Loading the match…</p>}
      {data && (
        <>
          {/* Screen readers announce changes inside role="status": the connection
              and wickets, but not every ball. */}
          <p className={`status ${status}`} role="status">{STATUS_TEXT[status]}</p>
          <p className="visually-hidden" role="status">{news}</p>
          <Scoreboard match={data.match} balls={data.balls} />
        </>
      )}
    </main>
  );
}
