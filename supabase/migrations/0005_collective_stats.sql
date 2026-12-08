-- 0005_collective_stats.sql
-- Milestone M8: Contatore collettivo del parco e Classifica Costanza & Volume (mese / sempre)

create or replace function public.get_collective_stats(
  track_id text,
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
  v_period text := coalesce(period, 'month');
  v_lap_length_m int;
  v_clean_secret text;
  v_my_profile_id uuid := null;
  v_month_start timestamptz := null;
  v_totals jsonb;
  v_entries jsonb;
  v_my_entry jsonb := null;
begin
  if v_track_id = '' or v_period not in ('month', 'all') then
    raise exception 'ERR_INVALID_INPUT' using errcode = 'P0001';
  end if;

  select t.lap_length_m
  into v_lap_length_m
  from public.tracks t
  where t.id = v_track_id
    and t.active = true;

  if not found then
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
    v_month_start := date_trunc('month', now() at time zone 'Europe/Rome') at time zone 'Europe/Rome';
  end if;

  with valid_sessions as (
    select
      s.profile_id,
      s.laps_target,
      (round((s.laps_target * v_lap_length_m) / 10.0)::int * 10) as distance_m,
      s.finished_at,
      (s.finished_at at time zone 'Europe/Rome')::date as active_day
    from public.sessions s
    where s.track_id = v_track_id
      and s.status = 'valid'
      and s.finished_at is not null
      and (v_month_start is null or s.finished_at >= v_month_start)
  ),
  per_profile as (
    select
      vs.profile_id,
      p.nickname,
      sum(vs.laps_target)::int as total_laps,
      sum(vs.distance_m)::int as total_distance_m,
      count(*)::int as sessions_count,
      count(distinct vs.active_day)::int as active_days,
      max(vs.finished_at) as last_finished_at
    from valid_sessions vs
    join public.profiles p on p.id = vs.profile_id
    group by vs.profile_id, p.nickname
  ),
  ranked as (
    select
      row_number() over (
        order by
          pp.total_laps desc,
          pp.active_days desc,
          pp.sessions_count desc,
          pp.last_finished_at asc
      )::int as rank,
      pp.profile_id,
      pp.nickname,
      pp.total_laps,
      pp.total_distance_m,
      pp.sessions_count,
      pp.active_days,
      (v_my_profile_id is not null and pp.profile_id = v_my_profile_id) as is_me
    from per_profile pp
  ),
  agg_totals as (
    select
      coalesce(sum(vs.laps_target), 0)::int as total_laps,
      coalesce(sum(vs.distance_m), 0)::int as total_distance_m,
      count(*)::int as total_sessions,
      count(distinct vs.profile_id)::int as active_runners
    from valid_sessions vs
  )
  select
    (
      select jsonb_build_object(
        'total_laps', t.total_laps,
        'total_distance_m', t.total_distance_m,
        'total_sessions', t.total_sessions,
        'active_runners', t.active_runners
      )
      from agg_totals t
    ),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'rank', r.rank,
            'nickname', r.nickname,
            'total_laps', r.total_laps,
            'total_distance_m', r.total_distance_m,
            'sessions_count', r.sessions_count,
            'active_days', r.active_days,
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
        'nickname', r.nickname,
        'total_laps', r.total_laps,
        'total_distance_m', r.total_distance_m,
        'sessions_count', r.sessions_count,
        'active_days', r.active_days,
        'is_me', true
      )
      from ranked r
      where r.is_me = true
      limit 1
    )
  into v_totals, v_entries, v_my_entry;

  return jsonb_build_object(
    'period', v_period,
    'totals', v_totals,
    'entries', v_entries,
    'my_entry', v_my_entry
  );
end;
$$;

revoke all on function public.get_collective_stats(text, text, text) from public;
grant execute on function public.get_collective_stats(text, text, text) to anon;
