/**
 * Wrapper `fetch` leggero per le 10 RPC Postgres di Supabase (`/rest/v1/rpc/<nome>`).
 * Nessun cookie (`credentials: 'omit'`), timeout di 12 secondi e messaggi chiari in italiano.
 */

import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config';
import type {
  CreateProfileParams,
  DeleteManualDistanceParams,
  DeleteProfileParams,
  DiscardSessionParams,
  FinishSessionParams,
  GetCollectiveStatsParams,
  GetLeaderboardParams,
  GetLongDistanceLeaderboardParams,
  GetMyStatsParams,
  GetTrackParams,
  ReportManualDistanceParams,
  ReportSessionParams,
  RpcContract,
  RpcName,
  StartSessionParams,
  SubmitManualDistanceParams,
} from '../types/rpc';

const RPC_TIMEOUT_MS = 12_000;
const WAKING_MESSAGE = 'Sto riattivando il servizio, riprova tra un minuto.';

const PG_ERROR_MESSAGES: Record<string, string> = {
  ERR_RATE_LIMIT: 'Troppe richieste in poco tempo. Attendi qualche minuto e riprova.',
  ERR_INVALID_NICKNAME:
    'Nickname non valido: usa 3-20 caratteri (lettere, numeri, spazi, . _ -) senza link o parole vietate.',
  ERR_NICKNAME_TAKEN: 'Questo nickname è già in uso. Scegline un altro.',
  ERR_UNAUTHORIZED: 'Codice di recupero non valido o profilo non trovato.',
  ERR_NOT_FOUND: 'Elemento richiesto non trovato.',
  ERR_SESSION_EXPIRED: 'La sessione ha superato il limite massimo di tempo ed è stata chiusa.',
  ERR_INVALID_QR:
    'Codice QR non valido o non riconosciuto per questo percorso. Inquadra il cartello ufficiale della pista.',
  ERR_INVALID_PACE:
    'Passo non plausibile per la distanza e la modalità scelte. Controlla ore, minuti e secondi.',
  ERR_INVALID_INPUT: 'Dati non validi. Controlla i parametri e riprova.',
  '23505': 'Questo nickname è già in uso. Scegline un altro.',
  '23514': 'Dati non validi. Controlla i parametri e riprova.',
  '22023': 'Dati non validi. Controlla i parametri e riprova.',
  PGRST301: 'Codice di recupero non valido o profilo non trovato.',
};

const WAKING_HTTP_STATUSES = new Set([503, 521, 540]);
const WAKING_PGRST_RE = /^PGRST0\d{2}$/;

export type MockRpcHandler = <K extends RpcName>(
  fn: K,
  params: RpcContract[K]['params'],
) => Promise<RpcContract[K]['result']>;

declare global {
  var __PAL_MOCK_RPC__: MockRpcHandler | undefined;
}

let customFetch: typeof fetch | null = null;

/** Consente ai test di iniettare un trasporto `fetch` personalizzato. */
export function setRpcFetch(fn: typeof fetch | null): void {
  customFetch = fn;
}

export class RpcError extends Error {
  readonly code: string;
  readonly status: number;
  readonly isRetryable: boolean;
  readonly isWaking: boolean;

  constructor(
    message: string,
    opts: { code: string; status: number; isRetryable: boolean; isWaking?: boolean },
  ) {
    super(message);
    this.name = 'RpcError';
    this.code = opts.code;
    this.status = opts.status;
    this.isRetryable = opts.isRetryable;
    this.isWaking = opts.isWaking ?? false;
  }
}

interface PostgrestErrorBody {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

function extractKnownCode(body: PostgrestErrorBody | null): string | null {
  if (!body) return null;
  const haystacks = [body.message, body.code, body.details, body.hint].filter(
    (v): v is string => typeof v === 'string' && v.length > 0,
  );
  for (const text of haystacks) {
    for (const key of Object.keys(PG_ERROR_MESSAGES)) {
      if (text.includes(key)) return key;
    }
    const pgrstMatch = text.match(/PGRST0\d{2}/);
    if (pgrstMatch) return pgrstMatch[0];
  }
  return body.code ?? null;
}

function mapHttpError(status: number, body: PostgrestErrorBody | null): RpcError {
  const code = extractKnownCode(body);
  if (WAKING_HTTP_STATUSES.has(status) || (code !== null && WAKING_PGRST_RE.test(code))) {
    return new RpcError(WAKING_MESSAGE, {
      code: code ?? `HTTP_${status}`,
      status,
      isRetryable: true,
      isWaking: true,
    });
  }
  if (code && PG_ERROR_MESSAGES[code]) {
    return new RpcError(PG_ERROR_MESSAGES[code], {
      code,
      status,
      isRetryable: false,
    });
  }
  if (status >= 500) {
    return new RpcError('Errore temporaneo del server. Riprova tra poco.', {
      code: code ?? `HTTP_${status}`,
      status,
      isRetryable: true,
    });
  }
  return new RpcError('Richiesta non valida. Riprova.', {
    code: code ?? `HTTP_${status}`,
    status,
    isRetryable: false,
  });
}

/**
 * Invoca una funzione RPC Postgres su Supabase REST.
 */
export async function callRpc<K extends RpcName>(
  fn: K,
  params: RpcContract[K]['params'],
): Promise<RpcContract[K]['result']> {
  if (typeof globalThis !== 'undefined' && typeof globalThis.__PAL_MOCK_RPC__ === 'function') {
    return globalThis.__PAL_MOCK_RPC__(fn, params);
  }

  const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
  const url = `${baseUrl}/rest/v1/rpc/${fn}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);
  const fetchImpl = customFetch ?? fetch;

  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      credentials: 'omit',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(params),
    });

    if (!res.ok) {
      let body: PostgrestErrorBody | null = null;
      try {
        body = (await res.json()) as PostgrestErrorBody;
      } catch {
        body = null;
      }
      throw mapHttpError(res.status, body);
    }

    return (await res.json()) as RpcContract[K]['result'];
  } catch (err) {
    if (err instanceof RpcError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new RpcError('Tempo di attesa scaduto. Riprova tra un momento.', {
        code: 'TIMEOUT',
        status: 0,
        isRetryable: true,
      });
    }
    throw new RpcError('Connessione assente o servizio non raggiungibile.', {
      code: 'NETWORK_ERROR',
      status: 0,
      isRetryable: true,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

export const getTrack = (params: GetTrackParams) => callRpc('get_track', params);
export const createProfile = (params: CreateProfileParams) => callRpc('create_profile', params);
export const startSession = (params: StartSessionParams) => callRpc('start_session', params);
export const finishSession = (params: FinishSessionParams) => callRpc('finish_session', params);
export const discardSession = (params: DiscardSessionParams) => callRpc('discard_session', params);
export const getLeaderboard = (params: GetLeaderboardParams) => callRpc('get_leaderboard', params);
export const getMyStats = (params: GetMyStatsParams) => callRpc('get_my_stats', params);
export const deleteProfile = (params: DeleteProfileParams) => callRpc('delete_profile', params);
export const reportSession = (params: ReportSessionParams) => callRpc('report_session', params);
export const publicCounters = () => callRpc('public_counters', {});
export const getCollectiveStats = (params: GetCollectiveStatsParams) =>
  callRpc('get_collective_stats', params);
export const submitManualDistance = (params: SubmitManualDistanceParams) =>
  callRpc('submit_manual_distance', params);
export const deleteManualDistance = (params: DeleteManualDistanceParams) =>
  callRpc('delete_manual_distance', params);
export const getLongDistanceLeaderboard = (params: GetLongDistanceLeaderboardParams) =>
  callRpc('get_long_distance_leaderboard', params);
export const reportManualDistance = (params: ReportManualDistanceParams) =>
  callRpc('report_manual_distance', params);
