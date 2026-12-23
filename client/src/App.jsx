import { useHealth } from './useHealth.js';
import { useSocketStatus } from './useSocketStatus.js';

export default function App() {
  const health = useHealth();
  const socket = useSocketStatus('demo');

  return (
    <main>
      <h1>Krikbuzz Live</h1>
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
