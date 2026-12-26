// All balls of the match being played, for the charts. Loads them once, when a
// chart is first seen, and then follows the live feed.
import { useCallback, useEffect, useState } from 'react';
import { callApi } from './api.js';
import { addToRun } from './chartState.js';

// Returns { balls, failed, want }. balls: null until they are complete.
// want(): a chart is on the screen, or the user wants to try again.
export function useRunBalls(match, liveBalls) {
  const [wanted, setWanted] = useState(0); // how often it was asked for
  const [run, setRun] = useState(null);
  const [failed, setFailed] = useState(false);

  const next = match ? addToRun(run, match, liveBalls) : null;
  if (next && next !== run) setRun(next);
  const mustLoad = wanted > 0 && match !== undefined && next === null;
  const { id, run_id: runId, run_start_seq: firstSeq } = match ?? {};

  useEffect(() => {
    if (!mustLoad) return undefined;
    let active = true;
    callApi(`/api/matches/${id}/balls?since=${firstSeq - 1}`).then(({ balls }) => {
      if (!active) return;
      setRun({ runId, balls: balls.filter((ball) => ball.run_id === runId) });
      setFailed(false);
    }, () => active && setFailed(true));
    return () => { active = false; };
  }, [mustLoad, wanted, id, runId, firstSeq]);

  const want = useCallback(() => setWanted((times) => times + 1), []);
  return { balls: next?.balls ?? null, failed, want };
}
