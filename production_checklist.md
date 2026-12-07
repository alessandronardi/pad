# Checklist TODO — Messa in produzione (MONTEREALE)

Elenco ordinato delle attività da completare per portare online la PWA **Classifica Podisti — MONTEREALE**.

---

## 1. Verifica locale del database (prima del cloud)
- [ ] Avviare **Docker Desktop** sulla macchina locale.
- [ ] Eseguire la suite completa di migrazioni e test SQL (`pgTAP`, 34 asserzioni su RLS, RPC, rate limit e anti-cheat):
  ```powershell
  npx supabase start
  npx supabase db reset
  npx supabase test db
  ```
- [ ] Verificare che tutti i test SQL passino senza errori.

---

## 2. Configurazione finale dell'app
- [ ] Inserire un recapito di contatto reale in [src/config.ts](file:///c:/Users/aless/Documents/Visual%20Studio%20Code/PAL/src/config.ts) al posto di `PRIVACY_CONTACT: null`.
- [ ] Verificare sul campo `LAP_LENGTH_M` (`290` m) con un orologio GPS su 3 giri (usando la mediana); se il valore cambia, aggiornarlo sia in [src/config.ts](file:///c:/Users/aless/Documents/Visual%20Studio%20Code/PAL/src/config.ts) sia in [supabase/seed.sql](file:///c:/Users/aless/Documents/Visual%20Studio%20Code/PAL/supabase/seed.sql) (e nella tabella `tracks` su Supabase).
- [ ] Rieseguire `npm run typecheck`, `npm run test:unit` e `npm run build` dopo le modifiche.

---

## 3. Backend Supabase Cloud (Regione UE)
- [ ] Creare un progetto Supabase in **regione UE** (es. Francoforte `eu-central-1`).
- [ ] Accettare il **DPA** (Data Processing Addendum) dal pannello Supabase.
- [ ] Verificare i limiti correnti del piano gratuito su `supabase.com/pricing`.
- [ ] Collegare il progetto locale e applicare schema, RLS, RPC, `pg_cron` e seed:
  ```powershell
  npx supabase login
  npx supabase link --project-ref <PROJECT_REF>
  npx supabase db push
  ```
- [ ] Verificare dalla dashboard Supabase che:
  - la tabella `tracks` contenga la riga attiva `parco-1` (`MONTEREALE`, `290`);
  - il job giornaliero `pg_cron` sia registrato correttamente;
  - le tabelle abbiano RLS attiva e nessuna policy per `anon`.
- [ ] Annotare `SUPABASE_URL` e `SUPABASE_ANON_KEY` (chiave pubblica `anon`, mai `service_role`).

---

## 4. Repository GitHub e Keep-Alive automatico
- [ ] Controllare prima del push che `tdd.md` e `.env` **non** siano tracciati:
  ```powershell
  git status --ignored
  ```
- [ ] Creare il repository pubblico su GitHub e fare il push dei commit locali.
- [ ] In **GitHub → Settings → Secrets and variables → Actions**, aggiungere i due secret:
  - `SUPABASE_URL`
  - `SUPABASE_ANON_KEY`
- [ ] Verificare che [.github/workflows/ci.yml](file:///c:/Users/aless/Documents/Visual%20Studio%20Code/PAL/.github/workflows/ci.yml) passi in verde e lanciare manualmente una prima esecuzione (`Run workflow`) di [.github/workflows/supabase-keepalive.yml](file:///c:/Users/aless/Documents/Visual%20Studio%20Code/PAL/.github/workflows/supabase-keepalive.yml) per confermare che `public_counters()` risponda `200 OK`.

---

## 5. Dominio e Hosting Statico (Cloudflare Pages)
- [ ] Scegliere/registrare un dominio stabile (l'URL del QR `https://DOMINIO/t/parco-1` non andrà mai cambiato dopo la stampa).
- [ ] Collegare il repository GitHub a **Cloudflare Pages**:
  - Build command: `npm run build`
  - Build output directory: `dist`
  - Variabili d'ambiente: `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`
- [ ] *(Consigliato)* Restringere `connect-src` in [public/_headers](file:///c:/Users/aless/Documents/Visual%20Studio%20Code/PAL/public/_headers) da `https://*.supabase.co` al dominio esatto del tuo progetto (`https://<PROJECT_REF>.supabase.co`).
- [ ] Collegare il dominio personalizzato con HTTPS attivo e verificare:
  - apertura diretta di `https://DOMINIO/t/parco-1` (routing SPA via `public/_redirects`);
  - presenza degli header CSP, `Referrer-Policy` e `Permissions-Policy: geolocation=(), camera=(self), microphone=()`;
  - assenza di cookie e di richieste a domini terzi nei DevTools del browser;
  - punteggio Lighthouse Accessibilità >= 90.

---

## 6. Conformità e autorizzazioni
- [ ] Rileggere la pagina «Info e privacy» ([src/views/PrivacyView.svelte](file:///c:/Users/aless/Documents/Visual%20Studio%20Code/PAL/src/views/PrivacyView.svelte)) con il contatto compilato e valutare un controllo rapido con un professionista prima del lancio pubblico.
- [ ] Richiedere l'**autorizzazione al Comune** prima di affiggere poster o QR su aree o arredi pubblici.

---

## 7. QR Code, Poster e Prova sul campo
- [ ] Generare il QR definitivo in formato vettoriale (livello di correzione errori `H`, nero su bianco) con token segreto casuale a 20 caratteri Base32 (generato automaticamente o passato via `--token` / variabile CLI `PAL_QR_TOKEN`; la cartella `dist-qr/` è gitignored e non va committata):
  ```powershell
  npm run qr -- https://DOMINIO/t/parco-1
  ```
- [ ] Eseguire su **Supabase Cloud** (SQL Editor) il comando `UPDATE public.tracks SET qr_token_hash = decode('<HEX_SHA256>', 'hex') WHERE id = 'parco-1';` stampato da `npm run qr` per attivare la verifica del QR del percorso.
- [ ] Impaginare e stampare il poster A4/A3 plastificato o resistente ai raggi UV (QR almeno 10–12 cm di lato, linea di partenza/arrivo ben indicata, istruzioni in 3 passi, nota «nessun dato personale», «attività a proprio rischio», contatto) usando fissaggi rimovibili (fascette/cinghie, senza forare né incollare).
- [ ] Eseguire la **prova sul campo con 3–5 persone** (iPhone Safari e Android Chrome):
  - [ ] Scansione del QR di partenza dall'app (`Scansiona QR e VIA!`) con una sola mano e avvio del conto alla rovescia (5 / 10 / 15 s).
  - [ ] Conto alla rovescia e corsa con telefono in tasca e schermo bloccato: verifica della partenza automatica e del ricalcolo esatto del timer alla riapertura.
  - [ ] Leggibilità sotto sole diretto (contrasto chiaro/scuro), intertempi **GIRO** e validazione **STOP** tramite scansione QR entro 60 secondi (inclusa prova di «Riprendi corsa» e decadenza automatica oltre 60 s).
  - [ ] Test con rete debole/assente all'arrivo: scansione QR di arrivo, accodamento locale e invio automatico al ritorno online.
- [ ] Dopo le prime settimane d'uso, valutare l'eventuale taratura dei limiti di passo (`MIN_PACE_*`, `MAX_PACE_*`).
