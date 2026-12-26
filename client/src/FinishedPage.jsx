import { useEffect, useState } from 'react';
import Floodlights from './Floodlights.jsx';
import Scorecard from './Scorecard.jsx';
import TopBar from './TopBar.jsx';
import { callApi } from './api.js';
import { timeAgo } from './historyState.js';
import { HOME, LIVE_MATCH } from './pages.js';
import { Link, usePage } from './router.jsx';
import { timeText } from './statusText.js';
import { themeOf } from './teams.js';
import { useThemeColor } from './useThemeColor.js';

const MATCH_API = '/api/matches/demo';

// The full scorecard of a finished match, at an address that can be shared.
export default function FinishedPage({ runId, account, loginParts }) {
  const { run, scorecard, problem, retry } = useFinishedMatch(runId);
  const name = run ? `${run.teams[0]} v ${run.teams[1]}` : 'Finished match';
  const heading = usePage(`${name} | Krikbuzz Live`);
  const owner = run && (run.result.winner ?? run.teams[0]);
  useThemeColor(owner);

  return (
    <div className="themed" style={themeOf(owner)}>
      <div className="stage">
        <Floodlights team={owner} />
        <TopBar account={account}><Link to={HOME} className="back">All matches</Link></TopBar>
        <section className="finished-title" aria-labelledby="match-title">
          <h1 id="match-title" ref={heading} tabIndex={-1}>{name}</h1>
          <p className="situation">{run?.result.text}</p>
          <p>{run && `Finished at ${timeText(run.finished_at)}, ${timeAgo(run.finished_at, Date.now())}`}</p>
        </section>
      </div>
      {loginParts}
      <main className="finished">
        <Link to={LIVE_MATCH} className="link-button">Watch the live match</Link>
        {run && <Scorecard match={{ ...run, innings: 1, scorecard }} summaries={{}} />}
        {!run && !problem && <p className="empty">Loading the scorecard…</p>}
        {problem?.status === 404 && (
          <p className="error" role="alert">This match is not kept. Only the last 5 finished matches are.</p>
        )}
        {problem && problem.status !== 404 && (
          <p className="error" role="alert">
            Can't load the scorecard. <button type="button" className="quiet" onClick={retry}>Try again</button>
          </p>
        )}
      </main>
    </div>
  );
}

// run is an item of SPEC B19, set together with its scorecard.
function useFinishedMatch(runId) {
  const [loaded, setLoaded] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([callApi(`${MATCH_API}/history`), callApi(`${MATCH_API}/history/${runId}`)]).then(
      ([{ history }, { scorecard }]) => {
        const run = history.find((item) => item.run_id === runId);
        if (active) setLoaded(run ? { run, scorecard } : { problem: { status: 404 } });
      },
      (problem) => { if (active) setLoaded({ problem }); },
    );
    return () => { active = false; };
  }, [runId, attempt]);

  function retry() {
    setLoaded({});
    setAttempt((n) => n + 1);
  }
  return { ...loaded, retry };
}
