/**
 * Funzioni pure di analisi locale sulle attività:
 * - Analisi intertempi per giro (veloce, lento, media, scarto)
 * - Volume settimanale in giri e distanza stimata
 * - Calendario della costanza (matrice 12 settimane + settimane consecutive)
 * - Avanzamento dell'obiettivo settimanale personale
 */

import { computePaceSecPerKm } from './pace';
import type { LocalActivityEntry, WeeklyGoal } from './local-log';

export interface LapSplitItem {
  lapNumber: number;
  durationMs: number;
  cumulativeMs: number;
  paceSecPerKm: number | null;
}

export interface LapSplitsAnalysis {
  laps: LapSplitItem[];
  fastest: LapSplitItem;
  slowest: LapSplitItem;
  averageMs: number;
  averagePaceSecPerKm: number | null;
  spreadMs: number;
  /** True quando sono presenti tutti i giri previsti (compreso l'ultimo giro fino allo STOP). */
  isComplete: boolean;
}

export interface WeeklyVolumeBucket {
  weekStartKey: string;
  label: string;
  laps: number;
  distanceM: number;
  sessionsCount: number;
  isCurrentWeek: boolean;
}

export interface WeeklyVolumeSummary {
  weeks: WeeklyVolumeBucket[];
  totalLaps: number;
  totalDistanceM: number;
  maxLaps: number;
  maxDistanceM: number;
}

export interface ConsistencyDayCell {
  dateKey: string;
  label: string;
  sessionsCount: number;
  laps: number;
  distanceM: number;
  level: 0 | 1 | 2 | 3;
  isToday: boolean;
  isFuture: boolean;
}

export interface ConsistencyCalendarSummary {
  /** Matrice di `weeksCount` colonne (settimane lun–dom), ciascuna con 7 giorni. */
  weeks: ConsistencyDayCell[][];
  activeDays30d: number;
  activeDaysInRange: number;
  currentWeekStreak: number;
  bestWeekStreak: number;
  currentWeekActive: boolean;
}

export interface WeeklyGoalProgress {
  metric: WeeklyGoal['metric'];
  current: number;
  target: number;
  percent: number;
  remaining: number;
  reached: boolean;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const shortDateFmt = new Intl.DateTimeFormat('it-IT', {
  day: '2-digit',
  month: 'short',
});

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Chiave calendario locale `YYYY-MM-DD`.
 */
export function toLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Restituisce il lunedì alle 00:00:00 locali della settimana di `date`.
 */
export function startOfIsoWeekLocal(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay(); // 0 = dom, 1 = lun, ... 6 = sab
  const diffToMonday = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diffToMonday);
  return copy;
}

function addLocalDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function isCountableActivity(entry: LocalActivityEntry): boolean {
  return entry.status === 'valid' || entry.status === 'unverified';
}

/**
 * Calcola giro più veloce, giro più lento, media e singoli intertempi di una sessione.
 * Restituisce `null` se non sono stati registrati intertempi validi.
 */
export function analyzeLapSplits(
  splitsMs: number[] | null | undefined,
  durationMs: number,
  lapsTarget: number | null,
  lapLengthM: number,
): LapSplitsAnalysis | null {
  if (!splitsMs || splitsMs.length === 0 || !Number.isFinite(durationMs) || durationMs <= 0) {
    return null;
  }

  const validSplits: number[] = [];
  let prev = 0;
  for (const ms of splitsMs) {
    if (typeof ms === 'number' && Number.isFinite(ms) && ms > prev) {
      validSplits.push(ms);
      prev = ms;
    }
  }
  if (validSplits.length === 0) return null;

  const laps: LapSplitItem[] = [];
  let cursor = 0;

  for (let i = 0; i < validSplits.length; i++) {
    const cum = validSplits[i];
    const lapDur = cum - cursor;
    laps.push({
      lapNumber: i + 1,
      durationMs: lapDur,
      cumulativeMs: cum,
      paceSecPerKm: computePaceSecPerKm(lapDur, lapLengthM),
    });
    cursor = cum;
  }

  // Aggiunge l'ultimo giro (dall'ultimo split allo STOP) solo se corrisponde effettivamente a 1 singolo giro:
  // - in una sessione a giri prefissati, quando mancano esattamente 1 giro (`validSplits.length === lapsTarget - 1`)
  // - in una sessione libera (`lapsTarget === null`) se `durationMs > cursor`.
  const shouldAppendFinalLap =
    durationMs > cursor &&
    (lapsTarget === null || validSplits.length === lapsTarget - 1);

  if (shouldAppendFinalLap) {
    const finalLapDur = durationMs - cursor;
    laps.push({
      lapNumber: laps.length + 1,
      durationMs: finalLapDur,
      cumulativeMs: durationMs,
      paceSecPerKm: computePaceSecPerKm(finalLapDur, lapLengthM),
    });
  }

  if (laps.length === 0) return null;

  let fastest = laps[0];
  let slowest = laps[0];
  let total = 0;

  for (const lap of laps) {
    total += lap.durationMs;
    if (lap.durationMs < fastest.durationMs) fastest = lap;
    if (lap.durationMs > slowest.durationMs) slowest = lap;
  }

  const averageMs = Math.round(total / laps.length);
  const isComplete = lapsTarget === null ? true : laps.length >= lapsTarget;

  return {
    laps,
    fastest,
    slowest,
    averageMs,
    averagePaceSecPerKm: computePaceSecPerKm(averageMs, lapLengthM),
    spreadMs: slowest.durationMs - fastest.durationMs,
    isComplete,
  };
}

/**
 * Aggrega il volume settimanale (giri e distanza stimata in metri) sulle ultime `weeksCount` settimane.
 */
export function computeWeeklyVolume(
  activities: LocalActivityEntry[],
  weeksCount = 8,
  now: Date = new Date(),
): WeeklyVolumeSummary {
  const safeWeeks = Math.max(1, Math.min(24, Math.round(weeksCount)));
  const currentMonday = startOfIsoWeekLocal(now);

  const buckets: WeeklyVolumeBucket[] = [];
  const byWeekKey = new Map<string, WeeklyVolumeBucket>();

  for (let i = safeWeeks - 1; i >= 0; i--) {
    const monday = addLocalDays(currentMonday, -i * 7);
    const key = toLocalDateKey(monday);
    const bucket: WeeklyVolumeBucket = {
      weekStartKey: key,
      label: shortDateFmt.format(monday),
      laps: 0,
      distanceM: 0,
      sessionsCount: 0,
      isCurrentWeek: i === 0,
    };
    buckets.push(bucket);
    byWeekKey.set(key, bucket);
  }

  for (const entry of activities) {
    if (!isCountableActivity(entry)) continue;
    const dt = new Date(entry.completedAt);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toLocalDateKey(startOfIsoWeekLocal(dt));
    const bucket = byWeekKey.get(key);
    if (!bucket) continue;
    bucket.laps += entry.laps ?? 0;
    bucket.distanceM += entry.distanceM;
    bucket.sessionsCount += 1;
  }

  let totalLaps = 0;
  let totalDistanceM = 0;
  let maxLaps = 0;
  let maxDistanceM = 0;

  for (const b of buckets) {
    totalLaps += b.laps;
    totalDistanceM += b.distanceM;
    if (b.laps > maxLaps) maxLaps = b.laps;
    if (b.distanceM > maxDistanceM) maxDistanceM = b.distanceM;
  }

  return {
    weeks: buckets,
    totalLaps,
    totalDistanceM,
    maxLaps,
    maxDistanceM,
  };
}

function intensityLevel(laps: number, distanceM: number, sessionsCount: number): 0 | 1 | 2 | 3 {
  if (sessionsCount <= 0) return 0;
  if (laps >= 10 || distanceM >= 3000) return 3;
  if (laps >= 5 || distanceM >= 1500) return 2;
  return 1;
}

/**
 * Costruisce la matrice di costanza (ultime `weeksCount` settimane × 7 giorni) e calcola
 * giorni attivi e serie di settimane consecutive.
 */
export function computeConsistencyCalendar(
  activities: LocalActivityEntry[],
  weeksCount = 12,
  now: Date = new Date(),
): ConsistencyCalendarSummary {
  const safeWeeks = Math.max(4, Math.min(24, Math.round(weeksCount)));
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDateKey(todayStart);
  const currentMonday = startOfIsoWeekLocal(todayStart);

  const dayTotals = new Map<string, { sessionsCount: number; laps: number; distanceM: number }>();
  const activeWeekMondays = new Set<number>();
  const thirtyDaysAgo = addLocalDays(todayStart, -29);
  const activeDays30dSet = new Set<string>();

  for (const entry of activities) {
    if (!isCountableActivity(entry)) continue;
    const dt = new Date(entry.completedAt);
    if (Number.isNaN(dt.getTime())) continue;
    const dayDate = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
    const dKey = toLocalDateKey(dayDate);

    const prev = dayTotals.get(dKey) ?? { sessionsCount: 0, laps: 0, distanceM: 0 };
    prev.sessionsCount += 1;
    prev.laps += entry.laps ?? 0;
    prev.distanceM += entry.distanceM;
    dayTotals.set(dKey, prev);

    if (dayDate >= thirtyDaysAgo && dayDate <= todayStart) {
      activeDays30dSet.add(dKey);
    }

    const weekMonday = startOfIsoWeekLocal(dayDate);
    activeWeekMondays.add(
      Math.round(Date.UTC(weekMonday.getFullYear(), weekMonday.getMonth(), weekMonday.getDate()) / (7 * MS_PER_DAY)),
    );
  }

  const weeks: ConsistencyDayCell[][] = [];
  let activeDaysInRange = 0;

  for (let w = safeWeeks - 1; w >= 0; w--) {
    const weekStart = addLocalDays(currentMonday, -w * 7);
    const col: ConsistencyDayCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cellDate = addLocalDays(weekStart, d);
      const dateKey = toLocalDateKey(cellDate);
      const isFuture = cellDate > todayStart;
      const tot = dayTotals.get(dateKey);
      const sessionsCount = isFuture ? 0 : (tot?.sessionsCount ?? 0);
      const laps = isFuture ? 0 : (tot?.laps ?? 0);
      const distanceM = isFuture ? 0 : (tot?.distanceM ?? 0);
      if (sessionsCount > 0) {
        activeDaysInRange += 1;
      }
      col.push({
        dateKey,
        label: shortDateFmt.format(cellDate),
        sessionsCount,
        laps,
        distanceM,
        level: intensityLevel(laps, distanceM, sessionsCount),
        isToday: dateKey === todayKey,
        isFuture,
      });
    }
    weeks.push(col);
  }

  // Calcolo serie di settimane consecutive (attuali e record) usando indice intero di settimana ISO
  const currentWeekIdx = Math.round(
    Date.UTC(currentMonday.getFullYear(), currentMonday.getMonth(), currentMonday.getDate()) /
      (7 * MS_PER_DAY),
  );
  const currentWeekActive = activeWeekMondays.has(currentWeekIdx);

  let currentWeekStreak = 0;
  let cursorWeek = currentWeekActive ? currentWeekIdx : currentWeekIdx - 1;
  while (activeWeekMondays.has(cursorWeek)) {
    currentWeekStreak += 1;
    cursorWeek -= 1;
  }

  const sortedWeeks = Array.from(activeWeekMondays).sort((a, b) => a - b);
  let bestWeekStreak = 0;
  let running = 0;
  let prevWeek: number | null = null;
  for (const wk of sortedWeeks) {
    if (prevWeek !== null && wk === prevWeek + 1) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestWeekStreak) bestWeekStreak = running;
    prevWeek = wk;
  }

  return {
    weeks,
    activeDays30d: activeDays30dSet.size,
    activeDaysInRange,
    currentWeekStreak,
    bestWeekStreak,
    currentWeekActive,
  };
}

/**
 * Calcola il progresso dell'utente rispetto al proprio obiettivo settimanale nella settimana corrente.
 */
export function computeWeeklyGoalProgress(
  activities: LocalActivityEntry[],
  goal: WeeklyGoal,
  now: Date = new Date(),
): WeeklyGoalProgress {
  const currentWeekKey = toLocalDateKey(startOfIsoWeekLocal(now));

  let laps = 0;
  let distanceM = 0;
  const activeDays = new Set<string>();

  for (const entry of activities) {
    if (!isCountableActivity(entry)) continue;
    const dt = new Date(entry.completedAt);
    if (Number.isNaN(dt.getTime())) continue;
    if (toLocalDateKey(startOfIsoWeekLocal(dt)) !== currentWeekKey) continue;

    laps += entry.laps ?? 0;
    distanceM += entry.distanceM;
    activeDays.add(toLocalDateKey(dt));
  }

  const rawCurrent =
    goal.metric === 'laps'
      ? laps
      : goal.metric === 'km'
        ? Math.round((distanceM / 1000) * 10) / 10
        : activeDays.size;

  const percent = Math.min(100, Math.round((rawCurrent / goal.target) * 100));
  const remaining = Math.max(
    0,
    goal.metric === 'km'
      ? Math.round((goal.target - rawCurrent) * 10) / 10
      : goal.target - rawCurrent,
  );

  return {
    metric: goal.metric,
    current: rawCurrent,
    target: goal.target,
    percent,
    remaining,
    reached: rawCurrent >= goal.target,
  };
}
