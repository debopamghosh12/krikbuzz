import { useEffect } from 'react';
import Badge from './Badge.jsx';
import LiveHero from './LiveHero.jsx';
import MatchResult from './MatchResult.jsx';
import TopBar from './TopBar.jsx';
import { timeAgo, timeUntil } from './historyState.js';
import { ownerOf } from './matchState.js';
import { finishedMatch } from './pages.js';
import { Link, usePage } from './router.jsx';
import { timeText } from './statusText.js';
import { themeOf } from './teams.js';
import { useHome } from './useHome.js';
import { isOnScreen, useStillCard } from './useStillCard.js';
import { useThemeColor } from './useThemeColor.js';

// onIdle: called once, when this page has nothing left to load.
export default function HomePage({ account, loginParts, onIdle }) {
  const heading = usePage('Krikbuzz Live: scores, results and match reports');
  const { home, data, status, problem } = useHome(useStillCard(findReadCard, () => document.scrollingElement));
  const owner = ownerOf(data?.match);
  useThemeColor(owner);

  const isLoaded = home !== null;
  useEffect(() => {
    if (isLoaded) onIdle();
  }, [isLoaded, onIdle]);

  return (
    <div className="themed" style={themeOf(owner)}>
      <LiveHero
        match={data?.match}
        balls={data?.balls}
        status={status}
        updatedAt={data?.savedAt ?? data?.balls.at(-1)?.created_at}
        header={<TopBar heading={heading} pageName="home" account={account} />}
      />
      {loginParts}
      {home && problem && <p className="notice" role="alert">{problem}</p>}
      <main className="home">
        {home ? <Sections home={home} /> : (
          <p className={problem ? 'page-loading error' : 'page-loading'} role={problem ? 'alert' : undefined}>
            {problem ?? 'Loading the matches…'}
          </p>
        )}
      </main>
      <footer className="footer">
        <p><b>All teams, players and matches are fictional.</b></p>
        <p>
          AI writes some of the commentary, and an AI service reads chat messages and questions, but
          never your name or email. Match reports are written by code, from the scorecard.
        </p>
      </footer>
    </div>
  );
}

// Somebody who has scrolled past the live match is reading the cards. At the top
// of the page, the new match may simply come in.
function findReadCard() {
  if (isOnScreen(document.querySelector('.live-hero'))) return undefined;
  return [...document.querySelectorAll('.cards > li')].find(isOnScreen);
}

function Sections({ home: { recent, upcoming, reports } }) {
  const now = Date.now();
  return (
    <>
      <section className="home-recent" aria-labelledby="results-title">
        <h2 id="results-title">Recent results</h2>
        {recent.length === 0 && <p className="empty">None yet. The first match is still being played.</p>}
        <ul className="cards">
          {recent.map((run) => (
            <li key={run.run_id} className="themed" style={themeOf(run.result.winner ?? run.teams[0])}>
              <Link to={finishedMatch(run.run_id)} className="recent-card"><MatchResult run={run} /></Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-upcoming" aria-labelledby="upcoming-title">
        <h2 id="upcoming-title">Coming up</h2>
        <p className="note">Times are estimates.</p>
        <ol className="cards">
          {upcoming.map(({ teams, estimated_start: start }) => (
            <li key={start} className="fixture">
              {teams.map((team) => <span key={team} className="fixture-team"><Badge team={team} /> {team}</span>)}
              <span className="fixture-time">{timeUntil(start, now)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="home-reports" aria-labelledby="reports-title">
        <h2 id="reports-title">Match reports</h2>
        {reports.length === 0 && <p className="empty">None yet. Every finished match gets one.</p>}
        <ul className="cards">
          {reports.map(({ run_id: runId, headline, text, finished_at: finishedAt }) => {
            const run = recent.find((r) => r.run_id === runId);
            return (
              <li key={runId} className="themed" style={themeOf(run?.result.winner ?? run?.teams[0])}>
                <Link to={finishedMatch(runId)} className="report">
                  <h3>{headline}</h3>
                  <p>{text}</p>
                  <small>Finished at {timeText(finishedAt)}, {timeAgo(finishedAt, now)}</small>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
