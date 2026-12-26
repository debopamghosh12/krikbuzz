// The finished matches: loaded when they are first visible, and again when
// another match starts or the connection is back.
import { useEffect, useEffectEvent, useState } from 'react';
import { callApi } from './api.js';
import { nextCards } from './historyState.js';

const SPREAD_MS = 2_000; // so that all fans do not ask at once when a match starts

// isRead(run): whether its card must stay, see historyState.js.
// beforeChange(): called just before the cards change on the page.
// Returns { list, failed, retry }. list is null until it is loaded.
export function useHistory({ matchId, runId, online, isVisible, isRead, beforeChange }) {
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [isWanted, setIsWanted] = useState(isVisible);
  if (isVisible && !isWanted) setIsWanted(true);
  const isLoaded = list !== null;
  const show = useEffectEvent((loaded) => {
    beforeChange();
    setList(nextCards(list, loaded, isRead));
  });

  useEffect(() => {
    if (!isWanted) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { history } = await callApi(`/api/matches/${matchId}/history`);
        if (!active) return;
        show(history);
        setFailed(false);
      } catch {
        if (active) setFailed(true); // a list we already have stays
      }
    }, isLoaded ? Math.random() * SPREAD_MS : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // Not isLoaded: the first answer must not cause a second request.
  }, [matchId, runId, online, isWanted, attempt]);

  function retry() {
    setFailed(false);
    setAttempt((n) => n + 1);
  }
  return { list, failed, retry };
}
