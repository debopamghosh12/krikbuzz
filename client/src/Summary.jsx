export default function Summary({ summary }) {
  const { innings, batting_team, text, highlights } = summary;
  return (
    <section className="summary" aria-label={`Summary of innings ${innings}, ${batting_team}`}>
      <h3>Innings {innings} in short</h3>
      <p>{text}</p>
      <ul>
        {highlights.map((highlight) => <li key={highlight}>{highlight}</li>)}
      </ul>
    </section>
  );
}
