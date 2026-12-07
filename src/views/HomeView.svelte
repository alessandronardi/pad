<script lang="ts">
  import { LAPS_OPTIONS } from '../config';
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
  <div class="row-between">
    <div>
      <h1 id="home-title">Ciao, {profile.nickname}</h1>
      <p class="field-hint">
        Anello da {formatDistance(trackInfo.lap_length_m)} · scegli e parti
      </p>
    </div>
  </div>

  {#if isWaking}
    <div class="banner banner-warn" role="status">
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm1 11h-2V7h2Zm0 4h-2v-2h2Z"
          fill="currentColor"
        />
      </svg>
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
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M13.5 5.5a2 2 0 1 0-2-2 2 2 0 0 0 2 2ZM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3A7.3 7.3 0 0 0 19 13v-2a4.9 4.9 0 0 1-4.3-2.4l-1-1.6a2 2 0 0 0-1.7-1c-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7Z"
            fill="currentColor"
          />
        </svg>
        <span>Corsa</span>
      </button>

      <button
        type="button"
        class="seg-btn"
        aria-pressed={selectedMode === 'walk'}
        onclick={() => onSelectMode('walk')}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M13.5 5.5a2 2 0 1 0-2-2 2 2 0 0 0 2 2ZM10 9l-2 14h2l1.2-6.5L13 18v5h2v-6.5l-1.9-2 .7-3.5a5.8 5.8 0 0 0 4.2 2v-2a3.8 3.8 0 0 1-3.3-1.9l-.9-1.4A1.8 1.8 0 0 0 12.3 7c-.3 0-.6.1-.8.2L7 9.2V14h2v-3.5Z"
            fill="currentColor"
          />
        </svg>
        <span>Camminata</span>
      </button>
    </div>

    <span class="field-label">Distanza (giri)</span>
    <div class="chip-grid" role="group" aria-label="Numero di giri">
      {#each LAPS_OPTIONS as laps}
        {@const distM = equivalentDistanceM(laps, trackInfo.lap_length_m)}
        <button
          type="button"
          class="chip"
          aria-pressed={selectedLaps === laps}
          onclick={() => onSelectLaps(laps)}
        >
          <span class="chip-title">{laps} {laps === 1 ? 'giro' : 'giri'} · {formatDistance(distM)}</span>
        </button>
      {/each}
    </div>
  </div>

  {#if errorMsg}
    <div class="banner banner-danger" role="alert">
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
      <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 5v14l11-7Z" fill="currentColor" />
      </svg>
      <span>{starting ? 'Avvio...' : 'VIA!'}</span>
    </button>

    <div class="nav-row">
      <button type="button" class="btn btn-outline" onclick={onOpenLeaderboard}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 10h3v11H7Zm4-7h3v18h-3Zm4 11h3v7h-3Z" fill="currentColor" />
        </svg>
        <span>Classifica</span>
      </button>

      <button type="button" class="btn btn-outline" onclick={onOpenProfile}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm0 2c-3.3 0-8 1.7-8 5v2h16v-2c0-3.3-4.7-5-8-5Z"
            fill="currentColor"
          />
        </svg>
        <span>Profilo</span>
      </button>
    </div>
  </div>
</section>
