<script lang="ts">
  import Icon from './Icon.svelte';

  /**
   * Pulsante STOP principale (apre la validazione QR da 60 s) e flusso a due step
   * per annullare la sessione in corso senza salvataggio.
   */
  interface Props {
    disabled?: boolean;
    onRequestStop: () => void;
    onDiscardSession: () => void;
  }

  let { disabled = false, onRequestStop, onDiscardSession }: Props = $props();

  let confirmingDiscard = $state(false);
</script>

<div class="stop-controls">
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
