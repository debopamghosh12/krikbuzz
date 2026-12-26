// The live match at the top of the home page, on a flood of the batting team's
// colour. All of it is one link to the match. Every row has its height from the
// start, so nothing jumps.
import Badge from './Badge.jsx';
import Floodlights from './Floodlights.jsx';
import Numerals from './Numerals.jsx';
import { ballLabel, eventOf, ownerOf, situation } from './matchState.js';
import { LIVE_MATCH } from './pages.js';
import { Link } from './router.jsx';
import { longStatus } from './statusText.js';
import { themeOf } from './teams.js';

const BALLS_SHOWN = 6;

// match and balls are undefined while loading. header: the top bar.
export default function LiveHero({ match, balls = [], status, updatedAt, header }) {
  const owner = ownerOf(match);
  const statusText = longStatus(status, updatedAt);
  return (
    <div className="stage themed" style={themeOf(owner)}>
      <Floodlights team={owner} />
      {header}
      <p className="visually-hidden" role="status">{statusText}</p>
      <section aria-labelledby="live-title">
        <Link to={LIVE_MATCH} className="live-hero">
          <span className="live-title"><b id="live-title">Live now</b></span>
          <span className={`status ${status}`} aria-hidden="true">{statusText}</span>
          <Sides match={match} />
          <Score score={match?.score} team={match?.batting_team} />
          <span className="situation">{match ? situation(match) : 'Loading the match…'}</span>
          <LastBalls balls={balls.filter((ball) => ball.run_id === match?.run_id).slice(-BALLS_SHOWN)} />
          <span className="watch">Watch live</span>
        </Link>
      </section>
    </div>
  );
}

// The batting team first. The other one shows its score once it has batted.
function Sides({ match }) {
  const batting = match?.batting_team;
  const other = match?.teams.find((team) => team !== batting);
  const first = match?.innings === 2 ? match.scorecard.innings[0] : null;
  return (
    <span className="hero-teams">
      <span className="hero-batting"><Badge team={batting} solid /> <b>{batting ?? '–'}</b></span>{' '}
      <span className="hero-other">
        {other && <>v <Badge team={other} plain /> {other}</>}
        {first && <> <b>{first.runs}/{first.wickets}</b> ({first.overs})</>}
      </span>
    </span>
  );
}

function Score({ score, team }) {
  return (
    <span className="score">
      <span className="visually-hidden">
        {score && `${team} ${score.runs} for ${score.wickets} after ${score.overs} overs. `}
      </span>
      <Numerals score={score} />
      <span className="overs" aria-hidden="true">{score?.overs ?? '–'}<small>overs</small></span>
    </span>
  );
}

function LastBalls({ balls }) {
  const slots = [...balls, ...Array(BALLS_SHOWN - balls.length).fill(null)];
  return (
    <span className="last-balls">
      <span className="last-label">Last {BALLS_SHOWN} balls<span className="visually-hidden">: </span></span>
      {slots.map((ball, i) => (ball
        ? <span key={ball.seq} className={`chip ${eventOf(ball) ?? ''}`} data-length={ballLabel(ball).length}>{ballLabel(ball)}{' '}</span>
        : <span key={i} className="chip waiting" aria-hidden="true" />))}
    </span>
  );
}
