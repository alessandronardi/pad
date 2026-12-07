/**
 * Wrapper per Screen Wake Lock API (`navigator.wakeLock.request('screen')`).
 * Mantiene lo schermo attivo durante la corsa e riacquisisce automaticamente su `visibilitychange`.
 */

export interface WakeLockController {
  readonly supported: boolean;
  readonly active: boolean;
  acquire: () => Promise<boolean>;
  release: () => Promise<void>;
}

/**
 * Crea un controller Wake Lock sicuro anche in ambienti privi di `navigator.wakeLock`.
 */
export function createWakeLock(onStateChange?: (active: boolean) => void): WakeLockController {
  let sentinel: WakeLockSentinel | null = null;
  let desiredActive = false;
  let listenerBound = false;

  const isSupported = (): boolean =>
    typeof navigator !== 'undefined' &&
    typeof navigator.wakeLock !== 'undefined' &&
    typeof navigator.wakeLock.request === 'function';

  const notify = (): void => {
    onStateChange?.(desiredActive && sentinel !== null);
  };

  const requestLock = async (): Promise<boolean> => {
    if (!isSupported() || !desiredActive) return false;
    try {
      const next = await navigator.wakeLock.request('screen');
      sentinel = next;
      next.addEventListener(
        'release',
        () => {
          if (sentinel === next) {
            sentinel = null;
            notify();
          }
        },
        { once: true },
      );
      notify();
      return true;
    } catch {
      sentinel = null;
      notify();
      return false;
    }
  };

  const handleVisibilityChange = (): void => {
    if (
      desiredActive &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      sentinel === null
    ) {
      void requestLock();
    }
  };

  const acquire = async (): Promise<boolean> => {
    if (!isSupported()) return false;
    desiredActive = true;
    if (!listenerBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      listenerBound = true;
    }
    if (sentinel !== null) {
      notify();
      return true;
    }
    return requestLock();
  };

  const release = async (): Promise<void> => {
    desiredActive = false;
    if (listenerBound && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      listenerBound = false;
    }
    const current = sentinel;
    sentinel = null;
    if (current) {
      try {
        await current.release();
      } catch {
        // Ignora errori se il sentinel è già stato rilasciato dal browser
      }
    }
    notify();
  };

  return {
    get supported(): boolean {
      return isSupported();
    },
    get active(): boolean {
      return desiredActive && sentinel !== null;
    },
    acquire,
    release,
  };
}
