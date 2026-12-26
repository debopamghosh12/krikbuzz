import { lookOf } from './teams.js';

// Beams from the two top corners and a big faint badge, cropped by the edge.
export default function Floodlights({ team }) {
  return (
    <div className="floodlights" aria-hidden="true">
      <svg className="beams" viewBox="0 0 100 100" preserveAspectRatio="none">
        <linearGradient id="beam" x2="0" y2="1">
          <stop className="beam-start" />
          <stop className="beam-end" offset="1" />
        </linearGradient>
        <path fill="url(#beam)" d="M4 0H7L46 100H14ZM9 0H12L84 100H56ZM96 0H93L54 100H86ZM91 0H88L16 100H44Z" />
      </svg>
      <svg className="big-badge" viewBox="0 0 48 48"><path d={lookOf(team).badge} /></svg>
    </div>
  );
}
