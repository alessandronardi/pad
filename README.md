# Classifica Podisti — MONTEREALE

Web app progressiva (PWA) gratuita e amatoriale per cronometrare i giri al parco, monitorare i propri progressi e confrontarsi sulla classifica locale del percorso **MONTEREALE** (`parco-1`, anello da 290 m).

**Sito live:** https://pad-3m1.pages.dev/t/parco-1

## Funzionalità principali

- **Cronometro con intertempi e protezione dagli errori**: scelta rapida di modalità (`Corsa` o `Camminata`) e numero di giri, indicatore grafico di avanzamento giri, registrazione di ogni intertempo, mantenimento dello schermo attivo (Wake Lock dove supportato) e finestra di 5 secondi per annullare uno stop involontario prima del salvataggio definitivo.
- **PWA offline-first con coda di sincronizzazione**: l'app shell è installabile su smartphone e funziona anche senza copertura di rete; le sessioni completate offline vengono salvate sul dispositivo e sincronizzate automaticamente appena torna la connessione.
- **Classifica locale con podio e segnalazioni**: filtri a tocco singolo per modalità, distanza e periodo (`Mese` / `Sempre`), evidenziazione del podio Top 3 e della propria posizione (anche fuori dalla Top 50), con funzione di segnalazione discreta per tempi anomali.
- **Profilo atleta, record personali e progressi**: riepilogo dei record personali per distanza e modalità, grafico dell'andamento dei tempi (sparkline con evidenziazione del miglior risultato), storico delle ultime 20 sessioni con dettaglio degli intertempi, codice segreto di recupero e cancellazione completa del profilo.

## Principi di privacy e accessibilità

- **Minimizzazione dei dati**: nessuna email e nessun dato anagrafico; per partecipare servono solo un nickname pseudonimizzato scelto liberamente e un codice segreto di recupero generato sul dispositivo.
- **Zero tracciamento**: nessun cookie, nessuna geolocalizzazione GPS, nessun font o script caricato da server esterni.
- **Mobile-first ad alto contrasto**: interfaccia progettata per l'uso a una mano all'aperto, con supporto nativo a tema chiaro (leggibile sotto luce solare diretta) e tema scuro, controlli touch con altezza minima di 48 px, icone vettoriali SVG proprietarie e rispetto di `prefers-reduced-motion`.

## Stack tecnologico

- **Frontend**: Vite, TypeScript e Svelte 5 con zero dipendenze runtime lato client.
- **PWA**: Service Worker dedicato (`public/sw.js`) per il caching dell'app shell, manifest web e icone adattive SVG/PNG.
- **Backend**: Supabase (Postgres con funzioni RPC e Row Level Security).
- **Test**: Vitest per i test unitari e Playwright per la suite E2E mobile e l'audit automatico di privacy e accessibilità.

## Sviluppo locale

1. Copia `.env.example` in `.env` e configura `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
2. Installa le dipendenze di sviluppo:
   ```bash
   npm install
   ```
3. Avvia il server di sviluppo:
   ```bash
   npm run dev
   ```

## Script disponibili

- `npm run dev`: avvia il server di sviluppo Vite in locale
- `npm run build`: genera la build statica di produzione in `dist/`
- `npm run preview`: avvia l'anteprima locale della build di produzione
- `npm run typecheck`: esegue il controllo statico dei tipi TypeScript (`tsc --noEmit`)
- `npm run test:unit`: esegue i test unitari (`vitest run`)
- `npm run test:e2e`: esegue i test end-to-end mobile e l'audit privacy/accessibilità (`playwright test`)
- `npm run qr`: genera i codici QR per la segnaletica del percorso (`scripts/generate-qr.ts`)

## Configurazione del percorso

I parametri del percorso (`TRACK_ID`, `TRACK_NAME`, `LAP_LENGTH_M`, opzioni giri, limiti di passo e contatto privacy) sono definiti in `src/config.ts` e allineati con la tabella `tracks` su Supabase.
