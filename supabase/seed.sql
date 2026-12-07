-- Initial track metadata for MONTEREALE (parco-1).
insert into public.tracks (
  id,
  name,
  lap_length_m,
  min_pace_run_s_per_km,
  min_pace_walk_s_per_km,
  max_pace_s_per_km,
  max_session_min,
  active
)
values (
  'parco-1',
  'MONTEREALE',
  290,
  120,
  240,
  1500,
  120,
  true
)
on conflict (id) do update set
  name = excluded.name,
  lap_length_m = excluded.lap_length_m,
  min_pace_run_s_per_km = excluded.min_pace_run_s_per_km,
  min_pace_walk_s_per_km = excluded.min_pace_walk_s_per_km,
  max_pace_s_per_km = excluded.max_pace_s_per_km,
  max_session_min = excluded.max_session_min,
  active = excluded.active;
