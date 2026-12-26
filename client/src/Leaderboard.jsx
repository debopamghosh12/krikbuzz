import { useEffect, useRef, useState } from 'react';
import { callApi } from './api.js';

const ROWS_SHOWN = 10;

export default function Leaderboard({ match, userId, online, overResult }) {
  const [scope, setScope] = useState('current'); // or 'all'
  const hasChosen = useRef(false); // has the user pressed one of the two buttons?
  const [rows, setRows] = useState(null); // null while loading
  const [failed, setFailed] = useState(false);
  const { id, run_id: runId } = match;

  useEffect(() => {
    // Early in a match nobody has points yet. Show all time then, unless the user
    // chose this match.
    const show = (loaded) => {
      const useAllTime = scope === 'current' && loaded.length === 0 && !hasChosen.current;
      if (useAllTime) setScope('all');
      setRows(useAllTime ? null : loaded);
      setFailed(false);
    };

    // The over_result message brings this match's top 10. That is all we need,
    // unless the user is not in it: then ask, to show their own row too.
    const top = scope === 'current' && overResult?.run_id === runId ? overResult.leaderboard : null;
    if (top && (!userId || top.some((row) => row.user_id === userId))) {
      show(top);
      return undefined;
    }
    if (!online) return undefined;

    let active = true;
    // After an over everyone asks, so spread the requests over a second.
    const timer = setTimeout(async () => {
      try {
        const query = scope === 'current' ? '?run=current' : '';
        const { leaderboard } = await callApi(`/api/matches/${id}/leaderboard${query}`);
        if (active) show(leaderboard);
      } catch {
        if (active) setFailed(true);
      }
    }, overResult ? Math.random() * 1_000 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [scope, id, runId, userId, online, overResult]);

  function choose(next) {
    hasChosen.current = true;
    if (next === scope) return;
    setScope(next);
    setRows(null);
  }

  const shown = rows?.filter((row, i) => i < ROWS_SHOWN || row.user_id === userId) ?? [];
  return (
    <section>
      <h2 id="leaderboard-title">Leaderboard</h2>
      <div className="switch" role="group" aria-label="Show points from">
        <button type="button" aria-pressed={scope === 'current'} onClick={() => choose('current')}>
          This match
        </button>
        <button type="button" aria-pressed={scope === 'all'} onClick={() => choose('all')}>
          All time
        </button>
      </div>
      {failed && <p className="error">Can't load the leaderboard. The next over tries again.</p>}
      {!rows && !failed && <p className="empty">Loading…</p>}
      {rows?.length === 0 && <p className="empty">No points yet. Points come when a predicted over ends.</p>}
      {shown.length > 0 && (
        <table aria-labelledby="leaderboard-title">
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Name</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.user_id} className={row.user_id === userId ? 'me' : undefined}>
                <td>{row.rank}</td>
                <td>{row.name}{row.user_id === userId && ' (you)'}</td>
                <td>{row.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
