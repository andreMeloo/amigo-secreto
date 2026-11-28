-- =============================================================================
-- Migration 0006 — Adding a participant to an already drawn category
--
-- Instead of redrawing everyone, the new participant P is inserted into an
-- existing pair G -> R, which becomes G -> P -> R:
--   * only G's result changes, and G is always someone who has NOT revealed
--     yet, so no already-seen result becomes wrong;
--   * nobody's link changes (P receives a new link as usual);
--   * the pair is chosen uniformly at random (CSPRNG) among the pairs that
--     respect self-exclusion and every applicable restriction;
--   * G is never returned nor written to the audit log, so the organizer
--     still cannot see assignments.
-- If no suitable pair exists the function aborts (INSERT_IMPOSSIBLE) and the
-- organizer can use the full reset/redraw workflow instead.
-- =============================================================================

create or replace function private.pair_allowed(
  p_event_id uuid,
  p_category_id uuid,
  p_giver uuid,
  p_receiver uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_giver <> p_receiver and not exists (
    select 1 from public.draw_restrictions r
    where r.event_id = p_event_id
      and (r.category_id is null or r.category_id = p_category_id)
      and (
        (r.giver_participant_id = p_giver and r.receiver_participant_id = p_receiver)
        or (r.is_bidirectional and r.giver_participant_id = p_receiver and r.receiver_participant_id = p_giver)
      )
  );
$$;

create or replace function public.add_participant_to_drawn_category(p_category_id uuid, p_participant_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cat public.gift_exchange_categories%rowtype;
  v_event public.events%rowtype;
  v_participant public.participants%rowtype;
  v_draw public.draws%rowtype;
  v_candidates uuid[];
  v_giver uuid;
  v_receiver uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;

  select * into v_cat from public.gift_exchange_categories where id = p_category_id;
  if not found or not private.is_event_owner(v_cat.event_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  -- same lock order as perform_draw / reset_draw
  select * into v_event from public.events where id = v_cat.event_id for update;
  if v_event.status = 'archived' then
    raise exception 'EVENT_ARCHIVED' using errcode = 'P0001';
  end if;
  perform 1 from public.gift_exchange_categories where id = p_category_id for update;

  select * into v_draw from public.draws where category_id = p_category_id;
  if not found then
    raise exception 'NO_DRAW' using errcode = 'P0001';
  end if;

  select * into v_participant from public.participants
  where id = p_participant_id and event_id = v_cat.event_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_participant.registration_status <> 'approved' then
    raise exception 'PARTICIPANT_NOT_APPROVED' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.category_participants
    where category_id = p_category_id and participant_id = p_participant_id
  ) then
    raise exception 'ALREADY_IN_CATEGORY' using errcode = 'P0001';
  end if;

  -- Candidate pairs G -> R where G has not revealed yet and both new edges are allowed.
  select coalesce(array_agg(a.giver_participant_id order by a.giver_participant_id), '{}') into v_candidates
  from public.draw_assignments a
  join public.participants g on g.id = a.giver_participant_id
  where a.draw_id = v_draw.id
    and g.first_revealed_at is null
    and private.pair_allowed(v_cat.event_id, p_category_id, a.giver_participant_id, p_participant_id)
    and private.pair_allowed(v_cat.event_id, p_category_id, p_participant_id, a.receiver_participant_id);

  if cardinality(v_candidates) = 0 then
    raise exception 'INSERT_IMPOSSIBLE' using errcode = 'P0001', detail = v_cat.name;
  end if;

  v_giver := v_candidates[private.random_int(cardinality(v_candidates)) + 1];
  select receiver_participant_id into v_receiver
  from public.draw_assignments where draw_id = v_draw.id and giver_participant_id = v_giver;

  insert into public.category_participants (event_id, category_id, participant_id)
  values (v_cat.event_id, p_category_id, p_participant_id);

  update public.draw_assignments
  set receiver_participant_id = p_participant_id
  where draw_id = v_draw.id and giver_participant_id = v_giver;

  insert into public.draw_assignments (draw_id, category_id, giver_participant_id, receiver_participant_id)
  values (v_draw.id, p_category_id, p_participant_id, v_receiver);

  update public.draws set participant_count = participant_count + 1 where id = v_draw.id;

  insert into public.audit_events (event_id, actor_id, action, details)
  values (v_cat.event_id, auth.uid(), 'participant_added_after_draw',
          jsonb_build_object('category_id', p_category_id, 'participant_id', p_participant_id));

  return jsonb_build_object('status', 'ok');
end;
$$;

revoke all on function private.pair_allowed(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.add_participant_to_drawn_category(uuid, uuid) from public, anon;
grant execute on function public.add_participant_to_drawn_category(uuid, uuid) to authenticated;
