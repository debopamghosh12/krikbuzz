// The scoreboard at the top, made like the ones at a ground: numbers on plates.
// Every row is there from the start and keeps its height, so nothing jumps.
import { useEffect, useRef, useState } from 'react';
import { ballLabel, chaseOf, count, eventOf, groupByOver } from './matchState.js';

const STATUS_TEXT = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  error: 'Disconnected',
};
const EVENT_TEXT = { four: 'Four', six: 'Six', wicket: 'Wicket' };
const EVENT_MS = 1_800;

// match and balls are undefined while loading. updatedAt: when the score was new.
export default function Board({ match, balls = [], status, updatedAt }) {
  const event = useBigEvent(balls.at(-1));
  const score = match?.score;
  const innings = match?.scorecard.innings[match.innings - 1];
  return (
    <section className={`board ${status}`} aria-label="Scoreboard">
      <div className="board-inner">
        <p className="teams">{match ? match.teams.join(' v ') : 'Loading the match…'}</p>
        <p className={`status ${status}`} role="status">
          {STATUS_TEXT[status]}
          {status === 'offline' && updatedAt && `, last updated at ${timeText(updatedAt)}`}
        </p>

        <p className="score">
          <span className="visually-hidden">
            {score && `${match.batting_team} ${score.runs} for ${score.wickets} after ${score.overs} overs`}
          </span>
          <Plates text={score ? `${score.runs}/${score.wickets}` : '–/–'} />
          <span className="overs" aria-hidden="true">{score?.overs ?? '–'}<small> ov</small></span>
        </p>
        <p className="rates">
          <span>Run rate <b>{score ? score.run_rate.toFixed(2) : '–'}</b></span>
          <span>Target <b>{match?.target ?? '–'}</b></span>
        </p>
        {event && <p className={`event ${event}`} aria-hidden="true">{EVENT_TEXT[event]}</p>}

        <p className="situation">{match && situation(match)}</p>
        {match?.result && status !== 'offline'
          ? <p className="batters next-match">Next match starting</p>
          : <Batters innings={innings} />}
        <Bowler innings={innings} />
        <ThisOver balls={balls} />
      </div>
    </section>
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
  if (!chase) return `${match.batting_team} batting first`;
  if (chase.runs === 0) return `${match.batting_team} reached the target`;
  const rate = chase.balls > 0 ? ` · ${((chase.runs * 6) / chase.balls).toFixed(2)} an over` : '';
  return `Need ${count(chase.runs, 'run')} from ${count(chase.balls, 'ball')}${rate}`;
}

// The key contains the number, so a plate that changes is new, and flips in.
// "200/10" gets narrower plates, to fit on a small phone.
function Plates({ text }) {
  return (
    <span className={text.length > 5 ? 'plates long' : 'plates'} aria-hidden="true">
      {[...text].map((character, i) => (
        <span key={`${i}${character}`} className={character === '/' ? 'slash' : 'plate'}>{character}</span>
      ))}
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

function ThisOver({ balls }) {
  const over = groupByOver(balls)[0];
  const bowled = over ? [...over.balls].reverse() : [];
  const left = Math.max(0, 6 - bowled.filter((ball) => ball.is_legal).length);
  const slots = [...bowled, ...Array(left).fill(null)];
  return (
    <div className="this-over">
      <p>{over ? `Over ${over.over}` : 'Over –'}</p>
      <ol aria-label="Balls of this over">
        {/* Slots stay where they are, and a ball fills the next one. */}
        {slots.map((ball, i) => (ball
          ? <li key={i} className={`chip ${eventOf(ball) ?? ''}`}>{ballLabel(ball)}</li>
          : <li key={i} className="chip waiting" aria-hidden="true" />))}
      </ol>
    </div>
  );
}

// 'four', 'six' or 'wicket' for a moment after such a ball, otherwise null.
function useBigEvent(ball) {
  const [event, setEvent] = useState(null);
  const lastSeq = useRef(null);
  useEffect(() => {
    if (!ball) return undefined;
    const isNew = lastSeq.current !== null && ball.seq !== lastSeq.current;
    lastSeq.current = ball.seq;
    if (!isNew) return undefined; // the page has just opened
    setEvent(eventOf(ball));
    const timer = setTimeout(() => setEvent(null), EVENT_MS);
    return () => clearTimeout(timer);
  }, [ball]);
  return event;
}
