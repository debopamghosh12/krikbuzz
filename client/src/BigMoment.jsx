// FOUR, SIX or WICKET across the scoreboard for a moment. It covers everything
// except the score, lets taps through, and is decoration: screen readers hear
// about wickets from App.jsx. The movements are in styles.css.
import { useEffect, useState } from 'react';
import { eventOf } from './matchState.js';

const MOMENT_MS = 1_200;
const WORDS = { four: 'Four', six: 'Six', wicket: 'Wicket' };

// { ball, kind } for a moment after a big ball, otherwise null. The next ball
// replaces it, so they never queue up. freshSeq: the newest ball that is not a
// replay.
export function useBigMoment(ball, freshSeq) {
  const [moment, setMoment] = useState(null);
  const isFresh = ball !== undefined && ball.seq === freshSeq;
  useEffect(() => {
    const kind = isFresh && !document.hidden ? eventOf(ball) : null;
    setMoment(kind && { ball, kind });
    const timer = setTimeout(() => setMoment(null), MOMENT_MS);
    return () => clearTimeout(timer);
  }, [ball, isFresh]);
  return moment;
}

// hero: who did it, or who is out, with their score.
export default function BigMoment({ kind, hero }) {
  return (
    <>
      <div className={`sheet ${kind}`} aria-hidden="true">
        {kind === 'six' && <Burst />}
      </div>
      <div className={`word ${kind}`} aria-hidden="true">
        <div className="word-line">
          <span>{WORDS[kind]}</span>
          {kind === 'wicket' && <Stumps />}
        </div>
        <p className="hero">{hero}</p>
      </div>
    </>
  );
}

function Burst() {
  const rays = Array.from({ length: 16 }, (_, i) => i * 22.5);
  return (
    <svg viewBox="-50 -50 100 100">
      {rays.map((angle) => <path key={angle} d="M0 0L-4 -50H4Z" transform={`rotate(${angle})`} />)}
    </svg>
  );
}

function Stumps() {
  return (
    <svg viewBox="12 0 36 60">
      <rect className="stump left" x="14" y="14" width="5" height="46" rx="2" />
      <rect className="stump middle" x="27.5" y="14" width="5" height="46" rx="2" />
      <rect className="stump right" x="41" y="14" width="5" height="46" rx="2" />
      <rect className="bail one" x="15" y="9" width="14" height="4" rx="2" />
      <rect className="bail two" x="31" y="9" width="14" height="4" rx="2" />
    </svg>
  );
}
