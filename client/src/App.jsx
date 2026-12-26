import Ask from './Ask.jsx';
import AuthPanel from './AuthPanel.jsx';
import Chat from './Chat.jsx';
import Leaderboard from './Leaderboard.jsx';
import Predictions from './Predictions.jsx';
import Scoreboard from './Scoreboard.jsx';
import { useCommentary } from './useCommentary.js';
import { useLiveMatch } from './useLiveMatch.js';
import { useSession } from './useSession.js';

const STATUS_TEXT = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  error: 'Disconnected',
};

export default function App() {
  const { data, status, problem, news, overResult, subscribe } = useLiveMatch('demo');
  const session = useSession();
  const lines = useCommentary({
    matchId: 'demo', balls: data?.balls ?? [], isLive: status === 'live', subscribe,
  });
  const online = status === 'connecting' || status === 'live';

  return (
    <main>
      <h1>Krikbuzz Live</h1>
      <AuthPanel session={session} />
      {problem && <p className="error" role="alert">{problem}</p>}
      {!data && !problem && <p>Loading the match…</p>}
      {data && (
        <>
          {/* Screen readers announce changes inside role="status": the connection
              and wickets, but not every ball. */}
          <p className={`status ${status}`} role="status">{STATUS_TEXT[status]}</p>
          <p className="visually-hidden" role="status">{news}</p>
          <Scoreboard match={data.match} balls={data.balls} lines={lines} />
          <Ask matchId={data.match.id} session={session} />
          <Predictions
            key={session.user?.id}
            match={data.match}
            balls={data.balls}
            session={session}
            online={online}
            overResult={overResult}
          />
          <Leaderboard
            match={data.match}
            userId={session.user?.id}
            online={online}
            overResult={overResult}
          />
          <Chat
            matchId={data.match.id}
            session={session}
            isLive={status === 'live'}
            subscribe={subscribe}
          />
        </>
      )}
    </main>
  );
}
