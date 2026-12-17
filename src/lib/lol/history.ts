/**
 * Season history: tournaments, champions and per-player record
 * (series and games won/lost), built from stored results.
 * Rosters are the tournament's current rosters.
 */
import { computeStandings, type MatchResult } from './standings';

export interface HistoryTournament {
  id: string;
  name: string;
  starts_on: string | null;
  format: string;
  status: string;
  champion_team_id: string | null;
}
export interface HistoryTeam {
  id: string;
  tournament_id: string;
  name: string;
  position: number;
}
export interface HistoryRosterEntry {
  tournament_id: string;
  player_id: string;
  team_id: string | null;
}
export interface HistoryMatch extends MatchResult {
  id: string;
  tournament_id: string;
  stage: string;
  next_match_id: string | null;
  completed_at: string | null;
}

export interface PlayerRecord {
  playerId: string;
  tournaments: number;
  titles: number;
  seriesWon: number;
  seriesLost: number;
  gamesWon: number;
  gamesLost: number;
  /** Series win rate (0–1), null without series. */
  winRate: number | null;
}

export interface TournamentSummary {
  tournament: HistoryTournament;
  champion: HistoryTeam | null;
  runnerUp: HistoryTeam | null;
  seriesPlayed: number;
}

export function buildHistory(data: {
  tournaments: HistoryTournament[];
  teams: HistoryTeam[];
  roster: HistoryRosterEntry[];
  matches: HistoryMatch[];
}): { players: PlayerRecord[]; tournaments: TournamentSummary[] } {
  const teamById = new Map(data.teams.map((t) => [t.id, t]));
  const playersByTeam = new Map<string, string[]>();
  for (const r of data.roster) {
    if (!r.team_id) continue;
    const list = playersByTeam.get(r.team_id) ?? [];
    list.push(r.player_id);
    playersByTeam.set(r.team_id, list);
  }

  const records = new Map<string, PlayerRecord>();
  const rec = (id: string) => {
    let r = records.get(id);
    if (!r) {
      r = { playerId: id, tournaments: 0, titles: 0, seriesWon: 0, seriesLost: 0, gamesWon: 0, gamesLost: 0, winRate: null };
      records.set(id, r);
    }
    return r;
  };

  const tournamentIds = new Set(data.tournaments.map((t) => t.id));
  for (const r of data.roster) if (r.team_id && tournamentIds.has(r.tournament_id)) rec(r.player_id).tournaments++;

  for (const m of data.matches) {
    if (!tournamentIds.has(m.tournament_id) || m.is_bye || !m.winner_team_id || !m.team_a_id || !m.team_b_id) continue;
    const sides: Array<[string, number, number]> = [
      [m.team_a_id, m.score_a ?? 0, m.score_b ?? 0],
      [m.team_b_id, m.score_b ?? 0, m.score_a ?? 0],
    ];
    for (const [teamId, won, lost] of sides) {
      for (const pid of playersByTeam.get(teamId) ?? []) {
        const r = rec(pid);
        if (teamId === m.winner_team_id) r.seriesWon++;
        else r.seriesLost++;
        r.gamesWon += won;
        r.gamesLost += lost;
      }
    }
  }

  const summaries: TournamentSummary[] = data.tournaments.map((t) => {
    const matches = data.matches.filter((m) => m.tournament_id === t.id);
    const champion = t.champion_team_id ? (teamById.get(t.champion_team_id) ?? null) : null;
    if (champion) for (const pid of playersByTeam.get(champion.id) ?? []) rec(pid).titles++;
    let runnerUp: HistoryTeam | null = null;
    if (champion) {
      const final = matches.find((m) => m.stage === 'knockout' && !m.next_match_id && m.winner_team_id);
      if (final) {
        const loser = final.team_a_id === final.winner_team_id ? final.team_b_id : final.team_a_id;
        runnerUp = loser ? (teamById.get(loser) ?? null) : null;
      } else if (t.format === 'round_robin') {
        const teams = data.teams.filter((x) => x.tournament_id === t.id).sort((a, b) => a.position - b.position);
        const table = computeStandings(teams.map((x) => x.id), matches);
        const second = table.find((row) => row.teamId !== champion.id);
        runnerUp = second ? (teamById.get(second.teamId) ?? null) : null;
      }
    }
    return {
      tournament: t,
      champion,
      runnerUp,
      seriesPlayed: matches.filter((m) => !m.is_bye && m.winner_team_id).length,
    };
  });

  const players = [...records.values()].map((r) => {
    const total = r.seriesWon + r.seriesLost;
    return { ...r, winRate: total ? r.seriesWon / total : null };
  });
  players.sort(
    (a, b) =>
      b.titles - a.titles ||
      b.seriesWon - a.seriesWon ||
      (b.winRate ?? -1) - (a.winRate ?? -1) ||
      b.gamesWon - b.gamesLost - (a.gamesWon - a.gamesLost),
  );
  summaries.sort((a, b) => (b.tournament.starts_on ?? '').localeCompare(a.tournament.starts_on ?? ''));
  return { players, tournaments: summaries };
}
