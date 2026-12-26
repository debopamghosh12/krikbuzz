// What the home page shows: the live match, and the rest of GET /api/home.
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { callApi } from './api.js';
import { useLiveMatch } from './useLiveMatch.js';

const SPREAD_MS = 2_000; // so that all fans do not ask at once when a match starts
const RETRY_MS = 5_000;

// Returns what useLiveMatch does, and home: { recent, upcoming, reports }, or
// null while loading. beforeChange(): called just before other matches are shown.
export function useHome(beforeChange) {
  const [home, setHome] = useState(null);

  const load = useCallback(async () => {
    let savedAt = null;
    const loaded = await callApi('/api/home', { onSaved: (time) => { savedAt = time; } });
    setHome(loaded);
    const { balls, ...match } = loaded.live;
    return { match, balls, savedAt };
  }, []);
  const live = useLiveMatch('demo', load);

  const show = useEffectEvent((loaded) => {
    beforeChange();
    setHome(loaded);
  });

  // When another match has started, the last one is a result.
  const runId = live.data?.match.run_id;
  const homeRunId = home?.live.run_id;
  useEffect(() => {
    if (!runId || !homeRunId || runId <= homeRunId) return undefined;
    let timer;
    let active = true;
    async function reload() {
      try {
        const loaded = await callApi('/api/home');
        if (active) show(loaded);
      } catch {
        if (active) timer = setTimeout(reload, RETRY_MS);
      }
    }
    timer = setTimeout(reload, Math.random() * SPREAD_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [runId, homeRunId]);

  return { ...live, home };
}
