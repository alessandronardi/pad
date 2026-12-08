<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { DEFAULT_COUNTDOWN_S, STOP_QR_WINDOW_MS } from '../config';
  import Icon from '../components/Icon.svelte';
  import QrScannerModal from '../components/QrScannerModal.svelte';
  import StopConfirmButton from '../components/StopConfirmButton.svelte';
  import { equivalentDistanceM, formatDistance, formatDuration } from '../lib/pace';
  import { computePacerStatus, formatPacerDelta } from '../lib/pacer';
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
    isFreeTimer,
    isInCountdown,
    recordLapSplit,
    requestStop,
    summarizeFreeRun,
    type ActiveTimerState,
  } from '../lib/timer';
  import { createWakeLock } from '../lib/wake-lock';
  import type { FinishSessionResult, SessionMode, TrackInfo } from '../types/rpc';

  export type TimerFinishedOutcome =
    | {
        kind: 'synced';
        mode: SessionMode;
        lapsTarget: number;
        splitsMs: number[] | null;
        result: FinishSessionResult;
      }
    | {
        kind: 'queued';
        mode: SessionMode;
        lapsTarget: number;
        sessionId: string;
        clientDurationMs: number;
        splitsMs: number[] | null;
      }
    | {
        kind: 'free';
        mode: SessionMode;
        lapsTarget: number;
        sessionId: string;
        durationMs: number;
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

  const isFreeRun = $derived(isFreeTimer(timerState));
  const elapsedMs = $derived(getElapsedMs(timerState, nowMs));
  const isPendingStop = $derived(!isFreeRun && timerState.pendingStopAtClientMs !== null);
  const stopRemainingMs = $derived(
    getStopValidationRemainingMs(timerState, STOP_QR_WINDOW_MS, nowMs),
  );
  const stopRemainingSec = $derived(Math.ceil(stopRemainingMs / 1000));
  const canSplit = $derived(canRecordLapSplit(timerState, nowMs));

  const targetDistanceM = $derived(
    equivalentDistanceM(timerState.lapsTarget, trackInfo.lap_length_m),
  );
  const currentLap = $derived(
    isFreeRun
      ? timerState.splitsMs.length + 1
      : Math.min(timerState.splitsMs.length + 1, timerState.lapsTarget),
  );
  const freeCompletedLaps = $derived(timerState.splitsMs.length);
  const freeEstimatedDistanceM = $derived(
    equivalentDistanceM(Math.max(1, freeCompletedLaps), trackInfo.lap_length_m),
  );
  const lastLapDurationMs = $derived.by(() => {
    const splits = timerState.splitsMs;
    if (splits.length === 0) return null;
    if (splits.length === 1) return splits[0];
    return splits[splits.length - 1] - splits[splits.length - 2];
  });
  const averageCompletedLapMs = $derived.by(() => {
    const splits = timerState.splitsMs;
    if (splits.length === 0) return null;
    return Math.round(splits[splits.length - 1] / splits.length);
  });
  const pacerStatus = $derived(
    timerState.pacer
      ? computePacerStatus(
          timerState.pacer,
          elapsedMs,
          timerState.splitsMs,
          isFreeRun ? null : timerState.lapsTarget,
        )
      : null,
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
        splitsMs,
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
    if (isFreeRun) {
      if (saving) return;
      saving = true;
      vibrateFeedback([90, 40, 90]);
      const latest = getTimerState() ?? timerState;
      const summary = summarizeFreeRun(latest, Date.now());
      clearTimer();
      onFinished({
        kind: 'free',
        mode: latest.mode,
        lapsTarget: summary.laps,
        sessionId: latest.sessionId,
        durationMs: summary.durationMs,
        splitsMs: summary.splitsMs,
      });
      return;
    }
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
      if (!isFreeRun) {
        await discardSession({
          secret: profile.secret,
          session_id: timerState.sessionId,
        });
      }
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
  <div class="row-between-wrap">
    <h1 id="timer-title" class="sr-only">Cronometro sessione</h1>
    <span class="badge badge-accent">
      <Icon name={timerState.mode === 'run' ? 'run' : 'walk'} size={15} />
      <span>
        {#if isFreeRun}
          Allenamento libero · {timerState.mode === 'run' ? 'Corsa' : 'Camminata'} · Solo locale
        {:else}
          {timerState.mode === 'run' ? 'Corsa' : 'Camminata'} · {timerState.lapsTarget}{' '}
          {timerState.lapsTarget === 1 ? 'giro' : 'giri'} · {formatDistance(targetDistanceM)}
        {/if}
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
      <div class="row-between-wrap">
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
          <span>{isFreeRun ? 'LIBERO' : 'LIVE'}</span>
        </span>
        <p class="timer-sub tabular" style="margin:0;">
          {#if isFreeRun}
            Giro {currentLap} in corso
          {:else}
            Giro {currentLap} di {timerState.lapsTarget}
          {/if}
        </p>
      </div>

      {#if !isFreeRun}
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
      {/if}

      <div class="timer-display tabular" aria-live="off">
        {formatDuration(elapsedMs)}
      </div>

      {#if isFreeRun}
        <div class="free-stats-grid tabular">
          <div class="free-stat-cell">
            <span class="free-stat-label">Giri segnati</span>
            <strong class="free-stat-val">{freeCompletedLaps}</strong>
          </div>
          <div class="free-stat-cell">
            <span class="free-stat-label">Distanza st.</span>
            <strong class="free-stat-val">
              {freeCompletedLaps > 0 ? formatDistance(freeEstimatedDistanceM) : `~${trackInfo.lap_length_m} m`}
            </strong>
          </div>
          <div class="free-stat-cell">
            <span class="free-stat-label">Media giro</span>
            <strong class="free-stat-val">
              {averageCompletedLapMs !== null ? formatDuration(averageCompletedLapMs, true) : '—'}
            </strong>
          </div>
        </div>
      {/if}

      {#if timerState.pacer && pacerStatus}
        <div class="pacer-box" aria-live="polite">
          <div class="row-between-wrap">
            <span class="pacer-label">
              <Icon name="bolt" size={15} />
              <span>Lepre · {timerState.pacer.label}</span>
            </span>
            {#if pacerStatus.lastSplitDeltaMs !== null}
              <span
                class="pacer-delta tabular"
                class:is-ahead={pacerStatus.lastSplitDeltaMs <= 0}
                class:is-behind={pacerStatus.lastSplitDeltaMs > 0}
              >
                G{pacerStatus.lastSplitLapCount}: {formatPacerDelta(pacerStatus.lastSplitDeltaMs)}
                {pacerStatus.lastSplitDeltaMs <= 0 ? 'anticipo' : 'ritardo'}
              </span>
            {:else}
              <span class="pacer-target tabular">
                G{currentLap} entro {formatDuration(pacerStatus.currentLapTargetCumulativeMs)}
              </span>
            {/if}
          </div>
          {#if pacerStatus.virtualProgressPct !== null}
            <div class="pacer-track" aria-hidden="true">
              <div
                class="pacer-track-fill"
                style="width: {pacerStatus.virtualProgressPct}%"
              ></div>
            </div>
          {/if}
        </div>
      {/if}

      {#if timerState.splitsMs.length > 0}
        <div class="split-pill tabular">
          {#if isFreeRun && lastLapDurationMs !== null}
            Ultimo giro (G{timerState.splitsMs.length}):{' '}
            <strong>{formatDuration(lastLapDurationMs, true)}</strong>
          {:else}
            Ultimo intertempo ({timerState.splitsMs.length}):{' '}
            <strong>
              {formatDuration(timerState.splitsMs[timerState.splitsMs.length - 1], true)}
            </strong>
          {/if}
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
      {#if isFreeRun || timerState.lapsTarget > 1}
        <button
          type="button"
          class="btn btn-outline btn-block"
          disabled={saving || isPendingStop || !canSplit}
          onclick={handleRecordSplit}
        >
          <Icon name="lap" size={20} />
          <span>
            {#if isFreeRun}
              GIRO +1 ({timerState.splitsMs.length})
            {:else if canSplit}
              GIRO ({timerState.splitsMs.length})
            {:else}
              Ultimo giro — usa STOP al traguardo
            {/if}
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

  .free-stats-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .free-stat-cell {
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.5rem 0.4rem;
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 0.12rem;
  }

  .free-stat-label {
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }

  .free-stat-val {
    font-size: 0.95rem;
    font-weight: 900;
    color: var(--text);
  }

  .pacer-box {
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .pacer-label {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.78rem;
    font-weight: 800;
    color: var(--text-muted);
  }

  .pacer-target {
    font-size: 0.82rem;
    font-weight: 800;
    color: var(--text);
  }

  .pacer-delta {
    font-size: 0.82rem;
    font-weight: 900;
    padding: 0.15rem 0.5rem;
    border-radius: 999px;
  }

  .pacer-delta.is-ahead {
    background: var(--go-soft);
    color: var(--go);
  }

  .pacer-delta.is-behind {
    background: var(--warn-bg);
    color: var(--warn-text);
  }

  .pacer-track {
    width: 100%;
    height: 6px;
    border-radius: 999px;
    background: var(--border);
    overflow: hidden;
  }

  .pacer-track-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--accent-vivid);
    transition: width 0.25s linear;
  }
</style>
