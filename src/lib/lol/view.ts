/**
 * Derived views of a tournament (standings per group, upcoming matches…),
 * shared by the organizer pages and the public page.
 */
import { computeStandings, type StandingRow } from './standings';

export interface ViewTeam {
  id: string;
  position: number;
}

export interface ViewMatch {
  id: string;
  stage: 'league' | 'group' | 'knockout';
  group_index: number | null;
  round: number;
  position: number;
  team_a_id: string | null;
  team_b_id: string | null;
  score_a: number | null;
  score_b: number | null;
  winner_team_id: string | null;
  is_bye: boolean;
  scheduled_at: string | null;
  completed_at: string | null;
}

const STAGE_ORDER = { league: 0, group: 1, knockout: 2 } as const;

export function compareMatches(a: ViewMatch, b: ViewMatch): number {
  return (
    STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
    a.round - b.round ||
    (a.group_index ?? 0) - (b.group_index ?? 0) ||
    a.position - b.position
  );
}

/** Teams of each group, in team position order (groups live in the matches). */
export function groupsFromMatches(teams: ViewTeam[], matches: ViewMatch[]): string[][] {
  const pos = new Map(teams.map((t) => [t.id, t.position]));
  const groups = new Map<number, Set<string>>();
  for (const m of matches) {
    if (m.stage !== 'group' || m.group_index === null) continue;
    const set = groups.get(m.group_index) ?? new Set<string>();
    if (m.team_a_id) set.add(m.team_a_id);
    if (m.team_b_id) set.add(m.team_b_id);
    groups.set(m.group_index, set);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, set]) => [...set].sort((x, y) => (pos.get(x) ?? 0) - (pos.get(y) ?? 0)));
}

export function leagueStandings(teams: ViewTeam[], matches: ViewMatch[]): StandingRow[] {
  const ids = [...teams].sort((a, b) => a.position - b.position).map((t) => t.id);
  return computeStandings(
    ids,
    matches.filter((m) => m.stage === 'league'),
  );
}

export function groupStandings(teams: ViewTeam[], matches: ViewMatch[]): StandingRow[][] {
  return groupsFromMatches(teams, matches).map((ids, index) =>
    computeStandings(
      ids,
      matches.filter((m) => m.stage === 'group' && m.group_index === index),
    ),
  );
}

export function isReady(m: Pick<ViewMatch, 'is_bye' | 'team_a_id' | 'team_b_id'>): boolean {
  return !m.is_bye && !!m.team_a_id && !!m.team_b_id;
}

export function isDone(m: ViewMatch): boolean {
  return m.is_bye || !!m.winner_team_id;
}

/** Matches with both teams known and no result, scheduled first. */
export function upcomingMatches<T extends ViewMatch>(matches: T[]): T[] {
  return matches
    .filter((m) => isReady(m) && !m.winner_team_id)
    .sort((a, b) => {
      if (a.scheduled_at && b.scheduled_at) return a.scheduled_at.localeCompare(b.scheduled_at);
      if (a.scheduled_at) return -1;
      if (b.scheduled_at) return 1;
      return compareMatches(a, b);
    });
}

export function recentResults<T extends ViewMatch>(matches: T[], limit = 5): T[] {
  return matches
    .filter((m) => !m.is_bye && m.winner_team_id)
    .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
    .slice(0, limit);
}

export function groupStageFinished(matches: ViewMatch[]): boolean {
  const g = matches.filter((m) => m.stage === 'group');
  return g.length > 0 && g.every(isDone);
}

export function hasKnockout(matches: ViewMatch[]): boolean {
  return matches.some((m) => m.stage === 'knockout');
}

/** Score options of a best-of-N series, winner side first. */
export function seriesScores(bestOf: number): Array<[number, number]> {
  const win = Math.floor(bestOf / 2) + 1;
  const scores: Array<[number, number]> = [];
  for (let lose = 0; lose < win; lose++) scores.push([win, lose]);
  for (let lose = win - 1; lose >= 0; lose--) scores.push([lose, win]);
  return scores;
}
