<script lang="ts">
  import { untrack } from 'svelte';
  import { LAPS_OPTIONS, MONTHLY_COLLECTIVE_GOAL_LAPS, type LongDistanceM } from '../config';
  import Icon from '../components/Icon.svelte';
  import {
    getLongDistanceLabel,
    hmsToDurationMs,
    LONG_DISTANCE_OPTIONS,
    minManualIsoDate,
    toLocalIsoDate,
    validateLongDistanceEntry,
  } from '../lib/long-distance';
  import { removeLocalActivity, upsertLocalActivity } from '../lib/local-log';
  import {
    computePaceSecPerKm,
    equivalentDistanceM,
    formatDistance,
    formatDuration,
    formatPace,
  } from '../lib/pace';
  import {
    deleteManualDistance,
    getCollectiveStats,
    getLeaderboard,
    getLongDistanceLeaderboard,
    reportManualDistance,
    reportSession,
    RpcError,
    submitManualDistance,
  } from '../lib/rpc';
  import type { StoredProfile } from '../lib/storage';
  import type {
    CollectiveStatsResult,
    LeaderboardPeriod,
    LeaderboardResult,
    LongDistanceLeaderboardResult,
    SessionMode,
    TrackInfo,
  } from '../types/rpc';

  export type LeaderboardTab = 'times' | 'collective' | 'long';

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

  // Stato M9 — Lunghe distanze autodichiarate
  let longDistanceM = $state<LongDistanceM>(10000);
  let longLoading = $state(false);
  let longError = $state<string | null>(null);
  let longData = $state<LongDistanceLeaderboardResult | null>(null);
  let longSeq = 0;

  let showManualForm = $state(false);
  let manualHours = $state('0');
  let manualMinutes = $state('');
  let manualSeconds = $state('0');
  let manualDate = $state(toLocalIsoDate());
  let manualSubmitting = $state(false);
  let manualSubmitError = $state<string | null>(null);
  let manualSuccessMsg = $state<string | null>(null);
  let confirmingDeleteLongId = $state<string | null>(null);
  let deletingLongId = $state<string | null>(null);
  let confirmingReportLongId = $state<string | null>(null);
  let reportedLongIds = $state<Record<string, boolean>>({});
  let longActionError = $state<string | null>(null);

  const todayIso = toLocalIsoDate();
  const minDateIso = minManualIsoDate();

  const dateFmt = new Intl.DateTimeFormat('it-IT', {
    day: '2-digit',
    month: 'short',
  });

  function formatIsoDateShort(isoDate: string): string {
    const parsed = new Date(`${isoDate}T12:00:00`);
    return Number.isNaN(parsed.getTime()) ? isoDate : dateFmt.format(parsed);
  }

  function parseNonNegInt(raw: unknown): number {
    if (raw === null || raw === undefined) return 0;
    if (typeof raw === 'number') {
      return Number.isInteger(raw) && raw >= 0 ? raw : Number.NaN;
    }
    const trimmed = String(raw).trim();
    if (trimmed === '') return 0;
    if (!/^\d+$/.test(trimmed)) return Number.NaN;
    return Number.parseInt(trimmed, 10);
  }

  const parsedManualDurationMs = $derived.by(() => {
    const h = parseNonNegInt(manualHours);
    const m = parseNonNegInt(manualMinutes);
    const s = parseNonNegInt(manualSeconds);
    return hmsToDurationMs(h, m, s);
  });

  const manualValidation = $derived.by(() =>
    validateLongDistanceEntry({
      distanceM: longDistanceM,
      mode,
      durationMs: parsedManualDurationMs,
      performedOn: manualDate,
      todayIso,
      minIso: minDateIso,
    }),
  );

  const myLongOutsideTop50 = $derived.by(() => {
    if (!longData?.my_entry) return null;
    const alreadyInList = longData.entries.some((row) => row.is_me);
    return alreadyInList ? null : longData.my_entry;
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

  async function loadLongDistance(
    targetTrackId: string = trackInfo.id,
    targetDistanceM: LongDistanceM = longDistanceM,
    targetMode: SessionMode = mode,
    targetPeriod: LeaderboardPeriod = period,
    secret: string | null = profile?.secret ?? null,
  ) {
    const seq = ++longSeq;
    longLoading = true;
    longError = null;
    try {
      const res = await getLongDistanceLeaderboard({
        track_id: targetTrackId,
        distance_m: targetDistanceM,
        mode: targetMode,
        period: targetPeriod,
        secret,
      });
      if (seq === longSeq) {
        longData = res;
      }
    } catch (err) {
      if (seq === longSeq) {
        longError =
          err instanceof RpcError
            ? err.message
            : 'Impossibile caricare la classifica lunghe distanze.';
      }
    } finally {
      if (seq === longSeq) {
        longLoading = false;
      }
    }
  }

  async function handleSubmitManual(event: SubmitEvent) {
    event.preventDefault();
    if (!profile || manualSubmitting) return;
    manualSubmitError = null;
    manualSuccessMsg = null;

    if (!manualValidation.ok || parsedManualDurationMs === null) {
      manualSubmitError = manualValidation.error ?? 'Controlla i dati inseriti.';
      return;
    }

    manualSubmitting = true;
    try {
      const res = await submitManualDistance({
        secret: profile.secret,
        track_id: trackInfo.id,
        mode,
        distance_m: longDistanceM,
        duration_ms: parsedManualDurationMs,
        performed_on: manualDate,
      });

      upsertLocalActivity({
        id: res.id,
        trackId: trackInfo.id,
        source: 'manual_distance',
        mode: res.mode,
        laps: null,
        distanceM: res.distance_m,
        durationMs: res.duration_ms,
        splitsMs: null,
        completedAt: `${res.performed_on}T12:00:00`,
        status: res.status,
      });

      const rankPart =
        res.rank_month !== null
          ? ` (#${res.rank_month} del mese)`
          : res.rank_all !== null
            ? ` (#${res.rank_all} di sempre)`
            : '';
      manualSuccessMsg = res.is_personal_record
        ? `Tempo salvato! Nuovo record personale su ${getLongDistanceLabel(res.distance_m)}${rankPart}.`
        : `Tempo salvato su ${getLongDistanceLabel(res.distance_m)}${rankPart}.`;
      showManualForm = false;
      manualHours = '0';
      manualMinutes = '';
      manualSeconds = '0';
      manualDate = todayIso;
      await loadLongDistance();
    } catch (err) {
      manualSubmitError =
        err instanceof RpcError
          ? err.message
          : 'Impossibile salvare il tempo. Riprova tra poco.';
    } finally {
      manualSubmitting = false;
    }
  }

  async function confirmDeleteLong(performanceId: string) {
    if (!profile || deletingLongId) return;
    longActionError = null;
    deletingLongId = performanceId;
    try {
      await deleteManualDistance({
        secret: profile.secret,
        performance_id: performanceId,
      });
      removeLocalActivity(performanceId);
      confirmingDeleteLongId = null;
      await loadLongDistance();
    } catch (err) {
      longActionError =
        err instanceof RpcError
          ? err.message
          : 'Impossibile eliminare il tempo.';
    } finally {
      deletingLongId = null;
    }
  }

  async function confirmReportLong(performanceId: string) {
    longActionError = null;
    try {
      await reportManualDistance({
        performance_id: performanceId,
        secret: profile?.secret ?? null,
      });
      reportedLongIds = { ...reportedLongIds, [performanceId]: true };
      confirmingReportLongId = null;
    } catch (err) {
      longActionError =
        err instanceof RpcError
          ? err.message
          : 'Impossibile inviare la segnalazione.';
    }
  }

  $effect(() => {
    if (activeTab === 'times') {
      void loadLeaderboard(trackInfo.id, laps, mode, period, profile?.secret ?? null);
    } else if (activeTab === 'collective') {
      void loadCollective(trackInfo.id, period, profile?.secret ?? null);
    } else {
      void loadLongDistance(trackInfo.id, longDistanceM, mode, period, profile?.secret ?? null);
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

  <div class="segmented lb-tabs-3" role="group" aria-label="Tipo di classifica">
    <button
      type="button"
      class="seg-btn seg-btn-stack"
      aria-pressed={activeTab === 'times'}
      onclick={() => (activeTab = 'times')}
    >
      <Icon name="podium" size={18} />
      <span>Tempi migliori</span>
    </button>
    <button
      type="button"
      class="seg-btn seg-btn-stack"
      aria-pressed={activeTab === 'collective'}
      onclick={() => (activeTab = 'collective')}
    >
      <Icon name="users" size={18} />
      <span>Costanza e Volume</span>
    </button>
    <button
      type="button"
      class="seg-btn seg-btn-stack"
      aria-pressed={activeTab === 'long'}
      onclick={() => (activeTab = 'long')}
    >
      <Icon name="track" size={18} />
      <span>Lunghe distanze</span>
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
  {:else if activeTab === 'collective'}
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
  {:else}
    <div class="banner banner-warn" role="note">
      <Icon name="shield" size={20} />
      <span>
        <strong>Lunghe distanze · Autodichiarate</strong> — Tempi inseriti manualmente senza
        scansione QR. Classifica separata dal parco: confidiamo nel buon senso di tutti!
      </span>
    </div>

    <div class="card">
      <div class="segmented" role="group" aria-label="Modalità lunghe distanze">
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
          <span class="field-label">Distanza</span>
          <span class="field-label-hint">Inserimento manuale</span>
        </div>
        <div class="chip-grid-2" role="group" aria-label="Distanza lunga">
          {#each LONG_DISTANCE_OPTIONS as option (option.distanceM)}
            <button
              type="button"
              class="chip lap-chip tabular"
              aria-pressed={longDistanceM === option.distanceM}
              onclick={() => (longDistanceM = option.distanceM)}
            >
              <span class="chip-title">{option.shortLabel}</span>
            </button>
          {/each}
        </div>
      </div>

      <div class="segmented" role="group" aria-label="Periodo lunghe distanze">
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

      {#if profile}
        <button
          type="button"
          class="btn {showManualForm ? 'btn-outline' : 'btn-primary'} btn-block"
          aria-expanded={showManualForm}
          onclick={() => {
            showManualForm = !showManualForm;
            manualSubmitError = null;
          }}
        >
          <Icon name={showManualForm ? 'chevron-down' : 'edit'} size={18} />
          <span>{showManualForm ? 'Chiudi modulo inserimento' : 'Inserisci il tuo tempo'}</span>
        </button>

        {#if showManualForm}
          <form class="manual-form" onsubmit={handleSubmitManual} novalidate>
            <p class="field-hint">
              Stai inserendo: <strong>{mode === 'run' ? 'Corsa' : 'Camminata'}</strong> ·{' '}
              <strong>{getLongDistanceLabel(longDistanceM, true)}</strong>
            </p>

            <div class="hms-grid">
              <label class="field">
                <span class="field-label">Ore</span>
                <input
                  type="number"
                  class="input tabular"
                  inputmode="numeric"
                  min="0"
                  max="24"
                  placeholder="0"
                  bind:value={manualHours}
                />
              </label>
              <label class="field">
                <span class="field-label">Minuti</span>
                <input
                  type="number"
                  class="input tabular"
                  inputmode="numeric"
                  min="0"
                  max="59"
                  placeholder="45"
                  bind:value={manualMinutes}
                />
              </label>
              <label class="field">
                <span class="field-label">Secondi</span>
                <input
                  type="number"
                  class="input tabular"
                  inputmode="numeric"
                  min="0"
                  max="59"
                  placeholder="00"
                  bind:value={manualSeconds}
                />
              </label>
            </div>

            <label class="field">
              <span class="field-label">Data della prestazione</span>
              <input
                type="date"
                class="input tabular"
                min={minDateIso}
                max={todayIso}
                bind:value={manualDate}
              />
            </label>

            {#if parsedManualDurationMs !== null && manualValidation.paceSecPerKm !== null}
              <div
                class="pace-preview tabular {manualValidation.ok ? 'is-valid' : 'is-invalid'}"
                role="status"
              >
                <span>Passo stimato: <strong>{formatPace(manualValidation.paceSecPerKm)}</strong></span>
                {#if !manualValidation.ok && manualValidation.error}
                  <span class="pace-preview-err">{manualValidation.error}</span>
                {/if}
              </div>
            {/if}

            {#if manualSubmitError}
              <div class="banner banner-danger" role="alert">
                <Icon name="alert" size={18} />
                <span>{manualSubmitError}</span>
              </div>
            {/if}

            <button
              type="submit"
              class="btn btn-primary btn-block"
              disabled={manualSubmitting || !manualValidation.ok}
            >
              {manualSubmitting ? 'Salvataggio...' : 'Salva tempo autodichiarato'}
            </button>
          </form>
        {/if}
      {:else}
        <p class="field-hint">
          Crea un profilo o accedi per inserire un tuo tempo su 5, 10, 21,1 o 42,2 km.
        </p>
      {/if}
    </div>

    {#if manualSuccessMsg}
      <div class="banner banner-ok" role="status">
        <Icon name="check" size={20} />
        <span>{manualSuccessMsg}</span>
      </div>
    {/if}

    {#if longActionError}
      <div class="banner banner-danger" role="alert">
        <Icon name="alert" size={20} />
        <span>{longActionError}</span>
      </div>
    {/if}

    {#if longError}
      <div class="banner banner-warn" role="alert">
        <Icon name="alert" size={20} />
        <div class="row-between" style="flex:1; flex-wrap:wrap;">
          <span>{longError}</span>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            onclick={() => void loadLongDistance()}
          >
            Riprova
          </button>
        </div>
      </div>
    {:else if longLoading && !longData}
      <div class="card">
        <p>Caricamento classifica lunghe distanze...</p>
      </div>
    {:else if longData && longData.entries.length === 0}
      <div class="card">
        <p>Nessun tempo autodichiarato per questa combinazione.</p>
      </div>
    {:else if longData}
      <ol class="list-clean" aria-label="Classifica lunghe distanze">
        {#each longData.entries as row (row.performance_id)}
          {@const pace = computePaceSecPerKm(row.duration_ms, longDistanceM)}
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
                  {formatPace(pace)} · {formatIsoDateShort(row.performed_on)}
                </span>
              </div>
            </div>

            <div class="lb-right">
              <strong class="tabular lb-time">{formatDuration(row.duration_ms, false)}</strong>
              {#if row.is_me}
                {#if confirmingDeleteLongId === row.performance_id}
                  <div class="row-wrap">
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      disabled={deletingLongId === row.performance_id}
                      onclick={() => void confirmDeleteLong(row.performance_id)}
                    >
                      Elimina
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      onclick={() => (confirmingDeleteLongId = null)}
                    >
                      Annulla
                    </button>
                  </div>
                {:else}
                  <button
                    type="button"
                    class="btn btn-ghost btn-icon"
                    aria-label="Elimina il tuo tempo su {getLongDistanceLabel(longDistanceM)}"
                    onclick={() => (confirmingDeleteLongId = row.performance_id)}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                {/if}
              {:else if reportedLongIds[row.performance_id]}
                <span class="field-hint">Segnalato</span>
              {:else if confirmingReportLongId === row.performance_id}
                <div class="row-wrap">
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    onclick={() => void confirmReportLong(row.performance_id)}
                  >
                    Conferma
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline btn-sm"
                    onclick={() => (confirmingReportLongId = null)}
                  >
                    Annulla
                  </button>
                </div>
              {:else}
                <button
                  type="button"
                  class="btn btn-ghost btn-icon"
                  aria-label="Segnala tempo di {row.nickname}"
                  onclick={() => (confirmingReportLongId = row.performance_id)}
                >
                  <Icon name="flag" size={18} />
                </button>
              {/if}
            </div>
          </li>
        {/each}
      </ol>

      {#if myLongOutsideTop50}
        {@const myLongPace = computePaceSecPerKm(myLongOutsideTop50.duration_ms, longDistanceM)}
        <div
          class="lb-row lb-row-me sticky-me"
          role="status"
          aria-label="La tua posizione lunghe distanze"
        >
          <div class="lb-left">
            <span class="lb-rank tabular">#{myLongOutsideTop50.rank}</span>
            <div class="lb-info">
              <div class="row-wrap">
                <strong>{myLongOutsideTop50.nickname}</strong>
                <span class="badge badge-accent">Tu</span>
              </div>
              <span class="field-hint tabular">Fuori Top 50 · {formatPace(myLongPace)}</span>
            </div>
          </div>
          <strong class="tabular lb-time">
            {formatDuration(myLongOutsideTop50.duration_ms, false)}
          </strong>
        </div>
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

  .lb-tabs-3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .seg-btn-stack {
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.8rem;
    line-height: 1.15;
    padding: 0.45rem 0.35rem;
    text-align: center;
  }

  .chip-grid-2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .manual-form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--border);
  }

  .hms-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .pace-preview {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.6rem 0.75rem;
    border-radius: var(--radius-sm, 10px);
    background: var(--bg-elevated);
    font-size: 0.88rem;
  }

  .pace-preview.is-valid {
    border-left: 3px solid var(--go);
  }

  .pace-preview.is-invalid {
    border-left: 3px solid var(--danger);
  }

  .pace-preview-err {
    color: var(--danger);
    font-size: 0.82rem;
    font-weight: 600;
  }
</style>
