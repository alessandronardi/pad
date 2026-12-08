<script lang="ts">
  import { TRACK_NAME } from '../config';
  import Icon from '../components/Icon.svelte';
  import LapSplitsChart from '../components/LapSplitsChart.svelte';
  import MicroDiaryEditor from '../components/MicroDiaryEditor.svelte';
  import { analyzeLapSplits } from '../lib/analytics';
  import { getLocalActivityById, type ActivityDiary } from '../lib/local-log';
  import {
    computePaceSecPerKm,
    equivalentDistanceM,
    formatDistance,
    formatDuration,
    formatPace,
  } from '../lib/pace';
  import { shareOrDownloadPostcard } from '../lib/postcard';
  import { buildRouteUrl } from '../lib/router';
  import { flushFinishQueue } from '../lib/sync-queue';
  import type { TrackInfo } from '../types/rpc';
  import type { TimerFinishedOutcome } from './TimerView.svelte';

  interface Props {
    trackInfo: TrackInfo;
    nickname?: string;
    outcome: TimerFinishedOutcome;
    onHome: () => void;
    onLeaderboard: () => void;
    onLocalDataChanged?: () => void;
  }

  let { trackInfo, nickname, outcome, onHome, onLeaderboard, onLocalDataChanged }: Props = $props();

  let shareState = $state<'idle' | 'copied' | 'error'>('idle');
  let postcardState = $state<'idle' | 'busy' | 'shared' | 'downloaded' | 'error'>('idle');
  let retryingSync = $state(false);
  let showDiary = $state(false);
  let savedDiary = $state<ActivityDiary | undefined>(undefined);

  const isFreeRun = $derived(outcome.kind === 'free');
  const activityId = $derived(
    outcome.kind === 'synced' ? outcome.result.session_id : outcome.sessionId,
  );
  const durationMs = $derived(
    outcome.kind === 'synced'
      ? outcome.result.duration_ms
      : outcome.kind === 'free'
        ? outcome.durationMs
        : outcome.clientDurationMs,
  );
  const distanceM = $derived(
    equivalentDistanceM(outcome.lapsTarget, trackInfo.lap_length_m),
  );
  const paceSecPerKm = $derived(computePaceSecPerKm(durationMs, distanceM));
  const lapAnalysis = $derived(
    analyzeLapSplits(outcome.splitsMs, durationMs, outcome.lapsTarget, trackInfo.lap_length_m),
  );

  $effect(() => {
    const existing = getLocalActivityById(activityId);
    savedDiary = existing?.diary;
  });

  async function handleRetrySync() {
    retryingSync = true;
    try {
      await flushFinishQueue();
    } finally {
      retryingSync = false;
    }
  }

  async function handlePostcard() {
    if (postcardState === 'busy') return;
    postcardState = 'busy';
    try {
      const res = await shareOrDownloadPostcard({
        trackName: trackInfo.name || TRACK_NAME,
        lapLengthM: trackInfo.lap_length_m,
        nickname,
        mode: outcome.mode,
        laps: outcome.lapsTarget,
        distanceM,
        durationMs,
        paceSecPerKm,
        isFreeRun,
        isPersonalRecord: outcome.kind === 'synced' && outcome.result.is_personal_record,
        rankMonth: outcome.kind === 'synced' ? outcome.result.rank_month : null,
        rankAll: outcome.kind === 'synced' ? outcome.result.rank_all : null,
        lapAnalysis,
      });
      postcardState = res === 'cancelled' ? 'idle' : res;
    } catch {
      postcardState = 'error';
    }
  }

  async function handleShare() {
    shareState = 'idle';
    const modeLabel = outcome.mode === 'run' ? 'Corsa' : 'Camminata';
    const lapsLabel = outcome.lapsTarget === 1 ? '1 giro' : `${outcome.lapsTarget} giri`;
    const shareUrl = `${window.location.origin}${buildRouteUrl(trackInfo.id, 'home')}`;
    const text = `${modeLabel} su ${TRACK_NAME} (${lapsLabel}, ${formatDistance(distanceM)}): ${formatDuration(durationMs, true)} — passo ${formatPace(paceSecPerKm)}`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Classifica Podisti — ${TRACK_NAME}`,
          text,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(`${text}\n${shareUrl}`);
      shareState = 'copied';
    } catch {
      shareState = 'error';
    }
  }
</script>

<section class="view-main" aria-labelledby="result-title">
  <div class="card finisher-card">
    <div class="row-between-wrap">
      <h1 id="result-title">{isFreeRun ? 'Allenamento libero' : 'Risultato sessione'}</h1>
      <span class="badge badge-accent">
        <Icon name={outcome.mode === 'run' ? 'run' : 'walk'} size={15} />
        <span>
          {outcome.mode === 'run' ? 'Corsa' : 'Camminata'} · {outcome.lapsTarget}{' '}
          {outcome.lapsTarget === 1 ? 'giro' : 'giri'}
        </span>
      </span>
    </div>

    <div class="timer-display tabular" aria-label={isFreeRun ? 'Tempo sessione' : 'Tempo ufficiale'}>
      {formatDuration(durationMs, true)}
    </div>

    <div class="stat-grid">
      <div class="stat-box">
        <span class="stat-label">Distanza</span>
        <span class="stat-value tabular">{formatDistance(distanceM)}</span>
      </div>
      <div class="stat-box">
        <span class="stat-label">Passo medio</span>
        <span class="stat-value tabular">{formatPace(paceSecPerKm)}</span>
      </div>
    </div>

    {#if outcome.kind === 'synced' && outcome.result.is_personal_record}
      <div class="banner banner-ok pb-banner" role="status">
        <Icon name="trophy" size={20} />
        <strong>Nuovo record personale</strong>
      </div>
    {/if}

    {#if outcome.kind === 'free'}
      <div class="banner" role="status">
        <Icon name="check" size={20} />
        <span>
          <strong>Salvato solo in locale:</strong> questo allenamento libero non entra in classifica
          pubblica, ma aggiorna i tuoi grafici, la costanza e l'obiettivo settimanale.
        </span>
      </div>
    {:else if outcome.kind === 'queued'}
      <div class="banner banner-warn" role="status">
        <Icon name="alert" size={20} />
        <div class="field" style="flex:1;">
          <span>In attesa di rete: salverò il tempo appena torni online.</span>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            disabled={retryingSync}
            onclick={handleRetrySync}
          >
            {retryingSync ? 'Invio in corso...' : 'Riprova invio ora'}
          </button>
        </div>
      </div>
    {:else if outcome.result.status === 'unverified'}
      <div class="banner banner-warn" role="status">
        <Icon name="alert" size={20} />
        <span>
          <strong>Sessione non verificata:</strong> il risultato è stato sincronizzato offline con
          ritardo dopo il traguardo, quindi resta nel tuo storico personale ma è escluso dalla
          classifica pubblica.
        </span>
      </div>
    {:else if outcome.result.status === 'flagged'}
      <div class="banner banner-danger" role="status">
        <Icon name="alert" size={20} />
        <span>
          <strong>Tempo segnalato automaticamente:</strong> il passo medio è risultato fuori dai
          limiti plausibili per questa modalità e non compare in classifica pubblica.
        </span>
      </div>
    {/if}

    {#if outcome.kind === 'synced'}
      <div class="stat-grid">
        <div class="stat-box">
          <span class="stat-label">Classifica mese</span>
          <span class="stat-value tabular">
            {outcome.result.rank_month !== null ? `#${outcome.result.rank_month}` : '—'}
          </span>
        </div>
        <div class="stat-box">
          <span class="stat-label">Classifica sempre</span>
          <span class="stat-value tabular">
            {outcome.result.rank_all !== null ? `#${outcome.result.rank_all}` : '—'}
          </span>
        </div>
      </div>
    {/if}
  </div>

  {#if lapAnalysis}
    <article class="card">
      <h2>Analisi giri</h2>
      <LapSplitsChart analysis={lapAnalysis} />
    </article>
  {/if}

  <article class="card">
    <div class="row-between">
      <div>
        <h2>Micro-diario</h2>
        <p class="field-hint">
          {savedDiary ? 'Nota salvata solo su questo telefono' : 'Facoltativo · salvato solo in locale'}
        </p>
      </div>
      <button
        type="button"
        class="btn btn-outline btn-sm"
        aria-expanded={showDiary}
        onclick={() => (showDiary = !showDiary)}
      >
        <Icon name={showDiary ? 'chevron-down' : 'edit'} size={17} />
        <span>{showDiary ? 'Chiudi' : savedDiary ? 'Modifica' : 'Aggiungi'}</span>
      </button>
    </div>

    {#if showDiary}
      <MicroDiaryEditor
        {activityId}
        initialDiary={savedDiary}
        onSaved={(diary) => {
          savedDiary = diary;
          onLocalDataChanged?.();
        }}
      />
    {/if}
  </article>

  <div class="thumb-zone">
    <button
      type="button"
      class="btn btn-outline btn-block"
      disabled={postcardState === 'busy'}
      onclick={handlePostcard}
    >
      <Icon
        name={postcardState === 'downloaded' || postcardState === 'shared' ? 'check' : 'image'}
        size={20}
      />
      <span>
        {postcardState === 'busy'
          ? 'Genero cartolina...'
          : postcardState === 'downloaded'
            ? 'PNG salvato'
            : postcardState === 'shared'
              ? 'Cartolina condivisa'
              : postcardState === 'error'
                ? 'Errore generazione PNG'
                : 'Cartolina PNG'}
      </span>
    </button>

    <button type="button" class="btn btn-outline btn-block" onclick={handleShare}>
      <Icon name={shareState === 'copied' ? 'check' : 'share'} size={20} />
      <span>
        {shareState === 'copied'
          ? 'Risultato copiato negli appunti'
          : shareState === 'error'
            ? 'Copia non riuscita'
            : 'Condividi'}
      </span>
    </button>

    <div class="nav-row">
      <button type="button" class="btn btn-primary" onclick={onLeaderboard}>
        <Icon name="podium" size={20} />
        <span>Vedi classifica</span>
      </button>
      <button type="button" class="btn btn-go btn-new-run" onclick={onHome}>
        <Icon name="play" size={20} />
        <span>Nuova corsa</span>
      </button>
    </div>
  </div>
</section>

<style>
  .finisher-card {
    border-top: 4px solid var(--accent-vivid, var(--accent));
  }

  .btn-new-run {
    min-height: 52px;
    font-size: 1.02rem;
  }
</style>
