<script lang="ts">
  import { untrack } from 'svelte';
  import { LAPS_OPTIONS, MONTHLY_COLLECTIVE_GOAL_LAPS } from '../config';
  import Icon from '../components/Icon.svelte';
  import {
    computePaceSecPerKm,
    equivalentDistanceM,
    formatDistance,
    formatDuration,
    formatPace,
  } from '../lib/pace';
  import { getCollectiveStats, getLeaderboard, reportSession, RpcError } from '../lib/rpc';
  import type { StoredProfile } from '../lib/storage';
  import type {
    CollectiveStatsResult,
    LeaderboardPeriod,
    LeaderboardResult,
    SessionMode,
    TrackInfo,
  } from '../types/rpc';

  export type LeaderboardTab = 'times' | 'collective';

  interface Props {
    trackInfo: TrackInfo;
    profile: StoredProfile | null;
    initialMode: SessionMode;
    initialLaps: number;
    initialTab?: LeaderboardTab;
    onBackHome: () => void;
  }

  let {
    trackInfo,
    profile,
    initialMode,
    initialLaps,
    initialTab = 'times',
    onBackHome,
  }: Props = $props();

  let activeTab = $state<LeaderboardTab>(untrack(() => initialTab));
  let mode = $state<SessionMode>(untrack(() => initialMode));
  let laps = $state<number>(untrack(() => initialLaps));
  let period = $state<LeaderboardPeriod>('month');

  let loading = $state(false);
  let errorMsg = $state<string | null>(null);
  let data = $state<LeaderboardResult | null>(null);
  let requestSeq = 0;

  let collectiveLoading = $state(false);
  let collectiveError = $state<string | null>(null);
  let collectiveData = $state<CollectiveStatsResult | null>(null);
  let collectiveSeq = 0;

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
  const myCollectiveOutsideTop50 = $derived.by(() => {
    if (!collectiveData?.my_entry) return null;
    const alreadyInList = collectiveData.entries.some((row) => row.is_me);
    return alreadyInList ? null : collectiveData.my_entry;
  });
  const collectiveGoalPct = $derived.by(() => {
    if (!collectiveData || MONTHLY_COLLECTIVE_GOAL_LAPS <= 0) return 0;
    return Math.min(
      100,
      Math.round((collectiveData.totals.total_laps / MONTHLY_COLLECTIVE_GOAL_LAPS) * 100),
    );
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

  async function loadCollective(
    targetTrackId: string = trackInfo.id,
    targetPeriod: LeaderboardPeriod = period,
    secret: string | null = profile?.secret ?? null,
  ) {
    const seq = ++collectiveSeq;
    collectiveLoading = true;
    collectiveError = null;
    try {
      const res = await getCollectiveStats({
        track_id: targetTrackId,
        period: targetPeriod,
        secret,
      });
      if (seq === collectiveSeq) {
        collectiveData = res;
      }
    } catch (err) {
      if (seq === collectiveSeq) {
        collectiveError =
          err instanceof RpcError
            ? err.message
            : 'Impossibile caricare la classifica collettiva.';
      }
    } finally {
      if (seq === collectiveSeq) {
        collectiveLoading = false;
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
    if (activeTab === 'times') {
      void loadLeaderboard(trackInfo.id, laps, mode, period, profile?.secret ?? null);
    } else {
      void loadCollective(trackInfo.id, period, profile?.secret ?? null);
    }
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

  <div class="segmented" role="group" aria-label="Tipo di classifica">
    <button
      type="button"
      class="seg-btn"
      aria-pressed={activeTab === 'times'}
      onclick={() => (activeTab = 'times')}
    >
      <Icon name="podium" size={18} />
      <span>Tempi migliori</span>
    </button>
    <button
      type="button"
      class="seg-btn"
      aria-pressed={activeTab === 'collective'}
      onclick={() => (activeTab = 'collective')}
    >
      <Icon name="users" size={18} />
      <span>Costanza e Volume</span>
    </button>
  </div>

  {#if activeTab === 'times'}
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
      <div class="field-label-row">
        <span class="field-label">Distanza (giri)</span>
        <span class="field-label-hint tabular">1 giro ≈ {trackInfo.lap_length_m} m</span>
      </div>
      <div class="chip-grid-3" role="group" aria-label="Distanza">
        {#each LAPS_OPTIONS as option}
          <button
            type="button"
            class="chip lap-chip tabular"
            aria-pressed={laps === option}
            onclick={() => (laps = option)}
          >
            <span class="chip-title">{option} {option === 1 ? 'giro' : 'giri'}</span>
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
  {:else}
    <div class="card">
      <div class="segmented" role="group" aria-label="Periodo classifica collettiva">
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

    {#if collectiveError}
      <div class="banner banner-warn" role="alert">
        <Icon name="alert" size={20} />
        <div class="row-between" style="flex:1; flex-wrap:wrap;">
          <span>{collectiveError}</span>
          <button type="button" class="btn btn-outline btn-sm" onclick={() => void loadCollective()}>
            Riprova
          </button>
        </div>
      </div>
    {:else if collectiveLoading && !collectiveData}
      <div class="card">
        <p>Caricamento dati collettivi...</p>
      </div>
    {:else if collectiveData}
      <article class="card park-counter-card" aria-label="Contatore del parco">
        <div class="row-between-wrap">
          <h2>Contatore del Parco</h2>
          <span class="badge badge-accent">
            {period === 'month' ? 'Questo mese' : 'Da sempre'}
          </span>
        </div>

        <div class="park-kpi-grid tabular">
          <div class="stat-box">
            <span class="stat-label">Giri totali</span>
            <span class="stat-value">{collectiveData.totals.total_laps}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">Distanza</span>
            <span class="stat-value">{formatDistance(collectiveData.totals.total_distance_m)}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">Podisti</span>
            <span class="stat-value">{collectiveData.totals.active_runners}</span>
          </div>
        </div>

        <p class="field-hint tabular">
          {collectiveData.totals.total_sessions}{' '}
          {collectiveData.totals.total_sessions === 1 ? 'sessione ufficiale' : 'sessioni ufficiali'} su{' '}
          {trackInfo.name}
        </p>

        {#if period === 'month'}
          <div class="park-goal-box">
            <div class="row-between tabular">
              <span class="park-goal-label">Obiettivo del parco</span>
              <strong>
                {collectiveData.totals.total_laps} / {MONTHLY_COLLECTIVE_GOAL_LAPS} giri ({collectiveGoalPct}%)
              </strong>
            </div>
            <div class="park-goal-bar" aria-hidden="true">
              <div
                class="park-goal-fill"
                class:is-reached={collectiveData.totals.total_laps >= MONTHLY_COLLECTIVE_GOAL_LAPS}
                style="width: {collectiveGoalPct}%"
              ></div>
            </div>
          </div>
        {/if}
      </article>

      {#if collectiveData.entries.length === 0}
        <div class="card">
          <p>Nessuna sessione ufficiale registrata in questo periodo.</p>
        </div>
      {:else}
        <ol class="list-clean" aria-label="Classifica costanza e volume">
          {#each collectiveData.entries as row (`${row.rank}-${row.nickname}`)}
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
                    {row.active_days} {row.active_days === 1 ? 'giorno' : 'giorni'} ·{' '}
                    {row.sessions_count} {row.sessions_count === 1 ? 'uscita' : 'uscite'} ·{' '}
                    {formatDistance(row.total_distance_m)}
                  </span>
                </div>
              </div>
              <div class="lb-right">
                <strong class="tabular lb-time">
                  {row.total_laps} {row.total_laps === 1 ? 'giro' : 'giri'}
                </strong>
              </div>
            </li>
          {/each}
        </ol>

        {#if myCollectiveOutsideTop50}
          <div class="lb-row lb-row-me sticky-me" role="status" aria-label="La tua posizione collettiva">
            <div class="lb-left">
              <span class="lb-rank tabular">#{myCollectiveOutsideTop50.rank}</span>
              <div class="lb-info">
                <div class="row-wrap">
                  <strong>{myCollectiveOutsideTop50.nickname}</strong>
                  <span class="badge badge-accent">Tu</span>
                </div>
                <span class="field-hint tabular">
                  Fuori Top 50 · {myCollectiveOutsideTop50.active_days}{' '}
                  {myCollectiveOutsideTop50.active_days === 1 ? 'giorno' : 'giorni'} ·{' '}
                  {formatDistance(myCollectiveOutsideTop50.total_distance_m)}
                </span>
              </div>
            </div>
            <strong class="tabular lb-time">
              {myCollectiveOutsideTop50.total_laps}{' '}
              {myCollectiveOutsideTop50.total_laps === 1 ? 'giro' : 'giri'}
            </strong>
          </div>
        {/if}
      {/if}
    {/if}
  {/if}

  <div class="thumb-zone">
    <button type="button" class="btn btn-primary btn-block" onclick={onBackHome}>
      <Icon name={profile ? 'play' : 'user'} size={18} />
      <span>{profile ? 'Torna al cronometro' : 'Crea profilo o accedi'}</span>
    </button>
  </div>
</section>

<style>
  .lb-left {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    flex: 1 1 auto;
  }

  .lb-rank {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-weight: 900;
    font-size: 1rem;
    min-width: 2.4rem;
    flex-shrink: 0;
  }

  .lb-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .lb-info strong {
    overflow-wrap: anywhere;
  }

  .lb-right {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-shrink: 0;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .lb-time {
    font-size: 1.05rem;
  }

  .park-counter-card {
    border-top: 4px solid var(--accent-vivid, var(--accent));
    gap: 0.75rem;
  }

  .park-kpi-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .park-goal-box {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: 0.84rem;
  }

  .park-goal-label {
    color: var(--text-muted);
    font-weight: 700;
  }

  .park-goal-bar {
    width: 100%;
    height: 8px;
    border-radius: 999px;
    background: var(--bg-elevated);
    overflow: hidden;
  }

  .park-goal-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--accent-vivid);
    transition: width 0.25s ease;
  }

  .park-goal-fill.is-reached {
    background: var(--go);
  }
</style>
