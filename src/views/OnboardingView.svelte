<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import { formatSecret, generateSecret, isValidSecret, normalizeSecret } from '../lib/crypto';
  import { validateNicknameClient } from '../lib/pace';
  import { buildRouteUrl } from '../lib/router';
  import { createProfile, getMyStats, RpcError } from '../lib/rpc';
  import { saveStoredProfile, type StoredProfile } from '../lib/storage';

  interface Props {
    trackId: string;
    onComplete: (profile: StoredProfile) => void;
    onOpenLeaderboard: () => void;
    onOpenPrivacy: () => void;
  }

  let { trackId, onComplete, onOpenLeaderboard, onOpenPrivacy }: Props = $props();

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
        <Icon name={copied ? 'check' : 'copy'} size={20} />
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
      <div class="card onboarding-hero">
        <div class="onboarding-head">
          <div class="brand-mark" aria-hidden="true">
            <Icon name="track" size={22} />
          </div>
          <div>
            <h1 id="onboarding-title">Benvenuto in pista</h1>
            <p class="field-hint">
              Cronometra i tuoi giri e confronta i tempi sul percorso del parco.
            </p>
          </div>
        </div>

        <ul class="feature-list">
          <li>
            <Icon name="shield" size={18} />
            <span>Nessuna email, nessun cookie, nessun tracciamento — solo un nickname.</span>
          </li>
          <li>
            <Icon name="lap" size={18} />
            <span>Cronometro con intertempi e funzionamento offline.</span>
          </li>
          <li>
            <Icon name="podium" size={18} />
            <span>Classifica locale per corsa e camminata.</span>
          </li>
        </ul>

        <div class="field">
          <label class="field-label" for="nickname-input">Scegli un nickname</label>
          <input
            id="nickname-input"
            class="input"
            type="text"
            bind:value={nickname}
            placeholder="Es. Freccia290"
            maxlength="20"
            autocomplete="off"
            autocapitalize="words"
            disabled={loading}
          />
          <p class="field-hint">
            Visibile nella classifica pubblica del percorso. Ti invitiamo a non usare nome e cognome reali.
          </p>
        </div>

        {#if errorMsg}
          <div class="banner banner-danger" role="alert">
            <Icon name="alert" size={20} />
            <span>{errorMsg}</span>
          </div>
        {/if}
      </div>

      <div class="thumb-zone">
        <p class="onboarding-legal-note">
          Creando il profilo dichiari di avere almeno 18 anni e di aver preso visione dell'<a
            href={buildRouteUrl(trackId, 'privacy')}
            class="inline-link"
            onclick={(event) => {
              event.preventDefault();
              onOpenPrivacy();
            }}
          >Informativa privacy</a>.
        </p>

        <button type="submit" class="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Creazione in corso...' : 'Crea profilo'}
        </button>

        <button
          type="button"
          class="btn btn-outline btn-block"
          disabled={loading}
          onclick={onOpenLeaderboard}
        >
          <Icon name="podium" size={20} />
          <span>Vedi classifica</span>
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
            <Icon name="alert" size={20} />
            <span>{errorMsg}</span>
          </div>
        {/if}
      </div>

      <div class="thumb-zone">
        <button type="submit" class="btn btn-primary btn-block" disabled={loading}>
          <Icon name="key" size={18} />
          <span>{loading ? 'Verifica in corso...' : 'Ripristina profilo'}</span>
        </button>

        <button
          type="button"
          class="btn btn-outline btn-block"
          disabled={loading}
          onclick={onOpenLeaderboard}
        >
          <Icon name="podium" size={20} />
          <span>Vedi classifica</span>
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

<style>
  .onboarding-hero {
    border-top: 4px solid var(--accent-vivid, var(--accent));
  }

  .onboarding-head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .feature-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    font-size: 0.92rem;
    color: var(--text-muted);
  }

  .feature-list li {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
  }

  .feature-list li :global(.icon) {
    color: var(--accent);
    margin-top: 0.12rem;
  }

  .onboarding-legal-note {
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.45;
    color: var(--text-muted);
    text-align: center;
  }

  .inline-link {
    color: var(--accent);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .inline-link:hover {
    color: var(--accent-hover);
  }
</style>
