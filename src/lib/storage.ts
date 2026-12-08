/**
 * Helper sicuri per `localStorage` con prefisso `pal_v1_`.
 * Non usa mai cookie (`document.cookie`) e gestisce in sicurezza SSR o modalità privata.
 */

import { COUNTDOWN_OPTIONS, DEFAULT_COUNTDOWN_S } from '../config';
import type { SessionMode, TrackInfo } from '../types/rpc';
import { sanitizePacerConfig, type PacerConfig } from './pacer';

export const STORAGE_PREFIX = 'pal_v1_';

const KEYS = {
  profile: `${STORAGE_PREFIX}profile`,
  timer: `${STORAGE_PREFIX}active_timer`,
  finishQueue: `${STORAGE_PREFIX}finish_queue`,
  countdownSec: `${STORAGE_PREFIX}countdown_sec`,
  trackPrefix: `${STORAGE_PREFIX}track_`,
} as const;

export interface StoredProfile {
  nickname: string;
  secret: string;
}

export type TimerKind = 'qr' | 'free';

export interface ActiveTimerState {
  sessionId: string;
  trackId: string;
  mode: SessionMode;
  lapsTarget: number;
  startedAtClientMs: number;
  splitsMs: number[];
  pendingStopAtClientMs: number | null;
  countdownSec?: number;
  /** 'qr' (default) per sessioni ufficiali con QR, 'free' per allenamento libero locale. */
  kind?: TimerKind;
  /** Lepre virtuale opzionale attiva durante la sessione. */
  pacer?: PacerConfig;
}

export interface QueuedFinishItem {
  secret: string;
  session_id: string;
  client_duration_ms: number;
  splits_ms: number[] | null;
  qr_token: string;
  queued_at_ms: number;
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string): T | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeKey(key: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignora errori in modalità privata o storage bloccato
  }
}

export function getStoredProfile(): StoredProfile | null {
  const data = readJson<Partial<StoredProfile>>(KEYS.profile);
  if (!data || typeof data.nickname !== 'string' || typeof data.secret !== 'string') {
    return null;
  }
  return { nickname: data.nickname, secret: data.secret };
}

export function saveStoredProfile(profile: StoredProfile): boolean {
  return writeJson(KEYS.profile, profile);
}

export function clearStoredProfile(): void {
  removeKey(KEYS.profile);
}

export function getStoredTimerState(): ActiveTimerState | null {
  const data = readJson<Partial<ActiveTimerState>>(KEYS.timer);
  if (
    !data ||
    typeof data.sessionId !== 'string' ||
    typeof data.trackId !== 'string' ||
    (data.mode !== 'run' && data.mode !== 'walk') ||
    typeof data.lapsTarget !== 'number' ||
    typeof data.startedAtClientMs !== 'number'
  ) {
    return null;
  }
  const kind: TimerKind | undefined =
    data.kind === 'free' ? 'free' : data.kind === 'qr' ? 'qr' : undefined;
  const pacer = sanitizePacerConfig(data.pacer);

  return {
    sessionId: data.sessionId,
    trackId: data.trackId,
    mode: data.mode,
    lapsTarget: data.lapsTarget,
    startedAtClientMs: data.startedAtClientMs,
    splitsMs: Array.isArray(data.splitsMs)
      ? data.splitsMs.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
      : [],
    pendingStopAtClientMs:
      typeof data.pendingStopAtClientMs === 'number' && Number.isFinite(data.pendingStopAtClientMs)
        ? data.pendingStopAtClientMs
        : null,
    ...(typeof data.countdownSec === 'number' && Number.isFinite(data.countdownSec)
      ? { countdownSec: data.countdownSec }
      : {}),
    ...(kind ? { kind } : {}),
    ...(pacer ? { pacer } : {}),
  };
}

export function saveStoredTimerState(state: ActiveTimerState): boolean {
  return writeJson(KEYS.timer, state);
}

export function clearStoredTimerState(): void {
  removeKey(KEYS.timer);
}

export function getStoredCountdownSec(): number {
  const value = readJson<unknown>(KEYS.countdownSec);
  if (typeof value === 'number' && COUNTDOWN_OPTIONS.includes(value)) {
    return value;
  }
  return DEFAULT_COUNTDOWN_S;
}

export function saveStoredCountdownSec(sec: number): boolean {
  return writeJson(KEYS.countdownSec, sec);
}

export function getStoredFinishQueue(): QueuedFinishItem[] {
  const data = readJson<unknown>(KEYS.finishQueue);
  if (!Array.isArray(data)) return [];
  return data.filter((item): item is QueuedFinishItem => {
    if (!item || typeof item !== 'object') return false;
    const candidate = item as Partial<QueuedFinishItem>;
    return (
      typeof candidate.secret === 'string' &&
      typeof candidate.session_id === 'string' &&
      typeof candidate.client_duration_ms === 'number' &&
      typeof candidate.qr_token === 'string' &&
      typeof candidate.queued_at_ms === 'number' &&
      (candidate.splits_ms === null ||
        candidate.splits_ms === undefined ||
        Array.isArray(candidate.splits_ms))
    );
  });
}

export function saveStoredFinishQueue(items: QueuedFinishItem[]): boolean {
  if (items.length === 0) {
    removeKey(KEYS.finishQueue);
    return true;
  }
  return writeJson(KEYS.finishQueue, items);
}

export function clearStoredFinishQueue(): void {
  removeKey(KEYS.finishQueue);
}

export function getCachedTrackInfo(trackId: string): TrackInfo | null {
  const data = readJson<Partial<TrackInfo>>(`${KEYS.trackPrefix}${trackId}`);
  if (
    !data ||
    typeof data.id !== 'string' ||
    typeof data.name !== 'string' ||
    typeof data.lap_length_m !== 'number'
  ) {
    return null;
  }
  return data as TrackInfo;
}

export function saveCachedTrackInfo(track: TrackInfo): boolean {
  return writeJson(`${KEYS.trackPrefix}${track.id}`, track);
}

/**
 * Rimuove tutti i dati dell'app dal localStorage (usato durante l'eliminazione profilo).
 */
export function clearAllPalStorage(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    clearStoredProfile();
    clearStoredTimerState();
    clearStoredFinishQueue();
  }
}
