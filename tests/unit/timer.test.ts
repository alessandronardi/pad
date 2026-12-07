import { beforeEach, describe, expect, it } from 'vitest';
import {
  cancelStop,
  clearTimer,
  getElapsedMs,
  getTimerState,
  recordLapSplit,
  requestStop,
  startTimer,
} from '../../src/lib/timer';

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
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('timer engine', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('computes elapsed time from Date.now() across simulated screen lock / reload', () => {
    const startMs = 1_700_000_000_000;
    startTimer('sess-1', 'parco-1', 'run', 5, startMs);

    // Simulate reload by reading persisted state back from localStorage
    const reloaded = getTimerState();
    expect(reloaded).not.toBeNull();
    expect(reloaded?.sessionId).toBe('sess-1');

    // Simulate 12m 34.5s elapsed while screen was locked
    const afterLockMs = startMs + 754_500;
    expect(getElapsedMs(reloaded!, afterLockMs)).toBe(754_500);
  });

  it('records cumulative lap splits and persists them', () => {
    const startMs = 1_700_000_000_000;
    startTimer('sess-2', 'parco-1', 'walk', 3, startMs);

    const split1 = recordLapSplit(startMs + 120_000);
    expect(split1?.lapCount).toBe(1);
    expect(split1?.splitMs).toBe(120_000);

    const split2 = recordLapSplit(startMs + 245_000);
    expect(split2?.lapCount).toBe(2);
    expect(split2?.splitMs).toBe(245_000);

    const persisted = getTimerState();
    expect(persisted?.splitsMs).toEqual([120_000, 245_000]);
  });

  it('freezes elapsed time on requestStop, resumes cleanly on cancelStop, and clears on confirm', () => {
    const startMs = 1_700_000_000_000;
    startTimer('sess-3', 'parco-1', 'run', 5, startMs);

    // User presses STOP at +60s
    const stopAtMs = startMs + 60_000;
    const stopped = requestStop(stopAtMs);
    expect(stopped?.pendingStopAtClientMs).toBe(stopAtMs);

    // During the 5s undo countdown, elapsed stays frozen at 60s
    expect(getElapsedMs(stopped!, stopAtMs + 4_500)).toBe(60_000);
    // Splits cannot be added while frozen
    expect(recordLapSplit(stopAtMs + 2_000)).toBeNull();

    // User presses "Annulla stop" at +63s -> elapsed resumes seamlessly including the 3s
    const resumed = cancelStop();
    expect(resumed?.pendingStopAtClientMs).toBeNull();
    expect(getElapsedMs(resumed!, stopAtMs + 3_000)).toBe(63_000);

    // User presses STOP again at +70s and confirms
    const finalStopMs = startMs + 70_000;
    const finalState = requestStop(finalStopMs);
    expect(getElapsedMs(finalState!, finalStopMs + 5_000)).toBe(70_000);

    clearTimer();
    expect(getTimerState()).toBeNull();
  });
});
