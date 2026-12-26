import { ballLabel, count, eventOf, groupByOver } from './matchState.js';

// Ball by ball with commentary, newest first.
export default function LiveFeed({ balls, lines }) {
  if (balls.length === 0) return <p className="empty">Waiting for the first ball…</p>;
  return groupByOver(balls).map((over) => (
    <section key={over.key} className="over">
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
  ));
}

// The oldest over on the page may have lost its first balls: then say nothing.
function runsText(balls) {
  if (balls.at(-1).delivery !== 1) return '';
  return ` · ${count(balls.reduce((sum, ball) => sum + ball.runs, 0), 'run')}`;
}
