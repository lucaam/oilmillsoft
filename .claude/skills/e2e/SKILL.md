---
name: e2e
description: "Esegue i test Playwright di OilMillSoft (tutti, uno spec o un grep) sullo stack E2E isolato e sotto il lock condiviso della macchina, e riassume l'esito con trace e screenshot dei fallimenti. Usala dopo modifiche ai flussi UI o ai contratti API, o quando l'utente chiede di lanciare gli E2E."
argument-hint: "[spec-file] [--grep testo]"
allowed-tools: Bash(dev/e2e/run.sh *), Bash(flock *), Bash(docker compose -p *), Bash(docker inspect *), Bash(git status *), Bash(git rev-parse *)
---

## Contesto
- Checkout: !`git rev-parse --show-toplevel`
- Progetto E2E (`<progetto>` nei comandi): `oilmill-<cartella>-e2e`, dove `<cartella>` è l'ultimo pezzo del percorso del checkout qui sopra, in minuscolo, con i caratteri diversi da lettere, cifre, `-` e `_` sostituiti da `-`. Esempio: `.claude/worktrees/agenti-skill` dà `oilmill-agenti-skill-e2e`.

## Esecuzione
Dalla root del checkout indicato sopra:

```bash
flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-<cartella>-e2e dev/e2e/run.sh $ARGUMENTS
```

- **Lock**: la macchina regge un solo stack E2E alla volta, e più sessioni e agenti lanciano gli E2E in parallelo. `flock` mette in coda la tua esecuzione finché l'altra non finisce. Non toglierlo e non usare un lock diverso.
- **Progetto**: usa il nome consigliato sopra, o un altro nome unico che finisca in `-e2e`. Due sessioni con lo stesso nome si cancellano lo stack a vicenda.
- **Sorgenti**: lo stack monta in bind `apps/backend` e `apps/web-ui/src` del checkout. Finché gira, non modificare quei file, né a mano né con un agente: il test girerebbe su codice a metà.
- **Durata**: la suite completa richiede decine di minuti. Lanciala in background e aspetta la notifica, senza interrogarla in un ciclo.

Lo script:
1. avvia lo stack `-p <progetto>` con volumi dedicati e gli endpoint di debug abilitati solo lì;
2. applica le migrazioni ed esegue `ensure_superuser` e `seed_e2e`;
3. esegue Playwright nel container ufficiale, alla stessa versione di `@playwright/test`, sulla rete dello stack;
4. smonta lo stack (usa `KEEP_STACK=1` per lasciarlo attivo durante il debug, poi `docker compose -p <progetto> -f docker-compose.yml -f dev/e2e/compose.yml down -v`).

**Non** usare mai lo stack di sviluppo (progetto `oilmillsoft`, cioè `docker compose` senza `-p`): il seed cancella i dati del titolare.

## Variabili di ambiente

| Variabile | Valori | Effetto |
|---|---|---|
| `E2E_PROJECT` | `<nome>-e2e` (default: `oilmill-e2e`) | Nome del progetto Compose isolato. Ogni worktree usa un nome diverso (`oilmill-wp4-e2e`, `oilmill-wp5-e2e`, …) per eseguire stack paralleli senza conflitti. Il suffisso `-e2e` è obbligatorio. |
| `E2E_PROJECTS` | `chromium`, `tablet`, `phone` (virgola-separati), oppure `pwa` da solo | Seleziona i progetti Playwright da eseguire. Omesso: tutti i progetti standard (setup + chromium + tablet + phone). `pwa` non si mescola con gli altri: usa uno stack diverso (vedi sotto). |
| `E2E_FRESH` | `1` | DB vuoto: salta `ensure_superuser` e `seed_e2e`, esegue solo `first-run-real.spec.js` nel progetto `fresh`. Legge il codice di avvio con `manage.py first_run_setup` e lo passa come `OILMILL_E2E_SETUP_CODE`. |
| `KEEP_STACK` | `1` | Non smonta lo stack al termine. Utile per il debug (connessione manuale al DB, ispezione dei log). |

## Progetti Playwright

| Progetto | Quando viene eseguito | Configurazione |
|---|---|---|
| `setup` | Sempre, come dipendenza di tutti | Scrive `.auth/<ruolo>.json` per admin, office, tablet, forklift e viewer |
| `chromium` | Default; con `E2E_PROJECTS=chromium` | Desktop 1440×900. Esegue tutti i test tranne `@tablet` e `@phone`. |
| `tablet` | Con `E2E_PROJECTS=tablet` | 1280×800, `hasTouch`. Esegue solo i test con `@tablet` nel titolo. |
| `phone` | Con `E2E_PROJECTS=phone` | Pixel 7. Esegue solo i test con `@phone` nel titolo. |
| `fresh` | Solo con `E2E_FRESH=1` | Desktop 1440×900, DB vuoto. Esegue solo `first-run-real.spec.js`. |
| `pwa-setup`, `pwa` | Solo con `E2E_PROJECTS=pwa` | Desktop 1440×900 su `https://pwa.e2e`, Chromium completo (`channel: 'chromium'`). `pwa-setup` scrive `.auth/pwa-<ruolo>.json`; `pwa` esegue `tests/e2e/pwa/*.spec.js` (manifest, service worker, push) come `pwa-admin`. |

### Il progetto `pwa`
Esiste dai branch che contengono il lavoro E2E della PWA (`feat/pwa-e2e`, poi `release/produzione`): controlla con `grep -n "name: 'pwa'" playwright.config.js`. Se non c'è, non esiste nel tuo checkout.

```bash
flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-<cartella>-e2e E2E_PROJECTS=pwa dev/e2e/run.sh
```

- Con `E2E_PROJECTS=pwa`, `dev/e2e/run.sh` aggiunge `dev/e2e/pwa.compose.yml` e avvia, al posto di Vite:
  - `web-ui-prod`, la build di produzione con l'nginx vero;
  - `caddy`, con `tls internal` e l'alias `pwa.e2e`;
  - `push-sink`, un ricevitore push finto (`GET`/`DELETE /log`).

  Il backend ha chiavi VAPID solo di test e `OILMILL_PUSH_ALLOWED_HOSTS=push-sink`. `run.sh` esegue anche `collectstatic`.
- **Chromium completo, non la headless shell** di default di Playwright: la shell non ha le notifiche, il permesso resta `denied` qualunque cosa dica `grantPermissions`, e `showNotification` fallisce. `--ignore-certificate-errors` più `ignoreHTTPSErrors` lasciano l'origine un contesto sicuro per il service worker.
- I progetti standard hanno `testIgnore: /\/pwa\//`: gli spec di `tests/e2e/pwa/` girano solo qui.
- Verificato il 2026-12-28 su `feat/pwa-e2e` `ee5646d`: 30 test passati in circa 1 minuto.

## Tag `@tablet` e `@phone`

I tag nel **titolo del test** decidono in quale progetto gira il test:

```js
test('@tablet la bacheca ha quattro colonne a 1280×800', async ({ page }) => { ... })
test('@phone lista sul telefono: le righe diventano card', async ({ page }) => { ... })
```

- `@tablet`: il test gira nel progetto `tablet` (1280×800, `hasTouch`). Verifica bersagli ≥ 48 px, nessuno scroll orizzontale e la struttura a schede delle corsie in verticale.
- `@phone`: il test gira nel progetto `phone` (Pixel 7). Verifica che le righe diventino card e i flyout siano a tutto schermo.

Un test può avere il tag nel `test.describe` oppure nel titolo del singolo test. Il `grep` del progetto cerca il pattern nell'intera stringa "describe > test".

## Problemi frequenti
- **`container ...-backend-1 is unhealthy` al primo avvio**: su un database vuoto il backend applica tutte le migrazioni (oltre 130) prima di rispondere al controllo di salute. Con la macchina carica può superare l'attesa di compose senza essere rotto. Rimedio:
  1. rilancia con `KEEP_STACK=1`;
  2. aspetta che il backend diventi healthy:
     ```bash
     c=$(docker compose -p <progetto> -f docker-compose.yml -f dev/e2e/compose.yml ps -q backend)
     until [ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" = healthy ]; do sleep 5; done
     ```
  3. rilancia sullo stesso progetto senza `KEEP_STACK`: il database è già migrato e lo stack si smonta alla fine.

  Riprova **una volta sola**. Se fallisce ancora, fermati e segnala con le ultime righe dei log (`docker compose -p <progetto> -f docker-compose.yml -f dev/e2e/compose.yml logs backend --tail 50`): può essere un errore vero, per esempio una migrazione rotta, oppure la macchina troppo carica per un altro stack.

## Riepilogo
Riporta test passati, falliti e saltati. Per ogni fallimento indica lo spec e il nome del test, il messaggio d'errore, il percorso di trace e screenshot in `test-results/`, e la causa probabile: bug dell'app, dato di seed mancante o test fragile. Se ci sono test saltati, spiega perché: un test che si salta da solo è un test vuoto da correggere.
