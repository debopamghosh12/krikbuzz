import { useEffect, useState } from 'react';

const POLL_MS = 2_500;
const BALLS_SHOWN = 12;

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

async function loadMatch(matchId) {
  const match = await getJson(`/api/matches/${matchId}`);
  // The newest balls, but none from before the current run.
  const since = Math.max(match.run_start_seq - 1, match.last_seq - BALLS_SHOWN);
  const { balls } = await getJson(`/api/matches/${matchId}/balls?since=${since}`);
  return { match, balls: balls.slice(-BALLS_SHOWN) };
}

// Polls the match. After a failed poll the last good data stays on screen.
export function useLiveMatch(matchId) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let timer;

    async function poll() {
      try {
        const latest = await loadMatch(matchId);
        if (active) {
          setData(latest);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      }
      if (active) timer = setTimeout(poll, POLL_MS);
    }

    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [matchId]);

  return { data, failed };
}
