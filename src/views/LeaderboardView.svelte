<script lang="ts">
  import { untrack } from 'svelte';
  import { LAPS_OPTIONS } from '../config';
  import Icon from '../components/Icon.svelte';
  import {
    computePaceSecPerKm,
    equivalentDistanceM,
    formatDistance,
    formatDuration,
    formatPace,
  } from '../lib/pace';
  import { getLeaderboard, reportSession, RpcError } from '../lib/rpc';
  import type { StoredProfile } from '../lib/storage';
  import type {
    LeaderboardPeriod,
    LeaderboardResult,
    SessionMode,
    TrackInfo,
  } from '../types/rpc';

  interface Props {
    trackInfo: TrackInfo;
    profile: StoredProfile | null;
    initialMode: SessionMode;
    initialLaps: number;
    onBackHome: () => void;
  }

  let { trackInfo, profile, initialMode, initialLaps, onBackHome }: Props = $props();

  let mode = $state<SessionMode>(untrack(() => initialMode));
  let laps = $state<number>(untrack(() => initialLaps));
  let period = $state<LeaderboardPeriod>('month');

  let loading = $state(false);
  let errorMsg = $state<string | null>(null);
  let data = $state<LeaderboardResult | null>(null);
  let requestSeq = 0;

  let confirmingReportId = $state<string | null>(null);
  let reportedIds = $state<Record<string, boolean>>({});
  let reportError = $state<string | null>(null);

  const dateFmt = new Intl.DateTimeFormat('it-IT', {
    day: '2-digit',
    month: 'short',
  });

  const distanceM = $derived(equivalentDistanceM(laps, trackInfo.lap_length_m));
  const myEntryOutsideTop50 = $derived.by(() => {
    if (!data?.my_entry) return null;
    const alreadyInList = data.entries.some((row) => row.is_me);
    return alreadyInList ? null : data.my_entry;
  });

  async function loadLeaderboard(
    targetTrackId: string = trackInfo.id,
    targetLaps: number = laps,
    targetMode: SessionMode = mode,
    targetPeriod: LeaderboardPeriod = period,
    secret: string | null = profile?.secret ?? null,
  ) {
    const seq = ++requestSeq;
    loading = true;
    errorMsg = null;
    try {
      const res = await getLeaderboard({
        track_id: targetTrackId,
        laps_target: targetLaps,
        mode: targetMode,
        period: targetPeriod,
        secret,
      });
      if (seq === requestSeq) {
        data = res;
      }
    } catch (err) {
      if (seq === requestSeq) {
        errorMsg =
          err instanceof RpcError
            ? err.message
            : 'Impossibile caricare la classifica.';
      }
    } finally {
      if (seq === requestSeq) {
        loading = false;
      }
    }
  }

  async function confirmReport(sessionId: string) {
    reportError = null;
    try {
      await reportSession({
        session_id: sessionId,
        secret: profile?.secret ?? null,
      });
      reportedIds = { ...reportedIds, [sessionId]: true };
      confirmingReportId = null;
    } catch (err) {
      reportError =
        err instanceof RpcError
          ? err.message
          : 'Impossibile inviare la segnalazione.';
    }
  }

  $effect(() => {
    void loadLeaderboard(trackInfo.id, laps, mode, period, profile?.secret ?? null);
  });
</script>

<section class="view-main" aria-labelledby="lb-title">
  <div class="row-between">
    <h1 id="lb-title">Classifica</h1>
    <button type="button" class="btn btn-outline btn-sm" onclick={onBackHome}>
      <Icon name="chevron-left" size={18} />
      <span>Indietro</span>
    </button>
  </div>

  <div class="card">
    <div class="segmented" role="group" aria-label="Modalità classifica">
      <button
        type="button"
        class="seg-btn"
        aria-pressed={mode === 'run'}
        onclick={() => (mode = 'run')}
      >
        <Icon name="run" size={18} />
        <span>Corsa</span>
      </button>
      <button
        type="button"
        class="seg-btn"
        aria-pressed={mode === 'walk'}
        onclick={() => (mode = 'walk')}
      >
        <Icon name="walk" size={18} />
        <span>Camminata</span>
      </button>
    </div>

    <div class="field">
      <span class="field-label">Distanza</span>
      <div class="pill-strip" role="group" aria-label="Distanza">
        {#each LAPS_OPTIONS as option}
          {@const optDist = equivalentDistanceM(option, trackInfo.lap_length_m)}
          <button
            type="button"
            class="pill-btn tabular"
            aria-pressed={laps === option}
            onclick={() => (laps = option)}
          >
            {option} {option === 1 ? 'giro' : 'giri'} · {formatDistance(optDist)}
          </button>
        {/each}
      </div>
    </div>

    <div class="segmented" role="group" aria-label="Periodo classifica">
      <button
        type="button"
        class="seg-btn"
        aria-pressed={period === 'month'}
        onclick={() => (period = 'month')}
      >
        Mese
      </button>
      <button
        type="button"
        class="seg-btn"
        aria-pressed={period === 'all'}
        onclick={() => (period = 'all')}
      >
        Sempre
      </button>
    </div>
  </div>

  {#if reportError}
    <div class="banner banner-danger" role="alert">
      <Icon name="alert" size={20} />
      <span>{reportError}</span>
    </div>
  {/if}

  {#if errorMsg}
    <div class="banner banner-warn" role="alert">
      <Icon name="alert" size={20} />
      <div class="row-between" style="flex:1; flex-wrap:wrap;">
        <span>{errorMsg}</span>
        <button type="button" class="btn btn-outline btn-sm" onclick={() => void loadLeaderboard()}>
          Riprova
        </button>
      </div>
    </div>
  {:else if loading && !data}
    <div class="card">
      <p>Caricamento classifica...</p>
    </div>
  {:else if data && data.entries.length === 0}
    <div class="card">
      <p>Nessun tempo registrato per questa combinazione.</p>
    </div>
  {:else if data}
    <ol class="list-clean" aria-label="Primi 50 in classifica">
      {#each data.entries as row (row.session_id)}
        {@const pace = computePaceSecPerKm(row.duration_ms, distanceM)}
        {@const podiumClass =
          row.rank === 1
            ? 'podium-1'
            : row.rank === 2
              ? 'podium-2'
              : row.rank === 3
                ? 'podium-3'
                : ''}
        <li class="lb-row {podiumClass} {row.is_me ? 'lb-row-me' : ''}">
          <div class="lb-left">
            <span class="lb-rank tabular">
              {#if row.rank <= 3}
                <Icon name="medal" size={16} />
              {/if}
              <span>#{row.rank}</span>
            </span>
            <div class="lb-info">
              <div class="row-wrap">
                <strong>{row.nickname}</strong>
                {#if row.is_me}
                  <span class="badge badge-accent">Tu</span>
                {/if}
              </div>
              <span class="field-hint tabular">
                {formatPace(pace)} · {dateFmt.format(new Date(row.finished_at))}
              </span>
            </div>
          </div>

          <div class="lb-right">
            <strong class="tabular lb-time">{formatDuration(row.duration_ms, true)}</strong>
            {#if !row.is_me}
              {#if reportedIds[row.session_id]}
                <span class="field-hint">Segnalato</span>
              {:else if confirmingReportId === row.session_id}
                <div class="row-wrap">
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    onclick={() => void confirmReport(row.session_id)}
                  >
                    Conferma
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline btn-sm"
                    onclick={() => (confirmingReportId = null)}
                  >
                    Annulla
                  </button>
                </div>
              {:else}
                <button
                  type="button"
                  class="btn btn-ghost btn-icon"
                  aria-label="Segnala tempo di {row.nickname}"
                  onclick={() => (confirmingReportId = row.session_id)}
                >
                  <Icon name="flag" size={18} />
                </button>
              {/if}
            {/if}
          </div>
        </li>
      {/each}
    </ol>

    {#if myEntryOutsideTop50}
      {@const myPace = computePaceSecPerKm(myEntryOutsideTop50.duration_ms, distanceM)}
      <div class="lb-row lb-row-me sticky-me" role="status" aria-label="La tua posizione">
        <div class="lb-left">
          <span class="lb-rank tabular">#{myEntryOutsideTop50.rank}</span>
          <div class="lb-info">
            <div class="row-wrap">
              <strong>{myEntryOutsideTop50.nickname}</strong>
              <span class="badge badge-accent">Tu</span>
            </div>
            <span class="field-hint tabular">Fuori Top 50 · {formatPace(myPace)}</span>
          </div>
        </div>
        <strong class="tabular lb-time">
          {formatDuration(myEntryOutsideTop50.duration_ms, true)}
        </strong>
      </div>
    {/if}
  {/if}

  <div class="thumb-zone">
    <button type="button" class="btn btn-primary btn-block" onclick={onBackHome}>
      <Icon name="play" size={18} />
      <span>Torna al cronometro</span>
    </button>
  </div>
</section>

<style>
  .lb-left {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }

  .lb-rank {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-weight: 900;
    font-size: 1rem;
    min-width: 2.6rem;
  }

  .lb-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .lb-right {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-shrink: 0;
  }

  .lb-time {
    font-size: 1.05rem;
  }
</style>
