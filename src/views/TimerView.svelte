<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import StopConfirmButton from '../components/StopConfirmButton.svelte';
  import { equivalentDistanceM, formatDistance, formatDuration } from '../lib/pace';
  import { discardSession, finishSession, RpcError } from '../lib/rpc';
  import type { StoredProfile } from '../lib/storage';
  import { enqueueFinish, isRetryableFinishError } from '../lib/sync-queue';
  import {
    cancelStop,
    clearTimer,
    getElapsedMs,
    getTimerState,
    recordLapSplit,
    requestStop,
    type ActiveTimerState,
  } from '../lib/timer';
  import { createWakeLock } from '../lib/wake-lock';
  import type { FinishSessionResult, SessionMode, TrackInfo } from '../types/rpc';

  const STOP_WINDOW_MS = 5_000;

  export type TimerFinishedOutcome =
    | {
        kind: 'synced';
        mode: SessionMode;
        lapsTarget: number;
        result: FinishSessionResult;
      }
    | {
        kind: 'queued';
        mode: SessionMode;
        lapsTarget: number;
        sessionId: string;
        clientDurationMs: number;
        splitsMs: number[] | null;
      };

  interface Props {
    profile: StoredProfile;
    trackInfo: TrackInfo;
    initialState: ActiveTimerState;
    onFinished: (outcome: TimerFinishedOutcome) => void;
    onDiscarded: () => void;
  }

  let { profile, trackInfo, initialState, onFinished, onDiscarded }: Props = $props();

  let timerState = $state<ActiveTimerState>(untrack(() => initialState));
  let nowMs = $state(Date.now());
  let saving = $state(false);
  let errorMsg = $state<string | null>(null);
  let wakeSupported = $state(false);
  let wakeActive = $state(false);

  const elapsedMs = $derived(getElapsedMs(timerState, nowMs));
  const targetDistanceM = $derived(
    equivalentDistanceM(timerState.lapsTarget, trackInfo.lap_length_m),
  );
  const currentLap = $derived(
    Math.min(timerState.splitsMs.length + 1, timerState.lapsTarget),
  );

  const countdownSeconds = $derived.by(() => {
    if (timerState.pendingStopAtClientMs === null) return 5;
    const remainingMs = Math.max(
      0,
      timerState.pendingStopAtClientMs + STOP_WINDOW_MS - nowMs,
    );
    return Math.ceil(remainingMs / 1000);
  });

  async function finalizeSession() {
    if (saving) return;
    saving = true;
    errorMsg = null;

    const latest = getTimerState() ?? timerState;
    const clientDurationMs = getElapsedMs(latest, Date.now());
    const splitsMs = latest.splitsMs.length > 0 ? latest.splitsMs : null;

    try {
      const result = await finishSession({
        secret: profile.secret,
        session_id: latest.sessionId,
        client_duration_ms: clientDurationMs,
        splits_ms: splitsMs,
      });
      clearTimer();
      onFinished({
        kind: 'synced',
        mode: latest.mode,
        lapsTarget: latest.lapsTarget,
        result,
      });
    } catch (err) {
      if (isRetryableFinishError(err)) {
        enqueueFinish({
          secret: profile.secret,
          session_id: latest.sessionId,
          client_duration_ms: clientDurationMs,
          splits_ms: splitsMs,
        });
        clearTimer();
        onFinished({
          kind: 'queued',
          mode: latest.mode,
          lapsTarget: latest.lapsTarget,
          sessionId: latest.sessionId,
          clientDurationMs,
          splitsMs,
        });
        return;
      }
      errorMsg =
        err instanceof RpcError
          ? err.message
          : 'Errore durante il salvataggio della sessione.';
      saving = false;
    }
  }

  function tick() {
    const currentNow = Date.now();
    nowMs = currentNow;
    const pending = timerState.pendingStopAtClientMs;
    if (pending !== null && !saving && currentNow - pending >= STOP_WINDOW_MS) {
      void finalizeSession();
    }
  }

  function handleRecordSplit() {
    const res = recordLapSplit(Date.now());
    if (res) {
      timerState = res.state;
      nowMs = Date.now();
    }
  }

  function handleRequestStop() {
    const updated = requestStop(Date.now());
    if (updated) {
      timerState = updated;
      nowMs = Date.now();
    }
  }

  function handleCancelStop() {
    const updated = cancelStop();
    if (updated) {
      timerState = updated;
      nowMs = Date.now();
    }
  }

  async function handleDiscard() {
    if (saving) return;
    saving = true;
    try {
      await discardSession({
        secret: profile.secret,
        session_id: timerState.sessionId,
      });
    } catch {
      // Anche offline consentiamo di abbandonare localmente la sessione in corso
    } finally {
      clearTimer();
      saving = false;
      onDiscarded();
    }
  }

  onMount(() => {
    const wakeLock = createWakeLock((active) => {
      wakeActive = active;
    });
    wakeSupported = wakeLock.supported;
    if (wakeLock.supported) {
      void wakeLock.acquire();
    }

    const intervalId = window.setInterval(tick, 200);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        const persisted = getTimerState();
        if (persisted) timerState = persisted;
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      void wakeLock.release();
    };
  });
</script>

<section class="view-main" aria-labelledby="timer-title">
  <div class="row-between">
    <h1 id="timer-title" class="sr-only">Cronometro sessione</h1>
    <span class="badge badge-accent">
      {timerState.mode === 'run' ? 'Corsa' : 'Camminata'} · {timerState.lapsTarget}{' '}
      {timerState.lapsTarget === 1 ? 'giro' : 'giri'} · {formatDistance(targetDistanceM)}
    </span>
    {#if wakeSupported}
      <span class="badge {wakeActive ? 'badge-ok' : ''}">
        {wakeActive ? 'Schermo attivo' : 'Schermo standard'}
      </span>
    {/if}
  </div>

  {#if !wakeSupported}
    <p class="field-hint">
      Blocco schermo automatico non supportato: tieni lo schermo sveglio se vuoi vedere il tempo.
    </p>
  {/if}

  <div class="card timer-card">
    <p class="timer-sub tabular">
      Giro {currentLap} di {timerState.lapsTarget}
    </p>
    <div class="timer-display" aria-live="off">
      {formatDuration(elapsedMs)}
    </div>
    {#if timerState.splitsMs.length > 0}
      <p class="field-hint tabular" style="text-align:center;">
        Ultimo intertempo ({timerState.splitsMs.length}):{' '}
        <strong>{formatDuration(timerState.splitsMs[timerState.splitsMs.length - 1], true)}</strong>
      </p>
    {/if}
  </div>

  {#if errorMsg}
    <div class="banner banner-danger" role="alert">
      <span>{errorMsg}</span>
    </div>
  {/if}

  <div class="thumb-zone">
    <button
      type="button"
      class="btn btn-outline btn-block"
      disabled={saving || timerState.pendingStopAtClientMs !== null}
      onclick={handleRecordSplit}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 3v18h2v-7h12l-3-4.5L19 5H7V3Z" fill="currentColor" />
      </svg>
      <span>GIRO ({timerState.splitsMs.length})</span>
    </button>

    <StopConfirmButton
      pendingStopAtClientMs={timerState.pendingStopAtClientMs}
      {countdownSeconds}
      disabled={saving}
      onRequestStop={handleRequestStop}
      onCancelStop={handleCancelStop}
      onConfirmStop={() => void finalizeSession()}
      onDiscardSession={() => void handleDiscard()}
    />
  </div>
</section>

<style>
  .timer-card {
    padding: 1.5rem 1rem;
    gap: 0.65rem;
  }
</style>
