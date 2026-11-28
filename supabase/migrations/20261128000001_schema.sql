-- =============================================================================
-- Migration 0001 — Core schema
-- Secret gift exchange application (Amigo Doce, Amigo Havaiana, ...)
--
-- Conventions:
--   * All identifiers in English; user-facing messages are produced by the
--     frontend from stable error codes.
--   * Composite foreign keys (id, event_id) are used to make cross-event
--     references impossible at the database level.
--   * Sensitive tables (draw_assignments, participant_access_tokens,
--     registration_links, rate_limits) are never reachable through the
--     public API; only SECURITY DEFINER functions touch them.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
comment on schema private is 'Internal helpers. Not exposed through the Data API.';

-- -----------------------------------------------------------------------------
-- Generic helpers
-- -----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- True when the statement comes directly from an API client (PostgREST roles)
-- instead of from a trusted SECURITY DEFINER function owned by the DB owner.
create or replace function private.is_api_caller()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user in ('anon', 'authenticated');
$$;

-- -----------------------------------------------------------------------------
-- profiles (one row per organizer account)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 80),
  created_at timestamptz not null default now()
);

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- -----------------------------------------------------------------------------
-- events
-- -----------------------------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text check (description is null or char_length(description) <= 2000),
  event_date date,
  event_time time,
  location text check (location is null or char_length(location) <= 200),
  instructions text check (instructions is null or char_length(instructions) <= 4000),
  timezone text not null default 'America/Fortaleza' check (char_length(timezone) <= 64),
  share_message_template text check (share_message_template is null or char_length(share_message_template) <= 2000),
  status text not null default 'draft'
    check (status in ('draft', 'registration_open', 'registration_closed', 'draw_completed', 'archived')),
  status_before_archive text
    check (status_before_archive is null or status_before_archive in ('draft', 'registration_open', 'registration_closed', 'draw_completed')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index events_owner_idx on public.events (owner_id, created_at desc);

create trigger events_set_updated_at
  before update on public.events
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- gift_exchange_categories
-- -----------------------------------------------------------------------------
create table public.gift_exchange_categories (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text check (description is null or char_length(description) <= 1000),
  icon text not null default 'gift' check (icon ~ '^[a-z0-9-]{1,40}$'),
  preset text not null default 'custom'
    check (preset in ('amigo_doce', 'amigo_havaiana', 'amigo_secreto', 'custom')),
  min_value numeric(10, 2) check (min_value is null or min_value >= 0),
  max_value numeric(10, 2) check (max_value is null or max_value >= 0),
  instructions text check (instructions is null or char_length(instructions) <= 2000),
  position integer not null default 0,
  drawn_at timestamptz, -- set only by perform_draw / reset_draw
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, event_id),
  check (min_value is null or max_value is null or min_value <= max_value)
);

create unique index categories_event_name_uidx
  on public.gift_exchange_categories (event_id, lower(btrim(name)));

create trigger categories_set_updated_at
  before update on public.gift_exchange_categories
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- category_custom_fields (participant information collected per category)
-- -----------------------------------------------------------------------------
create table public.category_custom_fields (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  category_id uuid not null,
  label text not null check (char_length(btrim(label)) between 1 and 80),
  help_text text check (help_text is null or char_length(help_text) <= 200),
  field_type text not null default 'text' check (field_type in ('text', 'long_text', 'number', 'select')),
  options text[] not null default '{}',
  is_required boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (id, event_id),
  foreign key (category_id, event_id)
    references public.gift_exchange_categories (id, event_id) on delete cascade,
  check (cardinality(options) <= 30),
  check (field_type <> 'select' or cardinality(options) >= 1)
);

create index custom_fields_category_idx on public.category_custom_fields (category_id, position);

-- -----------------------------------------------------------------------------
-- participants
-- -----------------------------------------------------------------------------
create table public.participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  nickname text check (nickname is null or char_length(nickname) <= 60),
  -- Normalized international number, digits only (e.g. 5585999998888).
  whatsapp_phone text check (whatsapp_phone is null or whatsapp_phone ~ '^[1-9][0-9]{9,14}$'),
  registration_status text not null default 'approved'
    check (registration_status in ('approved', 'pending')),
  registration_source text not null default 'organizer'
    check (registration_source in ('organizer', 'self')),
  -- Revelation tracking (written only by reveal_results / reset_draw).
  first_revealed_at timestamptz,
  last_revealed_at timestamptz,
  reveal_count integer not null default 0 check (reveal_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, event_id)
);

create index participants_event_idx on public.participants (event_id, full_name);

create trigger participants_set_updated_at
  before update on public.participants
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- category_participants (membership)
-- -----------------------------------------------------------------------------
create table public.category_participants (
  event_id uuid not null,
  category_id uuid not null,
  participant_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (category_id, participant_id),
  foreign key (category_id, event_id)
    references public.gift_exchange_categories (id, event_id) on delete cascade,
  foreign key (participant_id, event_id)
    references public.participants (id, event_id) on delete cascade
);

create index category_participants_participant_idx on public.category_participants (participant_id);
create index category_participants_event_idx on public.category_participants (event_id);

-- -----------------------------------------------------------------------------
-- participant_field_values
-- -----------------------------------------------------------------------------
create table public.participant_field_values (
  event_id uuid not null,
  participant_id uuid not null,
  field_id uuid not null,
  value text not null check (char_length(value) between 1 and 1000),
  updated_at timestamptz not null default now(),
  primary key (participant_id, field_id),
  foreign key (participant_id, event_id)
    references public.participants (id, event_id) on delete cascade,
  foreign key (field_id, event_id)
    references public.category_custom_fields (id, event_id) on delete cascade
);

create index field_values_event_idx on public.participant_field_values (event_id);
create index field_values_field_idx on public.participant_field_values (field_id);

create trigger field_values_set_updated_at
  before update on public.participant_field_values
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- draw_restrictions (exclusions)
--   category_id IS NULL  -> applies to every category of the event.
--   is_bidirectional     -> giver may not draw receiver AND vice-versa.
-- -----------------------------------------------------------------------------
create table public.draw_restrictions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  category_id uuid,
  giver_participant_id uuid not null,
  receiver_participant_id uuid not null,
  is_bidirectional boolean not null default true,
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  check (giver_participant_id <> receiver_participant_id),
  foreign key (category_id, event_id)
    references public.gift_exchange_categories (id, event_id) on delete cascade,
  foreign key (giver_participant_id, event_id)
    references public.participants (id, event_id) on delete cascade,
  foreign key (receiver_participant_id, event_id)
    references public.participants (id, event_id) on delete cascade
);

create unique index draw_restrictions_uidx on public.draw_restrictions
  (event_id, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid),
   giver_participant_id, receiver_participant_id);
create index draw_restrictions_category_idx on public.draw_restrictions (category_id);

-- -----------------------------------------------------------------------------
-- draws + draw_assignments (SENSITIVE)
-- -----------------------------------------------------------------------------
create table public.draws (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  category_id uuid not null,
  performed_by uuid references auth.users (id) on delete set null,
  participant_count integer not null check (participant_count >= 2),
  method text not null check (method in ('rejection_sampling', 'constrained_matching')),
  attempts integer not null default 1,
  created_at timestamptz not null default now(),
  -- At most one active draw per category: concurrent or repeated requests
  -- cannot both commit.
  unique (category_id),
  unique (id, category_id),
  foreign key (category_id, event_id)
    references public.gift_exchange_categories (id, event_id) on delete cascade
);

create index draws_event_idx on public.draws (event_id);

create table public.draw_assignments (
  draw_id uuid not null,
  category_id uuid not null,
  giver_participant_id uuid not null,
  receiver_participant_id uuid not null,
  primary key (draw_id, giver_participant_id),
  unique (draw_id, receiver_participant_id),
  check (giver_participant_id <> receiver_participant_id),
  foreign key (draw_id, category_id)
    references public.draws (id, category_id) on delete cascade,
  -- Both sides must be members of the category being drawn.
  foreign key (category_id, giver_participant_id)
    references public.category_participants (category_id, participant_id) on delete cascade,
  foreign key (category_id, receiver_participant_id)
    references public.category_participants (category_id, participant_id) on delete cascade
);

create index draw_assignments_giver_idx on public.draw_assignments (giver_participant_id);
create index draw_assignments_receiver_idx on public.draw_assignments (category_id, receiver_participant_id);

-- -----------------------------------------------------------------------------
-- participant_access_tokens (SENSITIVE — only SHA-256 hashes are stored)
-- -----------------------------------------------------------------------------
create table public.participant_access_tokens (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  participant_id uuid not null,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz,
  foreign key (participant_id, event_id)
    references public.participants (id, event_id) on delete cascade
);

create unique index access_tokens_one_active_uidx
  on public.participant_access_tokens (participant_id) where revoked_at is null;
create index access_tokens_event_idx on public.participant_access_tokens (event_id);

-- -----------------------------------------------------------------------------
-- reveal_events (history of explicit "Revelar meu sorteio" actions)
-- -----------------------------------------------------------------------------
create table public.reveal_events (
  id bigint generated always as identity primary key,
  event_id uuid not null,
  participant_id uuid not null,
  token_id uuid references public.participant_access_tokens (id) on delete set null,
  revealed_at timestamptz not null default now(),
  foreign key (participant_id, event_id)
    references public.participants (id, event_id) on delete cascade
);

create index reveal_events_participant_idx on public.reveal_events (participant_id, revealed_at);
create index reveal_events_event_idx on public.reveal_events (event_id);

-- -----------------------------------------------------------------------------
-- registration_links (SENSITIVE — public self-registration link, hash only)
-- -----------------------------------------------------------------------------
create table public.registration_links (
  event_id uuid primary key references public.events (id) on delete cascade,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- rate_limits (SENSITIVE — keyed by a SHA-256 of client IP + bucket)
-- -----------------------------------------------------------------------------
create table public.rate_limits (
  key_hash bytea not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key_hash, window_start)
);

create index rate_limits_window_idx on public.rate_limits (window_start);

-- -----------------------------------------------------------------------------
-- audit_events (never contains assignments or tokens)
-- -----------------------------------------------------------------------------
create table public.audit_events (
  id bigint generated always as identity primary key,
  event_id uuid references public.events (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) <= 60),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_events_event_idx on public.audit_events (event_id, created_at desc);
