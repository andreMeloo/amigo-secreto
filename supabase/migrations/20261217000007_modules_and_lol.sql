-- =============================================================================
-- Migration 0007 — Module access + League of Legends tournaments module
--
-- 1. module_access: which modules each organizer account can use
--    ('gift_exchange', 'lol'). Accounts that exist when this migration runs
--    keep the gift exchange module. New accounts get NO module until one is
--    granted with SQL (see docs/DEPLOYMENT.md).
-- 2. LoL module: player pool, "never on the same team" restrictions, seasons
--    (history), tournaments, teams, rosters, matches and a public read-only view.
--
-- Teams are NOT secret (unlike gift exchange pairs): the organizer sees and
-- edits them. Balancing and schedule generation run in the client; the
-- database validates everything it stores and owns the result propagation.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Module access
-- -----------------------------------------------------------------------------
create table public.module_access (
  user_id uuid not null references auth.users (id) on delete cascade,
  module text not null check (module in ('gift_exchange', 'lol')),
  granted_at timestamptz not null default now(),
  primary key (user_id, module)
);

insert into public.module_access (user_id, module)
select id, 'gift_exchange' from public.profiles
on conflict do nothing;

create or replace function private.has_module(p_module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.module_access m
    where m.user_id = auth.uid() and m.module = p_module
  );
$$;

alter table public.module_access enable row level security;
grant select on public.module_access to authenticated;
create policy module_access_select_own on public.module_access
  for select to authenticated using (user_id = auth.uid());

grant execute on function private.has_module(text) to authenticated;

-- Gift exchange events can only be created by accounts with that module.
drop policy events_insert_own on public.events;
create policy events_insert_own on public.events
  for insert to authenticated
  with check (owner_id = auth.uid() and private.has_module('gift_exchange'));

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function private.lol_slug()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(encode(extensions.gen_random_bytes(12), 'base64'), E'+/=\n\r', '-_');
$$;

-- -----------------------------------------------------------------------------
-- Seasons (history grouping)
-- -----------------------------------------------------------------------------
create table public.lol_seasons (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);

-- -----------------------------------------------------------------------------
-- Player pool (reused across tournaments)
-- -----------------------------------------------------------------------------
create table public.lol_players (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  riot_id text check (riot_id is null or (char_length(riot_id) between 3 and 40 and riot_id ~ '^[^#]+#[^#]+$')),
  tier text not null default 'unranked' check (tier in (
    'unranked', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond',
    'master', 'grandmaster', 'challenger')),
  division smallint check (division between 1 and 4),
  primary_role text not null default 'fill' check (primary_role in ('top', 'jungle', 'mid', 'adc', 'support', 'fill')),
  secondary_role text check (secondary_role is null or secondary_role in ('top', 'jungle', 'mid', 'adc', 'support', 'fill')),
  notes text check (notes is null or char_length(notes) <= 300),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  constraint lol_players_division_by_tier check (
    (tier in ('unranked', 'master', 'grandmaster', 'challenger') and division is null)
    or (tier not in ('unranked', 'master', 'grandmaster', 'challenger') and division is not null)
  )
);
create index lol_players_owner_idx on public.lol_players (owner_id);
create trigger lol_players_set_updated_at
  before update on public.lol_players
  for each row execute function private.set_updated_at();

-- "Never on the same team" (symmetric, applies to every tournament of the owner)
create table public.lol_player_restrictions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  player_a_id uuid not null,
  player_b_id uuid not null,
  note text check (note is null or char_length(note) <= 120),
  created_at timestamptz not null default now(),
  foreign key (player_a_id, owner_id) references public.lol_players (id, owner_id) on delete cascade,
  foreign key (player_b_id, owner_id) references public.lol_players (id, owner_id) on delete cascade,
  check (player_a_id <> player_b_id)
);
create unique index lol_player_restrictions_pair_idx
  on public.lol_player_restrictions (owner_id, least(player_a_id, player_b_id), greatest(player_a_id, player_b_id));

-- -----------------------------------------------------------------------------
-- Tournaments
-- -----------------------------------------------------------------------------
create table public.lol_tournaments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  season_id uuid references public.lol_seasons (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  starts_on date,
  format text not null default 'round_robin'
    check (format in ('round_robin', 'single_elimination', 'groups_knockout')),
  team_count smallint not null default 2 check (team_count between 2 and 32),
  round_robin_legs smallint not null default 1 check (round_robin_legs in (1, 2)),
  group_count smallint not null default 2 check (group_count between 1 and 8),
  advance_per_group smallint not null default 2 check (advance_per_group between 1 and 8),
  group_best_of smallint not null default 1 check (group_best_of in (1, 3, 5)),
  knockout_best_of smallint not null default 1 check (knockout_best_of in (1, 3, 5)),
  final_best_of smallint not null default 3 check (final_best_of in (1, 3, 5)),
  status text not null default 'draft' check (status in ('draft', 'teams_ready', 'in_progress', 'finished')),
  champion_team_id uuid,
  public_slug text not null unique default private.lol_slug(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index lol_tournaments_owner_idx on public.lol_tournaments (owner_id);
create trigger lol_tournaments_set_updated_at
  before update on public.lol_tournaments
  for each row execute function private.set_updated_at();

create table public.lol_teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.lol_tournaments (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  captain_player_id uuid references public.lol_players (id) on delete set null,
  position smallint not null check (position >= 0),
  created_at timestamptz not null default now(),
  unique (id, tournament_id),
  unique (tournament_id, position) deferrable initially deferred
);

alter table public.lol_tournaments
  add constraint lol_tournaments_champion_fk
  foreign key (champion_team_id) references public.lol_teams (id) on delete set null;

-- Roster: every player in the tournament. team_id null = reserve.
create table public.lol_tournament_players (
  tournament_id uuid not null references public.lol_tournaments (id) on delete cascade,
  player_id uuid not null references public.lol_players (id) on delete cascade,
  team_id uuid,
  assigned_role text check (assigned_role is null or assigned_role in ('top', 'jungle', 'mid', 'adc', 'support')),
  added_at timestamptz not null default now(),
  primary key (tournament_id, player_id),
  foreign key (team_id, tournament_id) references public.lol_teams (id, tournament_id) on delete set null (team_id)
);
create index lol_tournament_players_team_idx on public.lol_tournament_players (team_id);

create table public.lol_matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.lol_tournaments (id) on delete cascade,
  stage text not null check (stage in ('league', 'group', 'knockout')),
  group_index smallint check (group_index is null or group_index between 0 and 7),
  round smallint not null check (round >= 1),
  position smallint not null check (position >= 0),
  best_of smallint not null check (best_of in (1, 3, 5)),
  label text check (label is null or char_length(label) <= 40),
  team_a_id uuid,
  team_b_id uuid,
  score_a smallint check (score_a is null or score_a between 0 and 3),
  score_b smallint check (score_b is null or score_b between 0 and 3),
  winner_team_id uuid,
  is_bye boolean not null default false,
  next_match_id uuid references public.lol_matches (id) on delete set null,
  next_slot text check (next_slot is null or next_slot in ('a', 'b')),
  scheduled_at timestamptz,
  completed_at timestamptz,
  foreign key (team_a_id, tournament_id) references public.lol_teams (id, tournament_id) on delete set null (team_a_id),
  foreign key (team_b_id, tournament_id) references public.lol_teams (id, tournament_id) on delete set null (team_b_id),
  foreign key (winner_team_id, tournament_id) references public.lol_teams (id, tournament_id) on delete set null (winner_team_id),
  check (team_a_id is null or team_b_id is null or team_a_id <> team_b_id),
  check (winner_team_id is null or winner_team_id = team_a_id or winner_team_id = team_b_id)
);
create unique index lol_matches_slot_idx
  on public.lol_matches (tournament_id, stage, coalesce(group_index, -1), round, position);
create index lol_matches_tournament_idx on public.lol_matches (tournament_id);

-- -----------------------------------------------------------------------------
-- Ownership helpers and guards
-- -----------------------------------------------------------------------------
create or replace function private.is_lol_tournament_owner(p_tournament_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_module('lol') and exists (
    select 1 from public.lol_tournaments t
    where t.id = p_tournament_id and t.owner_id = auth.uid()
  );
$$;

create or replace function private.is_lol_player_owner(p_player_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.lol_players p where p.id = p_player_id and p.owner_id = auth.uid());
$$;

create or replace function private.is_lol_season_owner(p_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_season_id is null or exists (
    select 1 from public.lol_seasons s where s.id = p_season_id and s.owner_id = auth.uid()
  );
$$;

-- Captain must belong to the team.
create or replace function private.guard_lol_team()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.captain_player_id is not null and not exists (
    select 1 from public.lol_tournament_players tp
    where tp.tournament_id = new.tournament_id
      and tp.player_id = new.captain_player_id
      and tp.team_id = new.id
  ) then
    raise exception 'CAPTAIN_NOT_IN_TEAM' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger lol_teams_guard
  before insert or update on public.lol_teams
  for each row execute function private.guard_lol_team();

-- Leaving a team removes the captaincy.
create or replace function private.lol_roster_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or new.team_id is distinct from old.team_id then
    update public.lol_teams set captain_player_id = null
    where id = old.team_id and captain_player_id = old.player_id;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger lol_tournament_players_cleanup
  after update or delete on public.lol_tournament_players
  for each row execute function private.lol_roster_cleanup();

create or replace function private.lol_assert_owner(p_tournament_id uuid)
returns public.lol_tournaments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lol_tournaments;
begin
  if auth.uid() is null or not private.has_module('lol') then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  select * into v from public.lol_tournaments where id = p_tournament_id and owner_id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: save drawn teams (replaces all teams; only before matches exist)
--   p_teams: [{ "name": text, "players": [{ "player_id": uuid, "role": text|null }] }]
--   Every tournament player not listed becomes a reserve.
-- -----------------------------------------------------------------------------
create or replace function public.lol_save_teams(p_tournament_id uuid, p_teams jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.lol_tournaments;
  v_team jsonb;
  v_player jsonb;
  v_team_id uuid;
  v_index integer := 0;
  v_seen uuid[] := '{}';
  v_pid uuid;
  v_role text;
begin
  v_t := private.lol_assert_owner(p_tournament_id);
  if exists (select 1 from public.lol_matches where tournament_id = p_tournament_id) then
    raise exception 'SCHEDULE_EXISTS' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_teams) <> 'array' or jsonb_array_length(p_teams) <> v_t.team_count then
    raise exception 'TEAM_COUNT_MISMATCH' using errcode = 'P0001';
  end if;

  update public.lol_tournament_players set team_id = null, assigned_role = null
  where tournament_id = p_tournament_id;
  delete from public.lol_teams where tournament_id = p_tournament_id;

  for v_team in select value from jsonb_array_elements(p_teams) loop
    if jsonb_array_length(coalesce(v_team -> 'players', '[]'::jsonb)) > 5 then
      raise exception 'TEAM_TOO_LARGE' using errcode = 'P0001';
    end if;
    insert into public.lol_teams (tournament_id, name, position)
    values (p_tournament_id, coalesce(nullif(btrim(v_team ->> 'name'), ''), 'Time ' || (v_index + 1)), v_index)
    returning id into v_team_id;

    for v_player in select value from jsonb_array_elements(coalesce(v_team -> 'players', '[]'::jsonb)) loop
      v_pid := (v_player ->> 'player_id')::uuid;
      v_role := nullif(v_player ->> 'role', '');
      if v_pid = any (v_seen) then
        raise exception 'DUPLICATE_PLAYER' using errcode = 'P0001';
      end if;
      v_seen := v_seen || v_pid;
      update public.lol_tournament_players
      set team_id = v_team_id, assigned_role = v_role
      where tournament_id = p_tournament_id and player_id = v_pid;
      if not found then
        raise exception 'PLAYER_NOT_IN_TOURNAMENT' using errcode = 'P0001';
      end if;
    end loop;
    v_index := v_index + 1;
  end loop;

  update public.lol_tournaments set status = 'teams_ready', champion_team_id = null where id = p_tournament_id;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- Moves a player into a team (or to reserves with p_team_id null).
create or replace function public.lol_move_player(p_tournament_id uuid, p_player_id uuid, p_team_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.lol_assert_owner(p_tournament_id);
  if p_team_id is not null then
    if not exists (select 1 from public.lol_teams where id = p_team_id and tournament_id = p_tournament_id) then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
    if (select count(*) from public.lol_tournament_players
        where team_id = p_team_id and player_id <> p_player_id) >= 5 then
      raise exception 'TEAM_FULL' using errcode = 'P0001';
    end if;
  end if;
  update public.lol_tournament_players
  set team_id = p_team_id, assigned_role = case when p_team_id is null then null else nullif(p_role, '') end
  where tournament_id = p_tournament_id and player_id = p_player_id;
  if not found then
    raise exception 'PLAYER_NOT_IN_TOURNAMENT' using errcode = 'P0001';
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- Swaps two players (team and role); works between teams and with reserves.
create or replace function public.lol_swap_players(p_tournament_id uuid, p_player_a uuid, p_player_b uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.lol_tournament_players;
  b public.lol_tournament_players;
begin
  perform private.lol_assert_owner(p_tournament_id);
  select * into a from public.lol_tournament_players where tournament_id = p_tournament_id and player_id = p_player_a for update;
  select * into b from public.lol_tournament_players where tournament_id = p_tournament_id and player_id = p_player_b for update;
  if a.player_id is null or b.player_id is null or p_player_a = p_player_b then
    raise exception 'PLAYER_NOT_IN_TOURNAMENT' using errcode = 'P0001';
  end if;
  update public.lol_tournament_players set team_id = b.team_id, assigned_role = b.assigned_role
  where tournament_id = p_tournament_id and player_id = p_player_a;
  update public.lol_tournament_players set team_id = a.team_id, assigned_role = a.assigned_role
  where tournament_id = p_tournament_id and player_id = p_player_b;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: save generated matches
--   p_scope 'all'      replaces every match (no completed match may exist)
--   p_scope 'knockout' replaces knockout matches only (groups → knockout)
--   p_matches: [{ key, stage, group_index, round, position, best_of, label,
--                 team_a_id, team_b_id, next_key, next_slot, is_bye }]
-- Byes are resolved immediately (the present team advances).
-- -----------------------------------------------------------------------------
create or replace function public.lol_save_matches(p_tournament_id uuid, p_scope text, p_matches jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.lol_tournaments;
  v_m jsonb;
  v_ids jsonb := '{}'::jsonb;
  v_id uuid;
  v_bye record;
begin
  v_t := private.lol_assert_owner(p_tournament_id);
  if p_scope not in ('all', 'knockout') or jsonb_typeof(p_matches) <> 'array' then
    raise exception 'INVALID_INPUT' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.lol_teams where tournament_id = p_tournament_id) then
    raise exception 'NO_TEAMS' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.lol_matches
    where tournament_id = p_tournament_id and completed_at is not null and not is_bye
      and (p_scope = 'all' or stage = 'knockout')
  ) then
    raise exception 'RESULTS_EXIST' using errcode = 'P0001';
  end if;
  if p_scope = 'knockout' and exists (
    select 1 from jsonb_array_elements(p_matches) e where e.value ->> 'stage' <> 'knockout'
  ) then
    raise exception 'INVALID_INPUT' using errcode = 'P0001';
  end if;

  delete from public.lol_matches
  where tournament_id = p_tournament_id and (p_scope = 'all' or stage = 'knockout');

  -- first pass: insert, remember generated ids by client key
  for v_m in select value from jsonb_array_elements(p_matches) loop
    insert into public.lol_matches (tournament_id, stage, group_index, round, position, best_of, label,
                                    team_a_id, team_b_id, is_bye)
    values (p_tournament_id, v_m ->> 'stage', (v_m ->> 'group_index')::smallint, (v_m ->> 'round')::smallint,
            (v_m ->> 'position')::smallint, (v_m ->> 'best_of')::smallint, nullif(v_m ->> 'label', ''),
            (v_m ->> 'team_a_id')::uuid, (v_m ->> 'team_b_id')::uuid, coalesce((v_m ->> 'is_bye')::boolean, false))
    returning id into v_id;
    v_ids := v_ids || jsonb_build_object(v_m ->> 'key', v_id);
  end loop;

  -- second pass: wire the bracket
  for v_m in select value from jsonb_array_elements(p_matches) where value ->> 'next_key' is not null loop
    if not (v_ids ? (v_m ->> 'next_key')) or (v_m ->> 'next_slot') not in ('a', 'b') then
      raise exception 'INVALID_INPUT' using errcode = 'P0001';
    end if;
    update public.lol_matches
    set next_match_id = (v_ids ->> (v_m ->> 'next_key'))::uuid, next_slot = v_m ->> 'next_slot'
    where id = (v_ids ->> (v_m ->> 'key'))::uuid;
  end loop;

  -- resolve byes in round order (a bye can feed another bye)
  for v_bye in
    select id from public.lol_matches
    where tournament_id = p_tournament_id and is_bye order by stage, round, position
  loop
    perform private.lol_resolve_bye(v_bye.id);
  end loop;

  -- an empty 'all' list clears the schedule (lets the organizer redraw the teams)
  update public.lol_tournaments
  set status = case when p_scope = 'all' and jsonb_array_length(p_matches) = 0 then 'teams_ready' else 'in_progress' end,
      champion_team_id = null
  where id = p_tournament_id;
  return jsonb_build_object('status', 'ok', 'count', jsonb_array_length(p_matches));
end;
$$;

-- Puts a team into the next match slot.
create or replace function private.lol_place_in_next(p_match_id uuid, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lol_matches;
begin
  select * into v from public.lol_matches where id = p_match_id;
  if v.next_match_id is null then
    return;
  end if;
  if v.next_slot = 'a' then
    update public.lol_matches set team_a_id = p_team_id where id = v.next_match_id;
  else
    update public.lol_matches set team_b_id = p_team_id where id = v.next_match_id;
  end if;
end;
$$;

create or replace function private.lol_resolve_bye(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lol_matches;
  v_winner uuid;
begin
  select * into v from public.lol_matches where id = p_match_id;
  v_winner := coalesce(v.team_a_id, v.team_b_id);
  update public.lol_matches set winner_team_id = v_winner, completed_at = now() where id = p_match_id;
  if v_winner is not null then
    perform private.lol_place_in_next(p_match_id, v_winner);
  end if;
end;
$$;

-- Recomputes the tournament status / champion after a result change.
create or replace function private.lol_refresh_status(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.lol_tournaments;
  v_final public.lol_matches;
  v_pending integer;
begin
  select * into v_t from public.lol_tournaments where id = p_tournament_id;
  if v_t.format = 'round_robin' then
    select count(*) into v_pending from public.lol_matches
    where tournament_id = p_tournament_id and completed_at is null;
    if v_pending = 0 and exists (select 1 from public.lol_matches where tournament_id = p_tournament_id) then
      -- champion of a league is decided by the standings (computed by the client)
      update public.lol_tournaments set status = 'finished' where id = p_tournament_id;
    else
      update public.lol_tournaments set status = 'in_progress', champion_team_id = null where id = p_tournament_id;
    end if;
  else
    select * into v_final from public.lol_matches
    where tournament_id = p_tournament_id and stage = 'knockout' and next_match_id is null
    order by round desc limit 1;
    if v_final.id is not null and v_final.winner_team_id is not null then
      update public.lol_tournaments set status = 'finished', champion_team_id = v_final.winner_team_id
      where id = p_tournament_id;
    else
      update public.lol_tournaments set status = 'in_progress', champion_team_id = null where id = p_tournament_id;
    end if;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: report / clear a series result
-- -----------------------------------------------------------------------------
create or replace function public.lol_report_result(p_match_id uuid, p_score_a integer, p_score_b integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lol_matches;
  v_need integer;
  v_winner uuid;
  v_next public.lol_matches;
begin
  select * into v from public.lol_matches where id = p_match_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  perform private.lol_assert_owner(v.tournament_id);
  select * into v from public.lol_matches where id = p_match_id for update;
  if v.is_bye or v.team_a_id is null or v.team_b_id is null then
    raise exception 'MATCH_NOT_READY' using errcode = 'P0001';
  end if;
  v_need := v.best_of / 2 + 1;
  if p_score_a is null or p_score_b is null or p_score_a < 0 or p_score_b < 0
     or greatest(p_score_a, p_score_b) <> v_need or least(p_score_a, p_score_b) >= v_need then
    raise exception 'INVALID_SCORE' using errcode = 'P0001';
  end if;
  v_winner := case when p_score_a > p_score_b then v.team_a_id else v.team_b_id end;

  if v.next_match_id is not null then
    select * into v_next from public.lol_matches where id = v.next_match_id;
    if v_next.completed_at is not null and v.winner_team_id is distinct from v_winner then
      raise exception 'NEXT_MATCH_PLAYED' using errcode = 'P0001';
    end if;
  end if;

  update public.lol_matches
  set score_a = p_score_a, score_b = p_score_b, winner_team_id = v_winner, completed_at = coalesce(completed_at, now())
  where id = p_match_id;
  perform private.lol_place_in_next(p_match_id, v_winner);
  perform private.lol_refresh_status(v.tournament_id);
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.lol_clear_result(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lol_matches;
  v_next public.lol_matches;
begin
  select * into v from public.lol_matches where id = p_match_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  perform private.lol_assert_owner(v.tournament_id);
  if v.is_bye then
    raise exception 'MATCH_NOT_READY' using errcode = 'P0001';
  end if;
  if v.next_match_id is not null then
    select * into v_next from public.lol_matches where id = v.next_match_id for update;
    if v_next.completed_at is not null then
      raise exception 'NEXT_MATCH_PLAYED' using errcode = 'P0001';
    end if;
    if v.next_slot = 'a' then
      update public.lol_matches set team_a_id = null where id = v.next_match_id;
    else
      update public.lol_matches set team_b_id = null where id = v.next_match_id;
    end if;
  end if;
  update public.lol_matches
  set score_a = null, score_b = null, winner_team_id = null, completed_at = null
  where id = p_match_id;
  perform private.lol_refresh_status(v.tournament_id);
  return jsonb_build_object('status', 'ok');
end;
$$;

-- League champion (decided by the standings, which the client computes).
create or replace function public.lol_set_champion(p_tournament_id uuid, p_team_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.lol_tournaments;
begin
  v_t := private.lol_assert_owner(p_tournament_id);
  if v_t.status <> 'finished' or v_t.format <> 'round_robin' then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if p_team_id is not null and not exists (
    select 1 from public.lol_teams where id = p_team_id and tournament_id = p_tournament_id
  ) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  update public.lol_tournaments set champion_team_id = p_team_id where id = p_tournament_id;
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.lol_regenerate_public_link(p_tournament_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slug text := private.lol_slug();
begin
  perform private.lol_assert_owner(p_tournament_id);
  update public.lol_tournaments set public_slug = v_slug where id = p_tournament_id;
  return v_slug;
end;
$$;

-- -----------------------------------------------------------------------------
-- Public read-only view (anyone with the link). No owner data, no notes.
-- -----------------------------------------------------------------------------
create or replace function public.lol_get_public_view(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t public.lol_tournaments;
begin
  perform private.no_store();
  if not private.rate_limit_hit('lol_public_view', 120, 60) then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  if p_slug is null or p_slug !~ '^[A-Za-z0-9_-]{16}$' then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into v_t from public.lol_tournaments where public_slug = p_slug;
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'tournament', jsonb_build_object(
      'name', v_t.name, 'description', v_t.description, 'starts_on', v_t.starts_on,
      'format', v_t.format, 'team_count', v_t.team_count, 'round_robin_legs', v_t.round_robin_legs,
      'group_count', v_t.group_count, 'advance_per_group', v_t.advance_per_group,
      'status', v_t.status, 'champion_team_id', v_t.champion_team_id),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', tm.id, 'name', tm.name, 'position', tm.position, 'captain_player_id', tm.captain_player_id,
        'players', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', p.id, 'name', p.name, 'riot_id', p.riot_id, 'tier', p.tier, 'division', p.division,
            'role', tp.assigned_role) order by tp.assigned_role, p.name)
          from public.lol_tournament_players tp join public.lol_players p on p.id = tp.player_id
          where tp.team_id = tm.id), '[]'::jsonb)) order by tm.position)
      from public.lol_teams tm where tm.tournament_id = v_t.id), '[]'::jsonb),
    'reserves', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'riot_id', p.riot_id,
                                          'tier', p.tier, 'division', p.division) order by p.name)
      from public.lol_tournament_players tp join public.lol_players p on p.id = tp.player_id
      where tp.tournament_id = v_t.id and tp.team_id is null), '[]'::jsonb),
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'stage', m.stage, 'group_index', m.group_index, 'round', m.round, 'position', m.position,
        'best_of', m.best_of, 'label', m.label, 'team_a_id', m.team_a_id, 'team_b_id', m.team_b_id,
        'score_a', m.score_a, 'score_b', m.score_b, 'winner_team_id', m.winner_team_id, 'is_bye', m.is_bye,
        'next_match_id', m.next_match_id, 'next_slot', m.next_slot,
        'scheduled_at', m.scheduled_at, 'completed_at', m.completed_at)
        order by m.stage, m.group_index, m.round, m.position)
      from public.lol_matches m where m.tournament_id = v_t.id), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS, privileges and exposure
-- -----------------------------------------------------------------------------
-- Functions are executable by PUBLIC on creation: revoke on every function of
-- this migration, then grant explicitly.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and (p.proname like 'lol\_%' or p.proname like 'is\_lol\_%' or p.proname like 'guard\_lol\_%'
           or p.proname = 'has_module')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end;
$$;

alter table public.lol_seasons enable row level security;
alter table public.lol_players enable row level security;
alter table public.lol_player_restrictions enable row level security;
alter table public.lol_tournaments enable row level security;
alter table public.lol_teams enable row level security;
alter table public.lol_tournament_players enable row level security;
alter table public.lol_matches enable row level security;

grant execute on function private.has_module(text) to authenticated;
grant execute on function private.is_lol_tournament_owner(uuid) to authenticated;
grant execute on function private.is_lol_player_owner(uuid) to authenticated;
grant execute on function private.is_lol_season_owner(uuid) to authenticated;
grant execute on function private.guard_lol_team() to authenticated;
grant execute on function private.lol_roster_cleanup() to authenticated;
grant execute on function private.lol_slug() to authenticated;

-- seasons
grant select, delete on public.lol_seasons to authenticated;
grant insert (name), update (name) on public.lol_seasons to authenticated;
create policy lol_seasons_own on public.lol_seasons
  for all to authenticated
  using (owner_id = auth.uid() and private.has_module('lol'))
  with check (owner_id = auth.uid() and private.has_module('lol'));

-- players
grant select, delete on public.lol_players to authenticated;
grant insert (name, riot_id, tier, division, primary_role, secondary_role, notes, is_active),
      update (name, riot_id, tier, division, primary_role, secondary_role, notes, is_active)
  on public.lol_players to authenticated;
create policy lol_players_own on public.lol_players
  for all to authenticated
  using (owner_id = auth.uid() and private.has_module('lol'))
  with check (owner_id = auth.uid() and private.has_module('lol'));

-- restrictions
grant select, delete on public.lol_player_restrictions to authenticated;
grant insert (player_a_id, player_b_id, note), update (note) on public.lol_player_restrictions to authenticated;
create policy lol_restrictions_own on public.lol_player_restrictions
  for all to authenticated
  using (owner_id = auth.uid() and private.has_module('lol'))
  with check (owner_id = auth.uid() and private.has_module('lol'));

-- tournaments (status/champion/slug only through RPCs)
grant select, delete on public.lol_tournaments to authenticated;
grant insert (season_id, name, description, starts_on, format, team_count, round_robin_legs, group_count,
              advance_per_group, group_best_of, knockout_best_of, final_best_of),
      update (season_id, name, description, starts_on, format, team_count, round_robin_legs, group_count,
              advance_per_group, group_best_of, knockout_best_of, final_best_of)
  on public.lol_tournaments to authenticated;
create policy lol_tournaments_own on public.lol_tournaments
  for all to authenticated
  using (owner_id = auth.uid() and private.has_module('lol'))
  with check (owner_id = auth.uid() and private.has_module('lol') and private.is_lol_season_owner(season_id));

-- teams: rename and captain only (creation through lol_save_teams)
grant select on public.lol_teams to authenticated;
grant update (name, captain_player_id) on public.lol_teams to authenticated;
create policy lol_teams_own on public.lol_teams
  for all to authenticated
  using (private.is_lol_tournament_owner(tournament_id))
  with check (private.is_lol_tournament_owner(tournament_id));

-- roster: add/remove players; team/role changes through RPCs
grant select, delete on public.lol_tournament_players to authenticated;
grant insert (tournament_id, player_id) on public.lol_tournament_players to authenticated;
create policy lol_tournament_players_own on public.lol_tournament_players
  for all to authenticated
  using (private.is_lol_tournament_owner(tournament_id))
  with check (private.is_lol_tournament_owner(tournament_id) and private.is_lol_player_owner(player_id));

-- matches: schedule date only (results through RPCs)
grant select on public.lol_matches to authenticated;
grant update (scheduled_at) on public.lol_matches to authenticated;
create policy lol_matches_own on public.lol_matches
  for all to authenticated
  using (private.is_lol_tournament_owner(tournament_id))
  with check (private.is_lol_tournament_owner(tournament_id));

grant execute on function public.lol_save_teams(uuid, jsonb) to authenticated;
grant execute on function public.lol_move_player(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.lol_swap_players(uuid, uuid, uuid) to authenticated;
grant execute on function public.lol_save_matches(uuid, text, jsonb) to authenticated;
grant execute on function public.lol_report_result(uuid, integer, integer) to authenticated;
grant execute on function public.lol_clear_result(uuid) to authenticated;
grant execute on function public.lol_set_champion(uuid, uuid) to authenticated;
grant execute on function public.lol_regenerate_public_link(uuid) to authenticated;
grant execute on function public.lol_get_public_view(text) to anon, authenticated;
