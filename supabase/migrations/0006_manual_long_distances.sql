-- 0006_manual_long_distances.sql
-- Milestone M9: Lunghe distanze manuali (5 km, 10 km, Mezza Maratona 21,097 km, Maratona 42,195 km)
-- Classifica dedicata e separata dai tempi QR, con controlli SQL di plausibilità passo,
-- rate-limit e moderazione community.

-- 1. Tabelle (RLS attiva, zero policy per anon: ogni accesso avviene tramite RPC security definer)

create table if not exists public.manual_performances (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  track_id text not null references public.tracks(id),
  mode text not null check (mode in ('run', 'walk')),
  distance_m int not null check (distance_m in (5000, 10000, 21097, 42195)),
  duration_ms int not null check (duration_ms > 0),
  performed_on date not null,
  status text not null default 'valid' check (status in ('valid', 'flagged', 'removed')),
  created_at timestamptz not null default now()
);

create index if not exists manual_perf_lb_idx
  on public.manual_performances (track_id, mode, distance_m, status, duration_ms asc, performed_on asc);

create index if not exists manual_perf_profile_idx
  on public.manual_performances (profile_id, created_at desc);

create table if not exists public.manual_performance_reports (
  id uuid primary key default gen_random_uuid(),
  performance_id uuid not null references public.manual_performances(id) on delete cascade,
  reporter_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint manual_perf_reports_perf_reporter_key unique (performance_id, reporter_profile_id)
);

create index if not exists manual_perf_reports_perf_idx
  on public.manual_performance_reports (performance_id, created_at desc);

create index if not exists manual_perf_reports_reporter_idx
  on public.manual_performance_reports (reporter_profile_id, created_at desc);

alter table public.manual_performances enable row level security;
alter table public.manual_performance_reports enable row level security;

-- 2. RPC: submit_manual_distance
create or replace function public.submit_manual_distance(
  secret text,
  track_id text,
  mode text,
  distance_m int,
  duration_ms int,
  performed_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_track_id text := btrim(coalesce(track_id, ''));
  v_mode text := mode;
  v_distance_m int := distance_m;
  v_duration_ms int := duration_ms;
  v_today date := (now() at time zone 'Europe/Rome')::date;
  v_performed_on date := coalesce(performed_on, v_today);
  v_month_start date := date_trunc('month', v_today)::date;
  v_recent_count int;
  v_pace_s_per_km numeric;
  v_min_pace_s_per_km numeric;
  v_max_pace_s_per_km constant numeric := 1500;
  v_prev_best_ms int := null;
  v_is_personal_record boolean := false;
  v_id uuid;
  v_rank_month int := null;
  v_rank_all int := null;
begin
  v_profile_id := public._resolve_profile(secret);

  if v_track_id = ''
     or v_mode not in ('run', 'walk')
     or v_distance_m not in (5000, 10000, 21097, 42195)
     or v_duration_ms is null
     or v_duration_ms <= 0 then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  if v_performed_on > v_today or v_performed_on < (v_today - 365) then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.tracks t where t.id = v_track_id and t.active = true
  ) then
    raise exception 'ERR_NOT_FOUND' using errcode = 'P0001';
  end if;

  update public.profiles p
  set last_seen_at = now()
  where p.id = v_profile_id;

  -- Rate-limit: max 5 inserimenti manuali per profilo ogni ora.
  select count(*)::int
  into v_recent_count
  from public.manual_performances mp
  where mp.profile_id = v_profile_id
    and mp.created_at > now() - interval '1 hour';

  if v_recent_count >= 5 then
    raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
  end if;

  -- Plausibilità passo su lunghe distanze (corsa >= 2:30/km, camminata >= 5:00/km, max 25:00/km).
  v_pace_s_per_km := v_duration_ms::numeric / v_distance_m::numeric;
  v_min_pace_s_per_km := case when v_mode = 'run' then 150 else 300 end;

  if v_pace_s_per_km < v_min_pace_s_per_km or v_pace_s_per_km > v_max_pace_s_per_km then
    raise exception 'ERR_INVALID_PACE' using errcode = 'P0001';
  end if;

  select min(mp.duration_ms)
  into v_prev_best_ms
  from public.manual_performances mp
  where mp.profile_id = v_profile_id
    and mp.track_id = v_track_id
    and mp.mode = v_mode
    and mp.distance_m = v_distance_m
    and mp.status = 'valid';

  v_is_personal_record := (v_prev_best_ms is null or v_duration_ms < v_prev_best_ms);

  insert into public.manual_performances (
    profile_id,
    track_id,
    mode,
    distance_m,
    duration_ms,
    performed_on,
    status
  )
  values (
    v_profile_id,
    v_track_id,
    v_mode,
    v_distance_m,
    v_duration_ms,
    v_performed_on,
    'valid'
  )
  returning id
  into v_id;

  -- Calcolo posizione classifica mensile (solo se la prestazione cade nel mese corrente).
  if v_performed_on >= v_month_start then
    with best_month as (
      select distinct on (mp.profile_id)
        mp.profile_id,
        mp.duration_ms,
        mp.performed_on,
        mp.created_at
      from public.manual_performances mp
      where mp.track_id = v_track_id
        and mp.mode = v_mode
        and mp.distance_m = v_distance_m
        and mp.status = 'valid'
        and mp.performed_on >= v_month_start
      order by mp.profile_id, mp.duration_ms asc, mp.performed_on asc, mp.created_at asc
    ),
    ranked_month as (
      select
        bm.profile_id,
        row_number() over (order by bm.duration_ms asc, bm.performed_on asc, bm.created_at asc)::int as rank
      from best_month bm
    )
    select rm.rank
    into v_rank_month
    from ranked_month rm
    where rm.profile_id = v_profile_id;
  end if;

  -- Calcolo posizione classifica di sempre.
  with best_all as (
    select distinct on (mp.profile_id)
      mp.profile_id,
      mp.duration_ms,
      mp.performed_on,
      mp.created_at
    from public.manual_performances mp
    where mp.track_id = v_track_id
      and mp.mode = v_mode
      and mp.distance_m = v_distance_m
      and mp.status = 'valid'
    order by mp.profile_id, mp.duration_ms asc, mp.performed_on asc, mp.created_at asc
  ),
  ranked_all as (
    select
      ba.profile_id,
      row_number() over (order by ba.duration_ms asc, ba.performed_on asc, ba.created_at asc)::int as rank
    from best_all ba
  )
  select ra.rank
  into v_rank_all
  from ranked_all ra
  where ra.profile_id = v_profile_id;

  return jsonb_build_object(
    'id', v_id,
    'distance_m', v_distance_m,
    'mode', v_mode,
    'duration_ms', v_duration_ms,
    'performed_on', v_performed_on,
    'status', 'valid',
    'is_personal_record', v_is_personal_record,
    'rank_month', v_rank_month,
    'rank_all', v_rank_all
  );
end;
$$;

revoke all on function public.submit_manual_distance(text, text, text, int, int, date) from public;
grant execute on function public.submit_manual_distance(text, text, text, int, int, date) to anon;

-- 3. RPC: delete_manual_distance
create or replace function public.delete_manual_distance(
  secret text,
  performance_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_deleted boolean := false;
begin
  v_profile_id := public._resolve_profile(secret);

  if performance_id is null then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  delete from public.manual_performances mp
  where mp.id = performance_id
    and mp.profile_id = v_profile_id;

  v_deleted := found;
  if not v_deleted then
    raise exception 'ERR_NOT_FOUND' using errcode = 'P0001';
  end if;

  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_manual_distance(text, uuid) from public;
grant execute on function public.delete_manual_distance(text, uuid) to anon;

-- 4. RPC: get_long_distance_leaderboard
create or replace function public.get_long_distance_leaderboard(
  track_id text,
  distance_m int,
  mode text,
  period text default 'month',
  secret text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_track_id text := btrim(coalesce(track_id, ''));
  v_distance_m int := distance_m;
  v_mode text := mode;
  v_period text := coalesce(period, 'month');
  v_clean_secret text;
  v_my_profile_id uuid := null;
  v_month_start date := null;
  v_entries jsonb;
  v_my_entry jsonb := null;
begin
  if v_track_id = ''
     or v_distance_m not in (5000, 10000, 21097, 42195)
     or v_mode not in ('run', 'walk')
     or v_period not in ('month', 'all') then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.tracks t where t.id = v_track_id and t.active = true
  ) then
    raise exception 'ERR_NOT_FOUND' using errcode = 'P0001';
  end if;

  v_clean_secret := upper(regexp_replace(coalesce(secret, ''), '[-\s]+', '', 'g'));
  if v_clean_secret ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{20}$' then
    select p.id
    into v_my_profile_id
    from public.profiles p
    where p.secret_hash = extensions.digest(convert_to(v_clean_secret, 'UTF8'), 'sha256');
  end if;

  if v_period = 'month' then
    v_month_start := date_trunc('month', (now() at time zone 'Europe/Rome')::date)::date;
  end if;

  with best_per_profile as (
    select distinct on (mp.profile_id)
      mp.id as performance_id,
      mp.profile_id,
      mp.duration_ms,
      mp.performed_on,
      mp.created_at
    from public.manual_performances mp
    where mp.track_id = v_track_id
      and mp.distance_m = v_distance_m
      and mp.mode = v_mode
      and mp.status = 'valid'
      and (v_month_start is null or mp.performed_on >= v_month_start)
    order by mp.profile_id, mp.duration_ms asc, mp.performed_on asc, mp.created_at asc
  ),
  ranked as (
    select
      row_number() over (order by bp.duration_ms asc, bp.performed_on asc, bp.created_at asc)::int as rank,
      bp.performance_id,
      p.nickname,
      bp.duration_ms,
      bp.performed_on,
      (v_my_profile_id is not null and bp.profile_id = v_my_profile_id) as is_me
    from best_per_profile bp
    join public.profiles p on p.id = bp.profile_id
  )
  select
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'rank', r.rank,
            'performance_id', r.performance_id,
            'nickname', r.nickname,
            'duration_ms', r.duration_ms,
            'performed_on', r.performed_on,
            'is_me', r.is_me
          )
          order by r.rank asc
        )
        from ranked r
        where r.rank <= 50
      ),
      '[]'::jsonb
    ),
    (
      select jsonb_build_object(
        'rank', r.rank,
        'performance_id', r.performance_id,
        'nickname', r.nickname,
        'duration_ms', r.duration_ms,
        'performed_on', r.performed_on,
        'is_me', true
      )
      from ranked r
      where r.is_me = true
      limit 1
    )
  into v_entries, v_my_entry;

  return jsonb_build_object(
    'entries', v_entries,
    'my_entry', v_my_entry
  );
end;
$$;

revoke all on function public.get_long_distance_leaderboard(text, int, text, text, text) from public;
grant execute on function public.get_long_distance_leaderboard(text, int, text, text, text) to anon;

-- 5. RPC: report_manual_distance
create or replace function public.report_manual_distance(
  performance_id uuid,
  secret text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_performance_id uuid := performance_id;
  v_owner_id uuid;
  v_reporter_id uuid := null;
  v_count int;
  v_total_reports int;
  v_reported boolean := false;
begin
  if v_performance_id is null then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  select mp.profile_id
  into v_owner_id
  from public.manual_performances mp
  where mp.id = v_performance_id
    and mp.status in ('valid', 'flagged');

  if not found then
    raise exception 'ERR_NOT_FOUND' using errcode = 'P0001';
  end if;

  if nullif(btrim(coalesce(secret, '')), '') is not null then
    v_reporter_id := public._resolve_profile(secret);

    if v_reporter_id = v_owner_id then
      raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
    end if;

    update public.profiles p
    set last_seen_at = now()
    where p.id = v_reporter_id;

    select count(*)::int
    into v_count
    from public.manual_performance_reports r
    where r.reporter_profile_id = v_reporter_id
      and r.created_at > now() - interval '1 hour';

    if v_count >= 10 then
      raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
    end if;

    insert into public.manual_performance_reports (performance_id, reporter_profile_id)
    values (v_performance_id, v_reporter_id)
    on conflict on constraint manual_perf_reports_perf_reporter_key do nothing;

    v_reported := found;
  else
    select count(*)::int
    into v_count
    from public.manual_performance_reports r
    where r.reporter_profile_id is null
      and r.created_at > now() - interval '1 hour';

    if v_count >= 30 then
      raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
    end if;

    select count(*)::int
    into v_count
    from public.manual_performance_reports r
    where r.performance_id = v_performance_id
      and r.reporter_profile_id is null
      and r.created_at > now() - interval '1 hour';

    if v_count >= 3 then
      raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
    end if;

    insert into public.manual_performance_reports (performance_id, reporter_profile_id)
    values (v_performance_id, null);

    v_reported := true;
  end if;

  -- Soglia community: con almeno 3 segnalazioni la prestazione passa in stato 'flagged'.
  select count(*)::int
  into v_total_reports
  from public.manual_performance_reports r
  where r.performance_id = v_performance_id;

  if v_total_reports >= 3 then
    update public.manual_performances mp
    set status = 'flagged'
    where mp.id = v_performance_id
      and mp.status = 'valid';
  end if;

  return jsonb_build_object('reported', v_reported);
end;
$$;

revoke all on function public.report_manual_distance(uuid, text) from public;
grant execute on function public.report_manual_distance(uuid, text) to anon;
