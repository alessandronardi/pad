/**
 * Logica pura della Lepre virtuale (Ghost Pacer):
 * - Confronto contro il Personal Best locale su stessa modalità e giri
 * - Confronto contro un passo target (min:sec /km)
 * - Calcolo delta live e al passaggio giro (- in anticipo, + in ritardo)
 */

import type { SessionMode } from '../types/rpc';
import type { LocalActivityEntry } from './local-log';
import { formatDuration, formatPace } from './pace';

export type PacerKind = 'pb' | 'pace';

export interface PacerConfig {
  kind: PacerKind;
  /** Durata attesa di un singolo giro in millisecondi. */
  lapMs: number;
  /** Durata totale attesa (presente per PB o sessioni a giri prefissati). */
  targetTotalMs?: number;
  /** Passo target in secondi/km (presente per kind === 'pace'). */
  paceSecPerKm?: number;
  /** Etichetta leggibile mostrata in UI. */
  label: string;
}

export interface PacerLiveStatus {
  /** Delta dell'ultimo passaggio giro rispetto alla lepre (< 0 = in anticipo, > 0 = in ritardo). */
  lastSplitDeltaMs: number | null;
  /** Numero di giri completati usati per `lastSplitDeltaMs`. */
  lastSplitLapCount: number;
  /** Giro teorico su cui si trova la lepre in questo istante (es. 1.45). */
  virtualLapPosition: number;
  /** Percentuale di avanzamento della lepre sul percorso (0..100), null se giri aperti. */
  virtualProgressPct: number | null;
  /** Tempo atteso dalla lepre al termine del giro corrente. */
  currentLapTargetCumulativeMs: number;
  /** Stato qualitativo rispetto alla lepre sull'ultimo passaggio o proiezione. */
  ahead: boolean | null;
}

/**
 * Cerca il miglior tempo locale valido (Personal Best) per la coppia modalità + giri.
 */
export function findLocalPersonalBestMs(
  activities: LocalActivityEntry[],
  mode: SessionMode,
  lapsTarget: number,
): number | null {
  let best: number | null = null;
  for (const entry of activities) {
    if (entry.mode !== mode) continue;
    if (entry.laps !== lapsTarget) continue;
    if (entry.status !== 'valid') continue;
    if (entry.durationMs <= 0) continue;
    if (best === null || entry.durationMs < best) {
      best = entry.durationMs;
    }
  }
  return best;
}

/**
 * Crea una configurazione lepre basata sul Personal Best su `lapsTarget` giri.
 */
export function createPbPacer(pbDurationMs: number, lapsTarget: number): PacerConfig {
  const safeLaps = Math.max(1, Math.round(lapsTarget));
  const lapMs = Math.max(1000, Math.round(pbDurationMs / safeLaps));
  return {
    kind: 'pb',
    lapMs,
    targetTotalMs: Math.round(pbDurationMs),
    label: `Record personale (${formatDuration(pbDurationMs, true)})`,
  };
}

/**
 * Crea una configurazione lepre basata su un passo target in secondi/km.
 */
export function createPacePacer(
  paceSecPerKm: number,
  lapLengthM: number,
  lapsTarget?: number | null,
): PacerConfig {
  const clampedPace = Math.max(150, Math.min(1200, Math.round(paceSecPerKm)));
  const lapMs = Math.max(1000, Math.round(clampedPace * lapLengthM));
  const targetTotalMs =
    lapsTarget && lapsTarget > 0 ? Math.round(lapMs * lapsTarget) : undefined;
  return {
    kind: 'pace',
    lapMs,
    ...(targetTotalMs !== undefined ? { targetTotalMs } : {}),
    paceSecPerKm: clampedPace,
    label: `Passo ${formatPace(clampedPace)}`,
  };
}

/**
 * Valida una configurazione lepre letta da storage.
 */
export function sanitizePacerConfig(input: unknown): PacerConfig | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Partial<PacerConfig>;
  if (
    (raw.kind !== 'pb' && raw.kind !== 'pace') ||
    typeof raw.lapMs !== 'number' ||
    !Number.isFinite(raw.lapMs) ||
    raw.lapMs <= 0 ||
    typeof raw.label !== 'string' ||
    raw.label.trim() === ''
  ) {
    return undefined;
  }
  return {
    kind: raw.kind,
    lapMs: Math.round(raw.lapMs),
    ...(typeof raw.targetTotalMs === 'number' && Number.isFinite(raw.targetTotalMs) && raw.targetTotalMs > 0
      ? { targetTotalMs: Math.round(raw.targetTotalMs) }
      : {}),
    ...(typeof raw.paceSecPerKm === 'number' && Number.isFinite(raw.paceSecPerKm) && raw.paceSecPerKm > 0
      ? { paceSecPerKm: Math.round(raw.paceSecPerKm) }
      : {}),
    label: raw.label.trim(),
  };
}

/**
 * Calcola lo stato istantaneo della lepre virtuale durante il cronometro.
 */
export function computePacerStatus(
  pacer: PacerConfig,
  elapsedMs: number,
  splitsMs: number[],
  lapsTarget: number | null,
): PacerLiveStatus {
  const safeElapsed = Math.max(0, elapsedMs);
  const completedLaps = splitsMs.length;

  let lastSplitDeltaMs: number | null = null;
  if (completedLaps > 0) {
    const actualSplitMs = splitsMs[completedLaps - 1];
    const expectedSplitMs = Math.round(pacer.lapMs * completedLaps);
    lastSplitDeltaMs = Math.round(actualSplitMs - expectedSplitMs);
  }

  const virtualLapPosition = safeElapsed / pacer.lapMs;
  const virtualProgressPct =
    lapsTarget && lapsTarget > 0
      ? Math.max(0, Math.min(100, Math.round((virtualLapPosition / lapsTarget) * 100)))
      : null;

  const currentLapTargetCumulativeMs = Math.round(pacer.lapMs * (completedLaps + 1));

  // Se c'è almeno uno split, usa il delta dell'ultimo passaggio; altrimenti confronta il giro corrente
  let ahead: boolean | null = null;
  if (lastSplitDeltaMs !== null) {
    ahead = lastSplitDeltaMs <= 0;
  } else if (safeElapsed > currentLapTargetCumulativeMs) {
    ahead = false;
  }

  return {
    lastSplitDeltaMs,
    lastSplitLapCount: completedLaps,
    virtualLapPosition,
    virtualProgressPct,
    currentLapTargetCumulativeMs,
    ahead,
  };
}

/**
 * Formatta un delta in ms rispetto alla lepre: es. `-3 s`, `+5 s`, `0 s`, `-1:04`.
 */
export function formatPacerDelta(deltaMs: number): string {
  if (!Number.isFinite(deltaMs)) return '0 s';
  const totalSec = Math.round(deltaMs / 1000);
  if (totalSec === 0) return '0 s';
  const sign = totalSec < 0 ? '-' : '+';
  const absSec = Math.abs(totalSec);
  if (absSec < 60) {
    return `${sign}${absSec} s`;
  }
  const mins = Math.floor(absSec / 60);
  const secs = absSec % 60;
  return `${sign}${mins}:${String(secs).padStart(2, '0')}`;
}
