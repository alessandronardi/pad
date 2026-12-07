-- Initial track metadata for MONTEREALE (parco-1).
-- NOTE: qr_token_hash below is for local development & pgTAP tests ONLY (token: MNTR-EALE-TEST-QR23-4567).
-- In production, generate a secret QR token with `npm run qr` and run its printed UPDATE SQL.
insert into public.tracks (
  id,
  name,
  lap_length_m,
  min_pace_run_s_per_km,
  min_pace_walk_s_per_km,
  max_pace_s_per_km,
  max_session_min,
  active,
  qr_token_hash
)
values (
  'parco-1',
  'MONTEREALE',
  290,
  120,
  240,
  1500,
  120,
  true,
  extensions.digest(convert_to('MNTREALETESTQR234567', 'UTF8'), 'sha256')
)
on conflict (id) do update set
  name = excluded.name,
  lap_length_m = excluded.lap_length_m,
  min_pace_run_s_per_km = excluded.min_pace_run_s_per_km,
  min_pace_walk_s_per_km = excluded.min_pace_walk_s_per_km,
  max_pace_s_per_km = excluded.max_pace_s_per_km,
  max_session_min = excluded.max_session_min,
  active = excluded.active,
  qr_token_hash = excluded.qr_token_hash;
