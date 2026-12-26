import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import Summary from './Summary.jsx';
import { ballLabel, count, eventOf, groupByOver } from './matchState.js';
import { themeOf } from './teams.js';

const EVENT_TEXT = { four: 'Four', six: 'Six', wicket: 'Wicket' };

// Ball by ball with commentary, newest first.
// summaries: finished innings, by "run-innings".
export default function LiveFeed({ match, balls, lines, summaries }) {
  const feed = useRef(null);
  const teamsOf = useTeamsByRun(match);
  useSlideIn(feed, balls.at(-1)?.seq);
  if (balls.length === 0) return <p className="empty">Waiting for the first ball…</p>;
  return (
    <div className="feed" ref={feed}>
      {groupByOver(balls).map((over, i, overs) => (
        <Fragment key={over.key}>
          {/* Above the last over of its innings, because the newest comes first. */}
          {over.inningsKey !== overs[i - 1]?.inningsKey && summaries[over.inningsKey]
            && <Summary summary={summaries[over.inningsKey]} />}
          <Over over={over} team={teamsOf[over.balls[0].run_id]?.[over.innings - 1]} lines={lines} />
        </Fragment>
      ))}
    </div>
  );
}

// The feed keeps the last overs of the match before this one, and a ball does
// not say who plays. So remember the teams of every match we have seen.
function useTeamsByRun({ run_id: runId, teams }) {
  const [known, setKnown] = useState({ [runId]: teams });
  if (known[runId]) return known;
  const next = { ...known, [runId]: teams };
  setKnown(next);
  return next;
}

// A new ball pushes the older ones down. They start where they were and slide
// to their new place, and the new one comes out from under the heading. If the
// fan has scrolled past the new ball, the browser keeps what they are reading
// where it is, so then nothing may move.
function useSlideIn(feed, newestSeq) {
  const lastSeq = useRef(newestSeq);
  useLayoutEffect(() => {
    const isNext = newestSeq === lastSeq.current + 1; // and not many at once
    lastSeq.current = newestSeq;
    const over = feed.current?.querySelector('.over');
    const row = over?.querySelector('li');
    if (!isNext || !row || row.getBoundingClientRect().top < 0) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const isNewOver = row.nextElementSibling === null;
    const added = isNewOver ? over : row;
    const height = (added.nextElementSibling?.getBoundingClientRect().top ?? added.getBoundingClientRect().bottom)
      - added.getBoundingClientRect().top;
    const moved = [added, ...followers(over), ...(isNewOver ? [] : followers(row))];
    const timing = { duration: 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
    for (const element of moved) {
      element.animate([{ transform: `translateY(${-height}px)` }, { transform: 'none' }], timing);
    }
  }, [feed, newestSeq]);
}

const followers = (element) => {
  const siblings = [...element.parentElement.children];
  return siblings.slice(siblings.indexOf(element) + 1);
};

function Over({ over, team, lines }) {
  const { runs, wickets } = over.balls[0].score;
  return (
    <section className="over themed" style={themeOf(team)}>
      <h2>
        <span className="over-number">Over {over.over}</span>
        <small><span className="visually-hidden">Innings {over.innings}, </span>{overText(over.balls)}</small>
        <span className="over-score"><span className="visually-hidden">Score </span>{runs}/{wickets}</span>
      </h2>
      <ol>
        {over.balls.map((ball) => <Ball key={ball.seq} ball={ball} text={lines[ball.seq]?.text} />)}
      </ol>
    </section>
  );
}

// The space for the commentary is there before the text is, so nothing moves.
function Ball({ ball, text }) {
  const event = eventOf(ball);
  if (!event) {
    return (
      <li data-seq={ball.seq}>
        <span className="chip" data-length={ballLabel(ball).length}>{ballLabel(ball)}</span>
        <span className="commentary">{text}</span>
      </li>
    );
  }
  return (
    <li data-seq={ball.seq} className={`big ${event}`}>
      <span className="event-name">{EVENT_TEXT[event]}</span>
      <span className="event-score">{ball.score.runs}/{ball.score.wickets}<small>{ball.score.overs}</small></span>
      <span className="commentary">{text}</span>
    </li>
  );
}

// The oldest over on the page may have lost its first balls: then say nothing.
function overText(balls) {
  if (balls.at(-1).delivery !== 1) return '';
  const wickets = balls.filter((ball) => ball.wicket).length;
  const runs = count(balls.reduce((sum, ball) => sum + ball.runs, 0), 'run');
  return wickets ? `${runs}, ${count(wickets, 'wicket')}` : runs;
}
