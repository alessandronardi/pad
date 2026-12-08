<script lang="ts">
  import { COUNTDOWN_OPTIONS, LAPS_OPTIONS, MONTHLY_COLLECTIVE_GOAL_LAPS } from '../config';
  import Icon from '../components/Icon.svelte';
  import QrScannerModal from '../components/QrScannerModal.svelte';
  import type { WeeklyGoalProgress } from '../lib/analytics';
  import type { LocalActivityEntry } from '../lib/local-log';
  import { equivalentDistanceM, formatDistance, formatDuration } from '../lib/pace';
  import {
    createPacePacer,
    createPbPacer,
    findLocalPersonalBestMs,
    type PacerConfig,
  } from '../lib/pacer';
  import { vibrateFeedback } from '../lib/qr-scanner';
  import { RpcError, startSession } from '../lib/rpc';
  import type { StoredProfile } from '../lib/storage';
  import { startFreeTimer, startTimer, type ActiveTimerState } from '../lib/timer';
  import type { CollectiveTotals, SessionMode, TrackInfo } from '../types/rpc';

  interface Props {
    profile: StoredProfile;
    trackInfo: TrackInfo;
    selectedMode: SessionMode;
    selectedLaps: number;
    selectedCountdownSec: number;
    isWaking: boolean;
    pendingSyncCount: number;
    weeklyGoalProgress?: WeeklyGoalProgress | null;
    localActivities?: LocalActivityEntry[];
    parkMonthTotals?: CollectiveTotals | null;
    onSelectMode: (mode: SessionMode) => void;
    onSelectLaps: (laps: number) => void;
    onSelectCountdown: (sec: number) => void;
    onSessionStarted: (timer: ActiveTimerState) => void;
    onOpenLeaderboard: () => void;
    onOpenCollectiveLeaderboard?: () => void;
    onOpenProfile: () => void;
    onRetryTrack?: () => void;
  }

  let {
    profile,
    trackInfo,
    selectedMode,
    selectedLaps,
    selectedCountdownSec,
    isWaking,
    pendingSyncCount,
    weeklyGoalProgress = null,
    localActivities = [],
    parkMonthTotals = null,
    onSelectMode,
    onSelectLaps,
    onSelectCountdown,
    onSessionStarted,
    onOpenLeaderboard,
    onOpenCollectiveLeaderboard,
    onOpenProfile,
    onRetryTrack,
  }: Props = $props();

  let starting = $state(false);
  let scannerOpen = $state(false);
  let scannerError = $state<string | null>(null);

  type PacerChoice = 'off' | 'pb' | 'pace';
  let pacerOpen = $state(false);
  let pacerChoice = $state<PacerChoice>('off');
  let paceMinutes = $state(5);
  let paceSeconds = $state(30);

  const PACE_MINUTE_OPTIONS = [3, 4, 5, 6, 7, 8, 9, 10, 12, 14];
  const PACE_SECOND_OPTIONS = [0, 15, 30, 45];

  const selectedDistanceM = $derived(
    equivalentDistanceM(selectedLaps, trackInfo.lap_length_m),
  );
  const parkGoalPct = $derived.by(() => {
    if (!parkMonthTotals || MONTHLY_COLLECTIVE_GOAL_LAPS <= 0) return 0;
    return Math.min(
      100,
      Math.round((parkMonthTotals.total_laps / MONTHLY_COLLECTIVE_GOAL_LAPS) * 100),
    );
  });
  const localPbMs = $derived(
    findLocalPersonalBestMs(localActivities, selectedMode, selectedLaps),
  );
  const activeQrPacer = $derived.by((): PacerConfig | undefined => {
    if (pacerChoice === 'pb' && localPbMs !== null) {
      return createPbPacer(localPbMs, selectedLaps);
    }
    if (pacerChoice === 'pace') {
      return createPacePacer(
        paceMinutes * 60 + paceSeconds,
        trackInfo.lap_length_m,
        selectedLaps,
      );
    }
    return undefined;
  });
  const activeFreePacer = $derived.by((): PacerConfig | undefined => {
    if (pacerChoice === 'pace') {
      return createPacePacer(paceMinutes * 60 + paceSeconds, trackInfo.lap_length_m, null);
    }
    return undefined;
  });
  const pacerSummaryLabel = $derived.by(() => {
    if (pacerChoice === 'pb') {
      return localPbMs !== null
        ? `vs Record (${formatDuration(localPbMs, true)})`
        : 'Nessun record su questa distanza';
    }
    if (pacerChoice === 'pace') {
      return `Passo ${paceMinutes}:${String(paceSeconds).padStart(2, '0')} /km`;
    }
    return 'Spenta';
  });

  function formatGoalMetric(value: number, metric: WeeklyGoalProgress['metric']): string {
    if (metric === 'laps') return `${value} ${value === 1 ? 'giro' : 'giri'}`;
    if (metric === 'km') return `${String(value).replace('.', ',')} km`;
    return `${value} ${value === 1 ? 'giorno' : 'giorni'}`;
  }

  function handleOpenScanner() {
    if (starting) return;
    scannerError = null;
    scannerOpen = true;
  }

  function handleCancelScanner() {
    if (starting) return;
    scannerOpen = false;
    scannerError = null;
  }

  async function handleQrDetected(qrToken: string) {
    if (starting) return;
    vibrateFeedback(80);
    starting = true;
    scannerError = null;

    try {
      const res = await startSession({
        secret: profile.secret,
        track_id: trackInfo.id,
        laps_target: selectedLaps,
        mode: selectedMode,
        qr_token: qrToken,
        countdown_s: selectedCountdownSec,
      });
      const timerState = startTimer(
        res.session_id,
        trackInfo.id,
        selectedMode,
        selectedLaps,
        Date.now() + selectedCountdownSec * 1000,
        selectedCountdownSec,
        activeQrPacer,
      );
      scannerOpen = false;
      onSessionStarted(timerState);
    } catch (err) {
      scannerError =
        err instanceof RpcError
          ? err.message
          : 'Impossibile avviare la sessione. Controlla la connessione.';
    } finally {
      starting = false;
    }
  }

  function handleStartFreeRun() {
    if (starting) return;
    vibrateFeedback(60);
    const timerState = startFreeTimer(
      trackInfo.id,
      selectedMode,
      Date.now(),
      activeFreePacer,
    );
    onSessionStarted(timerState);
  }
</script>

<section class="view-main" aria-labelledby="home-title">
  <div class="home-hero">
    <div>
      <span class="brand-kicker">Pronto in pista</span>
      <h1 id="home-title">Ciao, {profile.nickname}</h1>
      <p class="field-hint tabular">
        {selectedMode === 'run' ? 'Corsa' : 'Camminata'} · {selectedLaps}{' '}
        {selectedLaps === 1 ? 'giro' : 'giri'} · {formatDistance(selectedDistanceM)}
      </p>
    </div>
  </div>

  {#if weeklyGoalProgress}
    <button
      type="button"
      class="goal-strip"
      class:goal-reached={weeklyGoalProgress.reached}
      onclick={onOpenProfile}
      aria-label="Obiettivo settimanale: {formatGoalMetric(weeklyGoalProgress.current, weeklyGoalProgress.metric)} su {formatGoalMetric(weeklyGoalProgress.target, weeklyGoalProgress.metric)}. Tocca per gestire nel profilo."
    >
      <div class="row-between">
        <span class="goal-title">
          <Icon name="target" size={16} />
          <span>Obiettivo settimana</span>
        </span>
        <span class="goal-nums tabular">
          {formatGoalMetric(weeklyGoalProgress.current, weeklyGoalProgress.metric)} /{' '}
          {formatGoalMetric(weeklyGoalProgress.target, weeklyGoalProgress.metric)}
        </span>
      </div>
      <div class="goal-bar" aria-hidden="true">
        <div
          class="goal-bar-fill"
          style="width: {weeklyGoalProgress.percent}%"
        ></div>
      </div>
    </button>
  {/if}

  {#if parkMonthTotals && parkMonthTotals.total_laps > 0}
    <button
      type="button"
      class="goal-strip park-strip"
      onclick={() => (onOpenCollectiveLeaderboard ? onOpenCollectiveLeaderboard() : onOpenLeaderboard())}
      aria-label="Contatore del parco questo mese: {parkMonthTotals.total_laps} giri ({formatDistance(parkMonthTotals.total_distance_m)}) da {parkMonthTotals.active_runners} podisti. Tocca per aprire la classifica collettiva."
    >
      <div class="row-between">
        <span class="goal-title">
          <Icon name="users" size={16} />
          <span>Il Parco questo mese</span>
        </span>
        <span class="goal-nums tabular">
          {parkMonthTotals.total_laps} giri · {formatDistance(parkMonthTotals.total_distance_m)}
        </span>
      </div>
      <div class="goal-bar" aria-hidden="true">
        <div
          class="goal-bar-fill"
          style="width: {parkGoalPct}%"
        ></div>
      </div>
      <span class="park-strip-sub tabular">
        {parkMonthTotals.active_runners}{' '}
        {parkMonthTotals.active_runners === 1 ? 'podista attivo' : 'podisti attivi'} · obiettivo{' '}
        {MONTHLY_COLLECTIVE_GOAL_LAPS} giri ({parkGoalPct}%)
      </span>
    </button>
  {/if}

  {#if isWaking}
    <div class="banner banner-warn" role="status">
      <Icon name="alert" size={20} />
      <div class="row-between" style="flex:1; gap:0.5rem; flex-wrap:wrap;">
        <span>Sto riattivando il servizio, riprova tra un minuto.</span>
        {#if onRetryTrack}
          <button type="button" class="btn btn-outline btn-sm" onclick={onRetryTrack}>
            Riprova
          </button>
        {/if}
      </div>
    </div>
  {/if}

  {#if pendingSyncCount > 0}
    <div class="banner banner-warn" role="status">
      <Icon name="alert" size={20} />
      <span>
        {pendingSyncCount === 1
          ? '1 sessione in attesa di rete: verrà salvata appena possibile.'
          : `${pendingSyncCount} sessioni in attesa di rete: verranno salvate appena possibile.`}
      </span>
    </div>
  {/if}

  <div class="card">
    <span class="field-label">Modalità</span>
    <div class="segmented" role="group" aria-label="Modalità di attività">
      <button
        type="button"
        class="seg-btn"
        aria-pressed={selectedMode === 'run'}
        onclick={() => onSelectMode('run')}
      >
        <Icon name="run" size={20} />
        <span>Corsa</span>
      </button>

      <button
        type="button"
        class="seg-btn"
        aria-pressed={selectedMode === 'walk'}
        onclick={() => onSelectMode('walk')}
      >
        <Icon name="walk" size={20} />
        <span>Camminata</span>
      </button>
    </div>

    <div class="field-label-row">
      <span class="field-label">Distanza (giri)</span>
      <span class="field-label-hint tabular">1 giro ≈ {trackInfo.lap_length_m} m</span>
    </div>
    <div class="chip-grid-3" role="group" aria-label="Numero di giri">
      {#each LAPS_OPTIONS as laps}
        <button
          type="button"
          class="chip lap-chip"
          aria-pressed={selectedLaps === laps}
          onclick={() => onSelectLaps(laps)}
        >
          <span class="chip-title tabular">
            {laps} {laps === 1 ? 'giro' : 'giri'}
          </span>
        </button>
      {/each}
    </div>

    <span class="field-label">Conto alla rovescia</span>
    <div class="segmented segmented-3" role="group" aria-label="Conto alla rovescia alla partenza">
      {#each COUNTDOWN_OPTIONS as sec}
        <button
          type="button"
          class="seg-btn tabular"
          aria-pressed={selectedCountdownSec === sec}
          onclick={() => onSelectCountdown(sec)}
        >
          <span>{sec} s</span>
        </button>
      {/each}
    </div>

    <div class="pacer-section">
      <button
        type="button"
        class="pacer-toggle"
        aria-expanded={pacerOpen}
        onclick={() => (pacerOpen = !pacerOpen)}
      >
        <span class="pacer-toggle-left">
          <Icon name="bolt" size={17} />
          <span class="pacer-toggle-title">Lepre virtuale</span>
        </span>
        <span class="pacer-toggle-right">
          <span class="pacer-summary tabular">{pacerSummaryLabel}</span>
          <Icon name="chevron-down" size={16} />
        </span>
      </button>

      {#if pacerOpen}
        <div class="pacer-panel">
          <div class="segmented segmented-3" role="group" aria-label="Tipo di lepre virtuale">
            <button
              type="button"
              class="seg-btn"
              aria-pressed={pacerChoice === 'off'}
              onclick={() => (pacerChoice = 'off')}
            >
              <span>Spenta</span>
            </button>
            <button
              type="button"
              class="seg-btn"
              disabled={localPbMs === null}
              aria-pressed={pacerChoice === 'pb'}
              onclick={() => (pacerChoice = 'pb')}
            >
              <span>vs PB</span>
            </button>
            <button
              type="button"
              class="seg-btn"
              aria-pressed={pacerChoice === 'pace'}
              onclick={() => (pacerChoice = 'pace')}
            >
              <span>Passo</span>
            </button>
          </div>

          {#if localPbMs === null}
            <p class="field-hint">
              Completa almeno 1 sessione su {selectedLaps}{' '}
              {selectedLaps === 1 ? 'giro' : 'giri'} per attivare la lepre sul tuo Record personale.
            </p>
          {:else if pacerChoice === 'pb' && activeQrPacer}
            <p class="field-hint tabular">
              Obiettivo: {formatDuration(activeQrPacer.lapMs, true)} a giro (totale{' '}
              {formatDuration(localPbMs, true)}).
            </p>
          {/if}

          {#if pacerChoice === 'pace'}
            <div class="pace-picker-row">
              <label class="pace-select-wrap">
                <span class="field-hint">Minuti /km</span>
                <select class="input" bind:value={paceMinutes} aria-label="Minuti al chilometro">
                  {#each PACE_MINUTE_OPTIONS as min}
                    <option value={min}>{min} min</option>
                  {/each}
                </select>
              </label>
              <label class="pace-select-wrap">
                <span class="field-hint">Secondi</span>
                <select class="input" bind:value={paceSeconds} aria-label="Secondi al chilometro">
                  {#each PACE_SECOND_OPTIONS as sec}
                    <option value={sec}>{String(sec).padStart(2, '0')} s</option>
                  {/each}
                </select>
              </label>
            </div>
            {#if activeQrPacer}
              <p class="field-hint tabular">
                Passaggio atteso: {formatDuration(activeQrPacer.lapMs, true)} a giro ({trackInfo.lap_length_m} m).
              </p>
            {/if}
          {/if}
        </div>
      {/if}
    </div>
  </div>

  <div class="thumb-zone">
    <button
      type="button"
      class="btn btn-go btn-block btn-scan-start"
      disabled={starting}
      onclick={handleOpenScanner}
    >
      <Icon name="qr" size={24} />
      <span>{starting ? 'Avvio...' : 'Scansiona QR e VIA!'}</span>
    </button>

    <button
      type="button"
      class="btn btn-outline btn-block btn-free-run"
      disabled={starting}
      onclick={handleStartFreeRun}
    >
      <Icon name="play" size={20} />
      <span>Allenamento libero (senza QR)</span>
    </button>

    <div class="nav-row">
      <button type="button" class="btn btn-outline" onclick={onOpenLeaderboard}>
        <Icon name="podium" size={20} />
        <span>Classifica</span>
      </button>

      <button type="button" class="btn btn-outline" onclick={onOpenProfile}>
        <Icon name="user" size={20} />
        <span>Profilo</span>
      </button>
    </div>
  </div>
</section>

{#if scannerOpen}
  <QrScannerModal
    purpose="start"
    trackId={trackInfo.id}
    trackName={trackInfo.name}
    busy={starting}
    externalError={scannerError}
    onDetected={handleQrDetected}
    onCancel={handleCancelScanner}
  />
{/if}

<style>
  .home-hero {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .segmented-3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .btn-scan-start {
    font-size: 1.2rem;
    letter-spacing: 0.01em;
  }

  .goal-strip {
    width: 100%;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.65rem 0.85rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background-color: var(--bg-card);
    cursor: pointer;
    box-shadow: var(--shadow-sm);
    touch-action: manipulation;
  }

  .goal-strip.goal-reached {
    border-color: var(--go);
    background-color: var(--go-soft);
  }

  .goal-title {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.78rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .goal-nums {
    font-size: 0.88rem;
    font-weight: 900;
    color: var(--text);
  }

  .goal-bar {
    width: 100%;
    height: 7px;
    border-radius: 999px;
    background-color: var(--bg-elevated);
    overflow: hidden;
  }

  .goal-bar-fill {
    height: 100%;
    border-radius: 999px;
    background-color: var(--accent-vivid);
    transition: width 0.25s ease;
  }

  .goal-reached .goal-bar-fill {
    background-color: var(--go);
  }

  .pacer-section {
    margin-top: 0.25rem;
    border-top: 1px solid var(--border);
    padding-top: 0.65rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .pacer-toggle {
    width: 100%;
    min-height: 48px;
    padding: 0.5rem 0.7rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background-color: var(--bg-elevated);
    color: var(--text);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    cursor: pointer;
    touch-action: manipulation;
  }

  .pacer-toggle-left,
  .pacer-toggle-right {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .pacer-toggle-title {
    font-size: 0.88rem;
    font-weight: 800;
  }

  .pacer-summary {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 11rem;
  }

  .pacer-panel {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .pace-picker-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem;
  }

  .pace-select-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .btn-free-run {
    min-height: 50px;
    font-weight: 800;
  }

  .park-strip-sub {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-muted);
  }
</style>
