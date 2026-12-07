/**
 * Motore cronometro basato su timestamp (`Date.now() - startedAtClientMs`).
 * Persiste lo stato in `localStorage` così blocco schermo o ricaricamento non perdono il tempo trascorso.
 */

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
): ActiveTimerState {
  const state: ActiveTimerState = {
    sessionId,
    trackId,
    mode,
    lapsTarget,
    startedAtClientMs,
    splitsMs: [],
    pendingStopAtClientMs: null,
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
 * Registra il passaggio di un giro come tempo cumulativo dall'avvio (in ms).
 */
export function recordLapSplit(now: number = Date.now()): LapSplitResult | null {
  const current = getStoredTimerState();
  if (!current || current.pendingStopAtClientMs !== null) {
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
 * Congela il cronometro all'istante `now` durante la finestra di annullamento di 5 secondi.
 */
export function requestStop(now: number = Date.now()): ActiveTimerState | null {
  const current = getStoredTimerState();
  if (!current) return null;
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
