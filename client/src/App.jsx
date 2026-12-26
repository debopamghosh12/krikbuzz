import { useEffect, useState } from 'react';
import Ask from './Ask.jsx';
import Board from './Board.jsx';
import Charts from './Charts.jsx';
import Chat from './Chat.jsx';
import Leaderboard from './Leaderboard.jsx';
import LiveFeed from './LiveFeed.jsx';
import LoginDialog from './LoginDialog.jsx';
import Predictions from './Predictions.jsx';
import RecentMatches from './RecentMatches.jsx';
import Scorecard from './Scorecard.jsx';
import { Panel, TabList } from './Tabs.jsx';
import { count, ownerOf } from './matchState.js';
import { lookOf, themeOf } from './teams.js';
import { useCommentary } from './useCommentary.js';
import { useKeyboard } from './useKeyboard.js';
import { useLiveMatch } from './useLiveMatch.js';
import { useMediaQuery } from './useMediaQuery.js';
import { useSummaries } from './useSummaries.js';
import { useRunBalls } from './useRunBalls.js';
import { useSession } from './useSession.js';

const TABS = [
  { id: 'live', name: 'Live' },
  { id: 'scorecard', name: 'Scorecard' },
  { id: 'predict', name: 'Predict' },
  { id: 'chat', name: 'Chat' },
  { id: 'ask', name: 'Ask' },
];

export default function App() {
  const { data, status, problem, freshSeq, news, overResult, subscribe } = useLiveMatch('demo');
  const session = useSession();
  const { user, notice, logOut } = session;
  const [loginMode, setLoginMode] = useState(null); // null, 'login' or 'signup'
  const [tab, setTab] = useState('live');
  const lines = useCommentary({
    matchId: 'demo', balls: data?.balls ?? [], isLive: status === 'live', subscribe,
  });

  const summaries = useSummaries({ matchId: 'demo', isLive: status === 'live', subscribe });

  const run = useRunBalls(data?.savedAt ? undefined : data?.match, data?.balls);

  // A wide screen always shows the live feed, next to one of the other sections.
  const isWide = useMediaQuery('(min-width: 64rem)');
  // With even more room, the charts stand between the two.
  const isWidest = useMediaQuery('(min-width: 80rem)');
  const tabs = isWide ? TABS.slice(1) : TABS;
  const selected = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  const online = status === 'connecting' || status === 'live';
  const logIn = () => setLoginMode('login');

  // The whole page wears the colours of the team that is batting, or has won.
  const owner = ownerOf(data?.match);
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]').content = lookOf(owner).base;
  }, [owner]);

  // Without room for two columns, the other sections lie over the Live page and
  // scroll by themselves. So the Live page stays exactly where it was.
  const isCovered = !isWide && selected !== 'live';
  useEffect(() => {
    document.documentElement.classList.toggle('covered', isCovered);
  }, [isCovered]);
  useKeyboard();

  // Every section stays mounted, so a half-written message is not lost.
  const section = (id, content) => (
    <Panel id={id} selected={selected === id}>
      {data ? content(data) : <p className="empty">{problem ?? 'Loading the match…'}</p>}
    </Panel>
  );
  const feed = ({ match, balls, savedAt }) => (savedAt
    ? <p className="empty">The live feed comes back when you are online. Until then, the last scorecard is under Scorecard.</p>
    : <LiveFeed match={match} balls={balls} lines={lines} summaries={summaries} />);

  const header = (
    <header className="top-bar">
      <h1>Krikbuzz Live</h1>
      {user ? (
        <p>
          <span className="user-name">{user.name}</span>
          <button type="button" className="quiet" onClick={logOut}>Log out</button>
        </p>
      ) : (
        <p>
          <button type="button" className="quiet" onClick={logIn}>Log in</button>
          <button type="button" className="quiet" onClick={() => setLoginMode('signup')}>Sign up</button>
        </p>
      )}
    </header>
  );

  return (
    <div className="themed" style={themeOf(owner)}>
      <Board
        match={data?.match}
        balls={data?.balls}
        freshSeq={freshSeq}
        status={status}
        updatedAt={data?.savedAt ?? data?.balls.at(-1)?.created_at}
        header={header}
        isCovered={isCovered}
      />
      {notice && <p className="notice" role="alert">{notice}</p>}
      {data && problem && <p className="notice" role="alert">{problem}</p>}
      {/* Screen readers announce changes in here: wickets and over results.
          The scoreboard does the same for the connection. Nothing else. */}
      <p className="visually-hidden" role="status">{news}</p>
      <p className="visually-hidden" role="status">
        {overResult && `Over ${overResult.over} is complete: ${count(overResult.runs, 'run')}.`}
      </p>

      <main className="layout">
        {isWide && (
          <section className="panel live" aria-label="Live, ball by ball">
            {data ? feed(data) : <p className="empty">{problem ?? 'Loading the match…'}</p>}
          </section>
        )}
        {isWidest && data && !data.savedAt && (
          <section className="chart-column" aria-label="Charts"><Charts match={data.match} run={run} /></section>
        )}
        <TabList tabs={tabs} selected={selected} onSelect={setTab} />
        {!isWide && section('live', feed)}
        {section('scorecard', ({ match, savedAt }) => (
          <>
            {!isWidest && !savedAt && <Charts match={match} run={run} isVisible={selected === 'scorecard'} />}
            <Scorecard match={match} summaries={summaries} />
            <RecentMatches match={match} online={online} isVisible={selected === 'scorecard'} />
          </>
        ))}
        {section('predict', ({ match, balls }) => (
          <>
            <Predictions
              key={user?.id}
              match={match}
              balls={balls}
              session={session}
              online={online}
              overResult={overResult}
              onLogin={logIn}
            />
            <Leaderboard match={match} userId={user?.id} online={online} overResult={overResult} />
          </>
        ))}
        {section('chat', ({ match }) => (
          <Chat
            matchId={match.id}
            session={session}
            isLive={status === 'live'}
            isVisible={selected === 'chat'}
            subscribe={subscribe}
            onLogin={logIn}
          />
        ))}
        {section('ask', ({ match }) => <Ask matchId={match.id} session={session} />)}
      </main>

      {loginMode && (
        <LoginDialog
          mode={loginMode}
          onChangeMode={setLoginMode}
          session={session}
          onClose={() => setLoginMode(null)}
        />
      )}
    </div>
  );
}
