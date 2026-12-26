// The top of the page: a flood of the batting team's colour with the score on
// it. When it has scrolled away, a slim bar keeps the score in view. The slim
// bar lies over the page, so showing it moves nothing. On a phone the full
// board belongs to the Live tab, and the other tabs only have the slim bar.
// Every row has a fixed height from the start, so nothing jumps.
import { useEffect, useRef, useState } from 'react';
import Badge from './Badge.jsx';
import BigMoment, { useBigMoment } from './BigMoment.jsx';
import MatchEnd from './MatchEnd.jsx';
import { ballLabel, chaseOf, count, eventOf, groupByOver, heroOf, ownerOf } from './matchState.js';
import { lookOf, themeOf } from './teams.js';

const STATUS_TEXT = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  error: 'Disconnected',
};

// match and balls are undefined while loading. updatedAt: when the score was new.
// header: the top bar, which lies on the same flood. isCovered: another tab is
// open on a phone.
export default function Board({ match: newest, balls = [], freshSeq, status, updatedAt, header, isCovered }) {
  const moment = useBigMoment(balls.at(-1), freshSeq);
  const match = useHeld(newest, moment !== null);
  const wipe = useWipe(match);
  const scoreRow = useRef(null);
  const isSlim = useScrolledAway(scoreRow);

  const score = match?.score;
  const innings = match?.scorecard.innings[match.innings - 1];
  const batting = match?.batting_team;
  const owner = ownerOf(match);
  const other = match?.teams.find((team) => team !== batting);
  const hero = moment && match ? heroOf(match, moment.ball) : null;
  const statusText = status === 'offline' && updatedAt
    ? `Offline, last updated at ${timeText(updatedAt)}` : STATUS_TEXT[status];

  return (
    <>
      {/* Read out when it changes, whichever scoreboard is showing. */}
      <p className="visually-hidden" role="status">{statusText}</p>
      <div className={`stage themed ${isCovered ? 'covered' : ''}`} style={themeOf(owner)}>
        <Floodlights team={owner} />
        {header}
        <section className={`board ${match?.result ? 'ended' : ''}`} aria-label="Scoreboard">
          <div className="teams">
            <Badge team={batting} solid />
            <p>
              <b>{batting ?? 'Loading the match…'}</b>
              {other && <span>v <Badge team={other} plain /> {other}</span>}
            </p>
          </div>
          <p className={`status ${status}`}>{statusText}</p>

          <p className={`score ${moment?.kind ?? ''}`} ref={scoreRow}>
            <span className="visually-hidden">
              {score && `${batting} ${score.runs} for ${score.wickets} after ${score.overs} overs`}
            </span>
            <Numerals score={score} />
            <span className="overs" aria-hidden="true">{score?.overs ?? '–'}<small>overs</small></span>
          </p>
          <Rates match={match} />
          <p className="situation">{match && situation(match)}</p>
          <Batters innings={innings} />
          <Bowler innings={innings} />
          <ThisOver match={match} balls={balls} />
          {match?.result && <MatchEnd match={match} isWaiting={status !== 'offline'} />}
          {moment && <BigMoment key={moment.ball.seq} kind={moment.kind} hero={hero} />}
        </section>
        {wipe && (
          <div className="wipe" key={wipe.times} style={themeOf(wipe.team)} aria-hidden="true">
            <Badge team={wipe.team} solid />
          </div>
        )}
      </div>

      {/* Next to the full scoreboard it is a copy, for the eyes only. */}
      <section
        className={`slim-bar themed ${isSlim || isCovered ? 'shown' : ''} ${moment?.kind ?? ''}`}
        style={themeOf(owner)}
        aria-label="Scoreboard"
        aria-hidden={!isCovered}
      >
        <Badge team={owner} solid />
        {!match?.result && <b>{score ? `${score.runs}/${score.wickets}` : '–'}</b>}
        {match?.result ? (
          <b className="slim-result">{match.result.text}</b>
        ) : moment ? (
          <span className="flash" key={moment.ball.seq}><b>{moment.kind}</b> {hero}</span>
        ) : (
          <>
            <span>{score?.overs ?? '–'} ov</span>
            <span className="slim-situation">{match && situation(match)}</span>
            <span className={`status ${status}`}>{STATUS_TEXT[status]}</span>
          </>
        )}
      </section>
    </>
  );
}

const sceneOf = (match) => match && `${match.run_id}-${match.innings}`;
const isSameScene = (a, b) => sceneOf(a) === sceneOf(b) && !a?.result === !b?.result;

// The last ball of an innings can be a big one, and the next innings or the
// result is there at once. Then the old scene stays until the moment is over.
function useHeld(newest, isBusy) {
  const [held, setHeld] = useState(newest);
  const show = isBusy && held && !isSameScene(held, newest) ? held : newest;
  if (show !== held) setHeld(show);
  return show;
}

// When the colour of the page changes, the old one leaves the screen sideways
// and uncovers the new one: { team, times }, or null before the first change.
function useWipe(match) {
  const owner = ownerOf(match);
  const [now, setNow] = useState({ owner, wipe: null });
  if (owner !== now.owner) {
    const times = (now.wipe?.times ?? 0) + 1;
    setNow({ owner, wipe: now.owner ? { team: now.owner, times } : null });
  }
  return now.wipe;
}

function useScrolledAway(ref) {
  const [isAway, setIsAway] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      setIsAway(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    }, { rootMargin: '-48px 0px 0px' }); // the height of the slim bar
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return isAway;
}

// Beams from the two top corners and a big faint badge, cropped by the edge.
function Floodlights({ team }) {
  return (
    <div className="floodlights" aria-hidden="true">
      <svg className="beams" viewBox="0 0 100 100" preserveAspectRatio="none">
        <linearGradient id="beam" x2="0" y2="1">
          <stop className="beam-start" />
          <stop className="beam-end" offset="1" />
        </linearGradient>
        <path fill="url(#beam)" d="M4 0H7L46 100H14ZM9 0H12L84 100H56ZM96 0H93L54 100H86ZM91 0H88L16 100H44Z" />
      </svg>
      <svg className="big-badge" viewBox="0 0 48 48"><path d={lookOf(team).badge} /></svg>
    </div>
  );
}

function timeText(iso) {
  const time = new Date(iso);
  const isToday = time.toDateString() === new Date().toDateString();
  return time.toLocaleString([], {
    hour: '2-digit', minute: '2-digit', ...(!isToday && { day: 'numeric', month: 'short' }),
  });
}

function situation(match) {
  if (match.result) return match.result.text;
  const chase = chaseOf(match);
  if (!chase) return 'Batting first';
  if (chase.runs === 0) return 'Target reached';
  return `Need ${count(chase.runs, 'run')} from ${count(chase.balls, 'ball')}`;
}

function Rates({ match }) {
  const chase = match && !match.result ? chaseOf(match) : null;
  const required = chase?.balls > 0 ? ((chase.runs * 6) / chase.balls).toFixed(2) : null;
  return (
    <p className="rates">
      <span>Run rate <b>{match ? match.score.run_rate.toFixed(2) : '–'}</b></span>
      {match?.target && <span>Target <b>{match.target}</b></span>}
      {required && <span>Required <b>{required}</b></span>}
    </p>
  );
}

// The key contains the number, so a numeral that changes is new, and moves in.
// "200/10" is set smaller, to fit on a small phone.
function Numerals({ score }) {
  const runs = String(score?.runs ?? '–');
  const wickets = String(score?.wickets ?? '–');
  const numerals = (text) => [...text].map((character, i) => (
    <span key={`${i}${character}`}>{character}</span>
  ));
  return (
    <span className={runs.length + wickets.length > 4 ? 'numerals long' : 'numerals'} aria-hidden="true">
      {numerals(runs)}
      <span className="wickets"><i />{numerals(wickets)}</span>
    </span>
  );
}

function Batters({ innings }) {
  const ends = [innings?.striker, innings?.non_striker];
  return (
    <ul className="batters" aria-label="Batting now">
      {ends.map((name, i) => {
        const batter = innings?.batting.find((b) => b.name === name);
        return (
          <li key={i}>
            {batter ? (
              <>
                <span className="name">
                  {name}
                  {i === 0 && <span className="on-strike"><span className="visually-hidden"> on strike</span></span>}
                </span>
                <span><b>{batter.runs}</b> ({batter.balls})</span>
              </>
            ) : <span className="name">–</span>}
          </li>
        );
      })}
    </ul>
  );
}

function Bowler({ innings }) {
  const bowler = innings?.bowling.find((b) => b.name === innings.bowler);
  return (
    <p className="bowler">
      <span className="visually-hidden">Bowling now: </span>
      <span className="name">{bowler?.name ?? '–'}</span>
      <span>{bowler && <><b>{bowler.wickets}/{bowler.runs}</b> ({bowler.overs})</>}</span>
    </p>
  );
}

function ThisOver({ match, balls }) {
  const latest = groupByOver(balls)[0];
  // Between two innings the latest over still belongs to the other team.
  const over = latest?.inningsKey === sceneOf(match) ? latest : null;
  const bowled = over ? [...over.balls].reverse() : [];
  const left = Math.max(0, 6 - bowled.filter((ball) => ball.is_legal).length);
  const slots = [...bowled, ...Array(left).fill(null)];
  return (
    <div className="this-over">
      <p>Over {over?.over ?? match?.over ?? '–'}</p>
      <ol aria-label="Balls of this over">
        {/* Slots stay where they are, and a ball fills the next one. */}
        {slots.map((ball, i) => (ball
          ? <li key={i} className={`chip ${eventOf(ball) ?? ''}`} data-length={ballLabel(ball).length}>{ballLabel(ball)}</li>
          : <li key={i} className="chip waiting" aria-hidden="true" />))}
      </ol>
    </div>
  );
}
