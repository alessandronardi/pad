import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildLocalBackup,
  getLocalActivities,
  getWeeklyGoal,
  importLocalBackup,
  mergeServerSessions,
  saveActivityDiary,
  saveWeeklyGoal,
  upsertLocalActivity,
} from '../../src/lib/local-log';
import { clearAllPalStorage } from '../../src/lib/storage';
import type { SessionSummary } from '../../src/types/rpc';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('local-log storage, diary, goal e backup JSON', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('salva attività, micro-diario e preserva le note durante il merge dal server', () => {
    upsertLocalActivity({
      id: 'sess-1',
      trackId: 'parco-1',
      source: 'qr_session',
      mode: 'run',
      laps: 3,
      distanceM: 870,
      durationMs: 240_000,
      splitsMs: [80_000, 158_000],
      completedAt: '2026-12-08T09:00:00.000Z',
      status: 'valid',
    });

    const withDiary = saveActivityDiary('sess-1', {
      effort: 4,
      tags: ['mattina', 'fresco'],
      note: 'Ottimo ritmo nel finale',
    });
    expect(withDiary?.diary?.effort).toBe(4);
    expect(withDiary?.diary?.tags).toEqual(['mattina', 'fresco']);

    const serverSessions: SessionSummary[] = [
      {
        id: 'sess-1',
        track_id: 'parco-1',
        mode: 'run',
        laps_target: 3,
        started_at: '2026-12-08T08:56:00.000Z',
        finished_at: '2026-12-08T09:00:00.000Z',
        duration_ms: 240_000,
        splits_ms: [80_000, 158_000],
        status: 'valid',
      },
      {
        id: 'sess-2',
        track_id: 'parco-1',
        mode: 'walk',
        laps_target: 5,
        started_at: '2026-12-07T17:00:00.000Z',
        finished_at: '2026-12-07T17:18:00.000Z',
        duration_ms: 1_080_000,
        splits_ms: null,
        status: 'valid',
      },
    ];

    const merged = mergeServerSessions(serverSessions, 290, 'parco-1');
    expect(merged).toHaveLength(2);
    expect(merged[0].id).toBe('sess-1');
    expect(merged[0].diary?.note).toBe('Ottimo ritmo nel finale');
    expect(merged[1].id).toBe('sess-2');
    expect(merged[1].distanceM).toBe(1450);
  });

  it('esporta e reimporta il backup JSON senza duplicare le attività', () => {
    upsertLocalActivity({
      id: 'sess-a',
      trackId: 'parco-1',
      source: 'qr_session',
      mode: 'run',
      laps: 5,
      distanceM: 1450,
      durationMs: 420_000,
      splitsMs: null,
      completedAt: '2026-12-08T10:00:00.000Z',
      status: 'valid',
    });
    saveActivityDiary('sess-a', { effort: 3, note: 'Corsa regolare' });
    saveWeeklyGoal({ metric: 'laps', target: 20 });

    const json = JSON.stringify(buildLocalBackup('Mario'));

    // Pulisce tutto come se fossimo su un nuovo telefono
    clearAllPalStorage();
    expect(getLocalActivities()).toHaveLength(0);
    expect(getWeeklyGoal()).toBeNull();

    const imported = importLocalBackup(json);
    expect(imported.importedCount).toBe(1);
    expect(imported.totalCount).toBe(1);
    expect(imported.goalRestored).toBe(true);
    expect(getWeeklyGoal()).toEqual({ metric: 'laps', target: 20 });
    expect(getLocalActivities()[0].diary?.note).toBe('Corsa regolare');

    // Reimportazione dello stesso file non duplica
    const secondImport = importLocalBackup(json);
    expect(secondImport.importedCount).toBe(0);
    expect(secondImport.totalCount).toBe(1);
  });

  it('rifiuta file backup corrotti o con schema non valido', () => {
    expect(() => importLocalBackup('non-json')).toThrow();
    expect(() => importLocalBackup(JSON.stringify({ schema: 'altro', activities: [] }))).toThrow();
  });
});
