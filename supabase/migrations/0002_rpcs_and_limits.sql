-- Security-definer RPCs and server-side rate limits / anti-cheat validation.
-- Parameter names and JSON return shapes match src/types/rpc.ts 1:1.

-- Private helper: normalizes a 20-char Base32 secret, hashes with SHA-256, and resolves profile_id.
create or replace function public._resolve_profile(secret text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text;
  v_hash bytea;
  v_profile_id uuid;
begin
  v_clean := upper(regexp_replace(coalesce(secret, ''), '[-\s]+', '', 'g'));

  if v_clean !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{20}$' then
    raise exception 'ERR_UNAUTHORIZED' using errcode = 'P0001';
  end if;

  v_hash := extensions.digest(convert_to(v_clean, 'UTF8'), 'sha256');

  select p.id
  into v_profile_id
  from public.profiles p
  where p.secret_hash = v_hash;

  if v_profile_id is null then
    raise exception 'ERR_UNAUTHORIZED' using errcode = 'P0001';
  end if;

  return v_profile_id;
end;
$$;

revoke all on function public._resolve_profile(text) from public, anon, authenticated;

-- 1. get_track
create or replace function public.get_track(track_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_track_id text := btrim(coalesce(track_id, ''));
  v_result jsonb;
begin
  if v_track_id = '' then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'lap_length_m', t.lap_length_m,
    'min_pace_run_s_per_km', t.min_pace_run_s_per_km,
    'min_pace_walk_s_per_km', t.min_pace_walk_s_per_km,
    'max_pace_s_per_km', t.max_pace_s_per_km,
    'max_session_min', t.max_session_min,
    'active', t.active
  )
  into v_result
  from public.tracks t
  where t.id = v_track_id;

  if v_result is null then
    raise exception 'ERR_NOT_FOUND' using errcode = 'P0001';
  end if;

  return v_result;
end;
$$;

revoke all on function public.get_track(text) from public;
grant execute on function public.get_track(text) to anon;

-- 2. create_profile
create or replace function public.create_profile(nickname text, secret text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nick text := btrim(coalesce(nickname, ''));
  v_lower text;
  v_alnum text;
  v_tokens text[];
  v_clean_secret text;
  v_hash bytea;
  v_recent_count int;
  v_id uuid;
  v_created_at timestamptz;
  v_banned_substrings constant text[] := array[
    'vaffanculo', 'fanculo', 'cazzo', 'stronzo', 'stronza', 'puttana',
    'coglione', 'coglioni', 'minchia', 'porcodio', 'porcamadonna',
    'diocane', 'dioporco', 'madonnaputtana', 'fuck', 'asshole',
    'nigger', 'faggot', 'motherfucker', 'hitler'
  ];
  v_banned_tokens constant text[] := array[
    'merda', 'troia', 'zoccola', 'figa', 'fica', 'culo', 'cazzi',
    'sborra', 'pompino', 'bocchino', 'negro', 'negra', 'frocio',
    'ricchione', 'bastardo', 'bastarda', 'ritardato', 'handicappato',
    'mongoloide', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy',
    'whore', 'slut', 'nigga', 'retard', 'nazi'
  ];
  v_word text;
begin
  -- Global anti-spam limit: max 60 new profiles per hour.
  select count(*)::int
  into v_recent_count
  from public.profiles p
  where p.created_at > now() - interval '1 hour';

  if v_recent_count >= 60 then
    raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
  end if;

  -- Nickname character & length validation.
  if v_nick !~ '^[A-Za-z0-9_. -]{3,20}$' then
    raise exception 'ERR_INVALID_NICKNAME' using errcode = 'P0001';
  end if;

  v_lower := lower(v_nick);

  -- Reject URL / domain patterns.
  if v_lower like '%http%'
     or v_lower like '%www.%'
     or v_lower like '%://%'
     or v_lower like '%.com%'
     or v_lower like '%.it%'
     or v_lower like '%.org%'
     or v_lower like '%.net%' then
    raise exception 'ERR_INVALID_NICKNAME' using errcode = 'P0001';
  end if;

  -- Profanity / banned-words check (both obfuscated substrings and whole tokens).
  v_alnum := regexp_replace(v_lower, '[^a-z0-9]', '', 'g');
  foreach v_word in array v_banned_substrings loop
    if position(v_word in v_alnum) > 0 then
      raise exception 'ERR_INVALID_NICKNAME' using errcode = 'P0001';
    end if;
  end loop;

  v_tokens := regexp_split_to_array(v_lower, '[^a-z0-9]+');
  foreach v_word in array v_banned_tokens loop
    if v_word = any(v_tokens) then
      raise exception 'ERR_INVALID_NICKNAME' using errcode = 'P0001';
    end if;
  end loop;

  -- Secret format validation (20-char Crockford-like Base32 without 0/O/1/I).
  v_clean_secret := upper(regexp_replace(coalesce(secret, ''), '[-\s]+', '', 'g'));
  if v_clean_secret !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{20}$' then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  v_hash := extensions.digest(convert_to(v_clean_secret, 'UTF8'), 'sha256');

  if exists (select 1 from public.profiles p where p.nickname_key = v_lower) then
    raise exception 'ERR_NICKNAME_TAKEN' using errcode = 'P0001';
  end if;

  begin
    insert into public.profiles (nickname, secret_hash)
    values (v_nick, v_hash)
    returning id, created_at
    into v_id, v_created_at;
  exception
    when unique_violation then
      if exists (select 1 from public.profiles p where p.nickname_key = v_lower) then
        raise exception 'ERR_NICKNAME_TAKEN' using errcode = 'P0001';
      end if;
      raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end;

  return jsonb_build_object(
    'id', v_id,
    'nickname', v_nick,
    'created_at', v_created_at
  );
end;
$$;

revoke all on function public.create_profile(text, text) from public;
grant execute on function public.create_profile(text, text) to anon;

-- 3. start_session
create or replace function public.start_session(
  secret text,
  track_id text,
  laps_target int,
  mode text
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
  v_recent_sessions int;
  v_session_id uuid;
  v_started_at timestamptz;
begin
  v_profile_id := public._resolve_profile(secret);

  if v_track_id = ''
     or v_laps_target is null
     or v_laps_target < 1
     or v_laps_target > 50
     or v_mode not in ('run', 'walk') then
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

  insert into public.sessions (profile_id, track_id, mode, laps_target, status)
  values (v_profile_id, v_track_id, v_mode, v_laps_target, 'running')
  returning id, started_at
  into v_session_id, v_started_at;

  return jsonb_build_object(
    'session_id', v_session_id,
    'started_at', v_started_at
  );
end;
$$;

revoke all on function public.start_session(text, text, int, text) from public;
grant execute on function public.start_session(text, text, int, text) to anon;

-- 4. finish_session
create or replace function public.finish_session(
  secret text,
  session_id uuid,
  client_duration_ms int,
  splits_ms int[] default null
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

  if v_splits is not null and cardinality(v_splits) > v_rec.laps_target then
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
  if v_pace_s_per_km < v_min_pace or v_pace_s_per_km > v_rec.max_pace_s_per_km then
    v_status := 'flagged';
  elsif v_client_ms::bigint < v_server_ms - 20000 then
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

revoke all on function public.finish_session(text, uuid, int, int[]) from public;
grant execute on function public.finish_session(text, uuid, int, int[]) to anon;

-- 5. discard_session
create or replace function public.discard_session(secret text, session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_session_id uuid := session_id;
  v_discarded boolean;
begin
  v_profile_id := public._resolve_profile(secret);

  if v_session_id is null then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  update public.profiles p
  set last_seen_at = now()
  where p.id = v_profile_id;

  update public.sessions s
  set status = 'abandoned'
  where s.id = v_session_id
    and s.profile_id = v_profile_id
    and s.status = 'running';

  v_discarded := found;

  return jsonb_build_object('discarded', v_discarded);
end;
$$;

revoke all on function public.discard_session(text, uuid) from public;
grant execute on function public.discard_session(text, uuid) to anon;

-- 6. get_leaderboard
create or replace function public.get_leaderboard(
  track_id text,
  laps_target int,
  mode text,
  period text,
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
  v_laps_target int := laps_target;
  v_mode text := mode;
  v_period text := period;
  v_clean_secret text;
  v_my_profile_id uuid := null;
  v_month_start timestamptz := null;
  v_entries jsonb;
  v_my_entry jsonb := null;
begin
  if v_track_id = ''
     or v_laps_target is null
     or v_laps_target < 1
     or v_laps_target > 50
     or v_mode not in ('run', 'walk')
     or v_period not in ('month', 'all') then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  v_clean_secret := upper(regexp_replace(coalesce(secret, ''), '[-\s]+', '', 'g'));
  if v_clean_secret ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{20}$' then
    select p.id
    into v_my_profile_id
    from public.profiles p
    where p.secret_hash = extensions.digest(convert_to(v_clean_secret, 'UTF8'), 'sha256');
  end if;

  if v_period = 'month' then
    v_month_start := date_trunc('month', now() at time zone 'Europe/Rome') at time zone 'Europe/Rome';
  end if;

  with best_per_profile as (
    select distinct on (s.profile_id)
      s.id as session_id,
      s.profile_id,
      p.nickname,
      s.duration_ms,
      s.finished_at
    from public.sessions s
    join public.profiles p on p.id = s.profile_id
    where s.track_id = v_track_id
      and s.mode = v_mode
      and s.laps_target = v_laps_target
      and s.status = 'valid'
      and (v_month_start is null or s.finished_at >= v_month_start)
    order by s.profile_id, s.duration_ms asc, s.finished_at asc
  ),
  ranked as (
    select
      row_number() over (order by b.duration_ms asc, b.finished_at asc)::int as rank,
      b.session_id,
      b.profile_id,
      b.nickname,
      b.duration_ms,
      b.finished_at,
      (v_my_profile_id is not null and b.profile_id = v_my_profile_id) as is_me
    from best_per_profile b
  )
  select
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'rank', r.rank,
            'session_id', r.session_id,
            'nickname', r.nickname,
            'duration_ms', r.duration_ms,
            'finished_at', r.finished_at,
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
        'session_id', r.session_id,
        'nickname', r.nickname,
        'duration_ms', r.duration_ms,
        'finished_at', r.finished_at,
        'is_me', r.is_me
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

revoke all on function public.get_leaderboard(text, int, text, text, text) from public;
grant execute on function public.get_leaderboard(text, int, text, text, text) to anon;

-- 7. get_my_stats
create or replace function public.get_my_stats(secret text, track_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_track_id text := btrim(coalesce(track_id, ''));
  v_nickname text;
  v_created_at timestamptz;
  v_month_start timestamptz;
  v_records jsonb;
  v_recent jsonb;
begin
  v_profile_id := public._resolve_profile(secret);

  if v_track_id = '' then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  update public.profiles p
  set last_seen_at = now()
  where p.id = v_profile_id
  returning p.nickname, p.created_at
  into v_nickname, v_created_at;

  v_month_start := date_trunc('month', now() at time zone 'Europe/Rome') at time zone 'Europe/Rome';

  with my_best_all as (
    select distinct on (s.mode, s.laps_target)
      s.mode,
      s.laps_target,
      s.duration_ms as best_duration_ms,
      s.finished_at as achieved_at
    from public.sessions s
    where s.profile_id = v_profile_id
      and s.track_id = v_track_id
      and s.status = 'valid'
    order by s.mode, s.laps_target, s.duration_ms asc, s.finished_at asc
  ),
  all_best_profiles as (
    select distinct on (s.mode, s.laps_target, s.profile_id)
      s.mode,
      s.laps_target,
      s.profile_id,
      s.duration_ms,
      s.finished_at
    from public.sessions s
    where s.track_id = v_track_id
      and s.status = 'valid'
    order by s.mode, s.laps_target, s.profile_id, s.duration_ms asc, s.finished_at asc
  ),
  all_ranks as (
    select
      abp.mode,
      abp.laps_target,
      abp.profile_id,
      row_number() over (
        partition by abp.mode, abp.laps_target
        order by abp.duration_ms asc, abp.finished_at asc
      )::int as rnk
    from all_best_profiles abp
  ),
  month_best_profiles as (
    select distinct on (s.mode, s.laps_target, s.profile_id)
      s.mode,
      s.laps_target,
      s.profile_id,
      s.duration_ms,
      s.finished_at
    from public.sessions s
    where s.track_id = v_track_id
      and s.status = 'valid'
      and s.finished_at >= v_month_start
    order by s.mode, s.laps_target, s.profile_id, s.duration_ms asc, s.finished_at asc
  ),
  month_ranks as (
    select
      mbp.mode,
      mbp.laps_target,
      mbp.profile_id,
      row_number() over (
        partition by mbp.mode, mbp.laps_target
        order by mbp.duration_ms asc, mbp.finished_at asc
      )::int as rnk
    from month_best_profiles mbp
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'mode', mba.mode,
        'laps_target', mba.laps_target,
        'best_duration_ms', mba.best_duration_ms,
        'achieved_at', mba.achieved_at,
        'rank_month', mr.rnk,
        'rank_all', ar.rnk
      )
      order by mba.mode asc, mba.laps_target asc
    ),
    '[]'::jsonb
  )
  into v_records
  from my_best_all mba
  left join all_ranks ar
    on ar.mode = mba.mode
    and ar.laps_target = mba.laps_target
    and ar.profile_id = v_profile_id
  left join month_ranks mr
    on mr.mode = mba.mode
    and mr.laps_target = mba.laps_target
    and mr.profile_id = v_profile_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', rs.id,
        'track_id', rs.track_id,
        'mode', rs.mode,
        'laps_target', rs.laps_target,
        'started_at', rs.started_at,
        'finished_at', rs.finished_at,
        'duration_ms', rs.duration_ms,
        'splits_ms', rs.splits_ms,
        'status', rs.status
      )
      order by coalesce(rs.finished_at, rs.started_at) desc
    ),
    '[]'::jsonb
  )
  into v_recent
  from (
    select
      s.id,
      s.track_id,
      s.mode,
      s.laps_target,
      s.started_at,
      s.finished_at,
      s.duration_ms,
      s.splits_ms,
      s.status
    from public.sessions s
    where s.profile_id = v_profile_id
      and s.track_id = v_track_id
      and s.status not in ('running', 'abandoned')
    order by coalesce(s.finished_at, s.started_at) desc
    limit 20
  ) rs;

  return jsonb_build_object(
    'nickname', v_nickname,
    'created_at', v_created_at,
    'personal_records', v_records,
    'recent_sessions', v_recent
  );
end;
$$;

revoke all on function public.get_my_stats(text, text) from public;
grant execute on function public.get_my_stats(text, text) to anon;

-- 8. delete_profile
create or replace function public.delete_profile(secret text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_deleted boolean;
begin
  v_profile_id := public._resolve_profile(secret);

  delete from public.profiles p
  where p.id = v_profile_id;

  v_deleted := found;

  return jsonb_build_object('deleted', v_deleted);
end;
$$;

revoke all on function public.delete_profile(text) from public;
grant execute on function public.delete_profile(text) to anon;

-- 9. report_session
create or replace function public.report_session(session_id uuid, secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session_id uuid := session_id;
  v_reporter_id uuid := null;
  v_count int;
  v_reported boolean := false;
begin
  if v_session_id is null then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.sessions s
    where s.id = v_session_id
      and s.status in ('valid', 'unverified', 'flagged')
  ) then
    raise exception 'ERR_NOT_FOUND' using errcode = 'P0001';
  end if;

  if nullif(btrim(coalesce(secret, '')), '') is not null then
    v_reporter_id := public._resolve_profile(secret);

    update public.profiles p
    set last_seen_at = now()
    where p.id = v_reporter_id;

    select count(*)::int
    into v_count
    from public.reports r
    where r.reporter_profile_id = v_reporter_id
      and r.created_at > now() - interval '1 hour';

    if v_count >= 10 then
      raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
    end if;

    insert into public.reports (session_id, reporter_profile_id)
    values (v_session_id, v_reporter_id)
    on conflict on constraint reports_session_id_reporter_profile_id_key do nothing;

    v_reported := found;
  else
    -- Anonymous reporting limits (no IP stored): max 30/h globally and 3/h per session.
    select count(*)::int
    into v_count
    from public.reports r
    where r.reporter_profile_id is null
      and r.created_at > now() - interval '1 hour';

    if v_count >= 30 then
      raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
    end if;

    select count(*)::int
    into v_count
    from public.reports r
    where r.session_id = v_session_id
      and r.reporter_profile_id is null
      and r.created_at > now() - interval '1 hour';

    if v_count >= 3 then
      raise exception 'ERR_RATE_LIMIT' using errcode = 'P0001';
    end if;

    insert into public.reports (session_id, reporter_profile_id)
    values (v_session_id, null);

    v_reported := true;
  end if;

  return jsonb_build_object('reported', v_reported);
end;
$$;

revoke all on function public.report_session(uuid, text) from public;
grant execute on function public.report_session(uuid, text) to anon;

-- 10. public_counters
create or replace function public.public_counters()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'valid_sessions_7d', coalesce(count(*) filter (where s.finished_at >= now() - interval '7 days'), 0),
    'valid_sessions_30d', coalesce(count(*) filter (where s.finished_at >= now() - interval '30 days'), 0),
    'active_nicknames_30d', coalesce(count(distinct s.profile_id) filter (where s.finished_at >= now() - interval '30 days'), 0)
  )
  into v_result
  from public.sessions s
  where s.status = 'valid'
    and s.finished_at >= now() - interval '30 days';

  return v_result;
end;
$$;

revoke all on function public.public_counters() from public;
grant execute on function public.public_counters() to anon;
