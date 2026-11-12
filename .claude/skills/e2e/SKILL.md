---
name: e2e
description: Avvia lo stack docker isolato oilmill-e2e (volumi propri), crea il superuser e il seed deterministico, esegue i test Playwright (tutti o uno spec) e riassume l'esito con trace e screenshot dei fallimenti. Usala dopo modifiche ai flussi UI o quando l'utente chiede di lanciare gli E2E.
argument-hint: "[spec-file-o-grep]"
allowed-tools: Bash(scripts/run_e2e.sh *), Bash(docker compose *), Bash(git status *)
---

## Esecuzione
Dalla root del repo:

```bash
scripts/run_e2e.sh $ARGUMENTS
```

Lo script:
1. avvia lo stack `-p oilmill-e2e` con volumi dedicati e endpoint debug abilitati solo lì;
2. applica le migrazioni ed esegue `ensure_superuser` e `seed_e2e`;
3. esegue Playwright nel container ufficiale, alla stessa versione di `@playwright/test`, sulla rete dello stack;
4. smonta lo stack (usa `KEEP_STACK=1` per lasciarlo attivo durante il debug).

**Non** usare mai lo stack di sviluppo (`docker compose up` senza `-p oilmill-e2e`): il seed cancella i dati.

## Variabili di ambiente

| Variabile | Valori | Effetto |
|---|---|---|
| `E2E_PROJECT` | `<nome>-e2e` (default: `oilmill-e2e`) | Nome del progetto Compose isolato. Ogni worktree usa un nome diverso (`oilmill-wp4-e2e`, `oilmill-wp5-e2e`, …) per eseguire stack paralleli senza conflitti. Il suffisso `-e2e` è obbligatorio. |
| `E2E_PROJECTS` | `chromium`, `tablet`, `phone` (virgola-separati) | Seleziona i progetti Playwright da eseguire. Omesso: tutti i progetti standard (setup + chromium + tablet + phone). |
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

## Tag `@tablet` e `@phone`

I tag nel **titolo del test** sono il contratto tra WP4 (infrastruttura) e i WP delle pagine:

```js
test('@tablet la bacheca ha quattro colonne a 1280×800', async ({ page }) => { ... })
test('@phone lista sul telefono: le righe diventano card', async ({ page }) => { ... })
```

- `@tablet`: il test gira nel progetto `tablet` (1280×800, `hasTouch`). Verifica bersagli ≥ 48 px, nessuno scroll orizzontale e la struttura a schede delle corsie in verticale.
- `@phone`: il test gira nel progetto `phone` (Pixel 7). Verifica che le righe diventino card e i flyout siano a tutto schermo.

Un test può avere il tag nel `test.describe` oppure nel titolo del singolo test. Il `grep` del progetto cerca il pattern nell'intera stringa "describe > test".

## Riepilogo
Riporta test passati, falliti e saltati. Per ogni fallimento indica lo spec e il nome del test, il messaggio d'errore, il percorso di trace e screenshot in `test-results/`, e la causa probabile: bug dell'app, dato di seed mancante o test fragile. Se ci sono test saltati, spiega perché: un test che si salta da solo è un test vuoto da correggere.
