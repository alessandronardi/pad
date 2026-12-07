-- QR-gated start/finish session verification and configurable start countdown.
-- Adds per-track QR token SHA-256 hash, private verification helper, and replaces
-- start_session / finish_session signatures so anon cannot bypass QR checks.

alter table public.tracks
  add column if not exists qr_token_hash bytea;

-- Private helper: normalizes a 20-char Base32 QR token, checks track existence/active flag,
-- and verifies SHA-256 hash against public.tracks.qr_token_hash.
create or replace function public._verify_track_qr(p_track_id text, p_qr_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text;
  v_expected_hash bytea;
  v_active boolean;
begin
  v_clean := upper(regexp_replace(coalesce(p_qr_token, ''), '[-\s]+', '', 'g'));

  if v_clean !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{20}$' then
    raise exception 'ERR_INVALID_QR' using errcode = 'P0001';
  end if;

  select t.qr_token_hash, t.active
  into v_expected_hash, v_active
  from public.tracks t
  where t.id = p_track_id;

  if not found or v_active <> true then
    raise exception 'ERR_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_expected_hash is null
     or extensions.digest(convert_to(v_clean, 'UTF8'), 'sha256') <> v_expected_hash then
    raise exception 'ERR_INVALID_QR' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public._verify_track_qr(text, text) from public, anon, authenticated;

-- Drop legacy signatures so anon cannot bypass QR verification.
drop function if exists public.start_session(text, text, int, text);
drop function if exists public.finish_session(text, uuid, int, int[]);

-- 3. start_session (with QR token and countdown_s)
create or replace function public.start_session(
  secret text,
  track_id text,
  laps_target int,
  mode text,
  qr_token text,
  countdown_s int default 5
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_track_id text := btrim(coalesce(track_id, ''));
  v_laps_target int := laps_target;
  v_mode text := mode;
  v_countdown_s int := countdown_s;
  v_recent_sessions int;
  v_session_id uuid;
  v_started_at timestamptz;
begin
  v_profile_id := public._resolve_profile(secret);

  if v_track_id = ''
     or v_laps_target is null
     or v_laps_target < 1
     or v_laps_target > 50
     or v_mode not in ('run', 'walk')
     or v_countdown_s is null
     or v_countdown_s < 0
     or v_countdown_s > 30 then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  perform public._verify_track_qr(v_track_id, qr_token);

  update public.profiles p
  set last_seen_at = now()
  where p.id = v_profile_id;

  select count(*)::int
  into v_recent_sessions
  from public.sessions s
  where s.profile_id = v_profile_id
    and s.started_at > now() - interval '1 hour';

  if v_recent_sessions >= 20 then
    raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
  end if;

  -- Close any prior running session for this profile before starting a new one.
  update public.sessions s
  set status = 'abandoned'
  where s.profile_id = v_profile_id
    and s.status = 'running';

  insert into public.sessions (profile_id, track_id, mode, laps_target, started_at, status)
  values (
    v_profile_id,
    v_track_id,
    v_mode,
    v_laps_target,
    now() + make_interval(secs => v_countdown_s),
    'running'
  )
  returning id, started_at
  into v_session_id, v_started_at;

  return jsonb_build_object(
    'session_id', v_session_id,
    'started_at', v_started_at
  );
end;
$$;

revoke all on function public.start_session(text, text, int, text, text, int) from public;
grant execute on function public.start_session(text, text, int, text, text, int) to anon;

-- 4. finish_session (with QR token, countdown guard, and 80s scan+network grace window)
create or replace function public.finish_session(
  secret text,
  session_id uuid,
  client_duration_ms int,
  splits_ms int[] default null,
  qr_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_session_id uuid := session_id;
  v_client_ms int := client_duration_ms;
  v_splits int[];
  v_now timestamptz := now();
  v_rec record;
  v_server_ms bigint;
  v_duration_ms int;
  v_distance_m numeric;
  v_pace_s_per_km numeric;
  v_min_pace int;
  v_status text;
  v_is_personal_record boolean := false;
  v_rank_month int := null;
  v_rank_all int := null;
  v_month_start timestamptz;
begin
  v_profile_id := public._resolve_profile(secret);

  if v_session_id is null or v_client_ms is null or v_client_ms <= 0 then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  if splits_ms is not null and cardinality(splits_ms) > 0 then
    if cardinality(splits_ms) > 50 or exists (
      select 1 from unnest(splits_ms) as x where x is null or x <= 0
    ) then
      raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
    end if;
    v_splits := splits_ms;
  else
    v_splits := null;
  end if;

  update public.profiles p
  set last_seen_at = v_now
  where p.id = v_profile_id;

  select
    s.id,
    s.track_id,
    s.mode,
    s.laps_target,
    s.started_at,
    s.status,
    t.lap_length_m,
    t.min_pace_run_s_per_km,
    t.min_pace_walk_s_per_km,
    t.max_pace_s_per_km,
    t.max_session_min
  into v_rec
  from public.sessions s
  join public.tracks t on t.id = s.track_id
  where s.id = v_session_id
    and s.profile_id = v_profile_id
  for update of s;

  if not found then
    raise exception 'ERR_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_rec.status = 'abandoned' then
    raise exception 'ERR_SESSION_EXPIRED' using errcode = 'P0001';
  end if;

  if v_rec.status <> 'running' then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  perform public._verify_track_qr(v_rec.track_id, qr_token);

  if v_splits is not null and cardinality(v_splits) > v_rec.laps_target then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  -- Reject finish while start countdown has not yet elapsed.
  if v_now <= v_rec.started_at then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  v_server_ms := greatest(
    floor(extract(epoch from (v_now - v_rec.started_at)) * 1000)::bigint,
    0
  );

  if v_server_ms > (v_rec.max_session_min::bigint * 60000) then
    update public.sessions s
    set status = 'abandoned'
    where s.id = v_rec.id;
    raise exception 'ERR_SESSION_EXPIRED' using errcode = 'P0001';
  end if;

  -- Clamp client duration if it exceeds server elapsed by > 2 seconds.
  if v_client_ms::bigint > v_server_ms + 2000 then
    v_duration_ms := greatest(v_server_ms, 1)::int;
  else
    v_duration_ms := v_client_ms;
  end if;

  -- Equivalent distance rounded to nearest 10m (matches client pace calculation).
  v_distance_m := round((v_rec.laps_target * v_rec.lap_length_m) / 10.0) * 10.0;
  if v_distance_m <= 0 then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  v_pace_s_per_km := v_duration_ms::numeric / v_distance_m;
  v_min_pace := case
    when v_rec.mode = 'run' then v_rec.min_pace_run_s_per_km
    else v_rec.min_pace_walk_s_per_km
  end;

  -- Pace plausibility check takes precedence over sync-delay check.
  -- 80s grace accounts for 60s finish QR scan window + 20s network grace.
  if v_pace_s_per_km < v_min_pace or v_pace_s_per_km > v_rec.max_pace_s_per_km then
    v_status := 'flagged';
  elsif v_client_ms::bigint < v_server_ms - 80000 then
    v_status := 'unverified';
  else
    v_status := 'valid';
  end if;

  update public.sessions s
  set finished_at = v_now,
      duration_ms = v_duration_ms,
      splits_ms = v_splits,
      status = v_status
  where s.id = v_rec.id;

  if v_status = 'valid' then
    v_is_personal_record := not exists (
      select 1
      from public.sessions s2
      where s2.profile_id = v_profile_id
        and s2.track_id = v_rec.track_id
        and s2.mode = v_rec.mode
        and s2.laps_target = v_rec.laps_target
        and s2.status = 'valid'
        and s2.id <> v_rec.id
        and s2.duration_ms <= v_duration_ms
    );

    v_month_start := date_trunc('month', v_now at time zone 'Europe/Rome') at time zone 'Europe/Rome';

    with best_month as (
      select distinct on (s.profile_id)
        s.profile_id,
        s.duration_ms,
        s.finished_at
      from public.sessions s
      where s.track_id = v_rec.track_id
        and s.mode = v_rec.mode
        and s.laps_target = v_rec.laps_target
        and s.status = 'valid'
        and s.finished_at >= v_month_start
      order by s.profile_id, s.duration_ms asc, s.finished_at asc
    ),
    ranked_month as (
      select
        bm.profile_id,
        row_number() over (order by bm.duration_ms asc, bm.finished_at asc)::int as rnk
      from best_month bm
    )
    select rm.rnk into v_rank_month
    from ranked_month rm
    where rm.profile_id = v_profile_id;

    with best_all as (
      select distinct on (s.profile_id)
        s.profile_id,
        s.duration_ms,
        s.finished_at
      from public.sessions s
      where s.track_id = v_rec.track_id
        and s.mode = v_rec.mode
        and s.laps_target = v_rec.laps_target
        and s.status = 'valid'
      order by s.profile_id, s.duration_ms asc, s.finished_at asc
    ),
    ranked_all as (
      select
        ba.profile_id,
        row_number() over (order by ba.duration_ms asc, ba.finished_at asc)::int as rnk
      from best_all ba
    )
    select ra.rnk into v_rank_all
    from ranked_all ra
    where ra.profile_id = v_profile_id;
  end if;

  return jsonb_build_object(
    'session_id', v_rec.id,
    'duration_ms', v_duration_ms,
    'status', v_status,
    'is_personal_record', v_is_personal_record,
    'rank_month', v_rank_month,
    'rank_all', v_rank_all
  );
end;
$$;

revoke all on function public.finish_session(text, uuid, int, int[], text) from public;
grant execute on function public.finish_session(text, uuid, int, int[], text) to anon;
