import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_COUNTDOWN_S, STOP_QR_WINDOW_MS } from '../../src/config';
import { createPacePacer } from '../../src/lib/pacer';
import { getStoredCountdownSec, saveStoredCountdownSec } from '../../src/lib/storage';
import {
  canRecordLapSplit,
  cancelStop,
  clearTimer,
  expirePendingStop,
  getCountdownRemainingMs,
  getElapsedMs,
  getStopValidationRemainingMs,
  getTimerState,
  isFreeTimer,
  isInCountdown,
  recordLapSplit,
  requestStop,
  startFreeTimer,
  startTimer,
  summarizeFreeRun,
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

  it('handles countdown with future startedAtClientMs and simulated screen lock transition', () => {
    const t0 = 1_700_000_000_000;
    const countdownSec = 10;
    const startedAtMs = t0 + countdownSec * 1_000;

    startTimer('sess-cd', 'parco-1', 'run', 3, startedAtMs, countdownSec);

    const reloaded = getTimerState();
    expect(reloaded).not.toBeNull();
    expect(reloaded?.countdownSec).toBe(10);

    // During countdown
    expect(isInCountdown(reloaded!, t0 + 3_500)).toBe(true);
    expect(getCountdownRemainingMs(reloaded!, t0 + 3_500)).toBe(6_500);
    expect(getElapsedMs(reloaded!, t0 + 3_500)).toBe(0);

    // Simulated screen lock across the countdown boundary (+25s from t0 -> +15s elapsed)
    const afterLockMs = t0 + 25_000;
    expect(isInCountdown(reloaded!, afterLockMs)).toBe(false);
    expect(getCountdownRemainingMs(reloaded!, afterLockMs)).toBe(0);
    expect(getElapsedMs(reloaded!, afterLockMs)).toBe(15_000);
  });

  it('blocks recordLapSplit and requestStop during countdown', () => {
    const t0 = 1_700_000_000_000;
    const startedAtMs = t0 + 5_000;
    const state = startTimer('sess-cd-block', 'parco-1', 'run', 3, startedAtMs, 5);

    expect(canRecordLapSplit(state, t0 + 2_000)).toBe(false);
    expect(recordLapSplit(t0 + 2_000)).toBeNull();
    expect(requestStop(t0 + 2_000)).toBeNull();
    expect(getTimerState()?.pendingStopAtClientMs).toBeNull();
    expect(getTimerState()?.splitsMs).toEqual([]);

    // Once countdown finishes, both actions are allowed
    expect(canRecordLapSplit(state, startedAtMs)).toBe(true);
    expect(recordLapSplit(startedAtMs + 60_000)?.lapCount).toBe(1);
    expect(requestStop(startedAtMs + 90_000)?.pendingStopAtClientMs).toBe(startedAtMs + 90_000);
  });

  it('caps GIRO splits at lapsTarget - 1 and blocks splits when lapsTarget === 1', () => {
    const startMs = 1_700_000_000_000;

    // 1-lap session: GIRO is never allowed
    const singleLap = startTimer('sess-1lap', 'parco-1', 'run', 1, startMs);
    expect(canRecordLapSplit(singleLap, startMs + 10_000)).toBe(false);
    expect(recordLapSplit(startMs + 10_000)).toBeNull();

    // 3-lap session: at most 2 splits (lapsTarget - 1)
    const threeLaps = startTimer('sess-3laps', 'parco-1', 'run', 3, startMs);
    expect(canRecordLapSplit(threeLaps, startMs + 10_000)).toBe(true);

    const s1 = recordLapSplit(startMs + 60_000);
    expect(s1?.lapCount).toBe(1);
    expect(canRecordLapSplit(s1!.state, startMs + 61_000)).toBe(true);

    const s2 = recordLapSplit(startMs + 125_000);
    expect(s2?.lapCount).toBe(2);
    expect(canRecordLapSplit(s2!.state, startMs + 126_000)).toBe(false);

    // 3rd split must be blocked (final lap is closed by STOP)
    expect(recordLapSplit(startMs + 180_000)).toBeNull();
    expect(getTimerState()?.splitsMs).toEqual([60_000, 125_000]);
  });

  it('tracks 60s stop validation countdown and expires pendingStop back to real elapsed time', () => {
    const startMs = 1_700_000_000_000;
    const running = startTimer('sess-stop-win', 'parco-1', 'run', 5, startMs);

    expect(getStopValidationRemainingMs(running, STOP_QR_WINDOW_MS, startMs + 10_000)).toBe(0);

    const stopAtMs = startMs + 120_000;
    const stopped = requestStop(stopAtMs)!;
    expect(stopped.pendingStopAtClientMs).toBe(stopAtMs);

    // 20s into the 60s stop validation window
    expect(getStopValidationRemainingMs(stopped, STOP_QR_WINDOW_MS, stopAtMs + 20_000)).toBe(40_000);
    const beforeExpiry = expirePendingStop(STOP_QR_WINDOW_MS, stopAtMs + 59_999);
    expect(beforeExpiry.expired).toBe(false);
    expect(beforeExpiry.state?.pendingStopAtClientMs).toBe(stopAtMs);
    expect(getElapsedMs(beforeExpiry.state!, stopAtMs + 59_999)).toBe(120_000);

    // At 60s boundary -> expires, unfreezes, and elapsed resumes from real time (+180s)
    expect(getStopValidationRemainingMs(stopped, STOP_QR_WINDOW_MS, stopAtMs + 60_000)).toBe(0);
    const afterExpiry = expirePendingStop(STOP_QR_WINDOW_MS, stopAtMs + 60_000);
    expect(afterExpiry.expired).toBe(true);
    expect(afterExpiry.state?.pendingStopAtClientMs).toBeNull();
    expect(getTimerState()?.pendingStopAtClientMs).toBeNull();
    expect(getElapsedMs(afterExpiry.state!, stopAtMs + 65_000)).toBe(185_000);
  });

  it('persists valid countdownSec preference and falls back to default for invalid values', () => {
    expect(getStoredCountdownSec()).toBe(DEFAULT_COUNTDOWN_S);
    expect(saveStoredCountdownSec(15)).toBe(true);
    expect(getStoredCountdownSec()).toBe(15);

    localStorage.setItem('pal_v1_countdown_sec', JSON.stringify(99));
    expect(getStoredCountdownSec()).toBe(DEFAULT_COUNTDOWN_S);
  });

  it('starts a free run without countdown, persists pacer, allows open lap splits, and summarizes laps cleanly', () => {
    const startMs = 1_700_000_000_000;
    const pacer = createPacePacer(300, 290, null);
    const freeState = startFreeTimer('parco-1', 'run', startMs, pacer);

    expect(isFreeTimer(freeState)).toBe(true);
    expect(isInCountdown(freeState, startMs)).toBe(false);
    expect(canRecordLapSplit(freeState, startMs + 10_000)).toBe(true);

    // Reload from localStorage preserves kind and pacer
    const reloaded = getTimerState();
    expect(reloaded?.kind).toBe('free');
    expect(reloaded?.pacer?.lapMs).toBe(87_000);

    // 0 splits -> 1 lap
    expect(summarizeFreeRun(freeState, startMs + 92_000)).toEqual({
      laps: 1,
      durationMs: 92_000,
      splitsMs: null,
    });

    // Record 2 splits -> if stopped >= 5s after last split, counts 3 laps with 2 splits
    recordLapSplit(startMs + 85_000);
    const s2 = recordLapSplit(startMs + 172_000)!.state;
    expect(summarizeFreeRun(s2, startMs + 258_000)).toEqual({
      laps: 3,
      durationMs: 258_000,
      splitsMs: [85_000, 172_000],
    });

    // If stopped immediately (< 5s) after pressing GIRO +1 -> avoids phantom extra lap
    expect(summarizeFreeRun(s2, startMs + 174_000)).toEqual({
      laps: 2,
      durationMs: 172_000,
      splitsMs: [85_000],
    });
  });
});
