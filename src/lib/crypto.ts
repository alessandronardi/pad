/**
 * Generazione e validazione del codice segreto di recupero (Base32 a 20 caratteri).
 * Usa `crypto.getRandomValues` con rejection sampling per evitare ogni bias di modulo.
 */

/** Alfabeto Base32 senza caratteri ambigui (esclusi 0, O, 1, I). */
export const SECRET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Lunghezza del codice segreto normalizzato. */
export const SECRET_LENGTH = 20;

/** Soglia per rejection sampling: 224 = 7 * 32, massimo multiplo di 32 < 256. */
const REJECTION_LIMIT = 224;

const VALID_SECRET_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{20}$/;

/**
 * Genera un nuovo codice segreto casuale di 20 caratteri Base32.
 */
export function generateSecret(): string {
  const chars: string[] = [];
  const buf = new Uint8Array(32);

  while (chars.length < SECRET_LENGTH) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && chars.length < SECRET_LENGTH; i++) {
      const byte = buf[i];
      if (byte < REJECTION_LIMIT) {
        chars.push(SECRET_ALPHABET[byte % SECRET_ALPHABET.length]);
      }
    }
  }

  return chars.join('');
}

/**
 * Rimuove spazi e trattini e converte in maiuscolo.
 */
export function normalizeSecret(input: string): string {
  return input.replace(/[\s-]+/g, '').toUpperCase();
}

/**
 * Formatta un codice segreto in gruppi da 4 caratteri separati da trattino (`XXXX-XXXX-XXXX-XXXX-XXXX`).
 */
export function formatSecret(secret: string): string {
  const normalized = normalizeSecret(secret);
  if (!normalized) return '';
  return normalized.match(/.{1,4}/g)?.join('-') ?? normalized;
}

/**
 * Verifica che il codice (anche con spazi o trattini) sia un Base32 valido da 20 caratteri.
 */
export function isValidSecret(input: string): boolean {
  return VALID_SECRET_RE.test(normalizeSecret(input));
}
