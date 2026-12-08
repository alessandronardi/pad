import { describe, expect, it } from 'vitest';
import {
  analyzeLapSplits,
  computeConsistencyCalendar,
  computeWeeklyGoalProgress,
  computeWeeklyVolume,
} from '../../src/lib/analytics';
import type { LocalActivityEntry } from '../../src/lib/local-log';

function makeActivity(overrides: Partial<LocalActivityEntry>): LocalActivityEntry {
  return {
    id: overrides.id ?? 'sess-1',
    trackId: 'parco-1',
    source: 'qr_session',
    mode: 'run',
    laps: 5,
    distanceM: 1450,
    durationMs: 420_000,
    splitsMs: null,
    completedAt: '2026-12-08T09:00:00.000Z',
    status: 'valid',
    ...overrides,
  };
}

describe('analyzeLapSplits', () => {
  it('restituisce null se non ci sono intertempi registrati', () => {
    expect(analyzeLapSplits(null, 300_000, 3, 290)).toBeNull();
    expect(analyzeLapSplits([], 300_000, 3, 290)).toBeNull();
  });

  it('calcola giro veloce, lento, media e scarto includendo l ultimo giro fino allo STOP', () => {
    // 3 giri: G1 = 80s, G2 = 75s (veloce), G3 = 85s (lento), tot = 240s, media = 80s
    const analysis = analyzeLapSplits([80_000, 155_000], 240_000, 3, 290);
    expect(analysis).not.toBeNull();
    expect(analysis?.isComplete).toBe(true);
    expect(analysis?.laps).toHaveLength(3);
    expect(analysis?.fastest.lapNumber).toBe(2);
    expect(analysis?.fastest.durationMs).toBe(75_000);
    expect(analysis?.slowest.lapNumber).toBe(3);
    expect(analysis?.slowest.durationMs).toBe(85_000);
    expect(analysis?.averageMs).toBe(80_000);
    expect(analysis?.spreadMs).toBe(10_000);
  });

  it('gestisce intertempi parziali senza falsare la media accorpando i giri mancanti', () => {
    // Sessione da 5 giri con soli 2 intertempi registrati (G1 = 82s, G2 = 78s)
    const analysis = analyzeLapSplits([82_000, 160_000], 410_000, 5, 290);
    expect(analysis).not.toBeNull();
    expect(analysis?.isComplete).toBe(false);
    expect(analysis?.laps).toHaveLength(2);
    expect(analysis?.averageMs).toBe(80_000);
    expect(analysis?.fastest.lapNumber).toBe(2);
    expect(analysis?.slowest.lapNumber).toBe(1);
  });
});

describe('computeWeeklyVolume', () => {
  it('aggrega giri e distanza stimata per settimana escludendo sessioni flagged', () => {
    const now = new Date(2026, 11, 8, 12, 0, 0); // Martedì 8 dic 2026
    const activities: LocalActivityEntry[] = [
      makeActivity({
        id: 'w0-1',
        laps: 5,
        distanceM: 1450,
        completedAt: new Date(2026, 11, 7, 18, 0, 0).toISOString(), // Lun stessa settimana
      }),
      makeActivity({
        id: 'w0-2',
        laps: 3,
        distanceM: 870,
        status: 'unverified',
        completedAt: new Date(2026, 11, 8, 8, 0, 0).toISOString(), // Mar stessa settimana
      }),
      makeActivity({
        id: 'w0-flagged',
        laps: 10,
        distanceM: 2900,
        status: 'flagged',
        completedAt: new Date(2026, 11, 8, 9, 0, 0).toISOString(),
      }),
      makeActivity({
        id: 'w1-1',
        laps: 8,
        distanceM: 2320,
        completedAt: new Date(2026, 11, 2, 10, 0, 0).toISOString(), // Settimana precedente
      }),
    ];

    const vol = computeWeeklyVolume(activities, 4, now);
    expect(vol.weeks).toHaveLength(4);
    expect(vol.weeks[3].isCurrentWeek).toBe(true);
    expect(vol.weeks[3].laps).toBe(8);
    expect(vol.weeks[3].distanceM).toBe(2320);
    expect(vol.weeks[2].laps).toBe(8);
    expect(vol.totalLaps).toBe(16);
    expect(vol.totalDistanceM).toBe(4640);
  });
});

describe('computeConsistencyCalendar', () => {
  it('calcola giorni attivi e serie di settimane consecutive (attuale e record)', () => {
    const now = new Date(2026, 11, 9, 10, 0, 0); // Mercoledì 9 dic 2026
    const activities: LocalActivityEntry[] = [
      // Settimana corrente (7-13 dic)
      makeActivity({ id: 'a1', completedAt: new Date(2026, 11, 8, 9, 0).toISOString(), laps: 5 }),
      // Settimana -1 (30 nov - 6 dic)
      makeActivity({ id: 'a2', completedAt: new Date(2026, 11, 3, 9, 0).toISOString(), laps: 10 }),
      // Settimana -2 (23-29 nov)
      makeActivity({ id: 'a3', completedAt: new Date(2026, 10, 25, 9, 0).toISOString(), laps: 3 }),
      // Buco settimana -3, poi 2 settimane di fila più vecchie
      makeActivity({ id: 'a4', completedAt: new Date(2026, 10, 10, 9, 0).toISOString(), laps: 5 }),
      makeActivity({ id: 'a5', completedAt: new Date(2026, 10, 4, 9, 0).toISOString(), laps: 5 }),
    ];

    const cal = computeConsistencyCalendar(activities, 12, now);
    expect(cal.weeks).toHaveLength(12);
    expect(cal.weeks[0]).toHaveLength(7);
    expect(cal.currentWeekActive).toBe(true);
    expect(cal.currentWeekStreak).toBe(3);
    expect(cal.bestWeekStreak).toBe(3);
    expect(cal.activeDays30d).toBe(4);
    expect(cal.activeDaysInRange).toBe(5);
  });

  it('mantiene viva la serie della settimana precedente se la settimana corrente è appena iniziata', () => {
    const now = new Date(2026, 11, 7, 8, 0, 0); // Lunedì mattina, nessuna corsa ancora oggi
    const activities: LocalActivityEntry[] = [
      makeActivity({ id: 'p1', completedAt: new Date(2026, 11, 5, 9, 0).toISOString() }),
      makeActivity({ id: 'p2', completedAt: new Date(2026, 10, 28, 9, 0).toISOString() }),
    ];

    const cal = computeConsistencyCalendar(activities, 12, now);
    expect(cal.currentWeekActive).toBe(false);
    expect(cal.currentWeekStreak).toBe(2);
  });
});

describe('computeWeeklyGoalProgress', () => {
  it('calcola percentuale e completamento per giri, km e giorni attivi', () => {
    const now = new Date(2026, 11, 9, 15, 0, 0);
    const activities: LocalActivityEntry[] = [
      makeActivity({
        id: 'g1',
        laps: 5,
        distanceM: 1450,
        completedAt: new Date(2026, 11, 7, 9, 0).toISOString(),
      }),
      makeActivity({
        id: 'g2',
        laps: 8,
        distanceM: 2320,
        completedAt: new Date(2026, 11, 9, 9, 0).toISOString(),
      }),
    ];

    const lapsProg = computeWeeklyGoalProgress(activities, { metric: 'laps', target: 10 }, now);
    expect(lapsProg.current).toBe(13);
    expect(lapsProg.percent).toBe(100);
    expect(lapsProg.reached).toBe(true);
    expect(lapsProg.remaining).toBe(0);

    const kmProg = computeWeeklyGoalProgress(activities, { metric: 'km', target: 5 }, now);
    expect(kmProg.current).toBe(3.8);
    expect(kmProg.reached).toBe(false);
    expect(kmProg.remaining).toBe(1.2);

    const daysProg = computeWeeklyGoalProgress(activities, { metric: 'days', target: 3 }, now);
    expect(daysProg.current).toBe(2);
    expect(daysProg.percent).toBe(67);
    expect(daysProg.remaining).toBe(1);
  });
});
