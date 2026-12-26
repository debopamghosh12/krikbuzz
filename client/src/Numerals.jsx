// The key contains the number, so a numeral that changes is new, and moves in.
// "200/10" is set smaller, to fit on a small phone.
export default function Numerals({ score }) {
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
