import { describe, expect, it } from 'vitest';
import type { LocalActivityEntry } from '../../src/lib/local-log';
import {
  computePacerStatus,
  createPacePacer,
  createPbPacer,
  findLocalPersonalBestMs,
  formatPacerDelta,
  sanitizePacerConfig,
} from '../../src/lib/pacer';

function makeActivity(overrides: Partial<LocalActivityEntry>): LocalActivityEntry {
  return {
    id: 'act-1',
    trackId: 'parco-1',
    source: 'qr_session',
    mode: 'run',
    laps: 3,
    distanceM: 870,
    durationMs: 240_000,
    splitsMs: null,
    completedAt: '2026-05-01T08:00:00.000Z',
    status: 'valid',
    ...overrides,
  };
}

describe('ghost pacer (lepre virtuale)', () => {
  it('finds the fastest valid local personal best matching mode and laps', () => {
    const activities: LocalActivityEntry[] = [
      makeActivity({ id: 'a1', durationMs: 255_000, laps: 3, mode: 'run', status: 'valid' }),
      makeActivity({ id: 'a2', durationMs: 230_000, laps: 3, mode: 'run', status: 'valid' }),
      makeActivity({ id: 'a3', durationMs: 180_000, laps: 3, mode: 'run', status: 'flagged' }),
      makeActivity({ id: 'a4', durationMs: 190_000, laps: 3, mode: 'walk', status: 'valid' }),
      makeActivity({ id: 'a5', durationMs: 80_000, laps: 1, mode: 'run', status: 'valid' }),
    ];

    expect(findLocalPersonalBestMs(activities, 'run', 3)).toBe(230_000);
    expect(findLocalPersonalBestMs(activities, 'run', 5)).toBeNull();
  });

  it('builds PB and pace pacer configs with expected per-lap targets', () => {
    const pbPacer = createPbPacer(240_000, 3);
    expect(pbPacer.kind).toBe('pb');
    expect(pbPacer.lapMs).toBe(80_000);
    expect(pbPacer.targetTotalMs).toBe(240_000);

    // 5:00/km (300 s/km) on 290 m lap -> 87 s = 87_000 ms
    const pacePacer = createPacePacer(300, 290, 3);
    expect(pacePacer.kind).toBe('pace');
    expect(pacePacer.lapMs).toBe(87_000);
    expect(pacePacer.targetTotalMs).toBe(261_000);
  });

  it('computes ahead/behind deltas at lap splits and virtual progress percentage', () => {
    const pacer = createPbPacer(240_000, 3); // 80s per lap

    // Before first split, at 40s elapsed -> 0.5 laps -> 17% of 3 laps
    const beforeSplit = computePacerStatus(pacer, 40_000, [], 3);
    expect(beforeSplit.lastSplitDeltaMs).toBeNull();
    expect(beforeSplit.virtualProgressPct).toBe(17);
    expect(beforeSplit.currentLapTargetCumulativeMs).toBe(80_000);
    expect(beforeSplit.ahead).toBeNull();

    // First split at 76s -> -4s ahead
    const afterSplit1 = computePacerStatus(pacer, 90_000, [76_000], 3);
    expect(afterSplit1.lastSplitDeltaMs).toBe(-4_000);
    expect(afterSplit1.lastSplitLapCount).toBe(1);
    expect(afterSplit1.ahead).toBe(true);
    expect(afterSplit1.currentLapTargetCumulativeMs).toBe(160_000);

    // Second split at 165s -> +5s behind
    const afterSplit2 = computePacerStatus(pacer, 170_000, [76_000, 165_000], 3);
    expect(afterSplit2.lastSplitDeltaMs).toBe(5_000);
    expect(afterSplit2.ahead).toBe(false);
  });

  it('formats deltas cleanly in seconds or minutes:seconds', () => {
    expect(formatPacerDelta(-4_200)).toBe('-4 s');
    expect(formatPacerDelta(5_100)).toBe('+5 s');
    expect(formatPacerDelta(200)).toBe('0 s');
    expect(formatPacerDelta(-64_000)).toBe('-1:04');
    expect(formatPacerDelta(125_000)).toBe('+2:05');
  });

  it('validates persisted pacer configs and rejects malformed ones', () => {
    expect(sanitizePacerConfig({ kind: 'pace', lapMs: 87_000, label: 'Passo 5:00/km' })).toEqual({
      kind: 'pace',
      lapMs: 87_000,
      label: 'Passo 5:00/km',
    });
    expect(sanitizePacerConfig({ kind: 'invalid', lapMs: 87_000, label: 'x' })).toBeUndefined();
    expect(sanitizePacerConfig({ kind: 'pb', lapMs: -5, label: 'x' })).toBeUndefined();
  });
});
