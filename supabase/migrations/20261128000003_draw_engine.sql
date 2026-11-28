-- =============================================================================
-- Migration 0003 — Server-side draw engine and event lifecycle functions
--
-- Randomness: every random choice uses pgcrypto's gen_random_bytes (CSPRNG)
-- with rejection to avoid modulo bias. PostgreSQL's random() is NOT used.
--
-- Algorithm (see docs/ARCHITECTURE.md for the full discussion):
--   1. Build the "allowed" bipartite graph giver -> receiver
--      (no self edges, restrictions removed).
--   2. Feasibility check: maximum bipartite matching (augmenting paths,
--      O(V·E)). If no perfect matching exists the draw is impossible and the
--      function aborts — nothing is persisted.
--   3. Rejection sampling: draw a uniformly random permutation (Fisher–Yates)
--      and accept it if every edge is allowed. Up to 200 attempts. When a
--      permutation is accepted, the result is EXACTLY uniform over all valid
--      assignments.
--   4. Fallback (only for heavily restricted configurations): fix givers in a
--      random order, each to a uniformly shuffled candidate, keeping the
--      choice only if a perfect matching of the remaining graph still exists
--      (incremental augmenting path). This always terminates, always finds a
--      valid assignment and every valid assignment has non-zero probability,
--      but the distribution is NOT guaranteed to be uniform.
-- =============================================================================

-- Uniform random integer in [0, p_n) from a CSPRNG (rejection sampling).
create or replace function private.random_int(p_n integer)
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_value bigint;
  v_limit bigint;
begin
  if p_n is null or p_n <= 0 then
    raise exception 'INVALID_ARGUMENT' using errcode = 'P0001';
  end if;
  v_limit := (4294967296::bigint / p_n) * p_n;
  loop
    v_value := ('x' || lpad(encode(extensions.gen_random_bytes(4), 'hex'), 16, '0'))::bit(64)::bigint;
    exit when v_value < v_limit;
  end loop;
  return (v_value % p_n)::integer;
end;
$$;

-- Fisher–Yates shuffle with CSPRNG.
create or replace function private.shuffle(p_values integer[])
returns integer[]
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_result integer[] := coalesce(p_values, '{}');
  v_len integer := coalesce(cardinality(p_values), 0);
  v_i integer;
  v_j integer;
  v_tmp integer;
begin
  if v_len < 2 then
    return v_result;
  end if;
  for v_i in reverse v_len..2 loop
    v_j := private.random_int(v_i) + 1;
    v_tmp := v_result[v_i];
    v_result[v_i] := v_result[v_j];
    v_result[v_j] := v_tmp;
  end loop;
  return v_result;
end;
$$;

-- One augmenting-path search (BFS) from giver p_start, which must be
-- unmatched. Receivers flagged in p_fixed_r are ignored. On success the
-- matching arrays are updated; otherwise they are returned unchanged.
create or replace function private.match_augment(
  p_start integer,
  p_n integer,
  p_allowed boolean[],
  inout match_g integer[],
  inout match_r integer[],
  p_fixed_r boolean[],
  out augmented boolean
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_queue integer[] := array[p_start];
  v_head integer := 1;
  v_parent integer[] := array_fill(0, array[p_n]);
  v_visited boolean[] := array_fill(false, array[p_n]);
  v_u integer;
  v_v integer;
  v_next integer;
  v_end integer := 0;
begin
  augmented := false;
  while v_head <= cardinality(v_queue) and v_end = 0 loop
    v_u := v_queue[v_head];
    v_head := v_head + 1;
    for v_v in 1..p_n loop
      if p_allowed[(v_u - 1) * p_n + v_v] and not p_fixed_r[v_v] and not v_visited[v_v] then
        v_visited[v_v] := true;
        v_parent[v_v] := v_u;
        if match_r[v_v] = 0 then
          v_end := v_v;
          exit;
        end if;
        v_queue := v_queue || match_r[v_v];
      end if;
    end loop;
  end loop;

  if v_end = 0 then
    return;
  end if;

  v_v := v_end;
  loop
    v_u := v_parent[v_v];
    v_next := match_g[v_u];
    match_g[v_u] := v_v;
    match_r[v_v] := v_u;
    exit when v_u = p_start;
    v_v := v_next;
  end loop;
  augmented := true;
end;
$$;

-- Maximum matching; returns the matching arrays when perfect, NULL otherwise.
create or replace function private.perfect_matching(
  p_n integer,
  p_allowed boolean[],
  out match_g integer[],
  out match_r integer[]
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_fixed boolean[] := array_fill(false, array[p_n]);
  v_found boolean;
  v_g integer;
begin
  match_g := array_fill(0, array[p_n]);
  match_r := array_fill(0, array[p_n]);
  for v_g in 1..p_n loop
    select m.match_g, m.match_r, m.augmented
      into match_g, match_r, v_found
      from private.match_augment(v_g, p_n, p_allowed, match_g, match_r, v_fixed) m;
    if not v_found then
      match_g := null;
      match_r := null;
      return;
    end if;
  end loop;
end;
$$;

-- Computes a random valid assignment. assignment[i] = index of the receiver
-- of giver i. Returns NULL assignment when no valid assignment exists.
create or replace function private.compute_assignment(
  p_n integer,
  p_allowed boolean[],
  p_max_attempts integer default 200,
  out assignment integer[],
  out method text,
  out attempts integer
)
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_perm integer[];
  v_ok boolean;
  v_i integer;
  v_attempt integer;
  v_mg integer[];
  v_mr integer[];
  v_fixed boolean[];
  v_found boolean;
  v_order integer[];
  v_cands integer[];
  v_g integer;
  v_c integer;
  v_g2 integer;
  v_r2 integer;
  v_committed boolean;
begin
  attempts := 0;
  if p_n is null or p_n < 2 or cardinality(p_allowed) <> p_n * p_n then
    return;
  end if;

  -- 1. Feasibility.
  select pm.match_g, pm.match_r into v_mg, v_mr from private.perfect_matching(p_n, p_allowed) pm;
  if v_mg is null then
    return;
  end if;

  -- 2. Rejection sampling (uniform when accepted).
  for v_attempt in 1..greatest(p_max_attempts, 0) loop
    attempts := v_attempt;
    v_perm := private.shuffle(array(select generate_series(1, p_n)));
    v_ok := true;
    for v_i in 1..p_n loop
      if not p_allowed[(v_i - 1) * p_n + v_perm[v_i]] then
        v_ok := false;
        exit;
      end if;
    end loop;
    if v_ok then
      assignment := v_perm;
      method := 'rejection_sampling';
      return;
    end if;
  end loop;

  -- 3. Constrained sequential fixing with matching oracle.
  v_fixed := array_fill(false, array[p_n]);
  v_order := private.shuffle(array(select generate_series(1, p_n)));
  foreach v_g in array v_order loop
    v_cands := private.shuffle(array(
      select r from generate_series(1, p_n) r
      where p_allowed[(v_g - 1) * p_n + r] and not v_fixed[r]
    ));
    v_committed := false;
    foreach v_c in array coalesce(v_cands, '{}') loop
      if v_mg[v_g] = v_c then
        v_fixed[v_c] := true;
        v_committed := true;
        exit;
      end if;
      v_g2 := v_mr[v_c];
      v_r2 := v_mg[v_g];
      -- tentatively assign v_g -> v_c and try to re-match v_g2
      v_mg[v_g] := v_c;
      v_mr[v_c] := v_g;
      v_fixed[v_c] := true;
      v_mg[v_g2] := 0;
      v_mr[v_r2] := 0;
      select m.match_g, m.match_r, m.augmented
        into v_mg, v_mr, v_found
        from private.match_augment(v_g2, p_n, p_allowed, v_mg, v_mr, v_fixed) m;
      if v_found then
        v_committed := true;
        exit;
      end if;
      -- revert
      v_fixed[v_c] := false;
      v_mg[v_g] := v_r2;
      v_mr[v_r2] := v_g;
      v_mg[v_g2] := v_c;
      v_mr[v_c] := v_g2;
    end loop;
    if not v_committed then
      return; -- unreachable when the feasibility check passed
    end if;
  end loop;

  assignment := v_mg;
  method := 'constrained_matching';
end;
$$;

-- Allowed matrix (row-major, n*n) for the given ordered participant ids.
create or replace function private.build_allowed_matrix(
  p_event_id uuid,
  p_category_id uuid,
  p_ids uuid[]
)
returns boolean[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_n integer := coalesce(cardinality(p_ids), 0);
  v_matrix boolean[];
  v_row record;
  v_gi integer;
  v_ri integer;
  v_i integer;
begin
  if v_n = 0 then
    return '{}';
  end if;
  v_matrix := array_fill(true, array[v_n * v_n]);
  for v_i in 1..v_n loop
    v_matrix[(v_i - 1) * v_n + v_i] := false;
  end loop;
  for v_row in
    select r.giver_participant_id, r.receiver_participant_id, r.is_bidirectional
    from public.draw_restrictions r
    where r.event_id = p_event_id
      and (r.category_id is null or r.category_id = p_category_id)
  loop
    v_gi := array_position(p_ids, v_row.giver_participant_id);
    v_ri := array_position(p_ids, v_row.receiver_participant_id);
    if v_gi is not null and v_ri is not null then
      v_matrix[(v_gi - 1) * v_n + v_ri] := false;
      if v_row.is_bidirectional then
        v_matrix[(v_ri - 1) * v_n + v_gi] := false;
      end if;
    end if;
  end loop;
  return v_matrix;
end;
$$;

create or replace function private.category_member_ids(p_category_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(p.id order by p.id), '{}')
  from public.category_participants cp
  join public.participants p on p.id = cp.participant_id
  where cp.category_id = p_category_id
    and p.registration_status = 'approved';
$$;

-- -----------------------------------------------------------------------------
-- preview_draw: everything the confirmation dialog needs. Never returns
-- assignments.
-- -----------------------------------------------------------------------------
create or replace function public.preview_draw(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb := '[]'::jsonb;
  v_cat record;
  v_ids uuid[];
  v_n integer;
  v_feasible boolean;
  v_missing jsonb;
  v_pending integer;
  v_restrictions integer;
begin
  if auth.uid() is null or not private.is_event_owner(p_event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  for v_cat in
    select c.* from public.gift_exchange_categories c
    where c.event_id = p_event_id
    order by c.position, c.created_at
  loop
    v_ids := private.category_member_ids(v_cat.id);
    v_n := cardinality(v_ids);

    select count(*) into v_pending
    from public.category_participants cp
    join public.participants p on p.id = cp.participant_id
    where cp.category_id = v_cat.id and p.registration_status = 'pending';

    select count(*) into v_restrictions
    from public.draw_restrictions r
    where r.event_id = p_event_id
      and (r.category_id is null or r.category_id = v_cat.id)
      and r.giver_participant_id = any (v_ids)
      and r.receiver_participant_id = any (v_ids);

    select coalesce(jsonb_agg(jsonb_build_object('participant', x.full_name, 'fields', x.fields) order by x.full_name), '[]')
      into v_missing
    from (
      select p.full_name, jsonb_agg(f.label order by f.position) as fields
      from public.participants p
      join public.category_custom_fields f on f.category_id = v_cat.id and f.is_required
      where p.id = any (v_ids)
        and not exists (
          select 1 from public.participant_field_values fv
          where fv.participant_id = p.id and fv.field_id = f.id
        )
      group by p.id, p.full_name
    ) x;

    if v_cat.drawn_at is not null or v_n < 2 then
      v_feasible := null;
    else
      v_feasible := (
        select pm.match_g is not null
        from private.perfect_matching(v_n, private.build_allowed_matrix(p_event_id, v_cat.id, v_ids)) pm
      );
    end if;

    v_result := v_result || jsonb_build_object(
      'category_id', v_cat.id,
      'name', v_cat.name,
      'icon', v_cat.icon,
      'drawn_at', v_cat.drawn_at,
      'participant_count', v_n,
      'pending_count', v_pending,
      'restriction_count', v_restrictions,
      'missing_required', v_missing,
      'feasible', v_feasible
    );
  end loop;

  return jsonb_build_object('categories', v_result);
end;
$$;

-- -----------------------------------------------------------------------------
-- perform_draw: atomic draw of one or more categories.
-- -----------------------------------------------------------------------------
create or replace function public.perform_draw(p_event_id uuid, p_category_ids uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_event public.events%rowtype;
  v_cat record;
  v_ids uuid[];
  v_n integer;
  v_calc record;
  v_draw_id uuid;
  v_summary jsonb := '[]'::jsonb;
  v_requested integer;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;

  -- Serializes concurrent draw requests for the same event.
  select * into v_event from public.events
  where id = p_event_id and owner_id = auth.uid()
  for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_event.status = 'archived' then
    raise exception 'EVENT_ARCHIVED' using errcode = 'P0001';
  end if;

  v_requested := coalesce(cardinality(array(select distinct unnest(p_category_ids))), 0);
  if v_requested = 0 then
    raise exception 'NO_CATEGORIES_SELECTED' using errcode = 'P0001';
  end if;
  if (select count(*) from public.gift_exchange_categories
      where event_id = p_event_id and id = any (p_category_ids)) <> v_requested then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  for v_cat in
    select c.id, c.name from public.gift_exchange_categories c
    where c.event_id = p_event_id and c.id = any (p_category_ids)
    order by c.id
    for update
  loop
    if exists (select 1 from public.draws d where d.category_id = v_cat.id) then
      raise exception 'DRAW_ALREADY_EXISTS' using errcode = 'P0001', detail = v_cat.name;
    end if;

    v_ids := private.category_member_ids(v_cat.id);
    v_n := cardinality(v_ids);
    if v_n < 2 then
      raise exception 'NOT_ENOUGH_PARTICIPANTS' using errcode = 'P0001', detail = v_cat.name;
    end if;
    if v_n > 500 then
      raise exception 'TOO_MANY_PARTICIPANTS' using errcode = 'P0001', detail = v_cat.name;
    end if;

    select * into v_calc
    from private.compute_assignment(v_n, private.build_allowed_matrix(p_event_id, v_cat.id, v_ids));
    if v_calc.assignment is null then
      raise exception 'DRAW_IMPOSSIBLE' using errcode = 'P0001', detail = v_cat.name;
    end if;

    insert into public.draws (event_id, category_id, performed_by, participant_count, method, attempts)
    values (p_event_id, v_cat.id, auth.uid(), v_n, v_calc.method, v_calc.attempts)
    returning id into v_draw_id;

    insert into public.draw_assignments (draw_id, category_id, giver_participant_id, receiver_participant_id)
    select v_draw_id, v_cat.id, v_ids[k], v_ids[v_calc.assignment[k]]
    from generate_series(1, v_n) k;

    update public.gift_exchange_categories set drawn_at = now() where id = v_cat.id;

    v_summary := v_summary || jsonb_build_object(
      'category_id', v_cat.id,
      'participant_count', v_n,
      'method', v_calc.method
    );
  end loop;

  update public.events e
  set status = case
      when not exists (
        select 1 from public.gift_exchange_categories c
        where c.event_id = e.id and c.drawn_at is null
      ) then 'draw_completed'
      when e.status in ('draft', 'registration_open') then 'registration_closed'
      else e.status
    end
  where e.id = p_event_id;

  insert into public.audit_events (event_id, actor_id, action, details)
  values (p_event_id, auth.uid(), 'draw_performed', jsonb_build_object('categories', v_summary));

  return jsonb_build_object('status', 'ok', 'categories', v_summary);
end;
$$;

-- -----------------------------------------------------------------------------
-- reset_draw: intentional, audited reset of one category.
-- -----------------------------------------------------------------------------
create or replace function public.reset_draw(p_category_id uuid, p_confirmation text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cat public.gift_exchange_categories%rowtype;
  v_event public.events%rowtype;
  v_affected uuid[];
  v_revealed integer;
  v_revoked integer;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;

  select * into v_cat from public.gift_exchange_categories where id = p_category_id;
  if not found or not private.is_event_owner(v_cat.event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  select * into v_event from public.events where id = v_cat.event_id for update;
  if v_event.status = 'archived' then
    raise exception 'EVENT_ARCHIVED' using errcode = 'P0001';
  end if;
  if coalesce(upper(btrim(p_confirmation)), '') <> 'REFAZER SORTEIO' then
    raise exception 'CONFIRMATION_REQUIRED' using errcode = 'P0001';
  end if;

  perform 1 from public.gift_exchange_categories where id = p_category_id for update;
  if not exists (select 1 from public.draws where category_id = p_category_id) then
    raise exception 'NO_DRAW' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(participant_id), '{}') into v_affected
  from public.category_participants where category_id = p_category_id;

  select count(*) into v_revealed
  from public.participants where id = any (v_affected) and first_revealed_at is not null;

  delete from public.draws where category_id = p_category_id; -- cascades to assignments
  update public.gift_exchange_categories set drawn_at = null where id = p_category_id;

  update public.participant_access_tokens
  set revoked_at = now()
  where participant_id = any (v_affected) and revoked_at is null;
  get diagnostics v_revoked = row_count;

  update public.participants
  set first_revealed_at = null, last_revealed_at = null, reveal_count = 0
  where id = any (v_affected);

  update public.events set status = 'registration_closed'
  where id = v_cat.event_id and status = 'draw_completed';

  insert into public.audit_events (event_id, actor_id, action, details)
  values (v_cat.event_id, auth.uid(), 'draw_reset', jsonb_build_object(
    'category_id', p_category_id,
    'category_name', v_cat.name,
    'affected_participants', cardinality(v_affected),
    'previously_revealed', v_revealed,
    'revoked_links', v_revoked
  ));

  return jsonb_build_object(
    'status', 'ok',
    'affected_participants', cardinality(v_affected),
    'previously_revealed', v_revealed,
    'revoked_links', v_revoked
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Event lifecycle: archive / unarchive / delete
-- -----------------------------------------------------------------------------
create or replace function public.archive_event(p_event_id uuid)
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
  update public.events
  set status_before_archive = status, status = 'archived', archived_at = now()
  where id = p_event_id and status <> 'archived';
  delete from public.registration_links where event_id = p_event_id;
  insert into public.audit_events (event_id, actor_id, action) values (p_event_id, auth.uid(), 'event_archived');
end;
$$;

create or replace function public.unarchive_event(p_event_id uuid)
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
  update public.events
  set status = case
        when coalesce(status_before_archive, 'draft') = 'registration_open' then 'registration_closed'
        else coalesce(status_before_archive, 'draft')
      end,
      status_before_archive = null,
      archived_at = null
  where id = p_event_id and status = 'archived';
  insert into public.audit_events (event_id, actor_id, action) values (p_event_id, auth.uid(), 'event_unarchived');
end;
$$;

-- Permanently deletes an event and ALL associated personal data.
create or replace function public.delete_event(p_event_id uuid, p_confirmation_name text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if auth.uid() is null or not private.is_event_owner(p_event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select name into v_name from public.events where id = p_event_id for update;
  if lower(btrim(coalesce(p_confirmation_name, ''))) <> lower(btrim(v_name)) then
    raise exception 'CONFIRMATION_REQUIRED' using errcode = 'P0001';
  end if;
  delete from public.events where id = p_event_id;
end;
$$;
