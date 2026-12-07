/**
 * Calcoli e formattazioni per distanza equivalente, durata, passo medio e validazione nickname.
 */

const NICKNAME_RE = /^[A-Za-z0-9_. -]{3,20}$/;
const URL_LIKE_RE = /(https?:\/\/|www\.|\.(com|it|org|net|io|dev|app)\b)/i;
const BANNED_WORDS = [
  'cazzo',
  'merda',
  'stronzo',
  'vaffanculo',
  'puttana',
  'troia',
  'coglione',
  'fuck',
  'shit',
  'bitch',
  'asshole',
];

export interface NicknameValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Distanza equivalente in metri arrotondata ai 10 m più vicini.
 */
export function equivalentDistanceM(laps: number, lapLengthM: number): number {
  return Math.round((laps * lapLengthM) / 10) * 10;
}

/**
 * Formatta una distanza in metri (`290 m`) o chilometri con virgola italiana (`1,45 km`).
 */
export function formatDistance(meters: number): string {
  const safeMeters = Math.max(0, Math.round(meters));
  if (safeMeters < 1000) {
    return `${safeMeters} m`;
  }
  const km = (safeMeters / 1000)
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/(\.\d)0$/, '$1')
    .replace('.', ',');
  return `${km} km`;
}

/**
 * Formatta una durata in millisecondi come `MM:SS` o `H:MM:SS`, con decimi opzionali (`.d`).
 */
export function formatDuration(ms: number, showTenths = false): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const base =
    hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(seconds)}` : `${pad2(minutes)}:${pad2(seconds)}`;

  if (!showTenths) {
    return base;
  }
  const tenths = Math.floor((safeMs % 1000) / 100);
  return `${base}.${tenths}`;
}

/**
 * Calcola il passo in secondi per chilometro, oppure `null` se durata o distanza non sono valide.
 */
export function computePaceSecPerKm(durationMs: number, distanceM: number): number | null {
  if (
    !Number.isFinite(durationMs) ||
    !Number.isFinite(distanceM) ||
    durationMs <= 0 ||
    distanceM <= 0
  ) {
    return null;
  }
  return durationMs / distanceM;
}

/**
 * Formatta il passo come `m:ss /km` (es. `5:00 /km`).
 */
export function formatPace(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return '--:-- /km';
  }
  const rounded = Math.round(secPerKm);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${pad2(seconds)} /km`;
}

/**
 * Valida lato client il nickname prima della chiamata RPC (lunghezza, caratteri, URL, parole vietate).
 */
export function validateNicknameClient(nickname: string): NicknameValidationResult {
  const normalized = nickname.trim();

  if (normalized.length < 3 || normalized.length > 20) {
    return {
      valid: false,
      normalized,
      error: 'Il nickname deve avere tra 3 e 20 caratteri.',
    };
  }

  if (!NICKNAME_RE.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Usa solo lettere, numeri, spazi, punto, trattino o underscore.',
    };
  }

  if (URL_LIKE_RE.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Il nickname non può contenere link o indirizzi web.',
    };
  }

  const lower = normalized.toLowerCase();
  if (BANNED_WORDS.some((word) => lower.includes(word))) {
    return {
      valid: false,
      normalized,
      error: 'Scegli un nickname più adatto.',
    };
  }

  return { valid: true, normalized };
}
