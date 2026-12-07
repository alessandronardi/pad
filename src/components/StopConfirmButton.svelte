<script lang="ts">
  /**
   * Pulsante STOP con finestra di annullamento da 5 secondi:
   * il primo tocco congela immediatamente l'istante di arrivo e permette
   * di annullare lo stop senza perdere il cronometro oppure confermare subito.
   */
  interface Props {
    pendingStopAtClientMs: number | null;
    countdownSeconds: number;
    disabled?: boolean;
    onRequestStop: () => void;
    onCancelStop: () => void;
    onConfirmStop: () => void;
    onDiscardSession: () => void;
  }

  let {
    pendingStopAtClientMs,
    countdownSeconds,
    disabled = false,
    onRequestStop,
    onCancelStop,
    onConfirmStop,
    onDiscardSession,
  }: Props = $props();

  let confirmingDiscard = $state(false);
</script>

<div class="stop-controls">
  {#if pendingStopAtClientMs === null}
    <button
      type="button"
      class="btn btn-danger btn-block stop-main"
      {disabled}
      onclick={() => {
        confirmingDiscard = false;
        onRequestStop();
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" />
      </svg>
      <span>STOP</span>
    </button>
  {:else}
    <div class="banner banner-warn" role="status" aria-live="polite">
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm1 11h-2V7h2Zm0 4h-2v-2h2Z"
          fill="currentColor"
        />
      </svg>
      <span>
        Tempo congelato all'arrivo. Salvataggio automatico tra <strong>{countdownSeconds} s</strong>.
      </span>
    </div>

    <button
      type="button"
      class="btn btn-primary btn-block stop-main"
      {disabled}
      onclick={onCancelStop}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8Z"
          fill="currentColor"
        />
      </svg>
      <span>Annulla stop ({countdownSeconds}s)</span>
    </button>

    <button
      type="button"
      class="btn btn-go btn-block"
      {disabled}
      onclick={onConfirmStop}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4Z"
          fill="currentColor"
        />
      </svg>
      <span>Conferma e salva ora</span>
    </button>
  {/if}

  {#if !confirmingDiscard}
    <button
      type="button"
      class="btn btn-ghost btn-block"
      {disabled}
      onclick={() => (confirmingDiscard = true)}
    >
      Annulla sessione
    </button>
  {:else}
    <div class="card card-muted" role="alert">
      <p><strong>Vuoi scartare questa sessione?</strong> Il tempo attuale non verrà salvato.</p>
      <div class="nav-row">
        <button
          type="button"
          class="btn btn-outline btn-sm"
          {disabled}
          onclick={() => (confirmingDiscard = false)}
        >
          No, continua
        </button>
        <button
          type="button"
          class="btn btn-danger btn-sm"
          {disabled}
          onclick={() => {
            confirmingDiscard = false;
            onDiscardSession();
          }}
        >
          Sì, scarta
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .stop-controls {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .stop-main {
    min-height: 64px;
    font-size: 1.25rem;
  }
</style>
