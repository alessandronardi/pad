/**
 * Helper puri per le lunghe distanze manuali (5 km, 10 km, Mezza Maratona, Maratona):
 * etichette, conversione h:mm:ss -> ms, validazione passo e data.
 */

import {
  LONG_DISTANCES_M,
  LONG_DISTANCE_MAX_PACE_S_PER_KM,
  LONG_DISTANCE_MIN_PACE_RUN_S_PER_KM,
  LONG_DISTANCE_MIN_PACE_WALK_S_PER_KM,
  type LongDistanceM,
} from '../config';
import { computePaceSecPerKm, formatPace } from './pace';
import type { SessionMode } from '../types/rpc';

export interface LongDistanceOption {
  distanceM: LongDistanceM;
  shortLabel: string;
  fullLabel: string;
}

export const LONG_DISTANCE_OPTIONS: ReadonlyArray<LongDistanceOption> = [
  { distanceM: 5000, shortLabel: '5 km', fullLabel: '5 km' },
  { distanceM: 10000, shortLabel: '10 km', fullLabel: '10 km' },
  { distanceM: 21097, shortLabel: '21,1 km', fullLabel: 'Mezza Maratona (21,1 km)' },
  { distanceM: 42195, shortLabel: '42,2 km', fullLabel: 'Maratona (42,2 km)' },
];

const VALID_DISTANCES = new Set<number>(LONG_DISTANCES_M);

export function isLongDistanceM(value: number): value is LongDistanceM {
  return VALID_DISTANCES.has(value);
}

export function getLongDistanceLabel(distanceM: number, full = false): string {
  const match = LONG_DISTANCE_OPTIONS.find((opt) => opt.distanceM === distanceM);
  if (!match) return `${(distanceM / 1000).toFixed(1).replace('.', ',')} km`;
  return full ? match.fullLabel : match.shortLabel;
}

/**
 * Converte ore, minuti e secondi in millisecondi.
 * Restituisce `null` se i campi sono fuori range o il totale è <= 0.
 */
export function hmsToDurationMs(
  hours: number,
  minutes: number,
  seconds: number,
): number | null {
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    !Number.isInteger(seconds)
  ) {
    return null;
  }
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
    return null;
  }
  const totalSec = hours * 3600 + minutes * 60 + seconds;
  if (totalSec <= 0) return null;
  return totalSec * 1000;
}

/** Formatta una `Date` in `YYYY-MM-DD` usando il fuso locale del browser. */
export function toLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Data minima consentita per l'inserimento manuale (365 giorni fa). */
export function minManualIsoDate(now: Date = new Date()): string {
  const past = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 365);
  return toLocalIsoDate(past);
}

export interface LongDistanceValidationResult {
  ok: boolean;
  error: string | null;
  paceSecPerKm: number | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Valida una prestazione manuale prima dell'invio al server, replicando i limiti SQL.
 */
export function validateLongDistanceEntry(params: {
  distanceM: number;
  mode: SessionMode;
  durationMs: number | null;
  performedOn: string;
  todayIso?: string;
  minIso?: string;
}): LongDistanceValidationResult {
  const { distanceM, mode, durationMs, performedOn } = params;
  const todayIso = params.todayIso ?? toLocalIsoDate();
  const minIso = params.minIso ?? minManualIsoDate();

  if (!isLongDistanceM(distanceM)) {
    return { ok: false, error: 'Seleziona una distanza valida.', paceSecPerKm: null };
  }

  if (durationMs === null || !Number.isFinite(durationMs) || durationMs <= 0) {
    return { ok: false, error: 'Inserisci un tempo valido (ore, minuti e secondi).', paceSecPerKm: null };
  }

  const pace = computePaceSecPerKm(durationMs, distanceM);
  if (pace === null) {
    return { ok: false, error: 'Tempo non valido.', paceSecPerKm: null };
  }

  if (!ISO_DATE_RE.test(performedOn)) {
    return { ok: false, error: 'Inserisci una data valida.', paceSecPerKm: pace };
  }
  if (performedOn > todayIso) {
    return { ok: false, error: 'La data non può essere nel futuro.', paceSecPerKm: pace };
  }
  if (performedOn < minIso) {
    return {
      ok: false,
      error: 'Puoi inserire solo prestazioni degli ultimi 12 mesi.',
      paceSecPerKm: pace,
    };
  }

  const minPace =
    mode === 'run'
      ? LONG_DISTANCE_MIN_PACE_RUN_S_PER_KM
      : LONG_DISTANCE_MIN_PACE_WALK_S_PER_KM;

  if (pace < minPace) {
    return {
      ok: false,
      error: `Passo troppo veloce (${formatPace(pace)}): il minimo plausibile per ${
        mode === 'run' ? 'corsa' : 'camminata'
      } è ${formatPace(minPace)}.`,
      paceSecPerKm: pace,
    };
  }

  if (pace > LONG_DISTANCE_MAX_PACE_S_PER_KM) {
    return {
      ok: false,
      error: `Passo troppo lento (${formatPace(pace)}): controlla ore e minuti inseriti.`,
      paceSecPerKm: pace,
    };
  }

  return { ok: true, error: null, paceSecPerKm: pace };
}
