import { describe, expect, it } from 'vitest';
import {
  computePaceSecPerKm,
  equivalentDistanceM,
  formatDistance,
  formatDuration,
  formatPace,
  validateNicknameClient,
} from '../../src/lib/pace';

describe('pace & distance helpers', () => {
  it('rounds equivalent distance to nearest 10m', () => {
    expect(equivalentDistanceM(1, 290)).toBe(290);
    expect(equivalentDistanceM(3, 290)).toBe(870);
    expect(equivalentDistanceM(5, 290)).toBe(1450);
    expect(equivalentDistanceM(8, 290)).toBe(2320);
    expect(equivalentDistanceM(10, 290)).toBe(2900);
    expect(equivalentDistanceM(12, 290)).toBe(3480);

    expect(equivalentDistanceM(1, 294)).toBe(290);
    expect(equivalentDistanceM(1, 295)).toBe(300);
  });

  it('formats distances in meters and Italian-decimal kilometers', () => {
    expect(formatDistance(0)).toBe('0 m');
    expect(formatDistance(290)).toBe('290 m');
    expect(formatDistance(870)).toBe('870 m');
    expect(formatDistance(1000)).toBe('1 km');
    expect(formatDistance(1450)).toBe('1,45 km');
    expect(formatDistance(2900)).toBe('2,9 km');
  });

  it('formats durations as MM:SS, H:MM:SS, and optional tenths', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(-500)).toBe('00:00');
    expect(formatDuration(65_400)).toBe('01:05');
    expect(formatDuration(65_400, true)).toBe('01:05.4');
    expect(formatDuration(3_661_900)).toBe('1:01:01');
    expect(formatDuration(3_661_900, true)).toBe('1:01:01.9');
  });

  it('computes and formats pace in m:ss /km', () => {
    // 1450 m in 435_000 ms => 300 s/km => 5:00 /km
    const pace = computePaceSecPerKm(435_000, 1450);
    expect(pace).toBe(300);
    expect(formatPace(pace)).toBe('5:00 /km');

    // Rounding seconds up to next minute (5:59.6 => 6:00 /km)
    expect(formatPace(359.6)).toBe('6:00 /km');

    // Invalid inputs
    expect(computePaceSecPerKm(0, 290)).toBeNull();
    expect(computePaceSecPerKm(1000, 0)).toBeNull();
    expect(computePaceSecPerKm(-10, 290)).toBeNull();
    expect(formatPace(null)).toBe('--:-- /km');
    expect(formatPace(0)).toBe('--:-- /km');
  });

  it('validates nicknames against length, charset, URLs, and profanity', () => {
    expect(validateNicknameClient('  Mario Rossi_1-2.  ')).toEqual({
      valid: true,
      normalized: 'Mario Rossi_1-2.',
    });

    expect(validateNicknameClient('ab').valid).toBe(false);
    expect(validateNicknameClient('a'.repeat(21)).valid).toBe(false);
    expect(validateNicknameClient('Mario@Parco').valid).toBe(false);
    expect(validateNicknameClient('https://evil.it').valid).toBe(false);
    expect(validateNicknameClient('www.spam.com').valid).toBe(false);
    expect(validateNicknameClient('podista.it').valid).toBe(false);
    expect(validateNicknameClient('SuperCazzo99').valid).toBe(false);
    expect(validateNicknameClient('RunnerFuck').valid).toBe(false);
  });
});
