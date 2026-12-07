/**
 * Scanner QR live in-app basato esclusivamente su fotocamera posteriore live.
 * Usa BarcodeDetector nativo quando disponibile con fallback locale a jsQR su canvas offscreen.
 * Zero richieste di rete esterne, zero salvataggio di foto o video.
 */

import jsQR from 'jsqr';
import { isValidSecret, normalizeSecret } from './crypto';

export type ParsedTrackQrResult =
  | { ok: true; trackId: string; qrToken: string }
  | {
      ok: false;
      reason: 'wrong_track' | 'missing_token' | 'invalid_format';
      message: string;
    };

export type MockQrScanResult =
  | { kind: 'code'; rawValue: string; delayMs?: number }
  | { kind: 'error'; errorName: 'NotAllowedError' | 'NotFoundError' | 'NotReadableError' }
  | { kind: 'hang' };

declare global {
  var __PAL_MOCK_QR_SCAN__: (() => MockQrScanResult) | undefined;
}

export interface LiveQrScanCallbacks {
  onDetected: (qrToken: string) => void;
  onInvalidQr: (message: string) => void;
  onError: (message: string) => void;
  onReady?: () => void;
}

interface BarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

const JSQR_SCAN_INTERVAL_MS = 90;
const JSQR_MAX_DIMENSION = 480;
const INVALID_QR_THROTTLE_MS = 1200;

/**
 * Valida il contenuto testuale di un QR del percorso.
 * Accetta solo URL HTTP/HTTPS con `/t/<trackId>` corrispondente a `expectedTrackId`
 * e parametro `qr` nell'hash (`#qr=...`) o nella query (`?qr=...`) valido in Base32 (20 caratteri).
 */
export function parseTrackQrPayload(raw: string, expectedTrackId: string): ParsedTrackQrResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      reason: 'invalid_format',
      message: 'Codice QR non riconosciuto. Inquadra il cartello ufficiale del percorso.',
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      ok: false,
      reason: 'invalid_format',
      message: 'Questo QR non è un link del percorso. Inquadra il cartello ufficiale.',
    };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'invalid_format',
      message: 'Formato QR non valido. Inquadra il cartello ufficiale del percorso.',
    };
  }

  const trackMatch = url.pathname.match(/\/t\/([^/?#]+)/i);
  if (!trackMatch?.[1]) {
    return {
      ok: false,
      reason: 'invalid_format',
      message: 'Questo QR non appartiene a un percorso valido. Inquadra il cartello ufficiale.',
    };
  }

  let decodedTrackId: string;
  try {
    decodedTrackId = decodeURIComponent(trackMatch[1]);
  } catch {
    return {
      ok: false,
      reason: 'invalid_format',
      message: 'Indirizzo del percorso nel QR non valido. Riprova ad inquadrare il cartello.',
    };
  }

  if (decodedTrackId !== expectedTrackId) {
    return {
      ok: false,
      reason: 'wrong_track',
      message: 'Questo QR appartiene a un altro percorso. Inquadra il cartello di questo percorso.',
    };
  }

  const hashBody = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  const hashToken = hashBody ? new URLSearchParams(hashBody).get('qr') : null;
  const queryToken = url.searchParams.get('qr');
  const rawToken = hashToken ?? queryToken;

  if (!rawToken || !rawToken.trim()) {
    return {
      ok: false,
      reason: 'missing_token',
      message:
        'QR del percorso privo di codice di verifica. Inquadra il cartello ufficiale aggiornato.',
    };
  }

  const normalized = normalizeSecret(rawToken);
  if (!isValidSecret(normalized)) {
    return {
      ok: false,
      reason: 'invalid_format',
      message: 'Codice QR non valido o incompleto. Avvicinati al cartello e riprova.',
    };
  }

  return {
    ok: true,
    trackId: decodedTrackId,
    qrToken: normalized,
  };
}

/**
 * Feedback aptico opzionale su dispositivi che supportano la Vibration API.
 */
export function vibrateFeedback(pattern: number | number[]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    navigator.vibrate(pattern);
  } catch {
    // No-op se il browser blocca la vibrazione.
  }
}

function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.userAgent !== 'string') {
    return false;
  }
  return /Instagram|FBAN|FBAV|WhatsApp|Line\/|MicroMessenger|TikTok/i.test(navigator.userAgent);
}

/**
 * Restituisce un messaggio chiaro in italiano per guidare l'utente in caso di errore fotocamera.
 */
export function describeCameraError(err: unknown): string {
  const errName =
    err && typeof err === 'object' && 'name' in err && typeof err.name === 'string'
      ? err.name
      : '';

  if (isInAppBrowser()) {
    return 'Il browser interno (es. WhatsApp o Instagram) può bloccare la fotocamera. Apri questa pagina in Safari o Chrome e consenti l’accesso alla fotocamera.';
  }

  switch (errName) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'Accesso alla fotocamera negato. Abilita la fotocamera nelle impostazioni di Safari o Chrome (o apri il link direttamente in Safari/Chrome invece di WhatsApp/Instagram), poi tocca "Riprova fotocamera".';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'Nessuna fotocamera rilevata su questo dispositivo. Verifica che la fotocamera sia disponibile e riprova.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'La fotocamera è attualmente occupata da un’altra app. Chiudi le altre app che usano la fotocamera e riprova.';
    case 'OverconstrainedError':
      return 'Impossibile avviare la fotocamera posteriore con le impostazioni richieste. Riprova.';
    default:
      return 'Impossibile avviare la fotocamera. Controlla i permessi in Safari o Chrome e riprova.';
  }
}

function createBarcodeDetector(): BarcodeDetectorInstance | null {
  const ctor = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorConstructor })
    .BarcodeDetector;
  if (typeof ctor !== 'function') {
    return null;
  }
  try {
    return new ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

/**
 * Avvia la scansione QR live dalla fotocamera posteriore sul `<video>` fornito.
 * Restituisce una funzione `stop()` idempotente che rilascia immediatamente stream e timer.
 */
export function startLiveQrScan(
  videoEl: HTMLVideoElement,
  expectedTrackId: string,
  callbacks: LiveQrScanCallbacks,
): () => void {
  let stopped = false;
  let stream: MediaStream | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let rafId: number | null = null;
  let lastInvalidMessage = '';
  let lastInvalidAt = 0;

  const stop = (): void => {
    if (stopped) return;
    stopped = true;

    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }

    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors during cleanup.
        }
      }
      stream = null;
    }

    try {
      videoEl.pause();
    } catch {
      // Ignore pause errors if media was never started.
    }
    videoEl.srcObject = null;
  };

  const handleDecodedValue = (rawValue: string): void => {
    if (stopped) return;
    const parsed = parseTrackQrPayload(rawValue, expectedTrackId);
    if (parsed.ok) {
      stop();
      vibrateFeedback(50);
      callbacks.onDetected(parsed.qrToken);
      return;
    }

    const now = Date.now();
    if (parsed.message !== lastInvalidMessage || now - lastInvalidAt >= INVALID_QR_THROTTLE_MS) {
      lastInvalidMessage = parsed.message;
      lastInvalidAt = now;
      vibrateFeedback([30, 40, 30]);
      callbacks.onInvalidQr(parsed.message);
    }
  };

  // Hook deterministico per test E2E.
  if (typeof globalThis.__PAL_MOCK_QR_SCAN__ === 'function') {
    const mock = globalThis.__PAL_MOCK_QR_SCAN__();
    if (mock.kind === 'hang') {
      callbacks.onReady?.();
      return stop;
    }

    if (mock.kind === 'error') {
      timerId = setTimeout(() => {
        if (stopped) return;
        const err = new Error(mock.errorName);
        err.name = mock.errorName;
        stop();
        callbacks.onError(describeCameraError(err));
      }, 0);
      return stop;
    }

    callbacks.onReady?.();
    const delay = Math.max(0, mock.delayMs ?? 0);
    timerId = setTimeout(() => {
      if (stopped) return;
      handleDecodedValue(mock.rawValue);
    }, delay);
    return stop;
  }

  const startCamera = async (): Promise<void> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      const err = new Error('Camera API unavailable');
      err.name = 'SecurityError';
      stop();
      callbacks.onError(describeCameraError(err));
      return;
    }

    let mediaStream: MediaStream;
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
    } catch (err) {
      stop();
      callbacks.onError(describeCameraError(err));
      return;
    }

    if (stopped) {
      for (const track of mediaStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore cleanup errors.
        }
      }
      return;
    }

    stream = mediaStream;
    videoEl.srcObject = mediaStream;

    try {
      await videoEl.play();
    } catch {
      // Alcuni browser avviano il video tramite autoplay senza risolvere play().
    }

    if (stopped) {
      stop();
      return;
    }

    callbacks.onReady?.();

    let detector = createBarcodeDetector();
    let canvas: HTMLCanvasElement | null = null;
    let ctx: CanvasRenderingContext2D | null = null;

    const scanWithJsQr = (): void => {
      if (videoEl.readyState < 2 || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
        return;
      }
      if (!canvas) {
        canvas = document.createElement('canvas');
        ctx = canvas.getContext('2d', { willReadFrequently: true });
      }
      if (!ctx) return;

      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;
      const scale = Math.min(1, JSQR_MAX_DIMENSION / Math.max(vw, vh));
      const width = Math.max(1, Math.round(vw * scale));
      const height = Math.max(1, Math.round(vh * scale));

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      ctx.drawImage(videoEl, 0, 0, width, height);
      const imageData = ctx.getImageData(0, 0, width, height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'dontInvert',
      });
      if (decoded?.data) {
        handleDecodedValue(decoded.data);
      }
    };

    const scheduleNextTick = (): void => {
      if (stopped) return;
      timerId = setTimeout(() => {
        if (stopped) return;
        if (typeof requestAnimationFrame === 'function') {
          rafId = requestAnimationFrame(() => {
            rafId = null;
            void tick();
          });
        } else {
          void tick();
        }
      }, JSQR_SCAN_INTERVAL_MS);
    };

    const tick = async (): Promise<void> => {
      if (stopped) return;

      if (detector && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        try {
          const codes = await detector.detect(videoEl);
          if (stopped) return;
          for (const code of codes) {
            if (code.rawValue) {
              handleDecodedValue(code.rawValue);
              if (stopped) return;
            }
          }
        } catch {
          // Fallback automatico a jsQR se BarcodeDetector fallisce a runtime.
          detector = null;
          scanWithJsQr();
        }
      } else {
        scanWithJsQr();
      }

      scheduleNextTick();
    };

    scheduleNextTick();
  };

  void startCamera();

  return stop;
}
