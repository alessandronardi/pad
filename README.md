# Classifica Podisti — MONTEREALE

Web app (PWA) gratuita e amatoriale per cronometrare i giri al parco, salvare i propri record personali e confrontarsi sulla classifica locale del percorso **MONTEREALE** (`parco-1`).

**Sito live:** https://pad-3m1.pages.dev/t/parco-1

## Principi

- **Nessun dato personale**: solo un nickname scelto dall'utente e un codice di recupero generato sul dispositivo.
- **Nessun tracciamento**: niente geolocalizzazione, cookie, font o script esterni.
- **Tutto self-hosted lato client**: Vite + TypeScript + Svelte 5 con zero dipendenze runtime; backend su Supabase (Postgres RPC con Row Level Security).

## Sviluppo locale

1. Copia `.env.example` in `.env` e inserisci `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
2. Installa le dipendenze di sviluppo:
   ```bash
   npm install
   ```
3. Avvia il server di sviluppo:
   ```bash
   npm run dev
   ```

## Script disponibili

- `npm run dev`: avvia Vite in locale
- `npm run build`: genera la build statica in `dist/`
- `npm run preview`: anteprima della build locale
- `npm run typecheck`: controlla i tipi TypeScript (`tsc --noEmit`)
- `npm run test:unit`: esegue i test unitari (`vitest run`)
- `npm run test:e2e`: esegue i test end-to-end (`playwright test`)
- `npm run qr`: genera i codici QR per il percorso (`scripts/generate-qr.ts`)

## Configurazione del percorso

I parametri del percorso (`TRACK_ID`, `TRACK_NAME`, `LAP_LENGTH_M`, opzioni giri e limiti di passo) sono definiti in `src/config.ts` e allineati con la tabella `tracks` su Supabase.
