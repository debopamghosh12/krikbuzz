// Connects the live match to React: load once over HTTP, then follow the balls.
import { useCallback, useEffect, useRef, useState } from 'react';
import { callApi } from './api.js';
import { createFreshness } from './freshness.js';
import { createLiveConnection } from './liveConnection.js';
import { BALLS_KEPT, addBall, needsDetail, updateDetail } from './matchState.js';

const LOAD_RETRY_MS = 3_000;

// The current match with its newest balls.
async function loadMatch(matchId) {
  let savedAt = null;
  const match = await callApi(`/api/matches/${matchId}`, { onSaved: (time) => { savedAt = time; } });
  if (savedAt) return { match, balls: [], savedAt };
  const since = Math.max(match.run_start_seq - 1, match.last_seq - BALLS_KEPT);
  const { balls } = await callApi(`/api/matches/${matchId}/balls?since=${since}`);
  // A ball bowled between the two requests comes over the WebSocket instead.
  return { match, balls: balls.filter((ball) => ball.seq <= match.last_seq) };
}

// data: { match, balls } or null while loading. It has savedAt too if it is an
// old copy, because the server cannot be reached
// status: from liveConnection
// problem: text to show, or null
// freshSeq: the newest ball that came live, and not in a replay after a reconnect
// news: the latest wicket, for screen readers
// overResult: the newest over_result message, or null if we may have missed one
// subscribe(listener): calls it with every message that is not a ball, and
// returns a function to stop
// load(matchId): how to get the first `data`. It must stay the same function.
export function useLiveMatch(matchId, load = loadMatch) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [problem, setProblem] = useState(null);
  const [freshSeq, setFreshSeq] = useState(null);
  const [news, setNews] = useState('');
  const [overResult, setOverResult] = useState(null);
  const listeners = useRef(new Set());
  const subscribe = useCallback((listener) => {
    listeners.current.add(listener);
    return () => listeners.current.delete(listener);
  }, []);

  useEffect(() => {
    let active = true;
    let connection;
    let loadTimer;
    let detailTimer;
    const isFresh = createFreshness();
    let latest; // the same as `data`, but readable straight away

    function show(next) {
      latest = next;
      setData(next);
    }

    async function begin() {
      try {
        const loaded = await load(matchId);
        if (!active) return;
        show(loaded);
        setProblem(null);
        if (loaded.savedAt) {
          setStatus('offline');
          loadTimer = setTimeout(begin, LOAD_RETRY_MS);
          return;
        }
        setStatus('connecting');
      } catch {
        if (!active) return;
        setProblem("Can't reach the server. Trying again…");
        loadTimer = setTimeout(begin, LOAD_RETRY_MS);
        return;
      }
      connection = createLiveConnection({
        matchId,
        lastSeq: latest.match.last_seq,
        onBall,
        onStatus,
        onError: setProblem,
        onMessage,
      });
      connection.start();
    }

    function onStatus(next) {
      setStatus(next);
      if (next !== 'live') setOverResult(null);
    }

    function onMessage(message) {
      if (message.type === 'over_result') setOverResult(message);
      for (const listener of listeners.current) listener(message);
    }

    function onBall(ball) {
      if (needsDetail(latest.match, ball)) refreshSoon();
      show(addBall(latest, ball));
      if (isFresh(ball, Date.now())) setFreshSeq(ball.seq);
      if (ball.wicket) {
        const { runs, wickets } = ball.score;
        setNews(`Wicket. ${ball.wicket.player_out} is out. ${runs} for ${wickets}.`);
      }
    }

    // Waits a moment, so a replay of many balls causes one request, and at
    // random, so that all fans do not ask at once when an over ends.
    function refreshSoon() {
      clearTimeout(detailTimer);
      detailTimer = setTimeout(async () => {
        try {
          const detail = await callApi(`/api/matches/${matchId}`);
          if (active) show(updateDetail(latest, detail));
        } catch {
          // The score still comes with every ball, and the next over asks again.
        }
      }, 100 + Math.random() * 400);
    }

    begin();
    return () => {
      active = false;
      clearTimeout(loadTimer);
      clearTimeout(detailTimer);
      connection?.stop();
    };
  }, [matchId, load]);

  return { data, status, problem, freshSeq, news, overResult, subscribe };
}
