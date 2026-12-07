/**
 * Motore cronometro basato su timestamp (`Date.now() - startedAtClientMs`).
 * Persiste lo stato in `localStorage` così blocco schermo o ricaricamento non perdono il tempo trascorso.
 */

import { STOP_QR_WINDOW_MS } from '../config';
import type { SessionMode } from '../types/rpc';
import {
  clearStoredTimerState,
  getStoredTimerState,
  saveStoredTimerState,
  type ActiveTimerState,
} from './storage';

export type { ActiveTimerState };

export interface LapSplitResult {
  state: ActiveTimerState;
  lapCount: number;
  splitMs: number;
}

/**
 * Avvia una nuova sessione cronometro e la salva subito in `localStorage`.
 */
export function startTimer(
  sessionId: string,
  trackId: string,
  mode: SessionMode,
  lapsTarget: number,
  startedAtClientMs: number = Date.now(),
  countdownSec?: number,
): ActiveTimerState {
  const state: ActiveTimerState = {
    sessionId,
    trackId,
    mode,
    lapsTarget,
    startedAtClientMs,
    splitsMs: [],
    pendingStopAtClientMs: null,
    ...(countdownSec !== undefined ? { countdownSec } : {}),
  };
  saveStoredTimerState(state);
  return state;
}

/**
 * Restituisce lo stato attivo salvato in `localStorage`, se presente.
 */
export function getTimerState(): ActiveTimerState | null {
  return getStoredTimerState();
}

/**
 * Calcola il tempo trascorso in millisecondi.
 * Se lo stop è in attesa di conferma, usa il timestamp congelato `pendingStopAtClientMs`.
 */
export function getElapsedMs(state: ActiveTimerState, now: number = Date.now()): number {
  const endMs = state.pendingStopAtClientMs ?? now;
  return Math.max(0, endMs - state.startedAtClientMs);
}

/**
 * Indica se la sessione è ancora nella fase di conto alla rovescia iniziale.
 */
export function isInCountdown(state: ActiveTimerState, now: number = Date.now()): boolean {
  return now < state.startedAtClientMs;
}

/**
 * Restituisce i millisecondi rimanenti del conto alla rovescia iniziale (0 se già partito).
 */
export function getCountdownRemainingMs(state: ActiveTimerState, now: number = Date.now()): number {
  return Math.max(0, state.startedAtClientMs - now);
}

/**
 * Indica se è consentito registrare un nuovo passaggio giro (GIRO).
 * Bloccato durante il countdown, con stop congelato, per sessioni da 1 giro o sull'ultimo giro.
 */
export function canRecordLapSplit(state: ActiveTimerState, now: number = Date.now()): boolean {
  return (
    !isInCountdown(state, now) &&
    state.pendingStopAtClientMs === null &&
    state.lapsTarget > 1 &&
    state.splitsMs.length < state.lapsTarget - 1
  );
}

/**
 * Registra il passaggio di un giro come tempo cumulativo dall'avvio (in ms).
 */
export function recordLapSplit(now: number = Date.now()): LapSplitResult | null {
  const current = getStoredTimerState();
  if (!current || !canRecordLapSplit(current, now)) {
    return null;
  }
  const splitMs = Math.max(0, now - current.startedAtClientMs);
  const next: ActiveTimerState = {
    ...current,
    splitsMs: [...current.splitsMs, splitMs],
  };
  saveStoredTimerState(next);
  return {
    state: next,
    lapCount: next.splitsMs.length,
    splitMs,
  };
}

/**
 * Congela il cronometro all'istante `now` durante la finestra di validazione QR dello stop.
 */
export function requestStop(now: number = Date.now()): ActiveTimerState | null {
  const current = getStoredTimerState();
  if (!current || isInCountdown(current, now)) return null;
  if (current.pendingStopAtClientMs !== null) {
    return current;
  }
  const next: ActiveTimerState = {
    ...current,
    pendingStopAtClientMs: now,
  };
  saveStoredTimerState(next);
  return next;
}

/**
 * Restituisce i millisecondi rimanenti nella finestra di validazione QR dopo la pressione di STOP.
 */
export function getStopValidationRemainingMs(
  state: ActiveTimerState,
  windowMs: number = STOP_QR_WINDOW_MS,
  now: number = Date.now(),
): number {
  if (state.pendingStopAtClientMs === null) {
    return 0;
  }
  return Math.max(0, state.pendingStopAtClientMs + windowMs - now);
}

/**
 * Se la finestra di validazione QR dello stop è scaduta, scongela il cronometro (ripresa dal tempo reale).
 */
export function expirePendingStop(
  windowMs: number = STOP_QR_WINDOW_MS,
  now: number = Date.now(),
): { expired: boolean; state: ActiveTimerState | null } {
  const current = getStoredTimerState();
  if (!current) {
    return { expired: false, state: null };
  }
  if (current.pendingStopAtClientMs !== null && now - current.pendingStopAtClientMs >= windowMs) {
    const next: ActiveTimerState = {
      ...current,
      pendingStopAtClientMs: null,
    };
    saveStoredTimerState(next);
    return { expired: true, state: next };
  }
  return { expired: false, state: current };
}

/**
 * Annulla lo stop in sospeso e riprende il cronometro senza perdere i secondi nel frattempo trascorsi.
 */
export function cancelStop(): ActiveTimerState | null {
  const current = getStoredTimerState();
  if (!current) return null;
  if (current.pendingStopAtClientMs === null) {
    return current;
  }
  const next: ActiveTimerState = {
    ...current,
    pendingStopAtClientMs: null,
  };
  saveStoredTimerState(next);
  return next;
}

/**
 * Rimuove la sessione attiva dal `localStorage`.
 */
export function clearTimer(): void {
  clearStoredTimerState();
}
