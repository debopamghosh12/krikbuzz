import Scoreboard from './Scoreboard.jsx';
import { useHealth } from './useHealth.js';
import { useLiveMatch } from './useLiveMatch.js';
import { useSocketStatus } from './useSocketStatus.js';

export default function App() {
  const { data, failed } = useLiveMatch('demo');
  const health = useHealth();
  const socket = useSocketStatus('demo');

  return (
    <main>
      <h1>Krikbuzz Live</h1>
      {!data && !failed && <p>Loading the match…</p>}
      {failed && (
        <p className="error" role="alert">
          Can't reach the server. Trying again…
        </p>
      )}
      {data && <Scoreboard match={data.match} balls={data.balls} />}
      <dl role="status">
        <StatusRow label="API health" value={health} good="ok" />
        <StatusRow label="WebSocket" value={socket} good="connected" />
      </dl>
    </main>
  );
}

function StatusRow({ label, value, good }) {
  return (
    <div className="row">
      <dt>{label}</dt>
      <dd className={value === good ? 'good' : 'waiting'}>{value}</dd>
    </div>
  );
}
