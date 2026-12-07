/**
 * Coda offline per il salvataggio ritardato di `finish_session`.
 * Mantiene gli elementi al massimo per 2 ore (7.200.000 ms) e ritenta su rete/visibilità/avvio.
 */

import type { FinishSessionResult } from '../types/rpc';
import { finishSession, RpcError } from './rpc';
import {
  getStoredFinishQueue,
  saveStoredFinishQueue,
  type QueuedFinishItem,
} from './storage';

export type { QueuedFinishItem };

/** Età massima di un elemento in coda: 2 ore. */
export const MAX_QUEUE_AGE_MS = 7_200_000;

export type SyncQueueEvent =
  | { type: 'enqueued'; session_id: string; pendingCount: number }
  | { type: 'synced'; session_id: string; result: FinishSessionResult; pendingCount: number }
  | { type: 'retry_later'; session_id: string; error: unknown; pendingCount: number }
  | { type: 'dropped'; session_id: string; reason: 'expired' | 'rejected'; error?: unknown; pendingCount: number };

export type SyncQueueListener = (event: SyncQueueEvent) => void;

export interface FlushQueueResult {
  synced: FinishSessionResult[];
  remaining: number;
  droppedExpired: number;
}

const listeners = new Set<SyncQueueListener>();
let inFlightFlush: Promise<FlushQueueResult> | null = null;

function emit(event: SyncQueueEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Non bloccare gli altri listener se una callback fallisce
    }
  }
}

function pruneExpired(
  items: QueuedFinishItem[],
  now: number,
): { valid: QueuedFinishItem[]; expired: QueuedFinishItem[] } {
  const valid: QueuedFinishItem[] = [];
  const expired: QueuedFinishItem[] = [];
  for (const item of items) {
    if (now - item.queued_at_ms > MAX_QUEUE_AGE_MS) {
      expired.push(item);
    } else {
      valid.push(item);
    }
  }
  return { valid, expired };
}

/**
 * Determina se un errore di `finish_session` è temporaneo (rete/timeout/5xx) e va accodato.
 */
export function isRetryableFinishError(err: unknown): boolean {
  if (err instanceof RpcError) {
    return err.isRetryable;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  return false;
}

/**
 * Registra un listener per gli aggiornamenti di stato della coda offline.
 */
export function onSyncQueueStatus(listener: SyncQueueListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Restituisce gli elementi non scaduti attualmente in coda (scartando eventuali scaduti > 2h).
 */
export function getPendingFinishes(now: number = Date.now()): QueuedFinishItem[] {
  const raw = getStoredFinishQueue();
  if (raw.length === 0) return [];
  const { valid, expired } = pruneExpired(raw, now);
  if (expired.length > 0) {
    saveStoredFinishQueue(valid);
    for (const item of expired) {
      emit({
        type: 'dropped',
        session_id: item.session_id,
        reason: 'expired',
        pendingCount: valid.length,
      });
    }
  }
  return valid;
}

/**
 * Aggiunge una chiusura sessione alla coda offline persistente.
 */
export function enqueueFinish(
  item: Omit<QueuedFinishItem, 'queued_at_ms'> & { queued_at_ms?: number },
  now: number = Date.now(),
): QueuedFinishItem[] {
  const queuedAt = item.queued_at_ms ?? now;
  const current = getPendingFinishes(now);
  const nextItem: QueuedFinishItem = {
    secret: item.secret,
    session_id: item.session_id,
    client_duration_ms: item.client_duration_ms,
    splits_ms: item.splits_ms ?? null,
    qr_token: item.qr_token,
    queued_at_ms: queuedAt,
  };
  const filtered = current.filter((existing) => existing.session_id !== nextItem.session_id);
  const updated = [...filtered, nextItem];
  saveStoredFinishQueue(updated);
  emit({
    type: 'enqueued',
    session_id: nextItem.session_id,
    pendingCount: updated.length,
  });
  return updated;
}

/**
 * Tenta di inviare tutte le sessioni accodate non scadute.
 */
export async function flushFinishQueue(now: number = Date.now()): Promise<FlushQueueResult> {
  if (inFlightFlush) {
    return inFlightFlush;
  }

  inFlightFlush = (async (): Promise<FlushQueueResult> => {
    const initialRaw = getStoredFinishQueue();
    const { valid, expired } = pruneExpired(initialRaw, now);
    if (expired.length > 0) {
      saveStoredFinishQueue(valid);
      for (const item of expired) {
        emit({
          type: 'dropped',
          session_id: item.session_id,
          reason: 'expired',
          pendingCount: valid.length,
        });
      }
    }

    if (valid.length === 0) {
      return { synced: [], remaining: 0, droppedExpired: expired.length };
    }

    const synced: FinishSessionResult[] = [];
    const remaining: QueuedFinishItem[] = [];

    for (let i = 0; i < valid.length; i++) {
      const item = valid[i];
      try {
        const result = await finishSession({
          secret: item.secret,
          session_id: item.session_id,
          client_duration_ms: item.client_duration_ms,
          splits_ms: item.splits_ms,
          qr_token: item.qr_token,
        });
        synced.push(result);
        const pendingCount = valid.length - i - 1 + remaining.length;
        emit({
          type: 'synced',
          session_id: item.session_id,
          result,
          pendingCount,
        });
      } catch (err) {
        if (isRetryableFinishError(err)) {
          remaining.push(item);
          const pendingCount = valid.length - i - 1 + remaining.length;
          emit({
            type: 'retry_later',
            session_id: item.session_id,
            error: err,
            pendingCount,
          });
        } else {
          const pendingCount = valid.length - i - 1 + remaining.length;
          emit({
            type: 'dropped',
            session_id: item.session_id,
            reason: 'rejected',
            error: err,
            pendingCount,
          });
        }
      }
    }

    saveStoredFinishQueue(remaining);
    return {
      synced,
      remaining: remaining.length,
      droppedExpired: expired.length,
    };
  })();

  try {
    return await inFlightFlush;
  } finally {
    inFlightFlush = null;
  }
}

/**
 * Registra i listener su `online`, `visibilitychange` e avvia un primo flush all'avvio dell'app.
 */
export function initSyncQueueLifecycle(): () => void {
  const triggerFlush = () => {
    void flushFinishQueue();
  };

  const handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      triggerFlush();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', triggerFlush);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  triggerFlush();

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', triggerFlush);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}
