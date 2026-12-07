<script lang="ts">
  import { LAPS_OPTIONS } from '../config';
  import Icon from '../components/Icon.svelte';
  import { equivalentDistanceM, formatDistance } from '../lib/pace';
  import { RpcError, startSession } from '../lib/rpc';
  import type { StoredProfile } from '../lib/storage';
  import { startTimer, type ActiveTimerState } from '../lib/timer';
  import type { SessionMode, TrackInfo } from '../types/rpc';

  interface Props {
    profile: StoredProfile;
    trackInfo: TrackInfo;
    selectedMode: SessionMode;
    selectedLaps: number;
    isWaking: boolean;
    pendingSyncCount: number;
    onSelectMode: (mode: SessionMode) => void;
    onSelectLaps: (laps: number) => void;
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
    isWaking,
    pendingSyncCount,
    onSelectMode,
    onSelectLaps,
    onSessionStarted,
    onOpenLeaderboard,
    onOpenProfile,
    onRetryTrack,
  }: Props = $props();

  let starting = $state(false);
  let errorMsg = $state<string | null>(null);

  const selectedDistanceM = $derived(
    equivalentDistanceM(selectedLaps, trackInfo.lap_length_m),
  );

  async function handleStart() {
    if (starting) return;
    starting = true;
    errorMsg = null;

    try {
      const res = await startSession({
        secret: profile.secret,
        track_id: trackInfo.id,
        laps_target: selectedLaps,
        mode: selectedMode,
      });
      const timerState = startTimer(res.session_id, trackInfo.id, selectedMode, selectedLaps);
      onSessionStarted(timerState);
    } catch (err) {
      errorMsg =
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
  </div>

  {#if errorMsg}
    <div class="banner banner-danger" role="alert">
      <Icon name="alert" size={20} />
      <span>{errorMsg}</span>
    </div>
  {/if}

  <div class="thumb-zone">
    <button
      type="button"
      class="btn btn-go btn-block"
      disabled={starting}
      onclick={handleStart}
    >
      <Icon name="play" size={24} />
      <span>{starting ? 'Avvio...' : 'VIA!'}</span>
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

<style>
  .home-hero {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
</style>
