-- =============================================================================
-- Migration 0004 — Secret links, revelation, self-registration, rate limiting
--
-- Tokens: 32 random bytes from gen_random_bytes (256 bits of entropy),
-- base64url-encoded (43 chars). Only SHA-256 hashes are stored. The plaintext
-- token is returned exactly once, to the authenticated organizer, and is
-- never logged or persisted by the backend.
--
-- Public functions return a jsonb object with a "status" field instead of
-- raising, so that failed attempts are still counted by the rate limiter
-- (an exception would roll the counter back).
-- =============================================================================

create or replace function private.generate_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(encode(extensions.gen_random_bytes(32), 'base64'), E'+/=\n\r', '-_');
$$;

create or replace function private.hash_token(p_token text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select extensions.digest(convert_to(p_token, 'UTF8'), 'sha256');
$$;

create or replace function private.is_token_format(p_token text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_token is not null and p_token ~ '^[A-Za-z0-9_-]{43}$';
$$;

-- Prevents caching of private responses (PostgREST response headers).
create or replace function private.no_store()
returns void
language sql
volatile
set search_path = ''
as $$
  select set_config(
    'response.headers',
    '[{"Cache-Control": "no-store, max-age=0"}, {"Referrer-Policy": "no-referrer"}]',
    true
  );
  select null::void;
$$;

-- Fixed-window rate limiter. Returns true when the call is allowed.
-- The client address is never stored in clear text.
create or replace function private.rate_limit_hit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_headers jsonb;
  v_ip text;
  v_key bytea;
  v_window timestamptz;
  v_hits integer;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_ip := coalesce(
    nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(v_headers ->> 'x-forwarded-for', ',', 1)), ''),
    nullif(btrim(v_headers ->> 'x-real-ip'), ''),
    'unknown'
  );
  v_key := extensions.digest(convert_to(p_bucket || '|' || v_ip, 'UTF8'), 'sha256');
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits as rl (key_hash, window_start, hits)
  values (v_key, v_window, 1)
  on conflict (key_hash, window_start) do update set hits = rl.hits + 1
  returning hits into v_hits;

  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_hits <= p_max;
end;
$$;

create or replace function private.resolve_access_token(
  p_token text,
  out token_id uuid,
  out participant_id uuid,
  out event_id uuid,
  out state text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.participant_access_tokens%rowtype;
begin
  state := 'invalid';
  if not private.is_token_format(p_token) then
    return;
  end if;
  select * into v_row from public.participant_access_tokens t
  where t.token_hash = private.hash_token(p_token);
  if not found then
    return;
  end if;
  if v_row.revoked_at is not null then
    state := 'revoked';
    return;
  end if;
  if not exists (
    select 1 from public.participants p
    where p.id = v_row.participant_id and p.registration_status = 'approved'
  ) then
    return;
  end if;
  token_id := v_row.id;
  participant_id := v_row.participant_id;
  event_id := v_row.event_id;
  state := 'ok';
end;
$$;

-- -----------------------------------------------------------------------------
-- Organizer: link generation / regeneration / status
-- -----------------------------------------------------------------------------
create or replace function public.generate_access_links(p_event_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_participant record;
  v_token text;
  v_links jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not private.is_event_owner(p_event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select status into v_status from public.events where id = p_event_id for update;
  if v_status = 'archived' then
    raise exception 'EVENT_ARCHIVED' using errcode = 'P0001';
  end if;
  perform private.no_store();

  for v_participant in
    select p.id
    from public.participants p
    where p.event_id = p_event_id
      and p.registration_status = 'approved'
      and exists (
        select 1 from public.category_participants cp
        join public.draws d on d.category_id = cp.category_id
        where cp.participant_id = p.id
      )
      and not exists (
        select 1 from public.participant_access_tokens t
        where t.participant_id = p.id and t.revoked_at is null
      )
    order by p.full_name
  loop
    v_token := private.generate_token();
    insert into public.participant_access_tokens (event_id, participant_id, token_hash, created_by)
    values (p_event_id, v_participant.id, private.hash_token(v_token), auth.uid());
    v_links := v_links || jsonb_build_object('participant_id', v_participant.id, 'token', v_token);
  end loop;

  if jsonb_array_length(v_links) > 0 then
    insert into public.audit_events (event_id, actor_id, action, details)
    values (p_event_id, auth.uid(), 'links_generated', jsonb_build_object('count', jsonb_array_length(v_links)));
  end if;

  return jsonb_build_object('status', 'ok', 'links', v_links);
end;
$$;

create or replace function public.regenerate_access_link(p_participant_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_participant public.participants%rowtype;
  v_status text;
  v_token text;
  v_revoked integer;
begin
  select * into v_participant from public.participants where id = p_participant_id;
  if auth.uid() is null or not found or not private.is_event_owner(v_participant.event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select status into v_status from public.events where id = v_participant.event_id for update;
  if v_status = 'archived' then
    raise exception 'EVENT_ARCHIVED' using errcode = 'P0001';
  end if;
  if v_participant.registration_status <> 'approved' or not exists (
    select 1 from public.category_participants cp
    join public.draws d on d.category_id = cp.category_id
    where cp.participant_id = p_participant_id
  ) then
    raise exception 'PARTICIPANT_NOT_DRAWN' using errcode = 'P0001';
  end if;
  perform private.no_store();

  update public.participant_access_tokens set revoked_at = now()
  where participant_id = p_participant_id and revoked_at is null;
  get diagnostics v_revoked = row_count;

  v_token := private.generate_token();
  insert into public.participant_access_tokens (event_id, participant_id, token_hash, created_by)
  values (v_participant.event_id, p_participant_id, private.hash_token(v_token), auth.uid());

  insert into public.audit_events (event_id, actor_id, action, details)
  values (v_participant.event_id, auth.uid(), 'link_regenerated',
          jsonb_build_object('participant_id', p_participant_id, 'revoked_previous', v_revoked > 0));

  return jsonb_build_object('status', 'ok', 'participant_id', p_participant_id, 'token', v_token);
end;
$$;

create or replace function public.get_link_statuses(p_event_id uuid)
returns table (participant_id uuid, link_created_at timestamptz, link_last_used_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_event_owner(p_event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return query
    select t.participant_id, t.created_at, t.last_used_at
    from public.participant_access_tokens t
    where t.event_id = p_event_id and t.revoked_at is null;
end;
$$;

-- -----------------------------------------------------------------------------
-- Public: participant landing page (does NOT count as a revelation and does
-- NOT return any result).
-- -----------------------------------------------------------------------------
create or replace function public.get_reveal_landing(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token record;
  v_participant public.participants%rowtype;
  v_event public.events%rowtype;
  v_categories jsonb;
begin
  perform private.no_store();
  if not private.rate_limit_hit('participant_link', 60, 60) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select * into v_token from private.resolve_access_token(p_token);
  if v_token.state <> 'ok' then
    return jsonb_build_object('status', v_token.state);
  end if;

  select * into v_participant from public.participants where id = v_token.participant_id;
  select * into v_event from public.events where id = v_token.event_id;

  select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'icon', c.icon) order by c.position, c.created_at), '[]')
    into v_categories
  from public.gift_exchange_categories c
  join public.category_participants cp on cp.category_id = c.id
  join public.draws d on d.category_id = c.id
  where cp.participant_id = v_participant.id;

  return jsonb_build_object(
    'status', 'ok',
    'event', jsonb_build_object(
      'name', v_event.name,
      'event_date', v_event.event_date,
      'event_time', v_event.event_time,
      'location', v_event.location,
      'timezone', v_event.timezone
    ),
    'participant', jsonb_build_object(
      'name', coalesce(nullif(btrim(v_participant.nickname), ''), v_participant.full_name),
      'full_name', v_participant.full_name
    ),
    'categories', v_categories,
    'has_revealed', v_participant.first_revealed_at is not null
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Public: explicit revelation. Records the revelation and returns ONLY the
-- results of the participant that owns the token.
-- -----------------------------------------------------------------------------
create or replace function public.reveal_results(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token record;
  v_participant public.participants%rowtype;
  v_event public.events%rowtype;
  v_results jsonb;
begin
  perform private.no_store();
  if not private.rate_limit_hit('participant_link', 60, 60) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select * into v_token from private.resolve_access_token(p_token);
  if v_token.state <> 'ok' then
    return jsonb_build_object('status', v_token.state);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'category', c.name,
      'icon', c.icon,
      'description', c.description,
      'instructions', c.instructions,
      'min_value', c.min_value,
      'max_value', c.max_value,
      'recipient', jsonb_build_object(
        'name', coalesce(nullif(btrim(r.nickname), ''), r.full_name),
        'full_name', r.full_name
      ),
      'fields', coalesce((
        select jsonb_agg(jsonb_build_object('label', f.label, 'value', fv.value) order by f.position, f.created_at)
        from public.category_custom_fields f
        join public.participant_field_values fv on fv.field_id = f.id and fv.participant_id = r.id
        where f.category_id = c.id
      ), '[]'::jsonb)
    ) order by c.position, c.created_at), '[]'::jsonb)
    into v_results
  from public.draw_assignments a
  join public.gift_exchange_categories c on c.id = a.category_id
  join public.participants r on r.id = a.receiver_participant_id
  where a.giver_participant_id = v_token.participant_id;

  if jsonb_array_length(v_results) = 0 then
    return jsonb_build_object('status', 'invalid');
  end if;

  update public.participants
  set first_revealed_at = coalesce(first_revealed_at, now()),
      last_revealed_at = now(),
      reveal_count = reveal_count + 1
  where id = v_token.participant_id
  returning * into v_participant;

  update public.participant_access_tokens set last_used_at = now() where id = v_token.token_id;

  insert into public.reveal_events (event_id, participant_id, token_id)
  values (v_token.event_id, v_token.participant_id, v_token.token_id);

  select * into v_event from public.events where id = v_token.event_id;

  return jsonb_build_object(
    'status', 'ok',
    'event', jsonb_build_object(
      'name', v_event.name,
      'event_date', v_event.event_date,
      'event_time', v_event.event_time,
      'location', v_event.location,
      'instructions', v_event.instructions,
      'timezone', v_event.timezone
    ),
    'participant', jsonb_build_object(
      'name', coalesce(nullif(btrim(v_participant.nickname), ''), v_participant.full_name)
    ),
    'first_revealed_at', v_participant.first_revealed_at,
    'results', v_results
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Organizer: self-registration link management
-- -----------------------------------------------------------------------------
create or replace function public.create_registration_link(p_event_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if auth.uid() is null or not private.is_event_owner(p_event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if private.event_status(p_event_id) = 'archived' then
    raise exception 'EVENT_ARCHIVED' using errcode = 'P0001';
  end if;
  perform private.no_store();
  v_token := private.generate_token();
  insert into public.registration_links (event_id, token_hash, created_by)
  values (p_event_id, private.hash_token(v_token), auth.uid())
  on conflict (event_id) do update
    set token_hash = excluded.token_hash, created_by = excluded.created_by, created_at = now();
  insert into public.audit_events (event_id, actor_id, action)
  values (p_event_id, auth.uid(), 'registration_link_created');
  return jsonb_build_object('status', 'ok', 'token', v_token);
end;
$$;

create or replace function public.revoke_registration_link(p_event_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_event_owner(p_event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  delete from public.registration_links where event_id = p_event_id;
  insert into public.audit_events (event_id, actor_id, action)
  values (p_event_id, auth.uid(), 'registration_link_revoked');
end;
$$;

create or replace function public.get_registration_link_status(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_created timestamptz;
begin
  if auth.uid() is null or not private.is_event_owner(p_event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select created_at into v_created from public.registration_links where event_id = p_event_id;
  return jsonb_build_object('exists', v_created is not null, 'created_at', v_created);
end;
$$;

-- -----------------------------------------------------------------------------
-- Public: self-registration
-- -----------------------------------------------------------------------------
create or replace function private.resolve_registration_token(p_token text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.event_id from public.registration_links r
  where private.is_token_format(p_token) and r.token_hash = private.hash_token(p_token);
$$;

create or replace function public.get_registration_form(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_event public.events%rowtype;
  v_categories jsonb;
begin
  perform private.no_store();
  if not private.rate_limit_hit('registration_view', 60, 60) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  v_event_id := private.resolve_registration_token(p_token);
  if v_event_id is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into v_event from public.events where id = v_event_id;
  if v_event.status <> 'registration_open' then
    return jsonb_build_object('status', 'closed', 'event', jsonb_build_object('name', v_event.name));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'icon', c.icon,
      'description', c.description,
      'instructions', c.instructions,
      'min_value', c.min_value,
      'max_value', c.max_value,
      'fields', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', f.id, 'label', f.label, 'help_text', f.help_text,
          'field_type', f.field_type, 'options', to_jsonb(f.options), 'is_required', f.is_required
        ) order by f.position, f.created_at)
        from public.category_custom_fields f where f.category_id = c.id
      ), '[]'::jsonb)
    ) order by c.position, c.created_at), '[]'::jsonb)
    into v_categories
  from public.gift_exchange_categories c
  where c.event_id = v_event_id and c.drawn_at is null;

  if jsonb_array_length(v_categories) = 0 then
    return jsonb_build_object('status', 'closed', 'event', jsonb_build_object('name', v_event.name));
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'event', jsonb_build_object(
      'name', v_event.name,
      'description', v_event.description,
      'event_date', v_event.event_date,
      'event_time', v_event.event_time,
      'location', v_event.location,
      'timezone', v_event.timezone
    ),
    'categories', v_categories
  );
end;
$$;

-- p_payload: {
--   "full_name": text, "nickname": text|null, "whatsapp_phone": digits|null,
--   "category_ids": [uuid], "values": { "<field_id>": "<value>" }
-- }
create or replace function public.submit_registration(p_token text, p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_status text;
  v_full_name text;
  v_nickname text;
  v_phone text;
  v_category_ids uuid[];
  v_participant_id uuid;
  v_field record;
  v_value text;
  v_key text;
begin
  perform private.no_store();
  if not private.rate_limit_hit('registration_submit', 10, 600) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  v_event_id := private.resolve_registration_token(p_token);
  if v_event_id is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  select status into v_status from public.events where id = v_event_id for update;
  if v_status <> 'registration_open' then
    return jsonb_build_object('status', 'closed');
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('status', 'error', 'code', 'INVALID_PAYLOAD');
  end if;

  v_full_name := regexp_replace(btrim(coalesce(p_payload ->> 'full_name', '')), '\s+', ' ', 'g');
  v_nickname := nullif(btrim(coalesce(p_payload ->> 'nickname', '')), '');
  v_phone := nullif(regexp_replace(coalesce(p_payload ->> 'whatsapp_phone', ''), '\D', '', 'g'), '');

  if char_length(v_full_name) not between 2 and 120 then
    return jsonb_build_object('status', 'error', 'code', 'INVALID_NAME');
  end if;
  if v_nickname is not null and char_length(v_nickname) > 60 then
    return jsonb_build_object('status', 'error', 'code', 'INVALID_NICKNAME');
  end if;
  if v_phone is not null and v_phone !~ '^[1-9][0-9]{9,14}$' then
    return jsonb_build_object('status', 'error', 'code', 'INVALID_PHONE');
  end if;

  begin
    select coalesce(array_agg(distinct x::uuid), '{}') into v_category_ids
    from jsonb_array_elements_text(coalesce(p_payload -> 'category_ids', '[]'::jsonb)) x;
  exception when others then
    return jsonb_build_object('status', 'error', 'code', 'INVALID_PAYLOAD');
  end;

  if cardinality(v_category_ids) = 0 then
    return jsonb_build_object('status', 'error', 'code', 'NO_CATEGORIES_SELECTED');
  end if;
  if (select count(*) from public.gift_exchange_categories c
      where c.event_id = v_event_id and c.id = any (v_category_ids) and c.drawn_at is null)
     <> cardinality(v_category_ids) then
    return jsonb_build_object('status', 'error', 'code', 'INVALID_CATEGORY');
  end if;
  if (select count(*) from public.participants where event_id = v_event_id) >= 500 then
    return jsonb_build_object('status', 'error', 'code', 'EVENT_FULL');
  end if;

  if p_payload ? 'values' and jsonb_typeof(p_payload -> 'values') <> 'object' then
    return jsonb_build_object('status', 'error', 'code', 'INVALID_PAYLOAD');
  end if;

  -- Every provided value must belong to a field of a selected category.
  for v_key in select jsonb_object_keys(coalesce(p_payload -> 'values', '{}'::jsonb)) loop
    if not exists (
      select 1 from public.category_custom_fields f
      where f.id::text = v_key and f.category_id = any (v_category_ids)
    ) then
      return jsonb_build_object('status', 'error', 'code', 'INVALID_FIELD');
    end if;
  end loop;

  -- Required fields must be present.
  for v_field in
    select f.id, f.label from public.category_custom_fields f
    where f.category_id = any (v_category_ids) and f.is_required
  loop
    if nullif(btrim(coalesce(p_payload -> 'values' ->> v_field.id::text, '')), '') is null then
      return jsonb_build_object('status', 'error', 'code', 'MISSING_REQUIRED', 'field', v_field.label);
    end if;
  end loop;

  begin
    insert into public.participants (event_id, full_name, nickname, whatsapp_phone, registration_status, registration_source)
    values (v_event_id, v_full_name, v_nickname, v_phone, 'pending', 'self')
    returning id into v_participant_id;

    insert into public.category_participants (event_id, category_id, participant_id)
    select v_event_id, unnest(v_category_ids), v_participant_id;

    for v_field in
      select f.id, f.label from public.category_custom_fields f where f.category_id = any (v_category_ids)
    loop
      v_value := nullif(btrim(coalesce(p_payload -> 'values' ->> v_field.id::text, '')), '');
      if v_value is not null then
        insert into public.participant_field_values (event_id, participant_id, field_id, value)
        values (v_event_id, v_participant_id, v_field.id, v_value);
      end if;
    end loop;
  exception
    when raise_exception or check_violation then
      return jsonb_build_object('status', 'error', 'code', 'INVALID_FIELD_VALUE', 'field', v_field.label);
  end;

  insert into public.audit_events (event_id, action, details)
  values (v_event_id, 'self_registration', jsonb_build_object('participant_id', v_participant_id));

  return jsonb_build_object('status', 'ok');
end;
$$;
