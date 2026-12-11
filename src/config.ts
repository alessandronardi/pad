/**
 * Configurazione centrale del percorso e dell'app.
 * I parametri del percorso fungono anche da fallback offline rispetto alla RPC `get_track`.
 */

/** Slug stabile del percorso usato nell'URL del QR (/t/parco-1). Non cambiare dopo la stampa. */
export const TRACK_ID = 'parco-1';

/** Nome visualizzato del percorso. */
export const TRACK_NAME = 'MONTEREALE';

/** Lunghezza di un giro completo in metri (valore indicativo non puntuale, determinato tramite Google Maps). */
export const LAP_LENGTH_M = 290;

/** Opzioni selezionabili per il numero di giri. */
export const LAPS_OPTIONS: readonly number[] = [1, 3, 5, 8, 10, 12];

/** Opzioni selezionabili per il conto alla rovescia iniziale (in secondi). */
export const COUNTDOWN_OPTIONS: readonly number[] = [5, 10, 15];

/** Conto alla rovescia iniziale predefinito (in secondi). */
export const DEFAULT_COUNTDOWN_S = 5;

/** Finestra di validazione QR dopo la pressione di STOP (in ms). */
export const STOP_QR_WINDOW_MS = 60_000;

/** Passo minimo plausibile per la corsa (secondi per km). */
export const MIN_PACE_RUN_S_PER_KM = 120;

/** Passo minimo plausibile per la camminata (secondi per km). */
export const MIN_PACE_WALK_S_PER_KM = 240;

/** Passo massimo plausibile per corsa e camminata (secondi per km). */
export const MAX_PACE_S_PER_KM = 1500;

/** Durata massima di una sessione attiva in minuti. */
export const MAX_SESSION_MIN = 120;

/** Obiettivo collettivo mensile del parco in giri validi (es. 1000 giri ≈ 290 km). */
export const MONTHLY_COLLECTIVE_GOAL_LAPS = 1000;

/** Distanze ufficiali supportate per la classifica lunghe distanze autodichiarate (in metri). */
export const LONG_DISTANCES_M = [5000, 10000, 21097, 42195] as const;
export type LongDistanceM = (typeof LONG_DISTANCES_M)[number];

/** Passo minimo plausibile sulle lunghe distanze per la corsa (2:30/km). */
export const LONG_DISTANCE_MIN_PACE_RUN_S_PER_KM = 150;

/** Passo minimo plausibile sulle lunghe distanze per la camminata (5:00/km). */
export const LONG_DISTANCE_MIN_PACE_WALK_S_PER_KM = 300;

/** Passo massimo plausibile sulle lunghe distanze (25:00/km). */
export const LONG_DISTANCE_MAX_PACE_S_PER_KM = 1500;

/** Titolare del trattamento mostrato nella pagina Info e privacy. */
export const PRIVACY_CONTROLLER = 'Alessandro Nardi';

/** Contatto mostrato nella pagina Info e privacy. */
export const PRIVACY_CONTACT = 'giastspam@gmail.com';

/** URL pubblico del progetto Supabase. */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? '';

/** Chiave anon pubblica di Supabase (sicura lato client con RLS attiva). */
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';
