/**
 * Standings for league / group stages.
 * Points: 3 per series won. Tie-breakers, in order:
 *   1. points, 2. head-to-head among the tied teams (series won),
 *   3. game difference, 4. games won, 5. team order (draw position).
 */
export interface MatchResult {
  team_a_id: string | null;
  team_b_id: string | null;
  score_a: number | null;
  score_b: number | null;
  winner_team_id: string | null;
  is_bye?: boolean;
}

export interface StandingRow {
  teamId: string;
  played: number;
  wins: number;
  losses: number;
  gamesWon: number;
  gamesLost: number;
  gameDiff: number;
  points: number;
}

export const POINTS_PER_WIN = 3;

function isPlayed(m: MatchResult): m is MatchResult & { team_a_id: string; team_b_id: string; winner_team_id: string } {
  return !m.is_bye && !!m.team_a_id && !!m.team_b_id && !!m.winner_team_id;
}

function tally(teamIds: readonly string[], matches: readonly MatchResult[]): Map<string, StandingRow> {
  const rows = new Map<string, StandingRow>(
    teamIds.map((id) => [id, { teamId: id, played: 0, wins: 0, losses: 0, gamesWon: 0, gamesLost: 0, gameDiff: 0, points: 0 }]),
  );
  for (const m of matches) {
    if (!isPlayed(m)) continue;
    const a = rows.get(m.team_a_id);
    const b = rows.get(m.team_b_id);
    if (!a || !b) continue;
    const sa = m.score_a ?? 0;
    const sb = m.score_b ?? 0;
    a.played++;
    b.played++;
    a.gamesWon += sa;
    a.gamesLost += sb;
    b.gamesWon += sb;
    b.gamesLost += sa;
    const [w, l] = m.winner_team_id === a.teamId ? [a, b] : [b, a];
    w.wins++;
    w.points += POINTS_PER_WIN;
    l.losses++;
  }
  for (const r of rows.values()) r.gameDiff = r.gamesWon - r.gamesLost;
  return rows;
}

export function computeStandings(teamIds: readonly string[], matches: readonly MatchResult[]): StandingRow[] {
  const rows = tally(teamIds, matches);
  const order = new Map(teamIds.map((id, i) => [id, i]));
  const byPoints = [...rows.values()].sort((x, y) => y.points - x.points);

  const result: StandingRow[] = [];
  let i = 0;
  while (i < byPoints.length) {
    let j = i;
    while (j < byPoints.length && byPoints[j]!.points === byPoints[i]!.points) j++;
    const tied = byPoints.slice(i, j);
    if (tied.length > 1) {
      const ids = new Set(tied.map((r) => r.teamId));
      const h2h = tally(
        [...ids],
        matches.filter((m) => m.team_a_id && m.team_b_id && ids.has(m.team_a_id) && ids.has(m.team_b_id)),
      );
      tied.sort(
        (x, y) =>
          h2h.get(y.teamId)!.wins - h2h.get(x.teamId)!.wins ||
          y.gameDiff - x.gameDiff ||
          y.gamesWon - x.gamesWon ||
          order.get(x.teamId)! - order.get(y.teamId)!,
      );
    }
    result.push(...tied);
    i = j;
  }
  return result;
}

export function allPlayed(matches: readonly MatchResult[]): boolean {
  return matches.length > 0 && matches.every((m) => m.is_bye || !!m.winner_team_id);
}
