-- Daily maintenance cleanup and safe pg_cron scheduling (skips gracefully when pg_cron is unavailable).

create or replace function public.run_cleanup_maintenance()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 1. Abandon expired running sessions.
  update public.sessions s
  set status = 'abandoned'
  from public.tracks t
  where s.track_id = t.id
    and s.status = 'running'
    and s.started_at < now() - make_interval(mins => t.max_session_min);

  -- 2. Delete abandoned sessions older than 24 hours.
  delete from public.sessions s
  where s.status = 'abandoned'
    and s.started_at < now() - interval '24 hours';

  -- 3. Delete inactive profiles (last seen more than 18 months ago; cascades sessions/reports).
  delete from public.profiles p
  where p.last_seen_at < now() - interval '18 months';
end;
$$;

revoke all on function public.run_cleanup_maintenance() from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;

    select jobid
    into v_job_id
    from cron.job
    where jobname = 'pal-daily-cleanup';

    if v_job_id is not null then
      perform cron.unschedule(v_job_id);
    end if;

    perform cron.schedule(
      'pal-daily-cleanup',
      '17 3 * * *',
      'select public.run_cleanup_maintenance();'
    );
  end if;
exception
  when others then
    raise notice 'pg_cron not available in this environment, skipping schedule: %', sqlerrm;
end;
$$;
