import { Fragment } from 'react';
import Summary from './Summary.jsx';
import { ballLabel, count, eventOf, groupByOver } from './matchState.js';

// Ball by ball with commentary, newest first.
// summaries: finished innings, by "run-innings".
export default function LiveFeed({ balls, lines, summaries }) {
  if (balls.length === 0) return <p className="empty">Waiting for the first ball…</p>;
  return groupByOver(balls).map((over, i, overs) => (
    <Fragment key={over.key}>
      {/* Above the last over of its innings, because the newest comes first. */}
      {over.inningsKey !== overs[i - 1]?.inningsKey && summaries[over.inningsKey]
        && <Summary summary={summaries[over.inningsKey]} />}
      <Over over={over} lines={lines} />
    </Fragment>
  ));
}

function Over({ over, lines }) {
  return (
    <section className="over">
      <h2>
        Over {over.over}
        <small>Innings {over.innings}{runsText(over.balls)}</small>
      </h2>
      <ol>
        {over.balls.map((ball) => (
          <li key={ball.seq} data-seq={ball.seq}>
            <span className={`chip ${eventOf(ball) ?? ''}`}>{ballLabel(ball)}</span>
            {/* The space is there before the text is, so nothing moves. */}
            <span className="commentary">{lines[ball.seq]?.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// The oldest over on the page may have lost its first balls: then say nothing.
function runsText(balls) {
  if (balls.at(-1).delivery !== 1) return '';
  return ` · ${count(balls.reduce((sum, ball) => sum + ball.runs, 0), 'run')}`;
}
