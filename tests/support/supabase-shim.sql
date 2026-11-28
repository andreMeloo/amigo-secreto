-- Minimal emulation of the Supabase environment for local tests and the dev backend.
-- (roles, auth.users, auth.uid()). NOT used in production.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_auth_admin nologin;

create schema extensions;
grant usage on schema extensions to anon, authenticated;
grant usage on schema public to anon, authenticated;

create schema auth;
grant usage on schema auth to anon, authenticated, supabase_auth_admin;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now()
);
grant insert, select on auth.users to supabase_auth_admin;

create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant execute on function auth.uid() to anon, authenticated;
