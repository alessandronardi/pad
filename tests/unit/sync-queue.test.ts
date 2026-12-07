import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RpcError, setRpcFetch } from '../../src/lib/rpc';
import {
  MAX_QUEUE_AGE_MS,
  enqueueFinish,
  flushFinishQueue,
  getPendingFinishes,
  initSyncQueueLifecycle,
  isRetryableFinishError,
  onSyncQueueStatus,
  type SyncQueueEvent,
} from '../../src/lib/sync-queue';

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

function createEventTargetMock() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string) {
      for (const fn of listeners.get(type) ?? []) {
        fn();
      }
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

describe('sync-queue', () => {
  let unsubscribe: (() => void) | null = null;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    setRpcFetch(null);
  });

  afterEach(() => {
    unsubscribe?.();
    unsubscribe = null;
    setRpcFetch(null);
    vi.restoreAllMocks();
  });

  it('classifies retryable vs permanent finish errors', () => {
    expect(
      isRetryableFinishError(
        new RpcError('offline', { code: 'NETWORK_ERROR', status: 0, isRetryable: true }),
      ),
    ).toBe(true);
    expect(
      isRetryableFinishError(
        new RpcError('invalid', { code: 'ERR_UNAUTHORIZED', status: 400, isRetryable: false }),
      ),
    ).toBe(false);
    expect(isRetryableFinishError(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('enqueues failed finishes, keeps them within 2h, and drops items older than 2h', async () => {
    const events: SyncQueueEvent[] = [];
    unsubscribe = onSyncQueueStatus((ev) => events.push(ev));

    const t0 = 1_700_000_000_000;
    enqueueFinish(
      {
        secret: 'ABCDEFGHJKLMNPQRST23',
        session_id: 'sess-a',
        client_duration_ms: 95_000,
        splits_ms: [95_000],
        qr_token: 'MNTREALETESTQR234567',
      },
      t0,
    );

    // Within 2h boundary (exact 7200000 ms) -> still pending
    expect(getPendingFinishes(t0 + MAX_QUEUE_AGE_MS)).toHaveLength(1);

    // Past 2h boundary -> expired & dropped
    expect(getPendingFinishes(t0 + MAX_QUEUE_AGE_MS + 1)).toHaveLength(0);
    expect(events.some((e) => e.type === 'enqueued' && e.session_id === 'sess-a')).toBe(true);
    expect(
      events.some(
        (e) => e.type === 'dropped' && e.session_id === 'sess-a' && e.reason === 'expired',
      ),
    ).toBe(true);
  });

  it('retries queued finishes on online and visibilitychange events', async () => {
    const windowMock = createEventTargetMock();
    const documentMock = {
      ...createEventTargetMock(),
      visibilityState: 'hidden' as DocumentVisibilityState,
    };

    Object.defineProperty(globalThis, 'window', {
      value: windowMock,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: documentMock,
      configurable: true,
      writable: true,
    });

    const events: SyncQueueEvent[] = [];
    unsubscribe = onSyncQueueStatus((ev) => events.push(ev));

    let online = false;
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      if (!online) {
        throw new TypeError('NetworkError');
      }
      return new Response(
        JSON.stringify({
          session_id: 'sess-retry',
          duration_ms: 90_000,
          status: 'valid',
          is_personal_record: true,
          rank_month: 1,
          rank_all: 2,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    setRpcFetch(fetchMock as unknown as typeof fetch);

    enqueueFinish({
      secret: 'ABCDEFGHJKLMNPQRST23',
      session_id: 'sess-retry',
      client_duration_ms: 90_000,
      splits_ms: [90_000],
      qr_token: 'MNTREALETESTQR234567',
    });

    const stopLifecycle = initSyncQueueLifecycle();
    // Wait for initial bootstrap flush attempt (fails while offline)
    await new Promise((r) => setTimeout(r, 15));
    expect(getPendingFinishes()).toHaveLength(1);
    expect(events.some((e) => e.type === 'retry_later')).toBe(true);

    // Hidden visibilitychange should NOT flush when visibilityState is 'hidden'
    const callsBeforeHidden = fetchMock.mock.calls.length;
    documentMock.dispatch('visibilitychange');
    await new Promise((r) => setTimeout(r, 10));
    expect(fetchMock.mock.calls.length).toBe(callsBeforeHidden);

    // Network comes back -> online event triggers flush and succeeds
    online = true;
    windowMock.dispatch('online');
    await new Promise((r) => setTimeout(r, 15));
    expect(getPendingFinishes()).toHaveLength(0);
    expect(events.some((e) => e.type === 'synced' && e.session_id === 'sess-retry')).toBe(true);

    const lastSuccessCall = fetchMock.mock.calls.at(-1);
    const parsedRetryBody = JSON.parse(String(lastSuccessCall?.[1]?.body ?? '{}')) as Record<
      string,
      unknown
    >;
    expect(parsedRetryBody.qr_token).toBe('MNTREALETESTQR234567');
    expect(parsedRetryBody.session_id).toBe('sess-retry');

    // Also verify visibilityState === 'visible' triggers flush for newly queued item
    online = false;
    enqueueFinish({
      secret: 'ABCDEFGHJKLMNPQRST23',
      session_id: 'sess-vis',
      client_duration_ms: 88_000,
      splits_ms: null,
      qr_token: 'MNTREALETESTQR234567',
    });
    online = true;
    documentMock.visibilityState = 'visible';
    documentMock.dispatch('visibilitychange');
    await new Promise((r) => setTimeout(r, 15));
    expect(getPendingFinishes()).toHaveLength(0);
    expect(events.some((e) => e.type === 'synced' && e.session_id === 'sess-vis')).toBe(true);

    const lastVisCall = fetchMock.mock.calls.at(-1);
    const parsedVisBody = JSON.parse(String(lastVisCall?.[1]?.body ?? '{}')) as Record<
      string,
      unknown
    >;
    expect(parsedVisBody.qr_token).toBe('MNTREALETESTQR234567');
    expect(parsedVisBody.session_id).toBe('sess-vis');

    stopLifecycle();
    expect(windowMock.listenerCount('online')).toBe(0);
    expect(documentMock.listenerCount('visibilitychange')).toBe(0);

    // Also confirm direct flushFinishQueue returns accurate counts
    const emptyFlush = await flushFinishQueue();
    expect(emptyFlush).toEqual({ synced: [], remaining: 0, droppedExpired: 0 });
  });
});
