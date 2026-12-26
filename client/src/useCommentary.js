// The commentary lines for the balls on the page.
import { useEffect, useRef, useState } from 'react';
import { callApi } from './api.js';
import { addLines, missingSince } from './commentaryState.js';

export function useCommentary({ matchId, balls, isLive, subscribe }) {
  const [lines, setLines] = useState({});

  useEffect(() => subscribe((message) => {
    if (message.type === 'commentary') setLines((known) => addLines(known, [message]));
  }), [subscribe]);

  // Lines are not replayed, so load what is missing when the connection is back
  // and once an over. At a random moment, so that fans do not all ask at once.
  const latest = useRef();
  latest.current = { balls, lines };
  const over = balls.at(-1)?.over;
  useEffect(() => {
    if (!isLive) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      const since = missingSince(latest.current.balls, latest.current.lines);
      if (since === null) return;
      try {
        const { commentary } = await callApi(`/api/matches/${matchId}/commentary?since=${since}`);
        if (active) setLines((known) => addLines(known, commentary));
      } catch {
        // The balls are there without their text. The next over tries again.
      }
    }, Math.random() * 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [matchId, isLive, over]);

  return lines;
}
