-- =============================================================================
-- Migration 0005 — Row Level Security, privileges and function exposure
--
-- Principle: deny by default. API roles get only the minimum privileges
-- required, scoped by RLS to events owned by the authenticated organizer.
-- The anon role has NO table access at all — only four public functions.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Enable RLS everywhere
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.gift_exchange_categories enable row level security;
alter table public.category_custom_fields enable row level security;
alter table public.participants enable row level security;
alter table public.category_participants enable row level security;
alter table public.participant_field_values enable row level security;
alter table public.draw_restrictions enable row level security;
alter table public.draws enable row level security;
alter table public.draw_assignments enable row level security;
alter table public.participant_access_tokens enable row level security;
alter table public.reveal_events enable row level security;
alter table public.registration_links enable row level security;
alter table public.rate_limits enable row level security;
alter table public.audit_events enable row level security;

-- -----------------------------------------------------------------------------
-- Reset privileges (Supabase grants broad defaults to anon/authenticated)
-- -----------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
revoke all on schema private from public, anon, authenticated;

-- Future objects created in these schemas are not exposed by default.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;
alter default privileges in schema private revoke all on functions from public, anon, authenticated;

-- RLS policies call private.is_event_owner, so authenticated needs it.
grant usage on schema private to authenticated;
grant execute on function private.is_event_owner(uuid) to authenticated;
-- Trigger functions invoked during authenticated writes.
grant execute on function private.is_api_caller() to authenticated;
grant execute on function private.event_status(uuid) to authenticated;
grant execute on function private.category_is_drawn(uuid) to authenticated;
grant execute on function private.set_updated_at() to authenticated;
grant execute on function private.guard_events() to authenticated;
grant execute on function private.guard_event_children() to authenticated;
grant execute on function private.guard_categories() to authenticated;
grant execute on function private.guard_custom_fields() to authenticated;
grant execute on function private.guard_category_participants() to authenticated;
grant execute on function private.guard_participants() to authenticated;
grant execute on function private.validate_field_value() to authenticated;
grant execute on function private.guard_restrictions() to authenticated;

-- -----------------------------------------------------------------------------
-- profiles
-- -----------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated using (id = auth.uid());
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- -----------------------------------------------------------------------------
-- events (delete only through delete_event; archive through archive_event)
-- -----------------------------------------------------------------------------
grant select on public.events to authenticated;
grant insert (name, description, event_date, event_time, location, instructions, timezone,
              share_message_template, status)
  on public.events to authenticated;
grant update (name, description, event_date, event_time, location, instructions, timezone,
              share_message_template, status)
  on public.events to authenticated;

create policy events_select_own on public.events
  for select to authenticated using (owner_id = auth.uid());
create policy events_insert_own on public.events
  for insert to authenticated with check (owner_id = auth.uid());
create policy events_update_own on public.events
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- -----------------------------------------------------------------------------
-- gift_exchange_categories
-- -----------------------------------------------------------------------------
grant select, delete on public.gift_exchange_categories to authenticated;
grant insert (event_id, name, description, icon, preset, min_value, max_value, instructions, position)
  on public.gift_exchange_categories to authenticated;
grant update (name, description, icon, min_value, max_value, instructions, position)
  on public.gift_exchange_categories to authenticated;

create policy categories_owner_all on public.gift_exchange_categories
  for all to authenticated
  using (private.is_event_owner(event_id))
  with check (private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- category_custom_fields
-- -----------------------------------------------------------------------------
grant select, delete on public.category_custom_fields to authenticated;
grant insert (event_id, category_id, label, help_text, field_type, options, is_required, position)
  on public.category_custom_fields to authenticated;
grant update (label, help_text, field_type, options, is_required, position)
  on public.category_custom_fields to authenticated;

create policy custom_fields_owner_all on public.category_custom_fields
  for all to authenticated
  using (private.is_event_owner(event_id))
  with check (private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- participants (revelation columns are read-only for API roles)
-- -----------------------------------------------------------------------------
grant select, delete on public.participants to authenticated;
grant insert (event_id, full_name, nickname, whatsapp_phone, registration_status)
  on public.participants to authenticated;
grant update (full_name, nickname, whatsapp_phone, registration_status)
  on public.participants to authenticated;

create policy participants_owner_all on public.participants
  for all to authenticated
  using (private.is_event_owner(event_id))
  with check (private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- category_participants
-- -----------------------------------------------------------------------------
grant select, insert, delete on public.category_participants to authenticated;

create policy category_participants_owner_all on public.category_participants
  for all to authenticated
  using (private.is_event_owner(event_id))
  with check (private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- participant_field_values
-- -----------------------------------------------------------------------------
grant select, delete on public.participant_field_values to authenticated;
grant insert (event_id, participant_id, field_id, value) on public.participant_field_values to authenticated;
grant update (value) on public.participant_field_values to authenticated;

create policy field_values_owner_all on public.participant_field_values
  for all to authenticated
  using (private.is_event_owner(event_id))
  with check (private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- draw_restrictions
-- -----------------------------------------------------------------------------
grant select, delete on public.draw_restrictions to authenticated;
grant insert (event_id, category_id, giver_participant_id, receiver_participant_id, is_bidirectional, note)
  on public.draw_restrictions to authenticated;
grant update (is_bidirectional, note) on public.draw_restrictions to authenticated;

create policy restrictions_owner_all on public.draw_restrictions
  for all to authenticated
  using (private.is_event_owner(event_id))
  with check (private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- draws: metadata only (no mapping) — read-only for the owner
-- -----------------------------------------------------------------------------
grant select (id, event_id, category_id, performed_by, participant_count, method, attempts, created_at)
  on public.draws to authenticated;

create policy draws_owner_select on public.draws
  for select to authenticated using (private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- reveal_events: history visible to the owner (no tokens, no results)
-- -----------------------------------------------------------------------------
grant select (id, event_id, participant_id, revealed_at) on public.reveal_events to authenticated;

create policy reveal_events_owner_select on public.reveal_events
  for select to authenticated using (private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- audit_events: read-only for the owner
-- -----------------------------------------------------------------------------
grant select on public.audit_events to authenticated;

create policy audit_events_owner_select on public.audit_events
  for select to authenticated using (event_id is not null and private.is_event_owner(event_id));

-- -----------------------------------------------------------------------------
-- draw_assignments, participant_access_tokens, registration_links,
-- rate_limits: RLS enabled, NO policies, NO grants. Unreachable via the API
-- for anon and authenticated. Accessed only by SECURITY DEFINER functions.
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- Function exposure
-- -----------------------------------------------------------------------------
-- Organizer RPCs
grant execute on function public.preview_draw(uuid) to authenticated;
grant execute on function public.perform_draw(uuid, uuid[]) to authenticated;
grant execute on function public.reset_draw(uuid, text) to authenticated;
grant execute on function public.archive_event(uuid) to authenticated;
grant execute on function public.unarchive_event(uuid) to authenticated;
grant execute on function public.delete_event(uuid, text) to authenticated;
grant execute on function public.generate_access_links(uuid) to authenticated;
grant execute on function public.regenerate_access_link(uuid) to authenticated;
grant execute on function public.get_link_statuses(uuid) to authenticated;
grant execute on function public.create_registration_link(uuid) to authenticated;
grant execute on function public.revoke_registration_link(uuid) to authenticated;
grant execute on function public.get_registration_link_status(uuid) to authenticated;

-- Public RPCs (no account required)
grant execute on function public.get_reveal_landing(text) to anon, authenticated;
grant execute on function public.reveal_results(text) to anon, authenticated;
grant execute on function public.get_registration_form(text) to anon, authenticated;
grant execute on function public.submit_registration(text, jsonb) to anon, authenticated;
