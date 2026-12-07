<script lang="ts">
  import { LAPS_OPTIONS } from '../config';
  import Icon from '../components/Icon.svelte';
  import SparklineSvg, { type SparklinePoint } from '../components/SparklineSvg.svelte';
  import { formatSecret, isValidSecret, normalizeSecret } from '../lib/crypto';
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
    onBackHome: () => void;
  }

  let { profile, trackInfo, onProfileUpdated, onProfileDeleted, onBackHome }: Props = $props();

  let loading = $state(false);
  let errorMsg = $state<string | null>(null);
  let stats = $state<MyStatsResult | null>(null);
  let statsSeq = 0;

  let chartMode = $state<SessionMode>('run');
  let chartLaps = $state<number>(LAPS_OPTIONS[1] ?? 3);

  let expandedSplits = $state<Record<string, boolean>>({});
  let showRecoveryCode = $state(false);
  let copiedCode = $state(false);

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

  const sparklinePoints = $derived.by((): SparklinePoint[] => {
    if (!stats) return [];
    return stats.recent_sessions
      .filter(
        (s) =>
          s.mode === chartMode &&
          s.laps_target === chartLaps &&
          s.duration_ms !== null &&
          (s.status === 'valid' || s.status === 'unverified'),
      )
      .slice()
      .reverse()
      .map((s) => ({
        label: dateFmt.format(new Date(s.finished_at ?? s.started_at)),
        durationMs: s.duration_ms as number,
      }));
  });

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
          <span class="stat-label">Sessioni recenti</span>
          <span class="stat-value tabular">{stats.recent_sessions.length}</span>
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
        <span class="field-label">Distanza grafico</span>
        <div class="pill-strip" role="group" aria-label="Distanza grafico">
          {#each LAPS_OPTIONS as option}
            {@const optDist = equivalentDistanceM(option, trackInfo.lap_length_m)}
            <button
              type="button"
              class="pill-btn tabular"
              aria-pressed={chartLaps === option}
              onclick={() => (chartLaps = option)}
            >
              {option} {option === 1 ? 'giro' : 'giri'} · {formatDistance(optDist)}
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
      <h2>Ultime 20 sessioni</h2>
      {#if stats.recent_sessions.length === 0}
        <p class="field-hint">Non hai ancora completato nessuna sessione.</p>
      {:else}
        <ul class="list-clean">
          {#each stats.recent_sessions.slice(0, 20) as session (session.id)}
            {@const distM = equivalentDistanceM(session.laps_target, trackInfo.lap_length_m)}
            {@const isOpen = !!expandedSplits[session.id]}
            <li class="session-item">
              <div class="row-between">
                <div>
                  <strong>
                    {session.mode === 'run' ? 'Corsa' : 'Camminata'} · {session.laps_target}{' '}
                    {session.laps_target === 1 ? 'giro' : 'giri'}
                  </strong>
                  <div class="field-hint tabular">
                    {dateFmt.format(new Date(session.finished_at ?? session.started_at))} ·{' '}
                    {formatDistance(distM)}
                  </div>
                </div>
                <div style="text-align:right;">
                  <strong class="tabular">
                    {session.duration_ms !== null ? formatDuration(session.duration_ms, true) : '—'}
                  </strong>
                  <div>
                    <span
                      class="badge {session.status === 'valid'
                        ? 'badge-ok'
                        : session.status === 'unverified'
                          ? 'badge-warn'
                          : ''}"
                    >
                      {statusLabel(session.status)}
                    </span>
                  </div>
                </div>
              </div>

              {#if session.splits_ms && session.splits_ms.length > 0}
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  aria-expanded={isOpen}
                  onclick={() =>
                    (expandedSplits = { ...expandedSplits, [session.id]: !isOpen })}
                >
                  {isOpen
                    ? 'Nascondi intertempi'
                    : `Mostra intertempi (${session.splits_ms.length})`}
                </button>
                {#if isOpen}
                  <ol class="splits-list tabular">
                    {#each session.splits_ms as splitMs, idx}
                      {@const prevMs = idx > 0 ? session.splits_ms[idx - 1] : 0}
                      <li>
                        Giro {idx + 1}: <strong>{formatDuration(splitMs, true)}</strong>
                        <span class="field-hint">(+{formatDuration(splitMs - prevMs, true)})</span>
                      </li>
                    {/each}
                  </ol>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </article>
  {/if}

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
</style>
