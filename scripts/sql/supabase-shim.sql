-- scripts/sql/supabase-shim.sql
--
-- The smallest stand-in for what Supabase provides BEFORE any project migration runs, so the
-- whole migration history can be applied to a plain Postgres and checked.
--
-- WHAT THIS IS NOT: a Supabase clone. It is exactly the surface the 252 migrations in this repo
-- actually touch — established by grepping them, not by guessing:
--
--     448  auth.uid()          98  auth.users        17  storage.objects
--       9  storage.foldername   6  storage.buckets    3  auth.jwt()
--
-- WHY IT EXISTS. On 2026-09-21 migration 0252 created a `pitches` table that migration 0215 had
-- already created three months earlier for a different feature. `create table if not exists`
-- made the second one a silent no-op, and the migration then died on a column that did not
-- exist — meaning the whole Pitch Score system could never have deployed.
--
-- It was verified against real Postgres. Twice. With a hand-written prelude containing the tables
-- that migration REFERENCED, which by construction could not contain the one it collided with.
-- The only prelude that can catch that class is the real history, which is what this file makes
-- possible.
--
-- KEEPING IT HONEST: this shim is itself a hand-written approximation, so it can drift from real
-- Supabase. The mitigation is that it is small, its contents are justified by a grep of what the
-- migrations use, and a missing piece fails LOUDLY (a migration errors) rather than quietly.
-- Four migrations failed on the first run because `storage.buckets` was missing
-- `file_size_limit`; that is the failure mode working.

create extension if not exists pgcrypto;
create extension if not exists "uuid-ossp";

create schema if not exists auth;
create schema if not exists storage;
create schema if not exists extensions;

-- auth.users — the FK target for ~98 references. Only the columns the migrations name.
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- storage.buckets — the columns matter: four migrations set file_size_limit and
-- allowed_mime_types, and omitting them is what made the first run of this script fail.
-- auth.sessions — Supabase's one row per sign-in. Added 2026-12-06: 0327 (rss_sign_in_times) reads it, and its absence
-- here made that migration CANNOT APPLY in CI from 23 November on. Only the columns migrations name.
create table if not exists auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists storage.buckets (
  id text primary key,
  name text,
  owner uuid,
  public boolean default false,
  avif_autodetection boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata jsonb
);

create or replace function storage.foldername(name text) returns text[]
  language sql immutable as $$ select string_to_array(name, '/') $$;

do $shim$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
  -- PostgREST's login role. 0315 sets its pgrst.db_pre_request; added 2026-12-06 (that migration was CANNOT APPLY here).
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator noinherit login; end if;
end $shim$;

-- Schema auth is usable by the API roles, as on Supabase (production read 2026-12-06: anon, authenticated and
-- service_role all have USAGE on auth and EXECUTE on auth.jwt()/auth.uid()). Without it, any policy calling auth.jwt()
-- — every policy behind 0309's rss_mfa_ok — fails as "permission denied for schema auth" before the rule is judged,
-- which is how the 0267 and 0269 RLS probes failed in CI from 23 November on.
grant usage on schema auth to anon, authenticated, service_role;

-- The JWT helpers. Every RLS policy in the repo routes through auth.uid(); these read the same
-- GUCs PostgREST sets, so a policy can be exercised by setting request.jwt.claim.sub.
-- auth.uid / auth.jwt / auth.role: production's bodies, verbatim (read from the live project 2026-11-21). verify:live
-- (scripts/verify-invariants-live.mjs) compares these three to production on every db:apply, so a replay can never
-- again run on an auth helper production does not have (auth.role() used to default to 'anon'; auth.jwt() to '{}';
-- auth.uid() ignored request.jwt.claims).
create or replace function auth.uid() returns uuid language sql stable as $$
  select
  coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid $$;

create or replace function auth.jwt() returns jsonb language sql stable as $$
  select
    coalesce(
        nullif(current_setting('request.jwt.claim', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')
    )::jsonb $$;

-- Production's definition, verbatim (read from the live project 2026-11-21): NULL when no claims are set — a direct
-- database session — and the request's role under PostgREST. The shim used to default to 'anon', which made a
-- claimless caller look anonymous; 0298 is the first migration to read auth.role(), so the difference now matters.
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text $$;
