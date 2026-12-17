/**
 * Database types for the Supabase client.
 *
 * Hand-maintained to mirror supabase/migrations. They can be regenerated with
 * `npx supabase gen types typescript --project-id <id>` once the project
 * exists; keep the helper aliases at the bottom of this file.
 */
import type {
  LolMatchRow,
  LolPlayerInsert,
  LolPlayerRow,
  LolRestrictionInsert,
  LolRestrictionRow,
  LolRosterRow,
  LolSeasonInsert,
  LolSeasonRow,
  LolTeamRow,
  LolTournamentInsert,
  LolTournamentRow,
  ModuleName,
} from './lol/types';

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type EventStatus = 'draft' | 'registration_open' | 'registration_closed' | 'draw_completed' | 'archived';
export type CategoryPreset = 'amigo_doce' | 'amigo_havaiana' | 'amigo_secreto' | 'custom';
export type FieldType = 'text' | 'long_text' | 'number' | 'select';
export type RegistrationStatus = 'approved' | 'pending';

type Table<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type EventRow = {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  event_date: string | null;
  event_time: string | null;
  location: string | null;
  instructions: string | null;
  timezone: string;
  share_message_template: string | null;
  status: EventStatus;
  status_before_archive: EventStatus | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};
export type EventInsert = {
  name: string;
  description?: string | null;
  event_date?: string | null;
  event_time?: string | null;
  location?: string | null;
  instructions?: string | null;
  timezone?: string;
  share_message_template?: string | null;
  status?: EventStatus;
};

export type CategoryRow = {
  id: string;
  event_id: string;
  name: string;
  description: string | null;
  icon: string;
  preset: CategoryPreset;
  min_value: number | null;
  max_value: number | null;
  instructions: string | null;
  position: number;
  drawn_at: string | null;
  created_at: string;
  updated_at: string;
};
export type CategoryInsert = {
  event_id: string;
  name: string;
  description?: string | null;
  icon?: string;
  preset?: CategoryPreset;
  min_value?: number | null;
  max_value?: number | null;
  instructions?: string | null;
  position?: number;
};

export type CustomFieldRow = {
  id: string;
  event_id: string;
  category_id: string;
  label: string;
  help_text: string | null;
  field_type: FieldType;
  options: string[];
  is_required: boolean;
  position: number;
  created_at: string;
};
export type CustomFieldInsert = {
  event_id: string;
  category_id: string;
  label: string;
  help_text?: string | null;
  field_type?: FieldType;
  options?: string[];
  is_required?: boolean;
  position?: number;
};

export type ParticipantRow = {
  id: string;
  event_id: string;
  full_name: string;
  nickname: string | null;
  whatsapp_phone: string | null;
  registration_status: RegistrationStatus;
  registration_source: 'organizer' | 'self';
  first_revealed_at: string | null;
  last_revealed_at: string | null;
  reveal_count: number;
  created_at: string;
  updated_at: string;
};
export type ParticipantInsert = {
  event_id: string;
  full_name: string;
  nickname?: string | null;
  whatsapp_phone?: string | null;
  registration_status?: RegistrationStatus;
};

export type CategoryParticipantRow = {
  event_id: string;
  category_id: string;
  participant_id: string;
  created_at: string;
};

export type FieldValueRow = {
  event_id: string;
  participant_id: string;
  field_id: string;
  value: string;
  updated_at: string;
};

export type RestrictionRow = {
  id: string;
  event_id: string;
  category_id: string | null;
  giver_participant_id: string;
  receiver_participant_id: string;
  is_bidirectional: boolean;
  note: string | null;
  created_at: string;
};
export type RestrictionInsert = {
  event_id: string;
  category_id?: string | null;
  giver_participant_id: string;
  receiver_participant_id: string;
  is_bidirectional?: boolean;
  note?: string | null;
};

export type DrawRow = {
  id: string;
  event_id: string;
  category_id: string;
  performed_by: string | null;
  participant_count: number;
  method: 'rejection_sampling' | 'constrained_matching';
  attempts: number;
  created_at: string;
};

export type RevealEventRow = {
  id: number;
  event_id: string;
  participant_id: string;
  revealed_at: string;
};

export type AuditEventRow = {
  id: number;
  event_id: string | null;
  actor_id: string | null;
  action: string;
  details: Json;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      events: Table<EventRow, EventInsert, Partial<EventInsert>>;
      gift_exchange_categories: Table<CategoryRow, CategoryInsert, Partial<Omit<CategoryInsert, 'event_id' | 'preset'>>>;
      category_custom_fields: Table<
        CustomFieldRow,
        CustomFieldInsert,
        Partial<Omit<CustomFieldInsert, 'event_id' | 'category_id'>>
      >;
      participants: Table<ParticipantRow, ParticipantInsert, Partial<Omit<ParticipantInsert, 'event_id'>>>;
      category_participants: Table<
        CategoryParticipantRow,
        { event_id: string; category_id: string; participant_id: string },
        never
      >;
      participant_field_values: Table<
        FieldValueRow,
        { event_id: string; participant_id: string; field_id: string; value: string },
        { value?: string }
      >;
      draw_restrictions: Table<RestrictionRow, RestrictionInsert, { is_bidirectional?: boolean; note?: string | null }>;
      draws: Table<DrawRow, never, never>;
      reveal_events: Table<RevealEventRow, never, never>;
      audit_events: Table<AuditEventRow, never, never>;
      profiles: Table<
        { id: string; display_name: string | null; created_at: string },
        never,
        { display_name?: string | null }
      >;
      module_access: Table<{ user_id: string; module: ModuleName; granted_at: string }, never, never>;
      lol_seasons: Table<LolSeasonRow, LolSeasonInsert, LolSeasonInsert>;
      lol_players: Table<LolPlayerRow, LolPlayerInsert, Partial<LolPlayerInsert>>;
      lol_player_restrictions: Table<LolRestrictionRow, LolRestrictionInsert, { note?: string | null }>;
      lol_tournaments: Table<LolTournamentRow, LolTournamentInsert, Partial<LolTournamentInsert>>;
      lol_teams: Table<LolTeamRow, never, { name?: string; captain_player_id?: string | null }>;
      lol_tournament_players: Table<LolRosterRow, { tournament_id: string; player_id: string }, never>;
      lol_matches: Table<LolMatchRow, never, { scheduled_at?: string | null }>;
    };
    Views: { [_ in never]: never };
    Functions: {
      preview_draw: { Args: { p_event_id: string }; Returns: Json };
      perform_draw: { Args: { p_event_id: string; p_category_ids: string[] }; Returns: Json };
      add_participant_to_drawn_category: { Args: { p_category_id: string; p_participant_id: string }; Returns: Json };
      reset_draw: { Args: { p_category_id: string; p_confirmation: string }; Returns: Json };
      archive_event: { Args: { p_event_id: string }; Returns: undefined };
      unarchive_event: { Args: { p_event_id: string }; Returns: undefined };
      delete_event: { Args: { p_event_id: string; p_confirmation_name: string }; Returns: undefined };
      generate_access_links: { Args: { p_event_id: string }; Returns: Json };
      regenerate_access_link: { Args: { p_participant_id: string }; Returns: Json };
      get_link_statuses: {
        Args: { p_event_id: string };
        Returns: { participant_id: string; link_created_at: string; link_last_used_at: string | null }[];
      };
      create_registration_link: { Args: { p_event_id: string }; Returns: Json };
      revoke_registration_link: { Args: { p_event_id: string }; Returns: undefined };
      get_registration_link_status: { Args: { p_event_id: string }; Returns: Json };
      get_reveal_landing: { Args: { p_token: string }; Returns: Json };
      reveal_results: { Args: { p_token: string }; Returns: Json };
      get_registration_form: { Args: { p_token: string }; Returns: Json };
      submit_registration: { Args: { p_token: string; p_payload: Json }; Returns: Json };
      lol_save_teams: { Args: { p_tournament_id: string; p_teams: Json }; Returns: Json };
      lol_move_player: {
        Args: { p_tournament_id: string; p_player_id: string; p_team_id: string | null; p_role: string | null };
        Returns: Json;
      };
      lol_swap_players: { Args: { p_tournament_id: string; p_player_a: string; p_player_b: string }; Returns: Json };
      lol_save_matches: { Args: { p_tournament_id: string; p_scope: string; p_matches: Json }; Returns: Json };
      lol_report_result: { Args: { p_match_id: string; p_score_a: number; p_score_b: number }; Returns: Json };
      lol_clear_result: { Args: { p_match_id: string }; Returns: Json };
      lol_set_champion: { Args: { p_tournament_id: string; p_team_id: string | null }; Returns: Json };
      lol_regenerate_public_link: { Args: { p_tournament_id: string }; Returns: string };
      lol_get_public_view: { Args: { p_slug: string }; Returns: Json };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
