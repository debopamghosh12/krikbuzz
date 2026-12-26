// Runs per over and the run chase, as plain SVG. The line above each chart tells
// the exact numbers of the over under the pointer, or else of the newest one.
// Screen readers get all of it as text instead.
//
// Only the innings being played has its team's colour. The other one is grey,
// and dashed or an outline, because some teams' colours look alike.
import { useEffect, useRef, useState } from 'react';
import { axisTop, lineOf, oversOf, scoreAfter } from './chartState.js';
import { count } from './matchState.js';
import { themeOf } from './teams.js';

const WIDTH = 320;
const HEIGHT = 168;
const PLOT = { left: 26, right: 316, top: 10, bottom: 148 };
const OVERS = 20;
const x = (overs) => PLOT.left + ((PLOT.right - PLOT.left) * overs) / OVERS;

// run: from useRunBalls. isVisible: false while its tab is closed.
export default function Charts({ match, run, isVisible = true }) {
  const box = useRef(null);
  const { balls, failed, want } = run;

  useEffect(() => {
    if (!isVisible) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      want();
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [want, isVisible]);

  return (
    <div className="charts" ref={box}>
      {balls ? (
        <>
          <RunsPerOver match={match} balls={balls} />
          <RunChase match={match} balls={balls} />
        </>
      ) : (
        <div className="empty charts-loading">
          {failed
            ? <p className="error">Can't load the charts. <button type="button" onClick={want}>Try again</button></p>
            : <p>Loading the charts…</p>}
        </div>
      )}
    </div>
  );
}

function RunsPerOver({ match, balls }) {
  const [pointed, onPoint] = useState(null); // an over, or null
  const team = match.teams[match.innings - 1];
  const other = match.teams[2 - match.innings];
  const overs = oversOf(balls, match.innings);
  const others = match.innings === 2 ? oversOf(balls, 1) : [];
  const top = axisTop(Math.max(0, ...[...overs, ...others].map((over) => over.runs)), 5, 15);
  const y = (runs) => PLOT.bottom - ((PLOT.bottom - PLOT.top) * runs) / top;
  const bar = (over, runs, inset) => ({
    x: x(over - 1) + inset, width: x(1) - x(0) - 2 * inset, y: y(runs), height: PLOT.bottom - y(runs), rx: 1.5,
  });

  const shown = pointed ?? overs.at(-1)?.over ?? 1;
  const tell = (list) => {
    const over = list.find((o) => o.over === shown);
    if (!over) return '–';
    return over.wickets ? `${count(over.runs, 'run')}, ${count(over.wickets, 'wicket')}` : count(over.runs, 'run');
  };
  return (
    <figure className="chart themed" style={themeOf(team)}>
      <h3>Runs per over</h3>
      <Key items={[
        { name: team, kind: 'bar', value: tell(overs) },
        match.innings === 2 && { name: other, kind: 'outline', value: tell(others) },
      ]} at={`Over ${shown}`} />
      <Plot top={top} step={5} y={y} onPoint={(at) => onPoint(at === null ? null : Math.floor(at) + 1)}>
        <rect className="pointed" x={x(shown - 1)} width={x(1) - x(0)} y={PLOT.top} height={PLOT.bottom - PLOT.top} />
        {others.map(({ over, runs }) => <rect key={over} className="other-bar" {...bar(over, runs, 1)} />)}
        {overs.map(({ over, runs }) => <rect key={over} className="bar" {...bar(over, runs, 3)} />)}
        {overs.flatMap(({ over, runs, wickets }) => Array.from({ length: wickets }, (_, i) => (
          <Wicket key={`${over}-${i}`} cx={x(over - 0.5)} cy={Math.max(5, y(runs) - 7 - i * 10)} />
        )))}
      </Plot>
      <p className="visually-hidden">
        {team}: {overs.map((o) => `over ${o.over}, ${count(o.runs, 'run')}${o.wickets ? ` and ${count(o.wickets, 'wicket')}` : ''}`).join('; ') || 'no balls yet'}.
      </p>
    </figure>
  );
}

function RunChase({ match, balls }) {
  const [pointed, onPoint] = useState(null); // whole overs, or null
  const lines = match.teams.slice(0, match.innings).map((team, i) => ({ team, line: lineOf(balls, i + 1) }));
  const now = lines.at(-1);
  const top = axisTop(Math.max(...lines.map(({ line }) => line.at(-1).runs)), 50, 100);
  const y = (runs) => PLOT.bottom - ((PLOT.bottom - PLOT.top) * runs) / top;
  const path = (line) => line.map((p) => `${x(p.at).toFixed(1)},${y(p.runs).toFixed(1)}`).join(' ');

  const reached = Math.floor(now.line.at(-1).at + 1e-9);
  const shown = pointed ?? reached;
  const title = match.innings === 2 ? 'Run chase' : 'The innings so far';
  return (
    <figure className="chart themed" style={themeOf(now.team)}>
      <h3>{title}</h3>
      <Key items={lines.map(({ team, line }, i) => ({
        name: team,
        kind: i === lines.length - 1 ? 'line' : 'dashed',
        value: scoreAfter(line, shown) ?? '–',
      })).reverse()} at={`After ${count(shown, 'over')}`} />
      <Plot top={top} step={50} y={y} onPoint={(overs) => onPoint(overs === null ? null : Math.round(overs))}>
        <line className="pointer" x1={x(shown)} x2={x(shown)} y1={PLOT.top} y2={PLOT.bottom} />
        {lines.length === 2 && (
          <polyline className="other-line" points={path(lines[0].line)} />
        )}
        <polyline className="line" points={path(now.line)} />
        {now.line.filter((p) => p.isWicket).map((p) => <Wicket key={p.wickets} cx={x(p.at)} cy={y(p.runs)} />)}
      </Plot>
      <p className="visually-hidden">
        {lines.map(({ team, line }) => {
          const { runs, wickets } = line.at(-1);
          const steps = [5, 10, 15].filter((overs) => scoreAfter(line, overs))
            .map((overs) => `${scoreAfter(line, overs)} after ${overs} overs`);
          return `${team}: ${[...steps, `${runs}/${wickets} ${match.innings === 2 && team !== now.team ? 'at the end' : 'now'}`].join(', ')}. `;
        })}
      </p>
    </figure>
  );
}

// Which team is which, with the numbers at the pointer. items may hold false.
function Key({ items, at }) {
  return (
    <div className="key" aria-hidden="true">
      <span>{at}</span>
      {items.filter(Boolean).map(({ name, kind, value }) => (
        <span key={name}><i className={kind} /> {name} <b>{value}</b></span>
      ))}
    </div>
  );
}

// The axes, and the pointer: onPoint(overs from 0 to 20), or null when it leaves.
function Plot({ top, step, y, onPoint, children }) {
  function point(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) * WIDTH) / box.width;
    const overs = ((at - PLOT.left) / (PLOT.right - PLOT.left)) * OVERS;
    onPoint(Math.min(OVERS - 0.01, Math.max(0, overs)));
  }
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      onPointerDown={point}
      onPointerMove={point}
      onPointerLeave={() => onPoint(null)}
    >
      {ticks.map((value) => (
        <g key={value}>
          <line className="grid" x1={PLOT.left} x2={PLOT.right} y1={y(value)} y2={y(value)} />
          <text x={PLOT.left - 5} y={y(value) + 4} textAnchor="end">{value}</text>
        </g>
      ))}
      {[5, 10, 15, 20].map((over) => <text key={over} x={x(over)} y={HEIGHT - 5} textAnchor="end">{over}</text>)}
      {children}
    </svg>
  );
}

// The same wedge as a wicket has everywhere, with a rim to stand out from a bar.
function Wicket({ cx, cy }) {
  return <path className="wicket-mark" d={`M${cx - 4.5} ${cy - 4}h9l-2 8h-5z`} />;
}
