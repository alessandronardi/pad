import { describe, expect, it } from 'vitest';
import {
  SECRET_ALPHABET,
  SECRET_LENGTH,
  formatSecret,
  generateSecret,
  isValidSecret,
  normalizeSecret,
} from '../../src/lib/crypto';

describe('crypto', () => {
  it('generates a 20-char secret using only the unambiguous Base32 alphabet', () => {
    const allowed = new Set(SECRET_ALPHABET.split(''));
    const forbidden = ['0', 'O', '1', 'I'];

    for (let i = 0; i < 100; i++) {
      const secret = generateSecret();
      expect(secret).toHaveLength(SECRET_LENGTH);
      expect(secret).toHaveLength(20);
      for (const ch of secret) {
        expect(allowed.has(ch)).toBe(true);
        expect(forbidden).not.toContain(ch);
      }
      expect(isValidSecret(secret)).toBe(true);
    }
  });

  it('produces unique secrets across repeated generations', () => {
    const count = 500;
    const generated = new Set<string>();
    for (let i = 0; i < count; i++) {
      generated.add(generateSecret());
    }
    expect(generated.size).toBe(count);
  });

  it('normalizes whitespace and hyphens and uppercases input', () => {
    expect(normalizeSecret(' abcd-efgh jklm-npqr\tstuv ')).toBe('ABCDEFGHJKLMNPQRSTUV');
    expect(normalizeSecret('')).toBe('');
  });

  it('formats secrets into 4-char hyphenated groups', () => {
    const raw = 'abcdefghjkmnpqrst234';
    expect(formatSecret(raw)).toBe('ABCD-EFGH-JKMN-PQRS-T234');
    expect(formatSecret('  abcd efgh jkmn pqrs t234 ')).toBe('ABCD-EFGH-JKMN-PQRS-T234');
    expect(formatSecret('')).toBe('');
  });

  it('validates formatted and unformatted secrets and rejects invalid ones', () => {
    const valid = generateSecret();
    expect(isValidSecret(formatSecret(valid))).toBe(true);
    expect(isValidSecret(formatSecret(valid).toLowerCase())).toBe(true);

    // Too short / too long
    expect(isValidSecret(valid.slice(0, 19))).toBe(false);
    expect(isValidSecret(`${valid}A`)).toBe(false);

    // Ambiguous characters excluded from alphabet (0, O, 1, I)
    expect(isValidSecret(`0${valid.slice(1)}`)).toBe(false);
    expect(isValidSecret(`O${valid.slice(1)}`)).toBe(false);
    expect(isValidSecret(`1${valid.slice(1)}`)).toBe(false);
    expect(isValidSecret(`I${valid.slice(1)}`)).toBe(false);

    // Non-alphanumeric characters
    expect(isValidSecret(`@${valid.slice(1)}`)).toBe(false);
  });
});
