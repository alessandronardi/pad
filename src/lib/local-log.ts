/**
 * Registro locale illimitato delle attività, micro-diario post-corsa, obiettivi settimanali
 * ed esportazione/importazione di backup JSON.
 *
 * Tutti i dati risiedono solo in `localStorage` con prefisso `pal_v1_` e vengono eliminati
 * automaticamente da `clearAllPalStorage()` quando l'utente cancella il profilo.
 */

import { equivalentDistanceM } from './pace';
import { STORAGE_PREFIX } from './storage';
import type { SessionMode, SessionStatus, SessionSummary } from '../types/rpc';

const KEYS = {
  activityLog: `${STORAGE_PREFIX}activity_log`,
  weeklyGoal: `${STORAGE_PREFIX}weekly_goal`,
} as const;

export const BACKUP_SCHEMA = 'pal_local_backup_v1' as const;
export const MAX_DIARY_NOTE_LENGTH = 120;

export type EffortLevel = 1 | 2 | 3 | 4 | 5;

export type DiaryTag =
  | 'fresco'
  | 'caldo'
  | 'asciutto'
  | 'umido'
  | 'mattina'
  | 'sera';

export const DIARY_TAGS: ReadonlyArray<{ id: DiaryTag; label: string }> = [
  { id: 'mattina', label: 'Mattina' },
  { id: 'sera', label: 'Sera' },
  { id: 'fresco', label: 'Fresco' },
  { id: 'caldo', label: 'Caldo' },
  { id: 'asciutto', label: 'Fondo asciutto' },
  { id: 'umido', label: 'Fondo umido' },
];

export const EFFORT_OPTIONS: ReadonlyArray<{ level: EffortLevel; label: string }> = [
  { level: 1, label: 'Molto facile' },
  { level: 2, label: 'Facile' },
  { level: 3, label: 'Medio' },
  { level: 4, label: 'Impegnativo' },
  { level: 5, label: 'Al massimo' },
];

export interface ActivityDiary {
  effort?: EffortLevel;
  tags?: DiaryTag[];
  note?: string;
  updatedAt: string;
}

export type ActivitySource = 'qr_session' | 'free_run' | 'manual_distance';

export interface LocalActivityEntry {
  /** Coincide con `session_id` per le sessioni salvate sul server, o un ID locale per le attività libere. */
  id: string;
  trackId: string;
  source: ActivitySource;
  mode: SessionMode;
  /** Numero di giri completati (null per eventuali lunghe distanze espresse solo in km). */
  laps: number | null;
  /** Distanza stimata o ufficiale in metri. */
  distanceM: number;
  durationMs: number;
  /** Intertempi cumulativi in ms al passaggio giro, se registrati. */
  splitsMs: number[] | null;
  /** Timestamp ISO di fine sessione. */
  completedAt: string;
  status: SessionStatus;
  /** Micro-diario facoltativo salvato esclusivamente sul dispositivo. */
  diary?: ActivityDiary;
}

export type WeeklyGoalMetric = 'laps' | 'km' | 'days';

export interface WeeklyGoal {
  metric: WeeklyGoalMetric;
  target: number;
}

export interface LocalBackupPayload {
  schema: typeof BACKUP_SCHEMA;
  exportedAt: string;
  nickname: string;
  goal: WeeklyGoal | null;
  activities: LocalActivityEntry[];
}

export interface ImportBackupResult {
  importedCount: number;
  totalCount: number;
  goalRestored: boolean;
}

const VALID_MODES = new Set<SessionMode>(['run', 'walk']);
const VALID_SOURCES = new Set<ActivitySource>(['qr_session', 'free_run', 'manual_distance']);
const VALID_STATUSES = new Set<SessionStatus>([
  'running',
  'valid',
  'unverified',
  'flagged',
  'removed',
  'abandoned',
]);
const VALID_TAGS = new Set<DiaryTag>(DIARY_TAGS.map((t) => t.id));
const VALID_GOAL_METRICS = new Set<WeeklyGoalMetric>(['laps', 'km', 'days']);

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

function sanitizeDiary(input: unknown): ActivityDiary | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Partial<ActivityDiary>;

  const effort =
    typeof raw.effort === 'number' &&
    Number.isInteger(raw.effort) &&
    raw.effort >= 1 &&
    raw.effort <= 5
      ? (raw.effort as EffortLevel)
      : undefined;

  const tags = Array.isArray(raw.tags)
    ? Array.from(
        new Set(raw.tags.filter((t): t is DiaryTag => typeof t === 'string' && VALID_TAGS.has(t as DiaryTag))),
      )
    : undefined;
  const cleanTags = tags && tags.length > 0 ? tags : undefined;

  const trimmedNote =
    typeof raw.note === 'string' ? raw.note.trim().slice(0, MAX_DIARY_NOTE_LENGTH) : '';
  const cleanNote = trimmedNote.length > 0 ? trimmedNote : undefined;

  if (effort === undefined && cleanTags === undefined && cleanNote === undefined) {
    return undefined;
  }

  const updatedAt =
    typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt))
      ? raw.updatedAt
      : new Date().toISOString();

  return {
    ...(effort !== undefined ? { effort } : {}),
    ...(cleanTags !== undefined ? { tags: cleanTags } : {}),
    ...(cleanNote !== undefined ? { note: cleanNote } : {}),
    updatedAt,
  };
}

function sanitizeEntry(input: unknown): LocalActivityEntry | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<LocalActivityEntry>;

  if (
    typeof raw.id !== 'string' ||
    raw.id.trim() === '' ||
    typeof raw.trackId !== 'string' ||
    raw.trackId.trim() === '' ||
    typeof raw.mode !== 'string' ||
    !VALID_MODES.has(raw.mode as SessionMode) ||
    typeof raw.distanceM !== 'number' ||
    !Number.isFinite(raw.distanceM) ||
    raw.distanceM <= 0 ||
    typeof raw.durationMs !== 'number' ||
    !Number.isFinite(raw.durationMs) ||
    raw.durationMs <= 0 ||
    typeof raw.completedAt !== 'string' ||
    Number.isNaN(Date.parse(raw.completedAt))
  ) {
    return null;
  }

  const source: ActivitySource =
    typeof raw.source === 'string' && VALID_SOURCES.has(raw.source as ActivitySource)
      ? (raw.source as ActivitySource)
      : 'qr_session';

  const status: SessionStatus =
    typeof raw.status === 'string' && VALID_STATUSES.has(raw.status as SessionStatus)
      ? (raw.status as SessionStatus)
      : 'valid';

  const laps =
    typeof raw.laps === 'number' && Number.isFinite(raw.laps) && raw.laps > 0
      ? Math.round(raw.laps)
      : null;

  const splits = Array.isArray(raw.splitsMs)
    ? raw.splitsMs.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
    : null;
  const cleanSplits = splits && splits.length > 0 ? splits : null;

  const diary = sanitizeDiary(raw.diary);

  return {
    id: raw.id,
    trackId: raw.trackId,
    source,
    mode: raw.mode as SessionMode,
    laps,
    distanceM: Math.round(raw.distanceM),
    durationMs: Math.round(raw.durationMs),
    splitsMs: cleanSplits,
    completedAt: raw.completedAt,
    status,
    ...(diary ? { diary } : {}),
  };
}

function sortEntriesDesc(entries: LocalActivityEntry[]): LocalActivityEntry[] {
  return entries
    .slice()
    .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
}

function saveActivities(entries: LocalActivityEntry[]): LocalActivityEntry[] {
  const sorted = sortEntriesDesc(entries);
  writeJson(KEYS.activityLog, sorted);
  return sorted;
}

/**
 * Restituisce tutte le attività salvate localmente, ordinate dalla più recente.
 */
export function getLocalActivities(trackId?: string): LocalActivityEntry[] {
  const raw = readJson<unknown>(KEYS.activityLog);
  if (!Array.isArray(raw)) return [];
  const entries: LocalActivityEntry[] = [];
  for (const item of raw) {
    const clean = sanitizeEntry(item);
    if (clean && (!trackId || clean.trackId === trackId)) {
      entries.push(clean);
    }
  }
  return sortEntriesDesc(entries);
}

/**
 * Restituisce una singola attività locale per ID, se presente.
 */
export function getLocalActivityById(activityId: string): LocalActivityEntry | null {
  return getLocalActivities().find((entry) => entry.id === activityId) ?? null;
}

/**
 * Inserisce o aggiorna un'attività locale preservando un eventuale micro-diario già salvato.
 */
export function upsertLocalActivity(entry: LocalActivityEntry): LocalActivityEntry[] {
  const clean = sanitizeEntry(entry);
  const existing = getLocalActivities();
  if (!clean) return existing;

  const idx = existing.findIndex((item) => item.id === clean.id);
  if (idx >= 0) {
    const prev = existing[idx];
    const merged: LocalActivityEntry = {
      ...prev,
      ...clean,
      splitsMs: clean.splitsMs ?? prev.splitsMs,
      diary: clean.diary ?? prev.diary,
    };
    const next = existing.slice();
    next[idx] = merged;
    return saveActivities(next);
  }

  return saveActivities([clean, ...existing]);
}

/**
 * Rimuove un'attività dal registro locale per ID (es. quando l'utente elimina una prestazione manuale).
 */
export function removeLocalActivity(activityId: string): LocalActivityEntry[] {
  const existing = getLocalActivities();
  const next = existing.filter((item) => item.id !== activityId);
  if (next.length === existing.length) return existing;
  return saveActivities(next);
}

/**
 * Unisce le sessioni restituite dal server (`get_my_stats`) nel registro locale
 * senza mai perdere le sessioni più vecchie né sovrascrivere il micro-diario locale.
 */
export function mergeServerSessions(
  sessions: SessionSummary[],
  lapLengthM: number,
  trackId?: string,
): LocalActivityEntry[] {
  const existing = getLocalActivities();
  const byId = new Map<string, LocalActivityEntry>(existing.map((e) => [e.id, e]));

  for (const s of sessions) {
    if (s.duration_ms === null || s.duration_ms <= 0) continue;
    if (s.status === 'running' || s.status === 'abandoned') continue;

    const prev = byId.get(s.id);
    const merged: LocalActivityEntry = {
      id: s.id,
      trackId: s.track_id,
      source: 'qr_session',
      mode: s.mode,
      laps: s.laps_target,
      distanceM: equivalentDistanceM(s.laps_target, lapLengthM),
      durationMs: s.duration_ms,
      splitsMs: s.splits_ms && s.splits_ms.length > 0 ? s.splits_ms : (prev?.splitsMs ?? null),
      completedAt: s.finished_at ?? s.started_at,
      status: s.status,
      ...(prev?.diary ? { diary: prev.diary } : {}),
    };
    byId.set(s.id, merged);
  }

  const saved = saveActivities(Array.from(byId.values()));
  return trackId ? saved.filter((e) => e.trackId === trackId) : saved;
}

/**
 * Salva o rimuove il micro-diario locale associato a un'attività.
 */
export function saveActivityDiary(
  activityId: string,
  diaryInput: Omit<ActivityDiary, 'updatedAt'>,
): LocalActivityEntry | null {
  const existing = getLocalActivities();
  const idx = existing.findIndex((item) => item.id === activityId);
  if (idx < 0) return null;

  const cleanDiary = sanitizeDiary({
    ...diaryInput,
    updatedAt: new Date().toISOString(),
  });

  const nextEntry: LocalActivityEntry = { ...existing[idx] };
  if (cleanDiary) {
    nextEntry.diary = cleanDiary;
  } else {
    delete nextEntry.diary;
  }

  const nextList = existing.slice();
  nextList[idx] = nextEntry;
  saveActivities(nextList);
  return nextEntry;
}

function sanitizeGoal(input: unknown): WeeklyGoal | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<WeeklyGoal>;
  if (
    typeof raw.metric !== 'string' ||
    !VALID_GOAL_METRICS.has(raw.metric as WeeklyGoalMetric) ||
    typeof raw.target !== 'number' ||
    !Number.isFinite(raw.target) ||
    raw.target <= 0
  ) {
    return null;
  }

  const metric = raw.metric as WeeklyGoalMetric;
  const clampedTarget =
    metric === 'days'
      ? Math.max(1, Math.min(7, Math.round(raw.target)))
      : metric === 'km'
        ? Math.max(1, Math.min(200, Math.round(raw.target * 10) / 10))
        : Math.max(1, Math.min(500, Math.round(raw.target)));

  return { metric, target: clampedTarget };
}

/**
 * Restituisce l'obiettivo settimanale personale salvato in locale, oppure `null`.
 */
export function getWeeklyGoal(): WeeklyGoal | null {
  return sanitizeGoal(readJson<unknown>(KEYS.weeklyGoal));
}

/**
 * Salva o rimuove (`null`) l'obiettivo settimanale personale.
 */
export function saveWeeklyGoal(goal: WeeklyGoal | null): WeeklyGoal | null {
  if (goal === null) {
    removeKey(KEYS.weeklyGoal);
    return null;
  }
  const clean = sanitizeGoal(goal);
  if (!clean) {
    removeKey(KEYS.weeklyGoal);
    return null;
  }
  writeJson(KEYS.weeklyGoal, clean);
  return clean;
}

/**
 * Genera un oggetto backup JSON pronto per il download sul dispositivo dell'utente.
 */
export function buildLocalBackup(nickname: string): LocalBackupPayload {
  return {
    schema: BACKUP_SCHEMA,
    exportedAt: new Date().toISOString(),
    nickname,
    goal: getWeeklyGoal(),
    activities: getLocalActivities(),
  };
}

/**
 * Valida e importa un file JSON di backup locale, unendo senza duplicati le attività
 * e preservando eventuali note locali più recenti.
 */
export function importLocalBackup(rawJson: string): ImportBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('File non valido: assicurati di selezionare un backup JSON esportato da PAL.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Formato backup non riconosciuto.');
  }

  const payload = parsed as Partial<LocalBackupPayload>;
  if (payload.schema !== BACKUP_SCHEMA || !Array.isArray(payload.activities)) {
    throw new Error('Versione o struttura del backup non supportata.');
  }

  const existing = getLocalActivities();
  const byId = new Map<string, LocalActivityEntry>(existing.map((e) => [e.id, e]));
  let importedCount = 0;

  for (const item of payload.activities) {
    const clean = sanitizeEntry(item);
    if (!clean) continue;

    const prev = byId.get(clean.id);
    if (!prev) {
      byId.set(clean.id, clean);
      importedCount += 1;
    } else if (!prev.diary && clean.diary) {
      byId.set(clean.id, { ...prev, diary: clean.diary });
      importedCount += 1;
    } else if (
      prev.diary &&
      clean.diary &&
      Date.parse(clean.diary.updatedAt) > Date.parse(prev.diary.updatedAt)
    ) {
      byId.set(clean.id, { ...prev, diary: clean.diary });
      importedCount += 1;
    }
  }

  const saved = saveActivities(Array.from(byId.values()));

  let goalRestored = false;
  const incomingGoal = sanitizeGoal(payload.goal);
  if (incomingGoal && !getWeeklyGoal()) {
    saveWeeklyGoal(incomingGoal);
    goalRestored = true;
  }

  return {
    importedCount,
    totalCount: saved.length,
    goalRestored,
  };
}
