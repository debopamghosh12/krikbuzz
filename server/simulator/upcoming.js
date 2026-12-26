// The next matches, for the home page. Only who plays and roughly when: how a
// match will go is decided by its script, but that is nobody's business yet.
import { teamsOfScript } from './fixtures.js';
import { SCRIPT_SEEDS } from './script.js';

export const BALLS_PER_MATCH = 230; // about the average of the 12 scripts

// scriptId and ballsBowled are those of the current run. defaultTeams: the
// teams of every new run if teamVariety is off. now: ms.
export function upcomingMatches({ scriptId, ballsBowled, defaultTeams, teamVariety, tickMs, now, count = 3 }) {
  const ballsLeft = Math.max(0, BALLS_PER_MATCH - ballsBowled);
  return Array.from({ length: count }, (_, i) => {
    const nextScript = ((scriptId + i) % SCRIPT_SEEDS.length) + 1; // as in withActiveRun
    const teams = teamVariety ? teamsOfScript(nextScript) : defaultTeams;
    return {
      teams: teams.map((team) => team.name),
      estimated_start: new Date(now + (ballsLeft + i * BALLS_PER_MATCH) * tickMs).toISOString(),
    };
  });
}
