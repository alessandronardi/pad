<script lang="ts">
  import { TRACK_NAME } from '../config';
  import {
    computePaceSecPerKm,
    equivalentDistanceM,
    formatDistance,
    formatDuration,
    formatPace,
  } from '../lib/pace';
  import { buildRouteUrl } from '../lib/router';
  import { flushFinishQueue } from '../lib/sync-queue';
  import type { TrackInfo } from '../types/rpc';
  import type { TimerFinishedOutcome } from './TimerView.svelte';

  interface Props {
    trackInfo: TrackInfo;
    outcome: TimerFinishedOutcome;
    onHome: () => void;
    onLeaderboard: () => void;
  }

  let { trackInfo, outcome, onHome, onLeaderboard }: Props = $props();

  let shareState = $state<'idle' | 'copied' | 'error'>('idle');
  let retryingSync = $state(false);

  const durationMs = $derived(
    outcome.kind === 'synced' ? outcome.result.duration_ms : outcome.clientDurationMs,
  );
  const distanceM = $derived(
    equivalentDistanceM(outcome.lapsTarget, trackInfo.lap_length_m),
  );
  const paceSecPerKm = $derived(computePaceSecPerKm(durationMs, distanceM));

  async function handleRetrySync() {
    retryingSync = true;
    try {
      await flushFinishQueue();
    } finally {
      retryingSync = false;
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
  <div class="card">
    <div class="row-between">
      <h1 id="result-title">Risultato sessione</h1>
      <span class="badge">
        {outcome.mode === 'run' ? 'Corsa' : 'Camminata'} · {outcome.lapsTarget}{' '}
        {outcome.lapsTarget === 1 ? 'giro' : 'giri'}
      </span>
    </div>

    <div class="timer-display" aria-label="Tempo ufficiale">
      {formatDuration(durationMs, true)}
    </div>
    <p class="timer-sub tabular">
      {formatDistance(distanceM)} · {formatPace(paceSecPerKm)}
    </p>

    {#if outcome.kind === 'synced' && outcome.result.is_personal_record}
      <div class="banner banner-ok" role="status">
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="m12 2 2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01Z"
            fill="currentColor"
          />
        </svg>
        <strong>Nuovo record personale</strong>
      </div>
    {/if}

    {#if outcome.kind === 'queued'}
      <div class="banner banner-warn" role="status">
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm1 11h-2V7h2Zm0 4h-2v-2h2Z"
            fill="currentColor"
          />
        </svg>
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
        <span>
          <strong>Sessione non verificata:</strong> il salvataggio è arrivato con oltre 20
          secondi di ritardo rispetto al server, quindi resta nel tuo profilo ma è escluso dalla
          classifica pubblica.
        </span>
      </div>
    {:else if outcome.result.status === 'flagged'}
      <div class="banner banner-danger" role="status">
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
          <span class="stat-value">
            {outcome.result.rank_month !== null ? `#${outcome.result.rank_month}` : '—'}
          </span>
        </div>
        <div class="stat-box">
          <span class="stat-label">Classifica sempre</span>
          <span class="stat-value">
            {outcome.result.rank_all !== null ? `#${outcome.result.rank_all}` : '—'}
          </span>
        </div>
      </div>
    {/if}
  </div>

  <div class="thumb-zone">
    <button type="button" class="btn btn-outline btn-block" onclick={handleShare}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M18 16a3 3 0 0 0-2.4 1.2l-6.8-3.4a3.1 3.1 0 0 0 0-1.6l6.8-3.4A3 3 0 1 0 15 7a3 3 0 0 0 .1.7L8.3 11.1a3 3 0 1 0 0 1.8l6.8 3.4a3 3 0 1 0 2.9-.3Z"
          fill="currentColor"
        />
      </svg>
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
        Vedi classifica
      </button>
      <button type="button" class="btn btn-go" style="min-height:52px; font-size:1.05rem;" onclick={onHome}>
        Nuova corsa
      </button>
    </div>
  </div>
</section>
