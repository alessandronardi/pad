<script lang="ts">
  import Icon from './Icon.svelte';
  import { startLiveQrScan } from '../lib/qr-scanner';

  interface Props {
    trackId: string;
    trackName: string;
    purpose: 'start' | 'stop';
    frozenDurationLabel?: string;
    remainingSeconds?: number | null;
    busy?: boolean;
    externalError?: string | null;
    onDetected: (qrToken: string) => void;
    onCancel: () => void;
    onDiscardSession?: () => void;
  }

  let {
    trackId,
    trackName,
    purpose,
    frozenDurationLabel,
    remainingSeconds = null,
    busy = false,
    externalError = null,
    onDetected,
    onCancel,
    onDiscardSession,
  }: Props = $props();

  let videoEl: HTMLVideoElement | undefined = $state();
  let cameraReady = $state(false);
  let cameraError = $state<string | null>(null);
  let invalidQrMessage = $state<string | null>(null);
  let detectedOnce = $state(false);
  let retryNonce = $state(0);
  let confirmingDiscard = $state(false);

  const heading = $derived(
    purpose === 'start' ? 'Scansiona QR di partenza' : 'Scansiona QR di arrivo',
  );

  const instruction = $derived(
    purpose === 'start'
      ? `Inquadra il cartello ufficiale di ${trackName} per avviare il cronometro.`
      : `Inquadra il cartello ufficiale di ${trackName} per confermare l'arrivo.`,
  );

  const countdownPct = $derived(
    remainingSeconds === null
      ? 100
      : Math.max(0, Math.min(100, (remainingSeconds / 60) * 100)),
  );

  function retryScanner(): void {
    cameraError = null;
    invalidQrMessage = null;
    cameraReady = false;
    detectedOnce = false;
    retryNonce += 1;
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !busy) {
      event.preventDefault();
      onCancel();
    }
  }

  $effect(() => {
    const el = videoEl;
    const currentTrackId = trackId;
    const _nonce = retryNonce;
    void _nonce;

    if (!el || busy) {
      return;
    }

    cameraReady = false;
    cameraError = null;
    invalidQrMessage = null;
    detectedOnce = false;

    const stopScan = startLiveQrScan(el, currentTrackId, {
      onReady: () => {
        cameraReady = true;
      },
      onDetected: (qrToken) => {
        detectedOnce = true;
        invalidQrMessage = null;
        onDetected(qrToken);
      },
      onInvalidQr: (message) => {
        invalidQrMessage = message;
      },
      onError: (message) => {
        cameraReady = false;
        cameraError = message;
      },
    });

    return () => {
      stopScan();
    };
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="scanner-backdrop"
  role="dialog"
  aria-modal="true"
  aria-labelledby="qr-scanner-title"
>
  <div class="scanner-sheet">
    <header class="scanner-header">
      <div class="scanner-title-group">
        <span class="scanner-badge">
          <Icon name="qr" size={18} />
          <span>{purpose === 'start' ? 'Partenza' : 'Arrivo'}</span>
        </span>
        <h2 id="qr-scanner-title">{heading}</h2>
        <p class="scanner-subtitle">{instruction}</p>
      </div>
    </header>

    {#if purpose === 'stop' && (frozenDurationLabel || remainingSeconds !== null)}
      <div class="banner banner-warn scanner-stop-banner" role="status" aria-live="polite">
        <div class="scanner-stop-top">
          {#if frozenDurationLabel}
            <div class="scanner-frozen-block">
              <span class="scanner-frozen-label">Tempo congelato</span>
              <strong class="scanner-frozen-value">{frozenDurationLabel}</strong>
            </div>
          {/if}
          {#if remainingSeconds !== null}
            <span class="scanner-countdown-pill">
              Scade tra <strong>{remainingSeconds} s</strong>
            </span>
          {/if}
        </div>
        {#if remainingSeconds !== null}
          <div class="countdown-bar" aria-hidden="true">
            <div class="countdown-bar-fill" style="width: {countdownPct}%"></div>
          </div>
        {/if}
      </div>
    {/if}

    <div class="scanner-viewport" aria-label="Anteprima fotocamera live">
      <video
        bind:this={videoEl}
        playsinline
        muted
        autoplay
        class="scanner-video"
      ></video>

      <div class="scanner-reticle" aria-hidden="true">
        <span class="corner tl"></span>
        <span class="corner tr"></span>
        <span class="corner bl"></span>
        <span class="corner br"></span>
      </div>

      {#if busy}
        <div class="scanner-overlay" role="status" aria-live="polite">
          <Icon name="qr" size={28} />
          <span>Verifica codice QR in corso…</span>
        </div>
      {:else if !cameraReady && !cameraError && !detectedOnce}
        <div class="scanner-overlay" role="status" aria-live="polite">
          <Icon name="camera" size={28} />
          <span>Avvio fotocamera posteriore…</span>
        </div>
      {/if}
    </div>

    {#if externalError}
      <div class="banner banner-danger" role="alert">
        <Icon name="alert" size={20} />
        <div class="scanner-error-body">
          <p>{externalError}</p>
          {#if !busy}
            <button
              type="button"
              class="btn btn-primary btn-sm"
              onclick={retryScanner}
            >
              <Icon name="camera" size={18} />
              <span>Riprova scansione</span>
            </button>
          {/if}
        </div>
      </div>
    {/if}

    {#if cameraError}
      <div class="banner banner-danger" role="alert">
        <Icon name="alert" size={20} />
        <div class="scanner-error-body">
          <p>{cameraError}</p>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            disabled={busy}
            onclick={retryScanner}
          >
            <Icon name="camera" size={18} />
            <span>Riprova fotocamera</span>
          </button>
        </div>
      </div>
    {:else if invalidQrMessage}
      <div class="banner banner-warn" role="status" aria-live="polite">
        <Icon name="alert" size={20} />
        <span>{invalidQrMessage}</span>
      </div>
    {/if}

    <footer class="scanner-actions">
      {#if purpose === 'stop'}
        <button
          type="button"
          class="btn btn-primary btn-block"
          disabled={busy}
          onclick={onCancel}
        >
          <Icon name="undo" size={20} />
          <span>Riprendi corsa</span>
        </button>

        {#if onDiscardSession}
          {#if !confirmingDiscard}
            <button
              type="button"
              class="btn btn-ghost btn-block"
              disabled={busy}
              onclick={() => (confirmingDiscard = true)}
            >
              <Icon name="trash" size={18} />
              <span>Scarta sessione</span>
            </button>
          {:else}
            <div class="card card-muted scanner-discard-box" role="alert">
              <p>
                <strong>Vuoi scartare questa sessione?</strong> Il tempo congelato non verrà
                salvato.
              </p>
              <div class="nav-row">
                <button
                  type="button"
                  class="btn btn-outline btn-sm"
                  disabled={busy}
                  onclick={() => (confirmingDiscard = false)}
                >
                  No, continua
                </button>
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  disabled={busy}
                  onclick={() => {
                    confirmingDiscard = false;
                    onDiscardSession?.();
                  }}
                >
                  Sì, scarta
                </button>
              </div>
            </div>
          {/if}
        {/if}
      {:else}
        <button
          type="button"
          class="btn btn-outline btn-block"
          disabled={busy}
          onclick={onCancel}
        >
          <Icon name="chevron-left" size={18} />
          <span>Annulla</span>
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .scanner-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    background-color: var(--bg);
    color: var(--text);
    display: flex;
    justify-content: center;
    overflow-y: auto;
    padding: max(0.75rem, env(safe-area-inset-top)) 1rem max(1rem, env(safe-area-inset-bottom));
  }

  .scanner-sheet {
    width: 100%;
    max-width: 520px;
    min-height: 100%;
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .scanner-header {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .scanner-title-group {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .scanner-badge {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    font-size: 0.78rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    background-color: var(--accent-soft);
    color: var(--accent);
    border: 1px solid var(--accent);
  }

  .scanner-subtitle {
    font-size: 0.94rem;
    color: var(--text-muted);
  }

  .scanner-stop-banner {
    flex-direction: column;
    gap: 0.35rem;
  }

  .scanner-stop-top {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .scanner-frozen-block {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .scanner-frozen-label {
    font-size: 0.78rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .scanner-frozen-value {
    font-size: 1.45rem;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .scanner-countdown-pill {
    font-size: 0.9rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .scanner-viewport {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 3;
    max-height: 46dvh;
    border-radius: var(--radius);
    overflow: hidden;
    border: 2px solid var(--border-strong);
    background-color: #0b0f17;
    box-shadow: var(--shadow-md);
  }

  .scanner-video {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .scanner-reticle {
    position: absolute;
    inset: 14% 20%;
    pointer-events: none;
  }

  .corner {
    position: absolute;
    width: 28px;
    height: 28px;
    border-color: var(--accent-vivid);
    border-style: solid;
    border-width: 0;
  }

  .corner.tl {
    top: 0;
    left: 0;
    border-top-width: 4px;
    border-left-width: 4px;
    border-top-left-radius: 8px;
  }

  .corner.tr {
    top: 0;
    right: 0;
    border-top-width: 4px;
    border-right-width: 4px;
    border-top-right-radius: 8px;
  }

  .corner.bl {
    bottom: 0;
    left: 0;
    border-bottom-width: 4px;
    border-left-width: 4px;
    border-bottom-left-radius: 8px;
  }

  .corner.br {
    bottom: 0;
    right: 0;
    border-bottom-width: 4px;
    border-right-width: 4px;
    border-bottom-right-radius: 8px;
  }

  .scanner-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    padding: 1rem;
    text-align: center;
    background-color: rgba(11, 15, 23, 0.78);
    color: #f8fafc;
    font-weight: 800;
  }

  .scanner-error-body {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.6rem;
    flex: 1 1 auto;
  }

  .scanner-actions {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding-top: var(--space-xs);
  }

  .scanner-discard-box {
    gap: 0.65rem;
  }
</style>
