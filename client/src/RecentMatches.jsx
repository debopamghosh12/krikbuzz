import { useEffect, useRef, useState } from 'react';
import MatchResult from './MatchResult.jsx';
import Scorecard from './Scorecard.jsx';
import { callApi } from './api.js';
import { themeOf } from './teams.js';
import { useHistory } from './useHistory.js';
import { isOnScreen, useStillCard } from './useStillCard.js';

// The last finished matches. Tapping one opens its scorecard under it.
export default function RecentMatches({ match, online, isVisible }) {
  const section = useRef(null);
  const [openId, setOpenId] = useState(null); // a run_id
  const { list, failed, retry } = useHistory({
    matchId: match.id,
    runId: match.run_id,
    online,
    isVisible,
    isRead: (run) => run.run_id === openId || isOnScreen(section.current),
    beforeChange: useStillCard(
      () => firstCardOnScreen(section.current),
      () => section.current.closest('.panel'),
    ),
  });
  return (
    <section className="recent" ref={section} aria-labelledby="recent-title">
      <h2 id="recent-title">Recent matches</h2>
      <p className="note">The last 5 matches are kept.</p>
      {!list && !failed && <p className="empty">Loading the recent matches…</p>}
      {!list && failed && (
        <p className="error" role="alert">
          Can't load the recent matches. <button type="button" className="quiet" onClick={retry}>Try again</button>
        </p>
      )}
      {list?.length === 0 && <p className="empty">None yet. This match will be here when the next one starts.</p>}
      {list?.length > 0 && (
        <ul>
          {list.map((run) => (
            <RecentMatch
              key={run.run_id}
              matchId={match.id}
              run={run}
              isOpen={run.run_id === openId}
              onOpen={() => setOpenId(run.run_id)}
              onClose={() => setOpenId(null)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

// The first card in the open part of the section.
function firstCardOnScreen(section) {
  const panelTop = section.closest('.panel').getBoundingClientRect().top;
  const card = [...section.querySelectorAll(':scope > ul > li')]
    .find((c) => c.getBoundingClientRect().bottom > panelTop);
  return card && isOnScreen(card) ? card : undefined;
}

function RecentMatch({ matchId, run, isOpen, onOpen, onClose }) {
  const card = useRef(null);
  const { run_id: runId, teams, result } = run;

  // Focus first: that also scrolls back to the card, before the scorecard goes.
  function close() {
    card.current.focus();
    onClose();
  }

  return (
    <li className="themed" style={themeOf(result.winner ?? teams[0])}>
      <button
        type="button"
        className="recent-card"
        ref={card}
        aria-expanded={isOpen}
        onClick={isOpen ? close : onOpen}
      >
        <MatchResult run={run} />
      </button>
      {isOpen && (
        <div className="recent-scorecard">
          <FinishedScorecard matchId={matchId} run={run} key={runId} />
          <p className="recent-close">
            <button type="button" onClick={close}>Close scorecard</button>
          </p>
        </div>
      )}
    </li>
  );
}

function FinishedScorecard({ matchId, run }) {
  const { run_id: runId, teams, result } = run;
  const [scorecard, setScorecard] = useState(null);
  const [problem, setProblem] = useState(null); // an ApiError
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    callApi(`/api/matches/${matchId}/history/${runId}`).then(
      (loaded) => { if (active) setScorecard(loaded.scorecard); },
      (err) => { if (active) setProblem(err); },
    );
    return () => { active = false; };
  }, [matchId, runId, attempt]);

  function retry() {
    setProblem(null);
    setAttempt((n) => n + 1);
  }

  if (scorecard) {
    return <Scorecard match={{ teams, run_id: runId, innings: 1, result, scorecard }} summaries={{}} />;
  }
  if (problem?.status === 404) return <p className="error" role="alert">This match is no longer kept.</p>;
  if (problem) {
    return (
      <p className="error" role="alert">
        Can't load the scorecard. <button type="button" className="quiet" onClick={retry}>Try again</button>
      </p>
    );
  }
  return <p className="empty">Loading the scorecard…</p>;
}
