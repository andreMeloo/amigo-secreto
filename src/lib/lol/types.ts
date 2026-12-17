/** Row types of the LoL module tables (mirror supabase/migrations/…0007). */
import type { Role, RolePreference, Tier } from './tiers';

export type ModuleName = 'gift_exchange' | 'lol';
export type TournamentFormat = 'round_robin' | 'single_elimination' | 'groups_knockout';
export type TournamentStatus = 'draft' | 'teams_ready' | 'in_progress' | 'finished';
export type BestOf = 1 | 3 | 5;

export type LolSeasonRow = { id: string; owner_id: string; name: string; created_at: string };
export type LolSeasonInsert = { name: string };

export type LolPlayerRow = {
  id: string;
  owner_id: string;
  name: string;
  riot_id: string | null;
  tier: Tier;
  division: number | null;
  primary_role: RolePreference;
  secondary_role: RolePreference | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};
export type LolPlayerInsert = {
  name: string;
  riot_id?: string | null;
  tier?: Tier;
  division?: number | null;
  primary_role?: RolePreference;
  secondary_role?: RolePreference | null;
  notes?: string | null;
  is_active?: boolean;
};

export type LolRestrictionRow = {
  id: string;
  owner_id: string;
  player_a_id: string;
  player_b_id: string;
  note: string | null;
  created_at: string;
};
export type LolRestrictionInsert = { player_a_id: string; player_b_id: string; note?: string | null };

export type LolTournamentRow = {
  id: string;
  owner_id: string;
  season_id: string | null;
  name: string;
  description: string | null;
  starts_on: string | null;
  format: TournamentFormat;
  team_count: number;
  round_robin_legs: 1 | 2;
  group_count: number;
  advance_per_group: number;
  group_best_of: BestOf;
  knockout_best_of: BestOf;
  final_best_of: BestOf;
  status: TournamentStatus;
  champion_team_id: string | null;
  public_slug: string;
  created_at: string;
  updated_at: string;
};
export type LolTournamentInsert = Partial<
  Pick<
    LolTournamentRow,
    | 'season_id'
    | 'description'
    | 'starts_on'
    | 'format'
    | 'team_count'
    | 'round_robin_legs'
    | 'group_count'
    | 'advance_per_group'
    | 'group_best_of'
    | 'knockout_best_of'
    | 'final_best_of'
  >
> & { name: string };

export type LolTeamRow = {
  id: string;
  tournament_id: string;
  name: string;
  captain_player_id: string | null;
  position: number;
  created_at: string;
};

export type LolRosterRow = {
  tournament_id: string;
  player_id: string;
  team_id: string | null;
  assigned_role: Role | null;
  added_at: string;
};

export type LolMatchRow = {
  id: string;
  tournament_id: string;
  stage: 'league' | 'group' | 'knockout';
  group_index: number | null;
  round: number;
  position: number;
  best_of: BestOf;
  label: string | null;
  team_a_id: string | null;
  team_b_id: string | null;
  score_a: number | null;
  score_b: number | null;
  winner_team_id: string | null;
  is_bye: boolean;
  next_match_id: string | null;
  next_slot: 'a' | 'b' | null;
  scheduled_at: string | null;
  completed_at: string | null;
};
