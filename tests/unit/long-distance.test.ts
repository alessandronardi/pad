import { describe, expect, it } from 'vitest';
import {
  getLongDistanceLabel,
  hmsToDurationMs,
  isLongDistanceM,
  validateLongDistanceEntry,
} from '../../src/lib/long-distance';

describe('long-distance helpers', () => {
  it('recognizes only the 4 official long distances', () => {
    expect(isLongDistanceM(5000)).toBe(true);
    expect(isLongDistanceM(10000)).toBe(true);
    expect(isLongDistanceM(21097)).toBe(true);
    expect(isLongDistanceM(42195)).toBe(true);
    expect(isLongDistanceM(3000)).toBe(false);
    expect(isLongDistanceM(15000)).toBe(false);
  });

  it('formats short and full Italian labels', () => {
    expect(getLongDistanceLabel(5000)).toBe('5 km');
    expect(getLongDistanceLabel(21097)).toBe('21,1 km');
    expect(getLongDistanceLabel(21097, true)).toBe('Mezza Maratona (21,1 km)');
    expect(getLongDistanceLabel(42195, true)).toBe('Maratona (42,2 km)');
  });

  it('converts hours/minutes/seconds to duration ms and rejects invalid inputs', () => {
    expect(hmsToDurationMs(0, 45, 30)).toBe(2_730_000);
    expect(hmsToDurationMs(1, 35, 12)).toBe(5_712_000);
    expect(hmsToDurationMs(3, 15, 0)).toBe(11_700_000);

    expect(hmsToDurationMs(0, 0, 0)).toBeNull();
    expect(hmsToDurationMs(-1, 20, 0)).toBeNull();
    expect(hmsToDurationMs(0, 60, 0)).toBeNull();
    expect(hmsToDurationMs(0, 20, 60)).toBeNull();
    expect(hmsToDurationMs(0, Number.NaN, 0)).toBeNull();
  });

  it('accepts realistic run and walk times and computes pace', () => {
    const run10k = validateLongDistanceEntry({
      distanceM: 10000,
      mode: 'run',
      durationMs: hmsToDurationMs(0, 48, 0),
      performedOn: '2026-12-08',
      todayIso: '2026-12-09',
      minIso: '2025-12-09',
    });
    expect(run10k.ok).toBe(true);
    expect(run10k.error).toBeNull();
    expect(run10k.paceSecPerKm).toBeCloseTo(288, 1);

    const walk5k = validateLongDistanceEntry({
      distanceM: 5000,
      mode: 'walk',
      durationMs: hmsToDurationMs(0, 45, 0),
      performedOn: '2026-12-09',
      todayIso: '2026-12-09',
      minIso: '2025-12-09',
    });
    expect(walk5k.ok).toBe(true);
    expect(walk5k.paceSecPerKm).toBeCloseTo(540, 1);
  });

  it('rejects implausible paces (too fast or too slow)', () => {
    // 10 km in 20:00 -> 2:00/km (< 2:30/km min for run)
    const tooFastRun = validateLongDistanceEntry({
      distanceM: 10000,
      mode: 'run',
      durationMs: hmsToDurationMs(0, 20, 0),
      performedOn: '2026-12-09',
      todayIso: '2026-12-09',
      minIso: '2025-12-09',
    });
    expect(tooFastRun.ok).toBe(false);
    expect(tooFastRun.error).toMatch(/Passo troppo veloce/);

    // 5 km walk in 20:00 -> 4:00/km (< 5:00/km min for walk)
    const tooFastWalk = validateLongDistanceEntry({
      distanceM: 5000,
      mode: 'walk',
      durationMs: hmsToDurationMs(0, 20, 0),
      performedOn: '2026-12-09',
      todayIso: '2026-12-09',
      minIso: '2025-12-09',
    });
    expect(tooFastWalk.ok).toBe(false);
    expect(tooFastWalk.error).toMatch(/camminata/);

    // 5 km in 3 hours -> 36:00/km (> 25:00/km max)
    const tooSlow = validateLongDistanceEntry({
      distanceM: 5000,
      mode: 'walk',
      durationMs: hmsToDurationMs(3, 0, 0),
      performedOn: '2026-12-09',
      todayIso: '2026-12-09',
      minIso: '2025-12-09',
    });
    expect(tooSlow.ok).toBe(false);
    expect(tooSlow.error).toMatch(/Passo troppo lento/);
  });

  it('rejects future dates and dates older than 365 days', () => {
    const future = validateLongDistanceEntry({
      distanceM: 10000,
      mode: 'run',
      durationMs: hmsToDurationMs(0, 50, 0),
      performedOn: '2026-12-10',
      todayIso: '2026-12-09',
      minIso: '2025-12-09',
    });
    expect(future.ok).toBe(false);
    expect(future.error).toMatch(/futuro/);

    const tooOld = validateLongDistanceEntry({
      distanceM: 10000,
      mode: 'run',
      durationMs: hmsToDurationMs(0, 50, 0),
      performedOn: '2025-12-01',
      todayIso: '2026-12-09',
      minIso: '2025-12-09',
    });
    expect(tooOld.ok).toBe(false);
    expect(tooOld.error).toMatch(/12 mesi/);
  });
});
