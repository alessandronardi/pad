<script lang="ts">
  import { formatSecret, generateSecret, isValidSecret, normalizeSecret } from '../lib/crypto';
  import { validateNicknameClient } from '../lib/pace';
  import { createProfile, getMyStats, RpcError } from '../lib/rpc';
  import { saveStoredProfile, type StoredProfile } from '../lib/storage';

  interface Props {
    trackId: string;
    onComplete: (profile: StoredProfile) => void;
  }

  let { trackId, onComplete }: Props = $props();

  let screenMode = $state<'create' | 'restore'>('create');
  let nickname = $state('');
  let restoreCode = $state('');
  let loading = $state(false);
  let errorMsg = $state<string | null>(null);

  let createdProfile = $state<StoredProfile | null>(null);
  let savedCodeChecked = $state(false);
  let copied = $state(false);

  async function copyRecoveryCode() {
    if (!createdProfile) return;
    const formatted = formatSecret(createdProfile.secret);
    try {
      await navigator.clipboard.writeText(formatted);
      copied = true;
    } catch {
      copied = false;
    }
  }

  async function handleCreateSubmit(event: SubmitEvent) {
    event.preventDefault();
    errorMsg = null;

    const check = validateNicknameClient(nickname);
    if (!check.valid) {
      errorMsg = check.error ?? 'Nickname non valido.';
      return;
    }

    loading = true;
    try {
      const secret = generateSecret();
      const res = await createProfile({ nickname: check.normalized, secret });
      const nextProfile: StoredProfile = { nickname: res.nickname, secret };
      saveStoredProfile(nextProfile);
      createdProfile = nextProfile;
      savedCodeChecked = false;
      copied = false;
    } catch (err) {
      errorMsg =
        err instanceof RpcError
          ? err.message
          : 'Impossibile creare il profilo. Riprova tra poco.';
    } finally {
      loading = false;
    }
  }

  async function handleRestoreSubmit(event: SubmitEvent) {
    event.preventDefault();
    errorMsg = null;

    const normalized = normalizeSecret(restoreCode);
    if (!isValidSecret(normalized)) {
      errorMsg = 'Inserisci un codice valido da 20 caratteri (es. ABCD-EFGH-JKLM-NPQR-STUV).';
      return;
    }

    loading = true;
    try {
      const stats = await getMyStats({ secret: normalized, track_id: trackId });
      const restored: StoredProfile = { nickname: stats.nickname, secret: normalized };
      saveStoredProfile(restored);
      onComplete(restored);
    } catch (err) {
      errorMsg =
        err instanceof RpcError
          ? err.message
          : 'Codice non riconosciuto o servizio non raggiungibile.';
    } finally {
      loading = false;
    }
  }
</script>

<section class="view-main" aria-labelledby="onboarding-title">
  {#if createdProfile}
    <div class="card">
      <h1 id="onboarding-title">Salva il tuo codice segreto</h1>
      <p>
        Ciao <strong>{createdProfile.nickname}</strong>! Questo codice è l'unico modo per
        recuperare il profilo se cambi telefono o svuoti il browser.
      </p>

      <div class="mono-code" aria-label="Codice segreto di recupero">
        {formatSecret(createdProfile.secret)}
      </div>

      <button
        type="button"
        class="btn btn-outline btn-block"
        onclick={copyRecoveryCode}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          {#if copied}
            <path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4Z" fill="currentColor" />
          {:else}
            <path
              d="M16 1H4a2 2 0 0 0-2 2v14h2V3h12Zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm0 16H8V7h11Z"
              fill="currentColor"
            />
          {/if}
        </svg>
        <span>{copied ? 'Copiato negli appunti' : 'Copia'}</span>
      </button>
    </div>

    <div class="thumb-zone">
      <label class="checkbox-row card">
        <input type="checkbox" bind:checked={savedCodeChecked} />
        <span>Ho salvato il codice</span>
      </label>

      <button
        type="button"
        class="btn btn-go btn-block"
        disabled={!savedCodeChecked}
        onclick={() => {
          if (createdProfile) onComplete(createdProfile);
        }}
      >
        Continua
      </button>
    </div>
  {:else if screenMode === 'create'}
    <form class="view-main" onsubmit={handleCreateSubmit} novalidate>
      <div class="card">
        <h1 id="onboarding-title">Benvenuto in pista</h1>
        <p>Crea un profilo rapido per cronometrare i tuoi giri e comparire in classifica.</p>

        <div class="field">
          <label class="field-label" for="nickname-input">Scegli un nickname</label>
          <input
            id="nickname-input"
            class="input"
            type="text"
            bind:value={nickname}
            placeholder="Es. MarcoRun"
            maxlength="20"
            autocomplete="off"
            autocapitalize="words"
            disabled={loading}
          />
          <p class="field-hint">Nessuna email, nessun dato personale.</p>
        </div>

        {#if errorMsg}
          <div class="banner banner-danger" role="alert">
            <span>{errorMsg}</span>
          </div>
        {/if}
      </div>

      <div class="thumb-zone">
        <button type="submit" class="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Creazione in corso...' : 'Crea profilo'}
        </button>

        <button
          type="button"
          class="btn btn-ghost btn-block"
          disabled={loading}
          onclick={() => {
            errorMsg = null;
            screenMode = 'restore';
          }}
        >
          Hai già un codice? Ripristina profilo
        </button>
      </div>
    </form>
  {:else}
    <form class="view-main" onsubmit={handleRestoreSubmit} novalidate>
      <div class="card">
        <h1 id="onboarding-title">Ripristina profilo</h1>
        <p>Incolla o digita il codice segreto da 20 caratteri salvato in precedenza.</p>

        <div class="field">
          <label class="field-label" for="restore-code-input">Codice di recupero</label>
          <input
            id="restore-code-input"
            class="input tabular"
            type="text"
            bind:value={restoreCode}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
            autocomplete="off"
            autocapitalize="characters"
            disabled={loading}
          />
        </div>

        {#if errorMsg}
          <div class="banner banner-danger" role="alert">
            <span>{errorMsg}</span>
          </div>
        {/if}
      </div>

      <div class="thumb-zone">
        <button type="submit" class="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Verifica in corso...' : 'Ripristina profilo'}
        </button>

        <button
          type="button"
          class="btn btn-ghost btn-block"
          disabled={loading}
          onclick={() => {
            errorMsg = null;
            screenMode = 'create';
          }}
        >
          Crea un nuovo profilo
        </button>
      </div>
    </form>
  {/if}
</section>
