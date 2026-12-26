// The summary of a finished innings. Not a <section>, because on a wide screen
// the same one can be in the feed and in the scorecard.
export default function Summary({ summary }) {
  const { innings, text, highlights } = summary;
  return (
    <div className="summary">
      <h3>Innings {innings} in short</h3>
      <p>{text}</p>
      <ul>
        {highlights.map((highlight) => <li key={highlight}>{highlight}</li>)}
      </ul>
    </div>
  );
}
