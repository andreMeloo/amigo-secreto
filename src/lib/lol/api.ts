/**
 * Data access for the LoL tournaments module. Every function throws an
 * AppError with a PT-BR message. Tables are protected by RLS (owner + module);
 * roster, results and schedule changes go through database functions.
 */
import { supabase } from '../supabase';
import { toAppError } from '../errors';
import type { Json } from '../database.types';
import type {
  LolMatchRow,
  LolPlayerInsert,
  LolPlayerRow,
  LolRestrictionRow,
  LolRosterRow,
  LolSeasonRow,
  LolTeamRow,
  LolTournamentInsert,
  LolTournamentRow,
  ModuleName,
} from './types';
import type { PlannedMatch } from './schedule';
import type { Role, Tier } from './tiers';

function unwrap<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw toAppError(result.error);
  return result.data as NonNullable<T>;
}

// ---------------------------------------------------------------------------
// Modules
// ---------------------------------------------------------------------------
export async function getMyModules(): Promise<ModuleName[]> {
  const result = await supabase.from('module_access').select('*');
  // Database without migration 0007 yet: behave as before (gift exchange only).
  const code = (result.error as { code?: string } | null)?.code;
  if (code === 'PGRST205' || code === '42P01') return ['gift_exchange'];
  return unwrap(result).map((r) => r.module);
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------
export async function listPlayers(): Promise<LolPlayerRow[]> {
  return unwrap(await supabase.from('lol_players').select('*').order('name'));
}

export async function createPlayers(input: LolPlayerInsert[]): Promise<LolPlayerRow[]> {
  if (input.length === 0) return [];
  return unwrap(await supabase.from('lol_players').insert(input).select('*'));
}

export async function updatePlayer(id: string, patch: Partial<LolPlayerInsert>): Promise<LolPlayerRow> {
  return unwrap(await supabase.from('lol_players').update(patch).eq('id', id).select('*').single());
}

export async function deletePlayer(id: string): Promise<void> {
  unwrap(await supabase.from('lol_players').delete().eq('id', id));
}

// ---------------------------------------------------------------------------
// Restrictions ("never on the same team")
// ---------------------------------------------------------------------------
export async function listRestrictions(): Promise<LolRestrictionRow[]> {
  return unwrap(await supabase.from('lol_player_restrictions').select('*').order('created_at'));
}

export async function createRestriction(a: string, b: string, note: string | null): Promise<void> {
  unwrap(await supabase.from('lol_player_restrictions').insert({ player_a_id: a, player_b_id: b, note }));
}

export async function deleteRestriction(id: string): Promise<void> {
  unwrap(await supabase.from('lol_player_restrictions').delete().eq('id', id));
}

// ---------------------------------------------------------------------------
// Seasons
// ---------------------------------------------------------------------------
export async function listSeasons(): Promise<LolSeasonRow[]> {
  return unwrap(await supabase.from('lol_seasons').select('*').order('created_at', { ascending: false }));
}

export async function createSeason(name: string): Promise<LolSeasonRow> {
  return unwrap(await supabase.from('lol_seasons').insert({ name }).select('*').single());
}

export async function renameSeason(id: string, name: string): Promise<void> {
  unwrap(await supabase.from('lol_seasons').update({ name }).eq('id', id));
}

export async function deleteSeason(id: string): Promise<void> {
  unwrap(await supabase.from('lol_seasons').delete().eq('id', id));
}

// ---------------------------------------------------------------------------
// Tournaments
// ---------------------------------------------------------------------------
export async function listTournaments(): Promise<LolTournamentRow[]> {
  return unwrap(await supabase.from('lol_tournaments').select('*').order('created_at', { ascending: false }));
}

export async function createTournament(input: LolTournamentInsert): Promise<LolTournamentRow> {
  return unwrap(await supabase.from('lol_tournaments').insert(input).select('*').single());
}

export async function updateTournament(id: string, patch: Partial<LolTournamentInsert>): Promise<LolTournamentRow> {
  return unwrap(await supabase.from('lol_tournaments').update(patch).eq('id', id).select('*').single());
}

export async function deleteTournament(id: string): Promise<void> {
  unwrap(await supabase.from('lol_tournaments').delete().eq('id', id));
}

export interface TournamentBundle {
  tournament: LolTournamentRow;
  teams: LolTeamRow[];
  roster: LolRosterRow[];
  matches: LolMatchRow[];
}

export async function getTournamentBundle(id: string): Promise<TournamentBundle> {
  const [t, teams, roster, matches] = await Promise.all([
    supabase.from('lol_tournaments').select('*').eq('id', id).maybeSingle(),
    supabase.from('lol_teams').select('*').eq('tournament_id', id).order('position'),
    supabase.from('lol_tournament_players').select('*').eq('tournament_id', id),
    supabase.from('lol_matches').select('*').eq('tournament_id', id).order('round').order('position'),
  ]);
  const tournament = unwrap(t);
  if (!tournament) throw toAppError({ message: 'NOT_FOUND' });
  return { tournament, teams: unwrap(teams), roster: unwrap(roster), matches: unwrap(matches) };
}

export async function addPlayersToTournament(tournamentId: string, playerIds: string[]): Promise<void> {
  if (playerIds.length === 0) return;
  unwrap(
    await supabase
      .from('lol_tournament_players')
      .insert(playerIds.map((player_id) => ({ tournament_id: tournamentId, player_id }))),
  );
}

export async function removePlayerFromTournament(tournamentId: string, playerId: string): Promise<void> {
  unwrap(
    await supabase.from('lol_tournament_players').delete().eq('tournament_id', tournamentId).eq('player_id', playerId),
  );
}

export interface TeamPayload {
  name: string;
  players: Array<{ player_id: string; role: Role | null }>;
}

export async function saveTeams(tournamentId: string, teams: TeamPayload[]): Promise<void> {
  unwrap(await supabase.rpc('lol_save_teams', { p_tournament_id: tournamentId, p_teams: teams as unknown as Json }));
}

export async function movePlayer(tournamentId: string, playerId: string, teamId: string | null, role: Role | null): Promise<void> {
  unwrap(
    await supabase.rpc('lol_move_player', {
      p_tournament_id: tournamentId,
      p_player_id: playerId,
      p_team_id: teamId,
      p_role: role,
    }),
  );
}

export async function swapPlayers(tournamentId: string, a: string, b: string): Promise<void> {
  unwrap(await supabase.rpc('lol_swap_players', { p_tournament_id: tournamentId, p_player_a: a, p_player_b: b }));
}

export async function updateTeam(teamId: string, patch: { name?: string; captain_player_id?: string | null }): Promise<void> {
  unwrap(await supabase.from('lol_teams').update(patch).eq('id', teamId));
}

export async function saveMatches(tournamentId: string, scope: 'all' | 'knockout', matches: PlannedMatch[]): Promise<void> {
  unwrap(
    await supabase.rpc('lol_save_matches', {
      p_tournament_id: tournamentId,
      p_scope: scope,
      p_matches: matches as unknown as Json,
    }),
  );
}

export async function reportResult(matchId: string, scoreA: number, scoreB: number): Promise<void> {
  unwrap(await supabase.rpc('lol_report_result', { p_match_id: matchId, p_score_a: scoreA, p_score_b: scoreB }));
}

export async function clearResult(matchId: string): Promise<void> {
  unwrap(await supabase.rpc('lol_clear_result', { p_match_id: matchId }));
}

export async function setChampion(tournamentId: string, teamId: string | null): Promise<void> {
  unwrap(await supabase.rpc('lol_set_champion', { p_tournament_id: tournamentId, p_team_id: teamId }));
}

export async function setMatchSchedule(matchId: string, scheduledAt: string | null): Promise<void> {
  unwrap(await supabase.from('lol_matches').update({ scheduled_at: scheduledAt }).eq('id', matchId));
}

export async function regeneratePublicLink(tournamentId: string): Promise<string> {
  return unwrap(await supabase.rpc('lol_regenerate_public_link', { p_tournament_id: tournamentId }));
}

// ---------------------------------------------------------------------------
// History (season or all tournaments)
// ---------------------------------------------------------------------------
export interface HistoryData {
  tournaments: LolTournamentRow[];
  teams: LolTeamRow[];
  roster: LolRosterRow[];
  matches: LolMatchRow[];
}

export async function getHistory(seasonId: string | null): Promise<HistoryData> {
  let q = supabase.from('lol_tournaments').select('*');
  if (seasonId) q = q.eq('season_id', seasonId);
  const tournaments = unwrap(await q.order('created_at', { ascending: false }));
  const ids = tournaments.map((t) => t.id);
  if (ids.length === 0) return { tournaments, teams: [], roster: [], matches: [] };
  const [teams, roster, matches] = await Promise.all([
    supabase.from('lol_teams').select('*').in('tournament_id', ids),
    supabase.from('lol_tournament_players').select('*').in('tournament_id', ids),
    supabase.from('lol_matches').select('*').in('tournament_id', ids),
  ]);
  return { tournaments, teams: unwrap(teams), roster: unwrap(roster), matches: unwrap(matches) };
}

// ---------------------------------------------------------------------------
// Public view (no login)
// ---------------------------------------------------------------------------
export interface PublicPlayer {
  id: string;
  name: string;
  riot_id: string | null;
  tier: Tier;
  division: number | null;
  role?: Role | null;
}
export interface PublicTeam {
  id: string;
  name: string;
  position: number;
  captain_player_id: string | null;
  players: PublicPlayer[];
}
export type PublicMatch = Omit<LolMatchRow, 'tournament_id'>;
export type PublicView =
  | {
      status: 'ok';
      tournament: Pick<
        LolTournamentRow,
        'name' | 'description' | 'starts_on' | 'format' | 'team_count' | 'round_robin_legs' | 'group_count' | 'advance_per_group' | 'status' | 'champion_team_id'
      >;
      teams: PublicTeam[];
      reserves: PublicPlayer[];
      matches: PublicMatch[];
    }
  | { status: 'invalid' | 'rate_limited' };

export async function getPublicView(slug: string): Promise<PublicView> {
  return unwrap(await supabase.rpc('lol_get_public_view', { p_slug: slug })) as unknown as PublicView;
}

export function buildPublicTournamentUrl(slug: string, base: string): string {
  return `${base}#/t/${slug}`;
}
