-- Initial schema, indexes, and strict RLS for Classifica Podisti (MONTEREALE).
-- Direct table access for anon/authenticated is completely revoked; all access goes through RPCs.

create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (nickname ~ '^[A-Za-z0-9_. -]{3,20}$'),
  nickname_key text generated always as (lower(nickname)) stored unique,
  secret_hash bytea not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table public.tracks (
  id text primary key,
  name text not null,
  lap_length_m numeric not null check (lap_length_m > 0),
  min_pace_run_s_per_km int not null default 120,
  min_pace_walk_s_per_km int not null default 240,
  max_pace_s_per_km int not null default 1500,
  max_session_min int not null default 120,
  active boolean not null default true
);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  track_id text not null references public.tracks(id),
  mode text not null check (mode in ('run', 'walk')),
  laps_target int not null check (laps_target between 1 and 50),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  duration_ms int,
  splits_ms int[],
  status text not null default 'running'
    check (status in ('running', 'valid', 'unverified', 'flagged', 'removed', 'abandoned'))
);

create table public.reports (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.sessions(id) on delete cascade,
  reporter_profile_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (session_id, reporter_profile_id)
);

-- At most one active running session per profile.
create unique index idx_sessions_running_profile
  on public.sessions (profile_id)
  where status = 'running';

-- Leaderboard lookup for valid sessions.
create index idx_sessions_leaderboard
  on public.sessions (track_id, mode, laps_target, duration_ms, finished_at)
  where status = 'valid';

-- Recent sessions and per-profile rate-limit queries.
create index idx_sessions_profile_started
  on public.sessions (profile_id, started_at desc);

-- Global profile creation rate-limit queries.
create index idx_profiles_created_at
  on public.profiles (created_at desc);

-- Report rate-limit queries (global and per-session).
create index idx_reports_created_at
  on public.reports (created_at desc);

create index idx_reports_session_created
  on public.reports (session_id, created_at desc);

-- Enable RLS on all tables with zero permissive policies for anon/authenticated.
alter table public.profiles enable row level security;
alter table public.tracks enable row level security;
alter table public.sessions enable row level security;
alter table public.reports enable row level security;

revoke all on public.profiles, public.tracks, public.sessions, public.reports from anon, authenticated;
