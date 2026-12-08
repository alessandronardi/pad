<script lang="ts">
  import { LAPS_OPTIONS } from '../config';
  import ConsistencyCalendar from '../components/ConsistencyCalendar.svelte';
  import Icon from '../components/Icon.svelte';
  import LapSplitsChart from '../components/LapSplitsChart.svelte';
  import MicroDiaryEditor from '../components/MicroDiaryEditor.svelte';
  import SparklineSvg, { type SparklinePoint } from '../components/SparklineSvg.svelte';
  import WeeklyVolumeChart from '../components/WeeklyVolumeChart.svelte';
  import {
    analyzeLapSplits,
    computeConsistencyCalendar,
    computeWeeklyGoalProgress,
    computeWeeklyVolume,
  } from '../lib/analytics';
  import { formatSecret, isValidSecret, normalizeSecret } from '../lib/crypto';
  import {
    buildLocalBackup,
    DIARY_TAGS,
    getLocalActivities,
    getWeeklyGoal,
    importLocalBackup,
    mergeServerSessions,
    saveWeeklyGoal,
    type LocalActivityEntry,
    type WeeklyGoal,
    type WeeklyGoalMetric,
  } from '../lib/local-log';
  import { getLongDistanceLabel } from '../lib/long-distance';
  import {
    computePaceSecPerKm,
    equivalentDistanceM,
    formatDistance,
    formatDuration,
    formatPace,
  } from '../lib/pace';
  import { deleteProfile, getMyStats, RpcError } from '../lib/rpc';
  import {
    clearAllPalStorage,
    saveStoredProfile,
    type StoredProfile,
  } from '../lib/storage';
  import type { MyStatsResult, SessionMode, SessionStatus, TrackInfo } from '../types/rpc';

  interface Props {
    profile: StoredProfile;
    trackInfo: TrackInfo;
    onProfileUpdated: (profile: StoredProfile) => void;
    onProfileDeleted: () => void;
    onLocalDataChanged?: () => void;
    onBackHome: () => void;
  }

  let {
    profile,
    trackInfo,
    onProfileUpdated,
    onProfileDeleted,
    onLocalDataChanged,
    onBackHome,
  }: Props = $props();

  let loading = $state(false);
  let errorMsg = $state<string | null>(null);
  let stats = $state<MyStatsResult | null>(null);
  let statsSeq = 0;

  const initialGoal = getWeeklyGoal();
  let localActivities = $state<LocalActivityEntry[]>([]);
  let showAllHistory = $state(false);
  let weeklyGoal = $state<WeeklyGoal | null>(initialGoal);
  let goalMetric = $state<WeeklyGoalMetric>(initialGoal?.metric ?? 'laps');
  let goalTargetInput = $state<string>(String(initialGoal?.target ?? 15));
  let goalSavedMsg = $state<string | null>(null);

  let chartMode = $state<SessionMode>('run');
  let chartLaps = $state<number>(LAPS_OPTIONS[1] ?? 3);

  let expandedSplits = $state<Record<string, boolean>>({});
  let editingDiary = $state<Record<string, boolean>>({});
  let showRecoveryCode = $state(false);
  let copiedCode = $state(false);

  let backupFeedback = $state<string | null>(null);
  let backupError = $state<string | null>(null);
  let importInputEl = $state<HTMLInputElement | null>(null);

  let showRestore = $state(false);
  let restoreInput = $state('');
  let restoreLoading = $state(false);
  let restoreError = $state<string | null>(null);

  let deleteStep = $state<0 | 1 | 2>(0);
  let deleteLoading = $state(false);
  let deleteError = $state<string | null>(null);

  const dateFmt = new Intl.DateTimeFormat('it-IT', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });

  const tagLabels = new Map(DIARY_TAGS.map((t) => [t.id, t.label]));

  const sparklinePoints = $derived.by((): SparklinePoint[] => {
    return localActivities
      .filter(
        (s) =>
          s.mode === chartMode &&
          s.laps === chartLaps &&
          (s.status === 'valid' || s.status === 'unverified'),
      )
      .slice()
      .reverse()
      .map((s) => ({
        label: dateFmt.format(new Date(s.completedAt)),
        durationMs: s.durationMs,
      }));
  });

  const weeklyVolume = $derived(computeWeeklyVolume(localActivities, 8));
  const consistencyCalendar = $derived(computeConsistencyCalendar(localActivities, 12));
  const weeklyGoalProgress = $derived(
    weeklyGoal ? computeWeeklyGoalProgress(localActivities, weeklyGoal) : null,
  );
  const visibleHistory = $derived(
    showAllHistory ? localActivities : localActivities.slice(0, 20),
  );

  function refreshLocalActivities(targetTrackId: string = trackInfo.id) {
    localActivities = getLocalActivities(targetTrackId);
    weeklyGoal = getWeeklyGoal();
    onLocalDataChanged?.();
  }

  function handleSelectGoalMetric(metric: WeeklyGoalMetric) {
    goalMetric = metric;
    goalSavedMsg = null;
    if (weeklyGoal && weeklyGoal.metric === metric) {
      goalTargetInput = String(weeklyGoal.target);
    } else if (metric === 'laps') {
      goalTargetInput = '15';
    } else if (metric === 'km') {
      goalTargetInput = '5';
    } else {
      goalTargetInput = '3';
    }
  }

  function handleSaveGoal(event: SubmitEvent) {
    event.preventDefault();
    const numeric = Number(goalTargetInput.replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      goalSavedMsg = 'Inserisci un valore numerico valido maggiore di zero.';
      return;
    }
    const saved = saveWeeklyGoal({ metric: goalMetric, target: numeric });
    weeklyGoal = saved;
    if (saved) {
      goalTargetInput = String(saved.target);
      goalSavedMsg = 'Obiettivo settimanale salvato su questo telefono.';
    }
    onLocalDataChanged?.();
  }

  function handleClearGoal() {
    saveWeeklyGoal(null);
    weeklyGoal = null;
    goalSavedMsg = 'Obiettivo rimosso.';
    onLocalDataChanged?.();
  }

  function handleExportBackup() {
    backupError = null;
    backupFeedback = null;
    try {
      const payload = buildLocalBackup(profile.nickname);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dayStamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `pal-backup-${dayStamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      backupFeedback = `Backup esportato (${payload.activities.length} attività).`;
    } catch {
      backupError = 'Impossibile esportare il backup su questo browser.';
    }
  }

  async function handleImportFileChange(event: Event) {
    backupError = null;
    backupFeedback = null;
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const res = importLocalBackup(text);
      refreshLocalActivities();
      if (weeklyGoal) {
        goalMetric = weeklyGoal.metric;
        goalTargetInput = String(weeklyGoal.target);
      }
      backupFeedback =
        res.importedCount > 0
          ? `Importazione completata: ${res.importedCount} novità aggiunte (${res.totalCount} attività locali totali).`
          : `Backup letto: nessun nuovo elemento da aggiungere (${res.totalCount} attività locali).`;
    } catch (err) {
      backupError =
        err instanceof Error ? err.message : 'Impossibile importare il file selezionato.';
    }
  }

  function statusLabel(status: SessionStatus): string {
    switch (status) {
      case 'valid':
        return 'Valida';
      case 'unverified':
        return 'Non verificata';
      case 'flagged':
        return 'Segnalata';
      case 'removed':
        return 'Rimossa';
      case 'abandoned':
        return 'Annullata';
      case 'running':
        return 'In corso';
    }
  }

  async function loadStats(
    secret: string = profile.secret,
    trackId: string = trackInfo.id,
  ) {
    const seq = ++statsSeq;
    loading = true;
    errorMsg = null;
    try {
      const res = await getMyStats({
        secret,
        track_id: trackId,
      });
      if (seq !== statsSeq) return;
      stats = res;
      localActivities = mergeServerSessions(
        res.recent_sessions,
        trackInfo.lap_length_m,
        trackId,
      );
      onLocalDataChanged?.();
      if (res.personal_records.length > 0) {
        const hasCurrent = res.personal_records.some(
          (r) => r.mode === chartMode && r.laps_target === chartLaps,
        );
        if (!hasCurrent) {
          chartMode = res.personal_records[0].mode;
          chartLaps = res.personal_records[0].laps_target;
        }
      }
    } catch (err) {
      if (seq === statsSeq) {
        errorMsg =
          err instanceof RpcError
            ? err.message
            : 'Impossibile caricare le statistiche del profilo.';
      }
    } finally {
      if (seq === statsSeq) {
        loading = false;
      }
    }
  }

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(formatSecret(profile.secret));
      copiedCode = true;
    } catch {
      copiedCode = false;
    }
  }

  async function handleRestore(event: SubmitEvent) {
    event.preventDefault();
    restoreError = null;
    const normalized = normalizeSecret(restoreInput);
    if (!isValidSecret(normalized)) {
      restoreError = 'Inserisci un codice Base32 valido da 20 caratteri.';
      return;
    }

    restoreLoading = true;
    try {
      const res = await getMyStats({ secret: normalized, track_id: trackInfo.id });
      const nextProfile: StoredProfile = { nickname: res.nickname, secret: normalized };
      saveStoredProfile(nextProfile);
      stats = res;
      localActivities = mergeServerSessions(
        res.recent_sessions,
        trackInfo.lap_length_m,
        trackInfo.id,
      );
      showRestore = false;
      restoreInput = '';
      onProfileUpdated(nextProfile);
    } catch (err) {
      restoreError =
        err instanceof RpcError
          ? err.message
          : 'Codice non riconosciuto o servizio non raggiungibile.';
    } finally {
      restoreLoading = false;
    }
  }

  async function handleDeleteConfirm() {
    deleteLoading = true;
    deleteError = null;
    try {
      await deleteProfile({ secret: profile.secret });
      clearAllPalStorage();
      onProfileDeleted();
    } catch (err) {
      deleteError =
        err instanceof RpcError
          ? err.message
          : 'Impossibile eliminare il profilo ora. Riprova tra poco.';
    } finally {
      deleteLoading = false;
    }
  }

  $effect(() => {
    localActivities = getLocalActivities(trackInfo.id);
    weeklyGoal = getWeeklyGoal();
    void loadStats(profile.secret, trackInfo.id);
  });
</script>

<section class="view-main" aria-labelledby="profile-title">
  <div class="card athlete-card">
    <div class="row-between">
      <div class="athlete-head">
        <div class="brand-mark" aria-hidden="true">
          <Icon name="user" size={22} />
        </div>
        <div>
          <h1 id="profile-title">{profile.nickname}</h1>
          {#if stats}
            <p class="field-hint">
              Iscritto dal {dateFmt.format(new Date(stats.created_at))}
            </p>
          {/if}
        </div>
      </div>
      <button type="button" class="btn btn-outline btn-sm" onclick={onBackHome}>
        <Icon name="chevron-left" size={18} />
        <span>Indietro</span>
      </button>
    </div>

    {#if stats}
      <div class="stat-grid">
        <div class="stat-box">
          <span class="stat-label">Record personali</span>
          <span class="stat-value tabular">{stats.personal_records.length}</span>
        </div>
        <div class="stat-box">
          <span class="stat-label">Attività nel diario</span>
          <span class="stat-value tabular">{localActivities.length}</span>
        </div>
      </div>
    {/if}
  </div>

  {#if errorMsg}
    <div class="banner banner-warn" role="alert">
      <div class="row-between" style="flex:1; flex-wrap:wrap;">
        <span>{errorMsg}</span>
        <button type="button" class="btn btn-outline btn-sm" onclick={() => void loadStats()}>
          Riprova
        </button>
      </div>
    </div>
  {:else if loading && !stats}
    <div class="card">
      <p>Caricamento profilo...</p>
    </div>
  {:else if stats}
    <article class="card">
      <h2>Record personali</h2>
      {#if stats.personal_records.length === 0}
        <p class="field-hint">Nessun record personale ancora registrato.</p>
      {:else}
        <ul class="list-clean">
          {#each stats.personal_records as rec}
            {@const distM = equivalentDistanceM(rec.laps_target, trackInfo.lap_length_m)}
            {@const pace = computePaceSecPerKm(rec.best_duration_ms, distM)}
            <li class="lb-row">
              <div>
                <strong>
                  {rec.mode === 'run' ? 'Corsa' : 'Camminata'} · {rec.laps_target}{' '}
                  {rec.laps_target === 1 ? 'giro' : 'giri'}
                </strong>
                <div class="field-hint tabular">
                  {formatDistance(distM)} · {formatPace(pace)}
                </div>
              </div>
              <div style="text-align:right;">
                <strong class="tabular">{formatDuration(rec.best_duration_ms, true)}</strong>
                <div class="field-hint tabular">
                  Mese {rec.rank_month !== null ? `#${rec.rank_month}` : '—'} · Sempre{' '}
                  {rec.rank_all !== null ? `#${rec.rank_all}` : '—'}
                </div>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </article>
  {/if}

  <article class="card">
    <h2>Andamento progressi</h2>
      <div class="segmented" role="group" aria-label="Modalità grafico">
        <button
          type="button"
          class="seg-btn"
          aria-pressed={chartMode === 'run'}
          onclick={() => (chartMode = 'run')}
        >
          <Icon name="run" size={18} />
          <span>Corsa</span>
        </button>
        <button
          type="button"
          class="seg-btn"
          aria-pressed={chartMode === 'walk'}
          onclick={() => (chartMode = 'walk')}
        >
          <Icon name="walk" size={18} />
          <span>Camminata</span>
        </button>
      </div>

      <div class="field">
        <div class="field-label-row">
          <span class="field-label">Distanza grafico (giri)</span>
          <span class="field-label-hint tabular">1 giro ≈ {trackInfo.lap_length_m} m</span>
        </div>
        <div class="chip-grid-3" role="group" aria-label="Distanza grafico">
          {#each LAPS_OPTIONS as option}
            <button
              type="button"
              class="chip lap-chip tabular"
              aria-pressed={chartLaps === option}
              onclick={() => (chartLaps = option)}
            >
              <span class="chip-title">{option} {option === 1 ? 'giro' : 'giri'}</span>
            </button>
          {/each}
        </div>
      </div>

      <SparklineSvg
        points={sparklinePoints}
        title="Andamento tempi {chartMode === 'run' ? 'corsa' : 'camminata'} {chartLaps} giri"
        formatValue={(ms) => formatDuration(ms)}
      />
    </article>

    <article class="card">
      <div class="row-between-wrap">
        <h2>Volume settimanale</h2>
        <span class="field-hint">Solo locale</span>
      </div>
      <WeeklyVolumeChart summary={weeklyVolume} />
    </article>

    <article class="card">
      <div class="row-between-wrap">
        <h2>Calendario della costanza</h2>
        <span class="field-hint">Ultime 12 settimane</span>
      </div>
      <ConsistencyCalendar summary={consistencyCalendar} />
    </article>

    <article class="card">
      <div class="row-between-wrap">
        <h2>Obiettivo settimanale</h2>
        <span class="field-hint">Solo locale</span>
      </div>

      {#if weeklyGoalProgress}
        <div class="goal-summary" class:goal-summary-ok={weeklyGoalProgress.reached}>
          <div class="row-between">
            <strong class="tabular">
              {weeklyGoalProgress.metric === 'laps'
                ? `${weeklyGoalProgress.current} / ${weeklyGoalProgress.target} giri`
                : weeklyGoalProgress.metric === 'km'
                  ? `${String(weeklyGoalProgress.current).replace('.', ',')} / ${String(weeklyGoalProgress.target).replace('.', ',')} km`
                  : `${weeklyGoalProgress.current} / ${weeklyGoalProgress.target} giorni`}
            </strong>
            <span class="badge {weeklyGoalProgress.reached ? 'badge-ok' : 'badge-accent'} tabular">
              {weeklyGoalProgress.percent}%
            </span>
          </div>
          <div class="goal-bar" aria-hidden="true">
            <div class="goal-bar-fill" style="width: {weeklyGoalProgress.percent}%"></div>
          </div>
        </div>
      {/if}

      <form class="field" onsubmit={handleSaveGoal} novalidate>
        <div class="segmented segmented-3" role="group" aria-label="Tipo obiettivo settimanale">
          <button
            type="button"
            class="seg-btn"
            aria-pressed={goalMetric === 'laps'}
            onclick={() => handleSelectGoalMetric('laps')}
          >
            Giri
          </button>
          <button
            type="button"
            class="seg-btn"
            aria-pressed={goalMetric === 'km'}
            onclick={() => handleSelectGoalMetric('km')}
          >
            Km
          </button>
          <button
            type="button"
            class="seg-btn"
            aria-pressed={goalMetric === 'days'}
            onclick={() => handleSelectGoalMetric('days')}
          >
            Giorni
          </button>
        </div>

        <div class="goal-input-row">
          <label class="sr-only" for="weekly-goal-target">Valore obiettivo settimanale</label>
          <input
            id="weekly-goal-target"
            class="input tabular"
            type="number"
            min="1"
            max={goalMetric === 'days' ? 7 : goalMetric === 'km' ? 200 : 500}
            step={goalMetric === 'km' ? '0.5' : '1'}
            bind:value={goalTargetInput}
          />
          <button type="submit" class="btn btn-primary btn-sm">
            <Icon name="target" size={18} />
            <span>Salva</span>
          </button>
          {#if weeklyGoal}
            <button type="button" class="btn btn-outline btn-sm" onclick={handleClearGoal}>
              Rimuovi
            </button>
          {/if}
        </div>
        {#if goalSavedMsg}
          <p class="field-hint">{goalSavedMsg}</p>
        {/if}
      </form>
    </article>

    <article class="card">
      <div class="row-between-wrap">
        <h2>Storico attività</h2>
        <span class="field-hint tabular">{localActivities.length} salvate in locale</span>
      </div>
      {#if localActivities.length === 0}
        <p class="field-hint">Non hai ancora completato nessuna sessione.</p>
      {:else}
        <ul class="list-clean">
          {#each visibleHistory as session (session.id)}
            {@const isOpen = !!expandedSplits[session.id]}
            {@const isDiaryOpen = !!editingDiary[session.id]}
            {@const lapAnalysis = analyzeLapSplits(
              session.splitsMs,
              session.durationMs,
              session.laps,
              trackInfo.lap_length_m,
            )}
            <li class="session-item">
              <div class="row-between">
                <div>
                  <strong>
                    {session.mode === 'run' ? 'Corsa' : 'Camminata'}
                    {#if session.laps !== null}
                      · {session.laps} {session.laps === 1 ? 'giro' : 'giri'}
                    {:else if session.source === 'manual_distance'}
                      · {getLongDistanceLabel(session.distanceM)}
                    {/if}
                  </strong>
                  <div class="field-hint tabular">
                    {dateFmt.format(new Date(session.completedAt))} · {formatDistance(session.distanceM)}
                  </div>
                </div>
                <div style="text-align:right;">
                  <strong class="tabular">
                    {formatDuration(session.durationMs, true)}
                  </strong>
                  <div>
                    {#if session.source === 'free_run'}
                      <span class="badge">Libero</span>
                    {:else if session.source === 'manual_distance'}
                      <span class="badge badge-warn">Autodichiarata</span>
                    {:else}
                      <span
                        class="badge {session.status === 'valid'
                          ? 'badge-ok'
                          : session.status === 'unverified'
                            ? 'badge-warn'
                            : ''}"
                      >
                        {statusLabel(session.status)}
                      </span>
                    {/if}
                  </div>
                </div>
              </div>

              {#if session.diary}
                <div class="diary-summary">
                  <div class="row-wrap">
                    {#if session.diary.effort}
                      <span class="badge tabular">Fatica {session.diary.effort}/5</span>
                    {/if}
                    {#if session.diary.tags}
                      {#each session.diary.tags as tag}
                        <span class="badge">{tagLabels.get(tag) ?? tag}</span>
                      {/each}
                    {/if}
                  </div>
                  {#if session.diary.note}
                    <p class="diary-note-text">«{session.diary.note}»</p>
                  {/if}
                </div>
              {/if}

              <div class="row-wrap">
                {#if lapAnalysis}
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    aria-expanded={isOpen}
                    onclick={() =>
                      (expandedSplits = { ...expandedSplits, [session.id]: !isOpen })}
                  >
                    {isOpen
                      ? 'Nascondi intertempi'
                      : `Mostra intertempi (${lapAnalysis.laps.length})`}
                  </button>
                {/if}

                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  aria-expanded={isDiaryOpen}
                  onclick={() =>
                    (editingDiary = { ...editingDiary, [session.id]: !isDiaryOpen })}
                >
                  <Icon name="edit" size={16} />
                  <span>{session.diary ? 'Modifica nota' : 'Aggiungi nota'}</span>
                </button>
              </div>

              {#if isOpen && lapAnalysis}
                <div class="session-drawer">
                  <LapSplitsChart analysis={lapAnalysis} compact />
                  <ol class="splits-list tabular">
                    {#each lapAnalysis.laps as lap}
                      <li>
                        Giro {lap.lapNumber}: <strong>{formatDuration(lap.durationMs, true)}</strong>
                        <span class="field-hint">
                          (tot. {formatDuration(lap.cumulativeMs, true)})
                        </span>
                      </li>
                    {/each}
                  </ol>
                </div>
              {/if}

              {#if isDiaryOpen}
                <div class="session-drawer">
                  <MicroDiaryEditor
                    activityId={session.id}
                    initialDiary={session.diary}
                    onSaved={() => {
                      refreshLocalActivities();
                      editingDiary = { ...editingDiary, [session.id]: false };
                    }}
                  />
                </div>
              {/if}
            </li>
          {/each}
        </ul>

        {#if localActivities.length > 20}
          <button
            type="button"
            class="btn btn-outline btn-sm btn-block"
            onclick={() => (showAllHistory = !showAllHistory)}
          >
            {showAllHistory
              ? 'Mostra solo le ultime 20'
              : `Mostra tutte le ${localActivities.length} attività`}
          </button>
        {/if}
      {/if}
    </article>

  <article class="card">
    <h2>Gestione profilo</h2>

    <button
      type="button"
      class="btn btn-outline btn-block"
      aria-expanded={showRecoveryCode}
      onclick={() => {
        showRecoveryCode = !showRecoveryCode;
        copiedCode = false;
      }}
    >
      <Icon name="key" size={18} />
      <span>
        {showRecoveryCode ? 'Nascondi codice di recupero' : 'Mostra il mio codice di recupero'}
      </span>
    </button>

    {#if showRecoveryCode}
      <div class="mono-code">{formatSecret(profile.secret)}</div>
      <button type="button" class="btn btn-outline btn-sm" onclick={copySecret}>
        <Icon name={copiedCode ? 'check' : 'copy'} size={18} />
        <span>{copiedCode ? 'Copiato!' : 'Copia codice'}</span>
      </button>
    {/if}

    <button
      type="button"
      class="btn btn-outline btn-block"
      aria-expanded={showRestore}
      onclick={() => {
        showRestore = !showRestore;
        restoreError = null;
      }}
    >
      <Icon name="undo" size={18} />
      <span>Ripristina profilo</span>
    </button>

    {#if showRestore}
      <form class="field" onsubmit={handleRestore} novalidate>
        <label class="field-label" for="profile-restore-input">Inserisci codice segreto</label>
        <input
          id="profile-restore-input"
          class="input tabular"
          type="text"
          bind:value={restoreInput}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
          autocomplete="off"
          disabled={restoreLoading}
        />
        {#if restoreError}
          <div class="banner banner-danger" role="alert">
            <span>{restoreError}</span>
          </div>
        {/if}
        <button type="submit" class="btn btn-primary btn-block" disabled={restoreLoading}>
          {restoreLoading ? 'Ripristino...' : 'Conferma ripristino'}
        </button>
      </form>
    {/if}

    <div class="nav-row">
      <button type="button" class="btn btn-outline btn-sm" onclick={handleExportBackup}>
        <Icon name="download" size={18} />
        <span>Esporta diario</span>
      </button>
      <button
        type="button"
        class="btn btn-outline btn-sm"
        onclick={() => importInputEl?.click()}
      >
        <Icon name="upload" size={18} />
        <span>Importa diario</span>
      </button>
    </div>

    <input
      bind:this={importInputEl}
      type="file"
      accept="application/json,.json"
      class="sr-only"
      aria-label="Seleziona file di backup JSON del diario locale"
      onchange={(e) => void handleImportFileChange(e)}
    />

    {#if backupFeedback}
      <p class="field-hint">{backupFeedback}</p>
    {/if}
    {#if backupError}
      <div class="banner banner-danger" role="alert">
        <span>{backupError}</span>
      </div>
    {/if}

    {#if deleteStep === 0}
      <button
        type="button"
        class="btn btn-danger btn-block"
        onclick={() => {
          deleteStep = 1;
          deleteError = null;
        }}
      >
        <Icon name="trash" size={18} />
        <span>Elimina profilo e dati</span>
      </button>
    {:else if deleteStep === 1}
      <div class="banner banner-danger" role="alert">
        <div class="field" style="flex:1;">
          <p>
            <strong>Attenzione (1/2):</strong> vuoi davvero eliminare il profilo{' '}
            <strong>{profile.nickname}</strong> e tutte le tue sessioni dal server?
          </p>
          <div class="nav-row">
            <button
              type="button"
              class="btn btn-outline btn-sm"
              onclick={() => (deleteStep = 0)}
            >
              Annulla
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              onclick={() => (deleteStep = 2)}
            >
              Sì, procedi
            </button>
          </div>
        </div>
      </div>
    {:else}
      <div class="banner banner-danger" role="alert">
        <div class="field" style="flex:1;">
          <p>
            <strong>Conferma definitiva (2/2):</strong> l'operazione è irreversibile e cancellerà
            anche i dati locali su questo telefono.
          </p>
          {#if deleteError}
            <p>{deleteError}</p>
          {/if}
          <div class="nav-row">
            <button
              type="button"
              class="btn btn-outline btn-sm"
              disabled={deleteLoading}
              onclick={() => (deleteStep = 0)}
            >
              Annulla
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              disabled={deleteLoading}
              onclick={() => void handleDeleteConfirm()}
            >
              {deleteLoading ? 'Eliminazione...' : 'Elimina definitivamente'}
            </button>
          </div>
        </div>
      </div>
    {/if}
  </article>
</section>

<style>
  .athlete-card {
    border-top: 4px solid var(--accent-vivid, var(--accent));
  }

  .athlete-head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    flex: 1 1 auto;
  }

  .athlete-head h1 {
    overflow-wrap: anywhere;
  }

  .session-item {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.65rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .splits-list {
    margin: 0;
    padding-left: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.9rem;
  }

  .segmented-3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .goal-summary {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.6rem 0.75rem;
    border-radius: var(--radius-sm);
    background-color: var(--bg-elevated);
    border: 1px solid var(--border);
  }

  .goal-summary-ok {
    background-color: var(--go-soft);
    border-color: var(--go);
  }

  .goal-bar {
    width: 100%;
    height: 8px;
    border-radius: 999px;
    background-color: var(--bg-card);
    overflow: hidden;
  }

  .goal-bar-fill {
    height: 100%;
    border-radius: 999px;
    background-color: var(--accent-vivid);
    transition: width 0.25s ease;
  }

  .goal-summary-ok .goal-bar-fill {
    background-color: var(--go);
  }

  .goal-input-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .goal-input-row .input {
    flex: 1 1 auto;
    min-width: 0;
  }

  .diary-summary {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding-top: 0.2rem;
  }

  .diary-note-text {
    font-size: 0.9rem;
    color: var(--text);
    font-style: italic;
  }

  .session-drawer {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--border);
  }
</style>
