<script lang="ts">
  import { PRIVACY_CONTACT, PRIVACY_CONTROLLER, TRACK_NAME } from '../config';
  import Icon from '../components/Icon.svelte';

  interface Props {
    onBack: () => void;
  }

  let { onBack }: Props = $props();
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
    <h2>Titolare del trattamento</h2>
    <p>
      <strong>Classifica Podisti — {TRACK_NAME}</strong> è un'iniziativa amatoriale e non
      commerciale per cronometrare le proprie prove sul percorso del parco.
    </p>
    <ul class="privacy-list">
      <li>
        <strong>Titolare del trattamento:</strong> {PRIVACY_CONTROLLER}
      </li>
      <li>
        <strong>Contatto per richieste privacy:</strong>{' '}
        <a class="privacy-link" href={`mailto:${PRIVACY_CONTACT}`}>{PRIVACY_CONTACT}</a>
      </li>
    </ul>
  </article>

  <article class="card">
    <h2>Dati trattati e classifica pubblica</h2>
    <ul class="privacy-list">
      <li>
        <strong>Solo dati essenziali (pseudonimizzati):</strong> salviamo sul server esclusivamente
        il nickname che scegli, i tempi delle sessioni, il numero di giri, eventuali tempi
        autodichiarati sulle lunghe distanze (5–42,2 km), la modalità (corsa o camminata) e le date.
        Nessuna email, nessun numero di telefono, nessun dato anagrafico; ti invitiamo a non usare
        nome e cognome reali come nickname.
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
        <strong>Dati solo locali nel browser:</strong> il micro-diario delle uscite, gli obiettivi
        settimanali, la cronologia locale e l'eventuale file di export JSON restano esclusivamente
        nella memoria del tuo browser e non vengono mai inviati al server.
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
    <h2>Finalità e basi giuridiche (art. 6 GDPR)</h2>
    <ul class="privacy-list">
      <li>
        <strong>Esecuzione del servizio richiesto (art. 6.1.b GDPR):</strong> creazione e gestione
        del profilo pseudonimizzato, cronometraggio delle sessioni sul percorso e consultazione
        delle proprie statistiche e record personali.
      </li>
      <li>
        <strong>Consenso dell'utente (art. 6.1.a GDPR):</strong> pubblicazione del nickname, dei
        tempi validi e delle prestazioni autodichiarate nella classifica pubblica, revocabile in
        qualsiasi momento eliminando il profilo.
      </li>
      <li>
        <strong>Legittimo interesse del titolare (art. 6.1.f GDPR):</strong> sicurezza tecnica del
        servizio, prevenzione di abusi e spam (rate-limiting), controlli di plausibilità dei tempi e
        gestione delle segnalazioni della community.
      </li>
    </ul>
  </article>

  <article class="card">
    <h2>Fornitori, conservazione e cancellazione</h2>
    <ul class="privacy-list">
      <li>
        <strong>Fornitori e hosting UE:</strong> il database e le API sono ospitati su{' '}
        <strong>Supabase</strong> (infrastruttura in Unione Europea), mentre l'app statica è
        distribuita tramite <strong>Cloudflare Pages</strong>. Eventuali log tecnici di rete/CDN
        (inclusi gli indirizzi IP delle connessioni) vengono trattati dai rispettivi fornitori per
        sicurezza, stabilità e instradamento del traffico.
      </li>
      <li>
        <strong>Cancellazione immediata:</strong> puoi eliminare in autonomia il tuo profilo e tutte
        le sessioni e prestazioni associate in qualsiasi momento dalla sezione <em>Profilo</em>.
      </li>
      <li>
        <strong>Rimozione automatica:</strong> i profili inattivi da oltre 18 mesi vengono eliminati
        automaticamente dal database insieme a tutti i dati collegati.
      </li>
      <li>
        <strong>Smarrimento del codice segreto (art. 11 GDPR):</strong> per minimizzazione dei dati
        non raccogliamo email né dati anagrafici, pertanto l'identificazione avviene solo tramite il
        codice segreto a 20 caratteri. In caso di smarrimento, un'eventuale richiesta di rimozione
        manuale via email può richiedere verifiche ragionevoli; in assenza di verifica, il profilo
        sarà comunque rimosso alla scadenza automatica dei 18 mesi di inattività.
      </li>
    </ul>
  </article>

  <article class="card">
    <h2>Diritti dell'interessato e reclamo</h2>
    <ul class="privacy-list">
      <li>
        <strong>Diritti ex artt. 15–22 GDPR:</strong> nei limiti della minimizzazione e
        identificabilità dei dati (art. 11 GDPR), puoi esercitare i diritti di accesso, rettifica,
        cancellazione, limitazione del trattamento, portabilità e opposizione direttamente
        dall'app ove previsto oppure scrivendo a{' '}
        <a class="privacy-link" href={`mailto:${PRIVACY_CONTACT}`}>{PRIVACY_CONTACT}</a>.
      </li>
      <li>
        <strong>Reclamo all'Autorità di controllo:</strong> se ritieni che il trattamento violi la
        normativa vigente, hai il diritto di proporre reclamo al{' '}
        <strong>Garante per la protezione dei dati personali</strong> (
        <a
          class="privacy-link"
          href="https://www.garanteprivacy.it"
          target="_blank"
          rel="noopener noreferrer"
        >garanteprivacy.it</a>).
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

  .privacy-link {
    color: var(--accent);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .privacy-link:hover {
    color: var(--accent-hover);
  }
</style>
