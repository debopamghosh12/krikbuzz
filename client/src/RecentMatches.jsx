import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Badge from './Badge.jsx';
import Scorecard from './Scorecard.jsx';
import { callApi } from './api.js';
import { timeAgo } from './historyState.js';
import { themeOf } from './teams.js';
import { useHistory } from './useHistory.js';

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
    beforeChange: useStillCards(section),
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

// A new match comes in at the top. The first card on screen, and so all after it,
// must stay where it is: then the page scrolls by as much as the new card takes.
// Returns a function to call just before the cards change.
function useStillCards(section) {
  const still = useRef(null); // { card, top }
  useLayoutEffect(() => {
    if (!still.current) return;
    const { card, top } = still.current;
    still.current = null;
    section.current.closest('.panel').scrollTop += card.getBoundingClientRect().top - top;
  });
  return () => {
    const cards = [...section.current.querySelectorAll(':scope > ul > li')];
    const panelTop = section.current.closest('.panel').getBoundingClientRect().top;
    const card = cards.find((c) => c.getBoundingClientRect().bottom > panelTop);
    still.current = card && isOnScreen(card) ? { card, top: card.getBoundingClientRect().top } : null;
  };
}

function isOnScreen(element) {
  const { top, bottom } = element.getBoundingClientRect();
  return element.checkVisibility({ visibilityProperty: true }) && top < window.innerHeight && bottom > 0;
}

function RecentMatch({ matchId, run, isOpen, onOpen, onClose }) {
  const card = useRef(null);
  const { run_id: runId, teams, innings, result, finished_at: finishedAt } = run;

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
