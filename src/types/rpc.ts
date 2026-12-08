/**
 * Tipi TypeScript per tutte le 10 funzioni RPC Postgres esposte tramite Supabase REST (/rest/v1/rpc/*).
 */

export type SessionMode = 'run' | 'walk';

export type SessionStatus =
  | 'running'
  | 'valid'
  | 'unverified'
  | 'flagged'
  | 'removed'
  | 'abandoned';

export type LeaderboardPeriod = 'month' | 'all';

/** Metadati e limiti attivi del percorso restituiti da `get_track`. */
export interface TrackInfo {
  id: string;
  name: string;
  lap_length_m: number;
  min_pace_run_s_per_km: number;
  min_pace_walk_s_per_km: number;
  max_pace_s_per_km: number;
  max_session_min: number;
  active?: boolean;
}

export interface GetTrackParams {
  track_id: string;
}

export interface CreateProfileParams {
  nickname: string;
  secret: string;
}

export interface CreateProfileResult {
  id: string;
  nickname: string;
  created_at: string;
}

export interface StartSessionParams {
  secret: string;
  track_id: string;
  laps_target: number;
  mode: SessionMode;
  qr_token: string;
  countdown_s: number;
}

export interface StartSessionResult {
  session_id: string;
  started_at: string;
}

export interface FinishSessionParams {
  secret: string;
  session_id: string;
  client_duration_ms: number;
  splits_ms?: number[] | null;
  qr_token: string;
}

export interface FinishSessionResult {
  session_id: string;
  duration_ms: number;
  status: SessionStatus;
  is_personal_record: boolean;
  rank_month: number | null;
  rank_all: number | null;
}

export interface DiscardSessionParams {
  secret: string;
  session_id: string;
}

export interface DiscardSessionResult {
  discarded: boolean;
}

export interface GetLeaderboardParams {
  track_id: string;
  laps_target: number;
  mode: SessionMode;
  period: LeaderboardPeriod;
  secret?: string | null;
}

export interface LeaderboardRow {
  rank: number;
  session_id: string;
  nickname: string;
  duration_ms: number;
  finished_at: string;
  is_me: boolean;
}

export interface LeaderboardResult {
  entries: LeaderboardRow[];
  my_entry: LeaderboardRow | null;
}

export interface GetMyStatsParams {
  secret: string;
  track_id: string;
}

export interface PersonalRecord {
  mode: SessionMode;
  laps_target: number;
  best_duration_ms: number;
  achieved_at: string;
  rank_month: number | null;
  rank_all: number | null;
}

export interface SessionSummary {
  id: string;
  track_id: string;
  mode: SessionMode;
  laps_target: number;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  splits_ms: number[] | null;
  status: SessionStatus;
}

export interface MyStatsResult {
  nickname: string;
  created_at: string;
  personal_records: PersonalRecord[];
  recent_sessions: SessionSummary[];
}

export interface DeleteProfileParams {
  secret: string;
}

export interface DeleteProfileResult {
  deleted: boolean;
}

export interface ReportSessionParams {
  session_id: string;
  secret?: string | null;
}

export interface ReportSessionResult {
  reported: boolean;
}

export interface PublicCountersResult {
  valid_sessions_7d: number;
  valid_sessions_30d: number;
  active_nicknames_30d: number;
}

export interface GetCollectiveStatsParams {
  track_id: string;
  period: LeaderboardPeriod;
  secret?: string | null;
}

export interface CollectiveTotals {
  total_laps: number;
  total_distance_m: number;
  total_sessions: number;
  active_runners: number;
}

export interface CollectiveLeaderboardRow {
  rank: number;
  nickname: string;
  total_laps: number;
  total_distance_m: number;
  sessions_count: number;
  active_days: number;
  is_me: boolean;
}

export interface CollectiveStatsResult {
  period: LeaderboardPeriod;
  totals: CollectiveTotals;
  entries: CollectiveLeaderboardRow[];
  my_entry: CollectiveLeaderboardRow | null;
}

export interface SubmitManualDistanceParams {
  secret: string;
  track_id: string;
  mode: SessionMode;
  distance_m: number;
  duration_ms: number;
  performed_on?: string | null;
}

export interface SubmitManualDistanceResult {
  id: string;
  distance_m: number;
  mode: SessionMode;
  duration_ms: number;
  performed_on: string;
  status: 'valid' | 'flagged' | 'removed';
  is_personal_record: boolean;
  rank_month: number | null;
  rank_all: number | null;
}

export interface DeleteManualDistanceParams {
  secret: string;
  performance_id: string;
}

export interface DeleteManualDistanceResult {
  deleted: boolean;
}

export interface GetLongDistanceLeaderboardParams {
  track_id: string;
  distance_m: number;
  mode: SessionMode;
  period: LeaderboardPeriod;
  secret?: string | null;
}

export interface LongDistanceLeaderboardRow {
  rank: number;
  performance_id: string;
  nickname: string;
  duration_ms: number;
  performed_on: string;
  is_me: boolean;
}

export interface LongDistanceLeaderboardResult {
  entries: LongDistanceLeaderboardRow[];
  my_entry: LongDistanceLeaderboardRow | null;
}

export interface ReportManualDistanceParams {
  performance_id: string;
  secret?: string | null;
}

export interface ReportManualDistanceResult {
  reported: boolean;
}

/** Mappa completa delle 10 RPC disponibili su /rest/v1/rpc/<nome>. */
export interface RpcContract {
  get_track: {
    params: GetTrackParams;
    result: TrackInfo;
  };
  create_profile: {
    params: CreateProfileParams;
    result: CreateProfileResult;
  };
  start_session: {
    params: StartSessionParams;
    result: StartSessionResult;
  };
  finish_session: {
    params: FinishSessionParams;
    result: FinishSessionResult;
  };
  discard_session: {
    params: DiscardSessionParams;
    result: DiscardSessionResult;
  };
  get_leaderboard: {
    params: GetLeaderboardParams;
    result: LeaderboardResult;
  };
  get_my_stats: {
    params: GetMyStatsParams;
    result: MyStatsResult;
  };
  delete_profile: {
    params: DeleteProfileParams;
    result: DeleteProfileResult;
  };
  report_session: {
    params: ReportSessionParams;
    result: ReportSessionResult;
  };
  public_counters: {
    params: Record<string, never>;
    result: PublicCountersResult;
  };
  get_collective_stats: {
    params: GetCollectiveStatsParams;
    result: CollectiveStatsResult;
  };
  submit_manual_distance: {
    params: SubmitManualDistanceParams;
    result: SubmitManualDistanceResult;
  };
  delete_manual_distance: {
    params: DeleteManualDistanceParams;
    result: DeleteManualDistanceResult;
  };
  get_long_distance_leaderboard: {
    params: GetLongDistanceLeaderboardParams;
    result: LongDistanceLeaderboardResult;
  };
  report_manual_distance: {
    params: ReportManualDistanceParams;
    result: ReportManualDistanceResult;
  };
}

export type RpcName = keyof RpcContract;
