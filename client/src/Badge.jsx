import { lookOf } from './teams.js';

// A team's badge, always next to its name, so screen readers skip it.
// solid: filled with the accent colour, for the team that is batting.
// plain: without the letters, for where they would be too small to read.
export default function Badge({ team, solid = false, plain = false }) {
  const { badge, letters, lettersAt: [x, y], flood, accent, onAccent } = lookOf(team);
  return (
    <svg className="badge" viewBox="0 0 48 48" aria-hidden="true">
      <path d={badge} fill={solid ? accent : flood} stroke={accent} strokeWidth="2" strokeLinejoin="round" />
      {!plain && (
        <text x={x} y={y} fill={solid ? onAccent : accent} textAnchor="middle" dominantBaseline="central">
          {letters}
        </text>
      )}
    </svg>
  );
}
