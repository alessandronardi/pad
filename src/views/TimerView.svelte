<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { DEFAULT_COUNTDOWN_S, STOP_QR_WINDOW_MS } from '../config';
  import Icon from '../components/Icon.svelte';
  import QrScannerModal from '../components/QrScannerModal.svelte';
  import StopConfirmButton from '../components/StopConfirmButton.svelte';
  import { equivalentDistanceM, formatDistance, formatDuration } from '../lib/pace';
  import { vibrateFeedback } from '../lib/qr-scanner';
  import { discardSession, finishSession, RpcError } from '../lib/rpc';
  import type { StoredProfile } from '../lib/storage';
  import { enqueueFinish, isRetryableFinishError } from '../lib/sync-queue';
  import {
    canRecordLapSplit,
    cancelStop,
    clearTimer,
    expirePendingStop,
    getCountdownRemainingMs,
    getElapsedMs,
    getStopValidationRemainingMs,
    getTimerState,
    isInCountdown,
    recordLapSplit,
    requestStop,
    type ActiveTimerState,
  } from '../lib/timer';
  import { createWakeLock } from '../lib/wake-lock';
  import type { FinishSessionResult, SessionMode, TrackInfo } from '../types/rpc';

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
  let stopExpiredNotice = $state(false);
  let wakeSupported = $state(false);
  let wakeActive = $state(false);

  let wasInCountdown = isInCountdown(untrack(() => initialState), Date.now());
  let lastVibratedCountdownSec: number | null = null;

  const inCountdown = $derived(isInCountdown(timerState, nowMs));
  const countdownRemainingMs = $derived(getCountdownRemainingMs(timerState, nowMs));
  const countdownTotalMs = $derived((timerState.countdownSec ?? DEFAULT_COUNTDOWN_S) * 1000);
  const countdownDisplaySec = $derived(Math.ceil(countdownRemainingMs / 1000));
  const countdownProgressPct = $derived(
    countdownTotalMs > 0
      ? Math.max(0, Math.min(100, (countdownRemainingMs / countdownTotalMs) * 100))
      : 0,
  );

  const elapsedMs = $derived(getElapsedMs(timerState, nowMs));
  const isPendingStop = $derived(timerState.pendingStopAtClientMs !== null);
  const stopRemainingMs = $derived(
    getStopValidationRemainingMs(timerState, STOP_QR_WINDOW_MS, nowMs),
  );
  const stopRemainingSec = $derived(Math.ceil(stopRemainingMs / 1000));
  const canSplit = $derived(canRecordLapSplit(timerState, nowMs));

  const targetDistanceM = $derived(
    equivalentDistanceM(timerState.lapsTarget, trackInfo.lap_length_m),
  );
  const currentLap = $derived(
    Math.min(timerState.splitsMs.length + 1, timerState.lapsTarget),
  );

  async function finalizeSession(qrToken: string) {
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
        qr_token: qrToken,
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
          qr_token: qrToken,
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

    const currentlyInCountdown = isInCountdown(timerState, currentNow);
    const isPageVisible =
      typeof document === 'undefined' || document.visibilityState === 'visible';

    if (currentlyInCountdown) {
      wasInCountdown = true;
      const secLeft = Math.ceil(getCountdownRemainingMs(timerState, currentNow) / 1000);
      if (secLeft >= 1 && secLeft <= 3 && secLeft !== lastVibratedCountdownSec) {
        lastVibratedCountdownSec = secLeft;
        if (isPageVisible) {
          vibrateFeedback(40);
        }
      }
    } else if (wasInCountdown) {
      wasInCountdown = false;
      lastVibratedCountdownSec = null;
      if (isPageVisible) {
        vibrateFeedback([120, 60, 160]);
      }
    }

    if (timerState.pendingStopAtClientMs !== null && !saving) {
      const { expired, state } = expirePendingStop(STOP_QR_WINDOW_MS, currentNow);
      if (expired && state) {
        timerState = state;
        stopExpiredNotice = true;
        errorMsg = null;
      }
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
    stopExpiredNotice = false;
    errorMsg = null;
    const updated = requestStop(Date.now());
    if (updated) {
      timerState = updated;
      nowMs = Date.now();
    }
  }

  function handleCancelStop() {
    if (saving) return;
    errorMsg = null;
    const updated = cancelStop();
    if (updated) {
      timerState = updated;
      nowMs = Date.now();
    }
  }

  function handleStopQrDetected(qrToken: string) {
    if (saving) return;
    vibrateFeedback([100, 50, 100]);
    void finalizeSession(qrToken);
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

    tick();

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
      <Icon name={timerState.mode === 'run' ? 'run' : 'walk'} size={15} />
      <span>
        {timerState.mode === 'run' ? 'Corsa' : 'Camminata'} · {timerState.lapsTarget}{' '}
        {timerState.lapsTarget === 1 ? 'giro' : 'giri'} · {formatDistance(targetDistanceM)}
      </span>
    </span>
    {#if wakeSupported}
      <span class="badge {wakeActive ? 'badge-ok' : ''}">
        <Icon name="bolt" size={15} />
        <span>{wakeActive ? 'Schermo attivo' : 'Schermo standard'}</span>
      </span>
    {/if}
  </div>

  {#if !wakeSupported}
    <p class="field-hint">
      Blocco schermo automatico non supportato: tieni lo schermo sveglio se vuoi vedere il tempo.
    </p>
  {/if}

  {#if inCountdown}
    <div class="card timer-card countdown-card" role="status" aria-live="polite">
      <div class="row-between">
        <span class="badge badge-warn countdown-badge">
          PREPARATI ALLA PARTENZA
        </span>
        <span class="timer-sub tabular" style="margin:0;">
          Via tra {countdownDisplaySec} s
        </span>
      </div>

      <div class="countdown-giant tabular" aria-label="Secondi alla partenza">
        {countdownDisplaySec}
      </div>

      <div class="countdown-bar countdown-bar-lg" aria-hidden="true">
        <div class="countdown-bar-fill" style="width: {countdownProgressPct}%"></div>
      </div>

      <p class="countdown-hint">
        Puoi bloccare lo schermo e mettere il telefono in tasca
      </p>
    </div>

    <div class="thumb-zone">
      <button
        type="button"
        class="btn btn-danger btn-block"
        disabled={saving}
        onclick={() => void handleDiscard()}
      >
        <Icon name="trash" size={20} />
        <span>{saving ? 'Annullamento...' : 'Annulla partenza'}</span>
      </button>
    </div>
  {:else}
    <div class="card timer-card">
      <div class="row-between">
        <span class="live-badge">
          <span class="live-dot" aria-hidden="true"></span>
          <span>LIVE</span>
        </span>
        <p class="timer-sub tabular" style="margin:0;">
          Giro {currentLap} di {timerState.lapsTarget}
        </p>
      </div>

      <div class="lap-stepper" aria-hidden="true">
        {#each Array.from({ length: timerState.lapsTarget }, (_, idx) => idx) as idx}
          <span
            class="lap-seg {idx < timerState.splitsMs.length
              ? 'is-done'
              : idx === currentLap - 1
                ? 'is-current'
                : ''}"
          ></span>
        {/each}
      </div>

      <div class="timer-display tabular" aria-live="off">
        {formatDuration(elapsedMs)}
      </div>

      {#if timerState.splitsMs.length > 0}
        <div class="split-pill tabular">
          Ultimo intertempo ({timerState.splitsMs.length}):{' '}
          <strong>
            {formatDuration(timerState.splitsMs[timerState.splitsMs.length - 1], true)}
          </strong>
        </div>
      {/if}
    </div>

    {#if stopExpiredNotice}
      <div class="banner banner-warn" role="status" aria-live="polite">
        <Icon name="alert" size={20} />
        <span>
          <strong>Finestra QR scaduta (60 s):</strong> lo stop è decaduto e il cronometro è
          ripartito dal tempo reale. Avvicinati al cartello e tocca di nuovo STOP per confermare
          l'arrivo, oppure annulla la sessione.
        </span>
      </div>
    {/if}

    {#if errorMsg && !isPendingStop}
      <div class="banner banner-danger" role="alert">
        <Icon name="alert" size={20} />
        <span>{errorMsg}</span>
      </div>
    {/if}

    <div class="thumb-zone">
      {#if timerState.lapsTarget > 1}
        <button
          type="button"
          class="btn btn-outline btn-block"
          disabled={saving || isPendingStop || !canSplit}
          onclick={handleRecordSplit}
        >
          <Icon name="lap" size={20} />
          <span>
            {canSplit
              ? `GIRO (${timerState.splitsMs.length})`
              : 'Ultimo giro — usa STOP al traguardo'}
          </span>
        </button>
      {/if}

      <StopConfirmButton
        disabled={saving || isPendingStop}
        onRequestStop={handleRequestStop}
        onDiscardSession={() => void handleDiscard()}
      />
    </div>

    {#if isPendingStop}
      <QrScannerModal
        purpose="stop"
        trackId={trackInfo.id}
        trackName={trackInfo.name}
        frozenDurationLabel={formatDuration(elapsedMs, true)}
        remainingSeconds={stopRemainingSec}
        busy={saving}
        externalError={errorMsg}
        onDetected={handleStopQrDetected}
        onCancel={handleCancelStop}
        onDiscardSession={() => void handleDiscard()}
      />
    {/if}
  {/if}
</section>

<style>
  .timer-card {
    padding: 1.35rem 1.1rem;
    gap: 0.85rem;
    border-top: 4px solid var(--accent-vivid, var(--accent));
  }

  .countdown-card {
    border-top-color: var(--warn-border);
    align-items: stretch;
    text-align: center;
  }

  .countdown-badge {
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .countdown-giant {
    font-size: clamp(4.75rem, 24vw, 6.75rem);
    font-weight: 900;
    line-height: 1;
    letter-spacing: -0.04em;
    color: var(--text);
    padding: 0.5rem 0;
  }

  .countdown-bar-lg {
    height: 10px;
  }

  .countdown-hint {
    margin: 0.25rem 0 0;
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .split-pill {
    text-align: center;
    font-size: 0.92rem;
    color: var(--text-muted);
    background: var(--bg-elevated);
    border-radius: var(--radius-sm);
    padding: 0.5rem 0.75rem;
  }
</style>
