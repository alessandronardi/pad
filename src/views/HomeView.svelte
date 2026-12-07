<script lang="ts">
  import { COUNTDOWN_OPTIONS, LAPS_OPTIONS } from '../config';
  import Icon from '../components/Icon.svelte';
  import QrScannerModal from '../components/QrScannerModal.svelte';
  import { equivalentDistanceM, formatDistance } from '../lib/pace';
  import { vibrateFeedback } from '../lib/qr-scanner';
  import { RpcError, startSession } from '../lib/rpc';
  import type { StoredProfile } from '../lib/storage';
  import { startTimer, type ActiveTimerState } from '../lib/timer';
  import type { SessionMode, TrackInfo } from '../types/rpc';

  interface Props {
    profile: StoredProfile;
    trackInfo: TrackInfo;
    selectedMode: SessionMode;
    selectedLaps: number;
    selectedCountdownSec: number;
    isWaking: boolean;
    pendingSyncCount: number;
    onSelectMode: (mode: SessionMode) => void;
    onSelectLaps: (laps: number) => void;
    onSelectCountdown: (sec: number) => void;
    onSessionStarted: (timer: ActiveTimerState) => void;
    onOpenLeaderboard: () => void;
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
    onSelectMode,
    onSelectLaps,
    onSelectCountdown,
    onSessionStarted,
    onOpenLeaderboard,
    onOpenProfile,
    onRetryTrack,
  }: Props = $props();

  let starting = $state(false);
  let scannerOpen = $state(false);
  let scannerError = $state<string | null>(null);

  const selectedDistanceM = $derived(
    equivalentDistanceM(selectedLaps, trackInfo.lap_length_m),
  );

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

    <span class="field-label">Distanza (giri)</span>
    <div class="chip-grid" role="group" aria-label="Numero di giri">
      {#each LAPS_OPTIONS as laps}
        {@const distM = equivalentDistanceM(laps, trackInfo.lap_length_m)}
        <button
          type="button"
          class="chip bib-chip"
          aria-pressed={selectedLaps === laps}
          onclick={() => onSelectLaps(laps)}
        >
          <span class="chip-title tabular">
            {laps} {laps === 1 ? 'giro' : 'giri'} · {formatDistance(distM)}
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
</style>
