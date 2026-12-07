<script lang="ts">
  import Icon from './Icon.svelte';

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

  const countdownPct = $derived(
    Math.max(0, Math.min(100, (countdownSeconds / 5) * 100)),
  );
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
      <Icon name="stop" size={22} />
      <span>STOP</span>
    </button>
  {:else}
    <div class="banner banner-warn stop-banner" role="status" aria-live="polite">
      <div class="stop-banner-row">
        <Icon name="alert" size={20} />
        <span>
          Tempo congelato all'arrivo. Salvataggio automatico tra <strong>{countdownSeconds} s</strong>.
        </span>
      </div>
      <div class="countdown-bar" aria-hidden="true">
        <div class="countdown-bar-fill" style="width: {countdownPct}%"></div>
      </div>
    </div>

    <button
      type="button"
      class="btn btn-primary btn-block stop-main"
      {disabled}
      onclick={onCancelStop}
    >
      <Icon name="undo" size={20} />
      <span>Annulla stop ({countdownSeconds}s)</span>
    </button>

    <button
      type="button"
      class="btn btn-go btn-block"
      {disabled}
      onclick={onConfirmStop}
    >
      <Icon name="check" size={22} />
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

  .stop-banner {
    flex-direction: column;
    gap: 0.35rem;
  }

  .stop-banner-row {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
  }
</style>
