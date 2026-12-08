-- pgTAP test suite for RLS, constraints, RPC anti-cheat, Europe/Rome monthly leaderboard,
-- rate limits, cascade delete, and public counters.
-- Run via: npx supabase db reset && npx supabase test db

begin;

create extension if not exists pgtap with schema extensions;

-- 24 (anon CRUD blocked on 6 tables) + 6 (track/create/dups/url/profanity)
-- + 1 (auto-abandon) + 1 (flagged) + 1 (unverified) + 1 (clamp)
-- + 5 (QR invalid/missing start & finish, countdown future start & premature finish, 45s scan delay valid)
-- + 1 (month/rank>50) + 2 (public_counters) + 1 (report_session) + 2 (get_collective_stats)
-- + 5 (M9 manual long distances) + 4 (delete_profile cascade) = 54
select plan(54);

-- 1. Direct table access by anon must be blocked on all 4 tables (SELECT, INSERT, UPDATE, DELETE)
set local role anon;

select throws_ok('select count(*) from public.profiles', '42501', null, 'anon SELECT blocked on profiles');
select throws_ok(
  $q$insert into public.profiles (nickname, secret_hash) values ('Hack', '\x00')$q$,
  '42501',
  null,
  'anon INSERT blocked on profiles'
);
select throws_ok($q$update public.profiles set nickname = 'Hack'$q$, '42501', null, 'anon UPDATE blocked on profiles');
select throws_ok($q$delete from public.profiles$q$, '42501', null, 'anon DELETE blocked on profiles');

select throws_ok('select count(*) from public.tracks', '42501', null, 'anon SELECT blocked on tracks');
select throws_ok(
  $q$insert into public.tracks (id, name, lap_length_m) values ('hack', 'Hack', 100)$q$,
  '42501',
  null,
  'anon INSERT blocked on tracks'
);
select throws_ok($q$update public.tracks set name = 'X'$q$, '42501', null, 'anon UPDATE blocked on tracks');
select throws_ok($q$delete from public.tracks$q$, '42501', null, 'anon DELETE blocked on tracks');

select throws_ok('select count(*) from public.sessions', '42501', null, 'anon SELECT blocked on sessions');
select throws_ok(
  $q$insert into public.sessions (profile_id, track_id, mode, laps_target) values (gen_random_uuid(), 'parco-1', 'run', 1)$q$,
  '42501',
  null,
  'anon INSERT blocked on sessions'
);
select throws_ok($q$update public.sessions set status = 'valid'$q$, '42501', null, 'anon UPDATE blocked on sessions');
select throws_ok($q$delete from public.sessions$q$, '42501', null, 'anon DELETE blocked on sessions');

select throws_ok('select count(*) from public.reports', '42501', null, 'anon SELECT blocked on reports');
select throws_ok(
  $q$insert into public.reports (session_id) values (gen_random_uuid())$q$,
  '42501',
  null,
  'anon INSERT blocked on reports'
);
select throws_ok($q$update public.reports set session_id = gen_random_uuid()$q$, '42501', null, 'anon UPDATE blocked on reports');
select throws_ok($q$delete from public.reports$q$, '42501', null, 'anon DELETE blocked on reports');

select throws_ok('select count(*) from public.manual_performances', '42501', null, 'anon SELECT blocked on manual_performances');
select throws_ok(
  $q$insert into public.manual_performances (profile_id, track_id, mode, distance_m, duration_ms, performed_on) values (gen_random_uuid(), 'parco-1', 'run', 5000, 1500000, current_date)$q$,
  '42501',
  null,
  'anon INSERT blocked on manual_performances'
);
select throws_ok($q$update public.manual_performances set status = 'valid'$q$, '42501', null, 'anon UPDATE blocked on manual_performances');
select throws_ok($q$delete from public.manual_performances$q$, '42501', null, 'anon DELETE blocked on manual_performances');

select throws_ok('select count(*) from public.manual_performance_reports', '42501', null, 'anon SELECT blocked on manual_performance_reports');
select throws_ok(
  $q$insert into public.manual_performance_reports (performance_id) values (gen_random_uuid())$q$,
  '42501',
  null,
  'anon INSERT blocked on manual_performance_reports'
);
select throws_ok($q$update public.manual_performance_reports set performance_id = gen_random_uuid()$q$, '42501', null, 'anon UPDATE blocked on manual_performance_reports');
select throws_ok($q$delete from public.manual_performance_reports$q$, '42501', null, 'anon DELETE blocked on manual_performance_reports');

-- 2. Track lookup and profile creation checks as anon
select is(
  (public.get_track('parco-1')->>'name'),
  'MONTEREALE',
  'get_track returns seeded MONTEREALE track'
);

select is(
  (public.create_profile('RunnerAlpha', 'AAAA-BBBB-CCCC-DDDD-EEEE')->>'nickname'),
  'RunnerAlpha',
  'create_profile succeeds for valid nickname and 20-char Base32 secret'
);

-- Case-insensitive duplicate nickname rejected
select throws_ok(
  $q$select public.create_profile('runneralpha', 'AAAA-BBBB-CCCC-DDDD-EEEF')$q$,
  'P0001',
  'ERR_NICKNAME_TAKEN',
  'case-insensitive duplicate nickname rejected'
);

-- URL / domain and profanity nicknames rejected
select throws_ok(
  $q$select public.create_profile('https://evil.it', 'AAAA-BBBB-CCCC-DDDD-EEE2')$q$,
  'P0001',
  'ERR_INVALID_NICKNAME',
  'URL nickname rejected'
);
select throws_ok(
  $q$select public.create_profile('podista.com', 'AAAA-BBBB-CCCC-DDDD-EEE3')$q$,
  'P0001',
  'ERR_INVALID_NICKNAME',
  'domain nickname rejected'
);
select throws_ok(
  $q$select public.create_profile('SuperCazzo99', 'AAAA-BBBB-CCCC-DDDD-EEE4')$q$,
  'P0001',
  'ERR_INVALID_NICKNAME',
  'profanity nickname rejected'
);

reset role;

-- 3. Duplicate running session auto-abandoned
do $$
declare
  v_s1 uuid;
  v_s2 uuid;
  v_status1 text;
  v_status2 text;
begin
  v_s1 := (public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;
  v_s2 := (public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;

  select status into v_status1 from public.sessions where id = v_s1;
  select status into v_status2 from public.sessions where id = v_s2;

  if v_status1 <> 'abandoned' or v_status2 <> 'running' then
    raise exception 'Expected first session abandoned and second running, got % and %', v_status1, v_status2;
  end if;

  perform public.discard_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_s2);
end $$;
select pass('duplicate running session auto-abandoned and discard_session closes active session');

-- 4. Impossible pace -> flagged (1 lap = 290m, 10000ms => ~34.5 s/km < 120 s/km min_pace_run)
do $$
declare
  v_sid uuid;
  v_res jsonb;
begin
  v_sid := (public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;
  update public.sessions set started_at = now() - interval '15 seconds' where id = v_sid;
  v_res := public.finish_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid, 10000, array[10000], 'MNTR-EALE-TEST-QR23-4567');

  if v_res->>'status' <> 'flagged' then
    raise exception 'Expected flagged status for impossible pace, got %', v_res->>'status';
  end if;
end $$;
select pass('impossible pace marks session as flagged');

-- 5. Delayed finish (>80s behind server) -> unverified, excluded from leaderboard, visible in get_my_stats
do $$
declare
  v_sid uuid;
  v_res jsonb;
  v_lb jsonb;
  v_stats jsonb;
begin
  v_sid := (public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;
  -- Server elapsed = 190s, client = 90s (valid pace ~310 s/km, delay 100s > 80s)
  update public.sessions set started_at = now() - interval '190 seconds' where id = v_sid;
  v_res := public.finish_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid, 90000, array[90000], 'MNTR-EALE-TEST-QR23-4567');

  if v_res->>'status' <> 'unverified' or v_res->'rank_month' <> 'null'::jsonb or v_res->'rank_all' <> 'null'::jsonb then
    raise exception 'Expected unverified with null ranks, got %', v_res;
  end if;

  v_lb := public.get_leaderboard('parco-1', 1, 'run', 'all', 'AAAA-BBBB-CCCC-DDDD-EEEE');
  if jsonb_array_length(v_lb->'entries') <> 0 or v_lb->'my_entry' <> 'null'::jsonb then
    raise exception 'Unverified session must be excluded from leaderboard: %', v_lb;
  end if;

  v_stats := public.get_my_stats('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1');
  if not exists (
    select 1
    from jsonb_array_elements(v_stats->'recent_sessions') elem
    where elem->>'id' = v_sid::text and elem->>'status' = 'unverified'
  ) then
    raise exception 'Unverified session missing from get_my_stats: %', v_stats;
  end if;
end $$;
select pass('delayed finish (>80s) -> unverified, excluded from leaderboard, visible in get_my_stats');

-- 6. Client duration > server elapsed + 2s is clamped to server time
do $$
declare
  v_sid uuid;
  v_res jsonb;
  v_dur int;
begin
  v_sid := (public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;
  update public.sessions set started_at = now() - interval '60 seconds' where id = v_sid;
  v_res := public.finish_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid, 90000, null, 'MNTR-EALE-TEST-QR23-4567');
  v_dur := (v_res->>'duration_ms')::int;

  if v_res->>'status' <> 'valid' or v_dur > 61500 or v_dur < 59000 then
    raise exception 'Expected clamped duration ~60000ms and valid status, got %', v_res;
  end if;
end $$;
select pass('client duration > server + 2s clamped to server elapsed time');

-- 6b. QR verification & countdown checks
select throws_ok(
  $q$select public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ', 0)$q$,
  'P0001',
  'ERR_INVALID_QR',
  'start_session with wrong QR raises ERR_INVALID_QR'
);

select throws_ok(
  $q$select public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', null, 0)$q$,
  'P0001',
  'ERR_INVALID_QR',
  'start_session with missing QR raises ERR_INVALID_QR'
);

do $$
declare
  v_sid uuid;
begin
  v_sid := (public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;
  update public.sessions set started_at = now() - interval '60 seconds' where id = v_sid;

  begin
    perform public.finish_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid, 60000, null, 'ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ');
    raise exception 'Expected ERR_INVALID_QR on finish_session with wrong QR';
  exception
    when sqlstate 'P0001' then
      if sqlerrm <> 'ERR_INVALID_QR' then
        raise;
      end if;
  end;

  begin
    perform public.finish_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid, 60000, null, null);
    raise exception 'Expected ERR_INVALID_QR on finish_session with missing QR';
  exception
    when sqlstate 'P0001' then
      if sqlerrm <> 'ERR_INVALID_QR' then
        raise;
      end if;
  end;

  perform public.discard_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid);
end $$;
select pass('finish_session with wrong or missing QR raises ERR_INVALID_QR');

do $$
declare
  v_start jsonb;
  v_sid uuid;
  v_started_at timestamptz;
begin
  v_start := public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'MNTR-EALE-TEST-QR23-4567', 10);
  v_sid := (v_start->>'session_id')::uuid;
  v_started_at := (v_start->>'started_at')::timestamptz;

  if v_started_at <= now() then
    raise exception 'Expected future started_at for countdown_s=10, got %', v_started_at;
  end if;

  begin
    perform public.finish_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid, 60000, null, 'MNTR-EALE-TEST-QR23-4567');
    raise exception 'Expected ERR_INVALID_INPUT when finishing during countdown';
  exception
    when sqlstate 'P0001' then
      if sqlerrm <> 'ERR_INVALID_INPUT' then
        raise;
      end if;
  end;

  perform public.discard_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid);
end $$;
select pass('start_session with countdown_s=10 sets future started_at and rejects premature finish_session');

do $$
declare
  v_sid uuid;
  v_res jsonb;
begin
  v_sid := (public.start_session('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 1, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;
  -- Server elapsed = 135s, client = 90s (valid pace ~310 s/km, scan delay 45s <= 80s)
  update public.sessions set started_at = now() - interval '135 seconds' where id = v_sid;
  v_res := public.finish_session('AAAA-BBBB-CCCC-DDDD-EEEE', v_sid, 90000, array[90000], 'MNTR-EALE-TEST-QR23-4567');

  if v_res->>'status' <> 'valid' then
    raise exception 'Expected valid status for 45s scan delay (<= 80s), got %', v_res;
  end if;
end $$;
select pass('finish_session with 45s scan delay (<= 80s) is marked valid');

-- 7. Europe/Rome monthly leaderboard boundary & rank > 50 sticky entry
do $$
declare
  i int;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_secret text;
  v_sid uuid;
  v_month_start timestamptz;
  v_lb_month jsonb;
  v_lb_all jsonb;
  v_secret_52 text;
  v_secret_prev text;
begin
  v_month_start := date_trunc('month', now() at time zone 'Europe/Rome') at time zone 'Europe/Rome';

  -- Create 52 profiles with valid 3-lap run sessions in current month
  for i in 1..52 loop
    v_secret := 'BBBBCCCCDDDDEEEEFF'
      || substr(v_alphabet, ((i / 32) % 32) + 1, 1)
      || substr(v_alphabet, (i % 32) + 1, 1);

    perform public.create_profile('Runner_' || i, v_secret);
    v_sid := (public.start_session(v_secret, 'parco-1', 3, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;
    -- 3 laps = 870m; durations 201000ms .. 252000ms (valid pace ~231..290 s/km)
    update public.sessions set started_at = now() - make_interval(secs => 200 + i) where id = v_sid;
    perform public.finish_session(v_secret, v_sid, 200000 + (i * 1000), null, 'MNTR-EALE-TEST-QR23-4567');
    update public.sessions set finished_at = v_month_start + interval '1 hour' + make_interval(secs => i) where id = v_sid;

    if i = 52 then
      v_secret_52 := v_secret;
    end if;
  end loop;

  -- Add 1 session from previous Europe/Rome month with fastest time (150000ms)
  v_secret_prev := 'CCCCDDDDEEEEFFFFGGGG';
  perform public.create_profile('PrevMonthFast', v_secret_prev);
  v_sid := (public.start_session(v_secret_prev, 'parco-1', 3, 'run', 'MNTR-EALE-TEST-QR23-4567', 0)->>'session_id')::uuid;
  update public.sessions set started_at = now() - interval '150 seconds' where id = v_sid;
  perform public.finish_session(v_secret_prev, v_sid, 150000, null, 'MNTR-EALE-TEST-QR23-4567');
  update public.sessions set finished_at = v_month_start - interval '1 hour' where id = v_sid;

  v_lb_month := public.get_leaderboard('parco-1', 3, 'run', 'month', v_secret_52);
  if jsonb_array_length(v_lb_month->'entries') <> 50 then
    raise exception 'Expected 50 entries in monthly top, got %', jsonb_array_length(v_lb_month->'entries');
  end if;
  if (v_lb_month->'entries'->0->>'nickname') = 'PrevMonthFast' then
    raise exception 'Previous Europe/Rome month session leaked into monthly leaderboard';
  end if;
  if (v_lb_month->'my_entry'->>'rank')::int <> 52 then
    raise exception 'Expected rank 52 in my_entry outside top 50, got %', v_lb_month->'my_entry';
  end if;

  v_lb_all := public.get_leaderboard('parco-1', 3, 'run', 'all', v_secret_52);
  if (v_lb_all->'entries'->0->>'nickname') <> 'PrevMonthFast' then
    raise exception 'Expected PrevMonthFast at #1 in all-time leaderboard, got %', v_lb_all->'entries'->0;
  end if;
  if (v_lb_all->'my_entry'->>'rank')::int <> 53 then
    raise exception 'Expected rank 53 in all-time my_entry, got %', v_lb_all->'my_entry';
  end if;
end $$;
select pass('Europe/Rome monthly boundary and rank > 50 my_entry verified');

-- 8. public_counters reflects valid sessions and active nicknames
select is(
  (public.public_counters()->>'valid_sessions_7d')::int >= 53,
  true,
  'public_counters counts recent valid sessions'
);
select is(
  (public.public_counters()->>'active_nicknames_30d')::int >= 53,
  true,
  'public_counters counts active nicknames'
);

-- 9. report_session duplicate & rate-limit checks
do $$
declare
  v_target_session uuid;
  v_reporter_secret text := 'DDDDFFFFGGGGHHHHJJJJ';
  v_res jsonb;
  v_extra_sid uuid;
  j int;
begin
  -- Report RunnerAlpha's valid session so we can also verify cascade delete on reports
  select s.id into v_target_session
  from public.sessions s
  join public.profiles p on p.id = s.profile_id
  where p.nickname = 'RunnerAlpha'
    and s.status = 'valid'
  limit 1;

  perform public.create_profile('ReporterOne', v_reporter_secret);

  -- First authenticated report succeeds
  v_res := public.report_session(v_target_session, v_reporter_secret);
  if (v_res->>'reported')::boolean <> true then
    raise exception 'Expected first report to succeed';
  end if;

  -- Duplicate authenticated report on same session is idempotent (reported = false)
  v_res := public.report_session(v_target_session, v_reporter_secret);
  if (v_res->>'reported')::boolean <> false then
    raise exception 'Expected duplicate report to return reported=false';
  end if;

  -- Anonymous reporting allows up to 3/hour per session, 4th raises ERR_RATE_LIMIT
  perform public.report_session(v_target_session, null);
  perform public.report_session(v_target_session, null);
  perform public.report_session(v_target_session, null);

  begin
    perform public.report_session(v_target_session, null);
    raise exception 'Expected ERR_RATE_LIMIT on 4th anonymous report for same session';
  exception
    when sqlstate 'P0001' then
      if sqlerrm <> 'ERR_RATE_LIMIT' then
        raise;
      end if;
  end;

  -- Authenticated reporter hits 10/hour limit across distinct sessions
  for j in 1..9 loop
    select id into v_extra_sid
    from public.sessions s
    where s.status = 'valid'
      and s.id <> v_target_session
      and not exists (
        select 1 from public.reports r
        where r.session_id = s.id
          and r.reporter_profile_id = public._resolve_profile(v_reporter_secret)
      )
    limit 1;
    perform public.report_session(v_extra_sid, v_reporter_secret);
  end loop;

  select id into v_extra_sid
  from public.sessions s
  where s.status = 'valid'
    and not exists (
      select 1 from public.reports r
      where r.session_id = s.id
        and r.reporter_profile_id = public._resolve_profile(v_reporter_secret)
    )
  limit 1;

  begin
    perform public.report_session(v_extra_sid, v_reporter_secret);
    raise exception 'Expected ERR_RATE_LIMIT on 11th authenticated report in 1h';
  exception
    when sqlstate 'P0001' then
      if sqlerrm <> 'ERR_RATE_LIMIT' then
        raise;
      end if;
  end;
end $$;
select pass('report_session duplicate guard and authenticated/anonymous rate limits enforced');

-- 9b. get_collective_stats aggregates only valid sessions and ranks by laps & active days
do $$
declare
  v_month jsonb;
  v_all jsonb;
begin
  v_month := public.get_collective_stats('parco-1', 'month', 'AAAA-BBBB-CCCC-DDDD-EEEE');
  if coalesce((v_month->'totals'->>'total_laps')::int, 0) < 1 then
    raise exception 'Expected positive collective total_laps in month, got %', v_month;
  end if;
  if coalesce((v_month->'totals'->>'active_runners')::int, 0) < 1 then
    raise exception 'Expected positive active_runners in month, got %', v_month;
  end if;
  if jsonb_array_length(v_month->'entries') > 50 then
    raise exception 'Expected collective entries capped at 50';
  end if;
  if (v_month->'my_entry'->>'is_me')::boolean is distinct from true then
    raise exception 'Expected my_entry with is_me=true for RunnerAlpha, got %', v_month->'my_entry';
  end if;

  v_all := public.get_collective_stats('parco-1', 'all', null);
  if (v_all->'totals'->>'total_laps')::int < (v_month->'totals'->>'total_laps')::int then
    raise exception 'Expected all-time total_laps >= month total_laps';
  end if;
end $$;
select pass('get_collective_stats computes totals, top-50 volume ranking, and my_entry');

select throws_ok(
  $q$select public.get_collective_stats('parco-1', 'invalid_period', null)$q$,
  'P0001',
  'ERR_INVALID_INPUT',
  'get_collective_stats rejects invalid period'
);

-- 9c. M9 manual long distances: submit, pace plausibility, leaderboard, community auto-flag & delete
select throws_ok(
  $q$select public.submit_manual_distance('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 'run', 10000, 1200000, null)$q$,
  'P0001',
  'ERR_INVALID_PACE',
  'submit_manual_distance rejects implausible pace (< 2:30/km for run)'
);

select throws_ok(
  $q$select public.submit_manual_distance('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 'run', 7000, 2100000, null)$q$,
  'P0001',
  'ERR_INVALID_INPUT',
  'submit_manual_distance rejects unsupported distance'
);

do $$
declare
  v_sub jsonb;
  v_lb jsonb;
  v_perf_id uuid;
begin
  v_sub := public.submit_manual_distance('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 'run', 10000, 2880000, null);
  v_perf_id := (v_sub->>'id')::uuid;
  if (v_sub->>'is_personal_record')::boolean is distinct from true then
    raise exception 'Expected first manual 10k to be personal record, got %', v_sub;
  end if;

  v_lb := public.get_long_distance_leaderboard('parco-1', 10000, 'run', 'month', 'AAAA-BBBB-CCCC-DDDD-EEEE');
  if jsonb_array_length(v_lb->'entries') < 1 or (v_lb->'my_entry'->>'performance_id')::uuid <> v_perf_id then
    raise exception 'Expected submitted 10k in long-distance leaderboard, got %', v_lb;
  end if;
end $$;
select pass('submit_manual_distance and get_long_distance_leaderboard return valid entry and rank');

do $$
declare
  v_perf_id uuid;
  v_del jsonb;
begin
  select id into v_perf_id
  from public.manual_performances
  where profile_id = public._resolve_profile('AAAA-BBBB-CCCC-DDDD-EEEE')
  limit 1;

  v_del := public.delete_manual_distance('AAAA-BBBB-CCCC-DDDD-EEEE', v_perf_id);
  if (v_del->>'deleted')::boolean is distinct from true then
    raise exception 'Expected delete_manual_distance to return deleted=true';
  end if;
end $$;
select pass('delete_manual_distance removes owner entry');

do $$
declare
  v_sub jsonb;
  v_perf_id uuid;
  v_status text;
begin
  v_sub := public.submit_manual_distance('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1', 'run', 5000, 1500000, null);
  v_perf_id := (v_sub->>'id')::uuid;

  perform public.report_manual_distance(v_perf_id, null);
  perform public.report_manual_distance(v_perf_id, null);
  perform public.report_manual_distance(v_perf_id, null);

  select status into v_status from public.manual_performances where id = v_perf_id;
  if v_status <> 'flagged' then
    raise exception 'Expected 3 reports to auto-flag manual performance, got %', v_status;
  end if;
end $$;
select pass('report_manual_distance auto-flags entry after 3 community reports');

-- 10. delete_profile cascades sessions & reports and invalidates secret
select is(
  (public.delete_profile('AAAA-BBBB-CCCC-DDDD-EEEE')->>'deleted')::boolean,
  true,
  'delete_profile returns deleted=true'
);

select throws_ok(
  $q$select public.get_my_stats('AAAA-BBBB-CCCC-DDDD-EEEE', 'parco-1')$q$,
  'P0001',
  'ERR_UNAUTHORIZED',
  'deleted profile cannot query get_my_stats'
);

select is(
  (
    select count(*)::int
    from public.sessions s
    left join public.profiles p on p.id = s.profile_id
    where p.id is null or p.nickname = 'RunnerAlpha'
  ),
  0,
  'sessions cascaded on delete_profile'
);

select is(
  (
    select count(*)::int
    from public.reports r
    where not exists (select 1 from public.sessions s where s.id = r.session_id)
  ),
  0,
  'reports cascaded on delete_profile'
);

select * from finish();

rollback;
