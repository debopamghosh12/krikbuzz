import { useEffect, useState } from 'react';
import LoginPrompt from './LoginPrompt.jsx';
import { count, groupByOver } from './matchState.js';
import { ballsBeforeLock, mergePredictions, overStatus, predictionStatus, resultText } from './predictionState.js';

const BUCKETS = ['0-5', '6-10', '11+'];

// Give it key={user?.id}, so that it starts empty for another user.
export default function Predictions({ match, balls, session, online, overResult, onLogin }) {
  const { user, callAsUser } = session;
  const [all, setAll] = useState(null); // null while loading
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // { over, text }
  const url = `/api/matches/${match.id}/predictions`;
  const runId = match.run_id;
  const userId = user?.id;

  // Load on login, in a new match, after a lost connection and after each over.
  useEffect(() => {
    if (!userId || !online) return undefined;
    let active = true;
    // After an over everyone asks, so spread the requests over a second.
    const timer = setTimeout(async () => {
      try {
        const { predictions } = await callAsUser(`${url}/me`);
        if (!active) return;
        setAll((known) => mergePredictions(known ?? [], predictions));
        setLoadFailed(false);
      } catch {
        if (active) setLoadFailed(true);
      }
    }, overResult ? Math.random() * 1_000 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userId, online, runId, overResult, url, callAsUser]);

  const now = overStatus(match, balls.at(-1));
  const { finished, current, next } = now;
  const mine = (all ?? []).filter((p) => p.run_id === runId);
  const pickFor = (over) => over && mine.find((p) => p.innings === over.innings && p.over === over.over);
  const saved = pickFor(next);
  const result = mine.find((p) => p.status === 'scored'); // the newest one
  const ballsLeft = ballsBeforeLock(now, balls.at(-1));
  const nextKey = next && `${next.innings}-${next.over}`;

  async function predict(bucket) {
    setBusy(true);
    setMessage(null);
    try {
      const { prediction } = await callAsUser(url, { body: { ...next, bucket } });
      setAll((known) => mergePredictions(known ?? [], [prediction]));
    } catch (err) {
      setMessage({ over: nextKey, text: err.message });
    }
    setBusy(false);
  }

  return (
    <section className="predictions">
      <h2 id="predict-title">{next ? `Predict over ${next.over}` : 'Predictions'}</h2>
      {finished && <p>The match is over. Predictions open again when the next one starts.</p>}
      {!finished && !next && <p>This is the last over, so there is nothing left to predict.</p>}
      {next && (
        <>
          <p>
            {next.innings !== (current?.innings ?? 1) && `Innings ${next.innings}. `}
            How many runs will it make?
          </p>
          <p className="countdown">
            <span className="pips" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => <i key={i} className={i < ballsLeft ? 'left' : undefined} />)}
            </span>
            <b>{ballsLeft === 0 ? 'Locks at the next ball' : `Locks in ${count(ballsLeft, 'ball')}`}</b>
          </p>
        </>
      )}
      {next && !user && (
        <LoginPrompt onLogin={onLogin}>Log in to predict: 10 points for the right range, 3 for the one next to it.</LoginPrompt>
      )}
      {next && user && (
        <div className="buckets" role="group" aria-labelledby="predict-title">
          {BUCKETS.map((bucket) => (
            <button
              key={bucket}
              type="button"
              aria-pressed={saved?.bucket === bucket}
              disabled={busy || Boolean(saved)}
              onClick={() => predict(bucket)}
            >
              <b>{bucket}</b> runs
            </button>
          ))}
        </div>
      )}
      {/* Both belong to one over, so they go away when the next over opens. */}
      <p className="predict-message" role="status">
        {saved && `Saved: ${saved.bucket} runs in over ${saved.over}. Good luck!`}
        {!saved && message?.over === nextKey && <span className="error">{message.text}</span>}
      </p>

      {current && !finished && (
        <p className="current-over">
          <span className="over-number">Over {current.over}</span>
          <span>
            {count(groupByOver(balls)[0].balls.reduce((sum, ball) => sum + ball.runs, 0), 'run')}
            {current.ended ? '. ' : ' so far. '}
            {user && (pickFor(current) ? <>Your pick: <b>{pickFor(current).bucket}</b></> : 'You made no pick.')}
          </span>
        </p>
      )}
      {user && <Result pick={result} innings={match.innings} />}

      {user && (
        <>
          <h3>Your picks this match</h3>
          {loadFailed && <p className="error">Can't load your picks. The next over tries again.</p>}
          {!all && !loadFailed && <p className="empty">Loading…</p>}
          {all && mine.length === 0 && <p className="empty">None yet. The right range gives 10 points, the one next to it 3.</p>}
          <ul className="picks">
            {mine.map((p) => {
              const state = predictionStatus(p, now);
              return (
                <li key={p.id} data-over={`${p.innings}-${p.over}`} className={state}>
                  <span>Innings {p.innings}, over {p.over}</span>
                  <b>{p.bucket}</b>
                  <span className={`outcome points-${state === 'scored' ? p.points : 'none'}`}>{outcomeText(p, state)}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

// How the newest pick turned out. The place is there from the start, so that
// nothing moves when the points arrive.
function Result({ pick, innings }) {
  if (!pick) {
    return (
      <p className="pick-result">
        <span className="points">+10</span>
        <span>for the right range, and 3 for the one next to it.</span>
      </p>
    );
  }
  const title = { 10: 'Spot on!', 3: 'So close!', 0: 'Not this time.' }[pick.points];
  return (
    <p className={`pick-result points-${pick.points}`} key={pick.id}>
      <span className="points">+{pick.points}</span>
      <span><b>{title}</b> {resultText(pick, innings)} You said <span className="range">{pick.bucket}</span>.</span>
    </p>
  );
}

function outcomeText({ runs, points }, state) {
  switch (state) {
    case 'saved':
      return 'Saved';
    case 'locked':
      return 'Locked';
    case 'void':
      return 'Not bowled, no points';
    default:
      return `${count(runs, 'run')}, +${points} points`;
  }
}
