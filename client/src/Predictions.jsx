import { useEffect, useState } from 'react';
import { mergePredictions, overStatus, predictionStatus } from './predictionState.js';

const BUCKETS = ['0-5', '6-10', '11+'];

// Give it key={user?.id}, so that it starts empty for another user.
export default function Predictions({ match, balls, session, online, overResult }) {
  const { user, callAsUser } = session;
  const [all, setAll] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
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
        if (active) setAll((known) => mergePredictions(known, predictions));
      } catch {
        // The next over asks again.
      }
    }, overResult ? Math.random() * 1_000 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userId, online, runId, overResult, url, callAsUser]);

  const status = overStatus(match, balls.at(-1));
  const { finished, current, next } = status;
  const mine = all.filter((p) => p.run_id === runId);
  const saved = next && mine.find((p) => p.innings === next.innings && p.over === next.over);

  async function predict(bucket) {
    setBusy(true);
    setMessage('');
    try {
      const { prediction } = await callAsUser(url, { body: { ...next, bucket } });
      setAll((known) => mergePredictions(known, [prediction]));
      setMessage(`Saved: ${bucket} runs in over ${prediction.over}.`);
    } catch (err) {
      setMessage(err.message);
    }
    setBusy(false);
  }

  return (
    <section className="card">
      <h2>{next ? `Predict over ${next.over}` : 'Predictions'}</h2>
      {finished && <p>The match is over. Predictions open again when the next one starts.</p>}
      {current && (
        <p>
          Innings {current.innings}: over {current.over}{' '}
          {current.ended ? 'has just ended.' : 'is being bowled now.'}
          {next && next.innings !== current.innings && ` Over ${next.over} is in innings ${next.innings}.`}
          {!next && ' It is the last one.'}
        </p>
      )}

      {!user && <p>Log in or sign up above to predict.</p>}
      {user && next && (
        <>
          <p id="predict-question">How many runs will it make?</p>
          <div className="buckets" role="group" aria-labelledby="predict-question">
            {BUCKETS.map((bucket) => (
              <button
                key={bucket}
                type="button"
                aria-pressed={saved?.bucket === bucket}
                disabled={busy || Boolean(saved)}
                onClick={() => predict(bucket)}
              >
                {bucket}
              </button>
            ))}
          </div>
        </>
      )}
      <p role="status">{message}</p>

      {user && (
        <>
          <h3>Your predictions this match</h3>
          {mine.length === 0 && <p>None yet. The right bucket gives 10 points, the one next to it 3.</p>}
          <ul className="predictions">
            {mine.map((p) => (
              <li key={p.id} data-over={`${p.innings}-${p.over}`}>
                <span>Innings {p.innings}, over {p.over}: {p.bucket}</span>
                <span className={`prediction-${predictionStatus(p, status)}`}>
                  {statusText(p, predictionStatus(p, status))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function statusText({ runs, points }, status) {
  switch (status) {
    case 'saved':
      return 'Saved';
    case 'locked':
      return 'Locked';
    case 'void':
      return 'Void, not bowled';
    default:
      return `${runs} runs, +${points} points`;
  }
}
