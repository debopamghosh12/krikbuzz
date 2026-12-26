// The summaries of finished innings, by "run-innings".
import { useEffect, useState } from 'react';
import { callApi } from './api.js';
import { addSummaries } from './summaryState.js';

export function useSummaries({ matchId, isLive, subscribe }) {
  const [summaries, setSummaries] = useState({});

  useEffect(() => subscribe((message) => {
    if (message.type === 'innings_summary') setSummaries((known) => addSummaries(known, [message]));
  }), [subscribe]);

  // They are not replayed, so load them when the connection is back.
  useEffect(() => {
    if (!isLive) return undefined;
    let active = true;
    callApi(`/api/matches/${matchId}/summaries`).then((loaded) => {
      if (active) setSummaries((known) => addSummaries(known, loaded.summaries));
    }, () => {}); // the scorecard is complete without them
    return () => { active = false; };
  }, [matchId, isLive]);

  return summaries;
}
