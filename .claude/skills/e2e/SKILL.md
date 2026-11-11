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

## Riepilogo
Riporta test passati, falliti e saltati. Per ogni fallimento indica lo spec e il nome del test, il messaggio d'errore, il percorso di trace e screenshot in `test-results/`, e la causa probabile: bug dell'app, dato di seed mancante o test fragile. Se ci sono test saltati, spiega perché: un test che si salta da solo è un test vuoto da correggere.
