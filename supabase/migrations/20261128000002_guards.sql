-- =============================================================================
-- Migration 0002 — Ownership helpers, validation and lifecycle guards
--
-- Guards only apply to statements issued directly by API roles
-- (anon/authenticated). Trusted SECURITY DEFINER functions run as the table
-- owner and implement their own checks.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Ownership helper used by RLS policies
-- -----------------------------------------------------------------------------
create or replace function private.is_event_owner(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = p_event_id and e.owner_id = auth.uid()
  );
$$;

create or replace function private.event_status(p_event_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select status from public.events where id = p_event_id;
$$;

create or replace function private.category_is_drawn(p_category_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.draws d where d.category_id = p_category_id);
$$;

-- -----------------------------------------------------------------------------
-- events guard
-- -----------------------------------------------------------------------------
create or replace function private.guard_events()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'INVALID_TIMEZONE' using errcode = 'P0001';
  end if;

  if not private.is_api_caller() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'registration_open', 'registration_closed') then
      raise exception 'INVALID_STATUS_TRANSITION' using errcode = 'P0001';
    end if;
    new.archived_at := null;
    new.status_before_archive := null;
    return new;
  end if;

  -- UPDATE
  if old.status = 'archived' then
    raise exception 'EVENT_ARCHIVED' using errcode = 'P0001';
  end if;
  if new.owner_id is distinct from old.owner_id then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if new.archived_at is distinct from old.archived_at
     or new.status_before_archive is distinct from old.status_before_archive then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'draw_completed'
       or new.status not in ('draft', 'registration_open', 'registration_closed') then
      raise exception 'INVALID_STATUS_TRANSITION' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger events_guard
  before insert or update on public.events
  for each row execute function private.guard_events();

-- -----------------------------------------------------------------------------
-- Generic guard for event child tables: archived events are read-only.
-- -----------------------------------------------------------------------------
create or replace function private.guard_event_children()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_event_id uuid;
begin
  if not private.is_api_caller() then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    v_event_id := old.event_id;
  else
    v_event_id := new.event_id;
    if tg_op = 'UPDATE' and new.event_id is distinct from old.event_id then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
  end if;

  if private.event_status(v_event_id) = 'archived' then
    raise exception 'EVENT_ARCHIVED' using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$$;

create trigger categories_guard_archived
  before insert or update or delete on public.gift_exchange_categories
  for each row execute function private.guard_event_children();
create trigger custom_fields_guard_archived
  before insert or update or delete on public.category_custom_fields
  for each row execute function private.guard_event_children();
create trigger participants_guard_archived
  before insert or update or delete on public.participants
  for each row execute function private.guard_event_children();
create trigger category_participants_guard_archived
  before insert or update or delete on public.category_participants
  for each row execute function private.guard_event_children();
create trigger field_values_guard_archived
  before insert or update or delete on public.participant_field_values
  for each row execute function private.guard_event_children();
create trigger restrictions_guard_archived
  before insert or update or delete on public.draw_restrictions
  for each row execute function private.guard_event_children();

-- -----------------------------------------------------------------------------
-- Categories: a drawn category cannot be deleted (reset the draw first).
-- -----------------------------------------------------------------------------
create or replace function private.guard_categories()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_api_caller() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' and private.category_is_drawn(old.id) then
    raise exception 'CATEGORY_DRAWN' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.drawn_at is distinct from old.drawn_at then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    new.drawn_at := null;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger categories_guard
  before insert or update or delete on public.gift_exchange_categories
  for each row execute function private.guard_categories();

-- -----------------------------------------------------------------------------
-- Custom fields: validate select options.
-- -----------------------------------------------------------------------------
create or replace function private.guard_custom_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.category_id is distinct from old.category_id then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(new.options) o
    where char_length(btrim(o)) = 0 or char_length(o) > 80
  ) then
    raise exception 'INVALID_FIELD_OPTIONS' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger custom_fields_guard
  before insert or update on public.category_custom_fields
  for each row execute function private.guard_custom_fields();

-- -----------------------------------------------------------------------------
-- Category membership: locked once the category has been drawn.
-- -----------------------------------------------------------------------------
create or replace function private.guard_category_participants()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_api_caller() then
    return coalesce(new, old);
  end if;
  if tg_op in ('UPDATE', 'DELETE') and private.category_is_drawn(old.category_id) then
    raise exception 'CATEGORY_DRAWN' using errcode = 'P0001';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and private.category_is_drawn(new.category_id) then
    raise exception 'CATEGORY_DRAWN' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger category_participants_guard
  before insert or update or delete on public.category_participants
  for each row execute function private.guard_category_participants();

-- -----------------------------------------------------------------------------
-- Participants: cannot be removed while part of a drawn category; revelation
-- fields are never writable by API roles.
-- -----------------------------------------------------------------------------
create or replace function private.guard_participants()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_api_caller() then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if exists (
      select 1 from public.category_participants cp
      join public.draws d on d.category_id = cp.category_id
      where cp.participant_id = old.id
    ) then
      raise exception 'PARTICIPANT_IN_DRAWN_CATEGORY' using errcode = 'P0001';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    new.first_revealed_at := null;
    new.last_revealed_at := null;
    new.reveal_count := 0;
    new.registration_source := 'organizer';
    return new;
  end if;

  if new.first_revealed_at is distinct from old.first_revealed_at
     or new.last_revealed_at is distinct from old.last_revealed_at
     or new.reveal_count is distinct from old.reveal_count
     or new.registration_source is distinct from old.registration_source then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  -- A participant already drawn cannot go back to "pending".
  if new.registration_status = 'pending' and old.registration_status = 'approved' and exists (
    select 1 from public.category_participants cp
    join public.draws d on d.category_id = cp.category_id
    where cp.participant_id = old.id
  ) then
    raise exception 'PARTICIPANT_IN_DRAWN_CATEGORY' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger participants_guard
  before insert or update or delete on public.participants
  for each row execute function private.guard_participants();

-- -----------------------------------------------------------------------------
-- Field values: type validation + membership check.
-- -----------------------------------------------------------------------------
create or replace function private.validate_field_value()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_field public.category_custom_fields%rowtype;
begin
  select * into v_field from public.category_custom_fields where id = new.field_id;
  if not found then
    raise exception 'INVALID_FIELD' using errcode = 'P0001';
  end if;

  new.value := btrim(new.value);
  if char_length(new.value) = 0 then
    raise exception 'INVALID_FIELD_VALUE' using errcode = 'P0001';
  end if;

  if v_field.field_type = 'number' and new.value !~ '^-?[0-9]{1,9}([.,][0-9]{1,2})?$' then
    raise exception 'INVALID_FIELD_VALUE' using errcode = 'P0001', detail = v_field.label;
  end if;
  if v_field.field_type = 'select' and not (new.value = any (v_field.options)) then
    raise exception 'INVALID_FIELD_VALUE' using errcode = 'P0001', detail = v_field.label;
  end if;
  if v_field.field_type = 'text' and char_length(new.value) > 200 then
    raise exception 'INVALID_FIELD_VALUE' using errcode = 'P0001', detail = v_field.label;
  end if;

  if not exists (
    select 1 from public.category_participants cp
    where cp.category_id = v_field.category_id and cp.participant_id = new.participant_id
  ) then
    raise exception 'PARTICIPANT_NOT_IN_CATEGORY' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger field_values_validate
  before insert or update on public.participant_field_values
  for each row execute function private.validate_field_value();

-- -----------------------------------------------------------------------------
-- Restrictions: locked for categories already drawn.
-- -----------------------------------------------------------------------------
create or replace function private.guard_restrictions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_api_caller() then
    return coalesce(new, old);
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.category_id is not null
     and private.category_is_drawn(old.category_id) then
    raise exception 'CATEGORY_DRAWN' using errcode = 'P0001';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.category_id is not null
     and private.category_is_drawn(new.category_id) then
    raise exception 'CATEGORY_DRAWN' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger restrictions_guard
  before insert or update or delete on public.draw_restrictions
  for each row execute function private.guard_restrictions();
