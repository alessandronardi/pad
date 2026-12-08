<script lang="ts">
  import { PRIVACY_CONTACT, TRACK_NAME } from '../config';
  import Icon from '../components/Icon.svelte';

  interface Props {
    onBack: () => void;
  }

  let { onBack }: Props = $props();

  const contactText = PRIVACY_CONTACT ?? 'TODO: contatto da inserire';
</script>

<section class="view-main" aria-labelledby="privacy-title">
  <div class="row-between-wrap">
    <div class="privacy-title-row">
      <Icon name="shield" size={22} />
      <h1 id="privacy-title">Info e privacy</h1>
    </div>
    <button type="button" class="btn btn-outline btn-sm" onclick={onBack}>
      <Icon name="chevron-left" size={18} />
      <span>Indietro</span>
    </button>
  </div>

  <article class="card">
    <h2>Che cos'è</h2>
    <p>
      <strong>Classifica Podisti — {TRACK_NAME}</strong> è un'iniziativa amatoriale e non
      commerciale per cronometrare le proprie prove sul percorso del parco.
    </p>
  </article>

  <article class="card">
    <h2>Dati trattati e classifica pubblica</h2>
    <ul class="privacy-list">
      <li>
        <strong>Solo dati essenziali:</strong> salviamo esclusivamente il nickname che scegli,
        i tempi delle sessioni, il numero di giri, eventuali tempi autodichiarati sulle lunghe
        distanze (5–42,2 km), la modalità (corsa o camminata) e le date.
        Nessuna email, nessun numero di telefono, nessun dato anagrafico.
      </li>
      <li>
        <strong>Classifica pubblica:</strong> il tuo nickname, i tempi validi e le date compaiono
        nella classifica pubblica consultabile dagli altri utenti.
      </li>
      <li>
        <strong>Codice segreto sul telefono:</strong> il codice di recupero a 20 caratteri è salvato
        solo nella memoria locale (<code>localStorage</code>) del tuo dispositivo per autenticare
        le tue richieste e ripristinare il profilo.
      </li>
      <li>
        <strong>Fotocamera solo in locale per il QR:</strong> l'accesso alla fotocamera viene
        usato esclusivamente in tempo reale sul tuo dispositivo per inquadrare il codice QR del
        cartello alla partenza e all'arrivo. Nessuna foto o video viene mai salvata o trasmessa,
        e la geolocalizzazione GPS resta completamente inutilizzata.
      </li>
      <li>
        <strong>Zero cookie e zero tracciamento:</strong> questo sito non usa cookie, non usa
        analytics di terze parti, non usa font o script esterni e non raccoglie la geolocalizzazione
        GPS.
      </li>
    </ul>
  </article>

  <article class="card">
    <h2>Conservazione, hosting e cancellazione</h2>
    <ul class="privacy-list">
      <li>
        <strong>Hosting UE e log tecnici:</strong> il database è ospitato su infrastruttura in
        Unione Europea; possono essere generati normali log tecnici di rete/database per sicurezza
        e stabilità del servizio.
      </li>
      <li>
        <strong>Cancellazione immediata:</strong> puoi eliminare in autonomia il tuo profilo e tutte
        le sessioni associate in qualsiasi momento dalla sezione <em>Profilo</em>.
      </li>
      <li>
        <strong>Rimozione automatica:</strong> i profili inattivi da oltre 18 mesi vengono eliminati
        automaticamente.
      </li>
      <li>
        <strong>Contatto per richieste privacy:</strong> <span>{contactText}</span>
      </li>
    </ul>
  </article>

  <article class="card card-muted">
    <h2>Avvertenze d'uso</h2>
    <ul class="privacy-list">
      <li>Servizio riservato ai <strong>maggiorenni (18+)</strong>.</li>
      <li>
        L'attività fisica è svolta sotto la propria esclusiva responsabilità e nel rispetto del
        parco e degli altri frequentatori.
      </li>
      <li>
        I tempi registrati hanno valore puramente amatoriale e ricreativo e non costituiscono
        rilevazioni ufficiali o omologate.
      </li>
    </ul>
  </article>

  <div class="thumb-zone">
    <button type="button" class="btn btn-primary btn-block" onclick={onBack}>
      Chiudi informativa
    </button>
  </div>
</section>

<style>
  .privacy-title-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .privacy-list {
    margin: 0;
    padding-left: 1.2rem;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
</style>
