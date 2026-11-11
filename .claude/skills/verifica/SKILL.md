---
name: verifica
description: Esegue i controlli di qualità di OilMillSoft (ruff, makemigrations --check e pytest su Postgres per il backend; eslint, vitest e build per la web-ui) e riassume l'esito. Usala prima di ogni commit o quando l'utente chiede di verificare, lanciare i test o controllare che sia tutto verde.
argument-hint: "[backend|frontend|all]"
allowed-tools: Bash(docker compose *), Bash(npm *), Bash(npx *), Bash(git status *), Bash(git diff *)
---

## Ambito
Argomento ricevuto: `$ARGUMENTS`. Se vuoto o `all`, esegui sia il backend sia il frontend. Altrimenti esegui solo l'ambito indicato. Se l'argomento è vuoto ma il diff (`git status --short`) tocca una sola area, puoi limitarti a quella e dichiararlo nel riepilogo.

## Backend
Esegui dalla root del repo:

```bash
docker compose --profile test run --rm backend-test
```

Il servizio `backend-test` usa Postgres, il channel layer in memoria e `config.settings_test`, ed esegue in sequenza `ruff check .`, `python manage.py makemigrations --check --dry-run` e `pytest -q`. Se il servizio non esiste ancora, sei su un commit precedente allo step A3 della Fase 1: dillo e fermati.

Servizio di ingestion (parser legacy, daemon del muletto):

```bash
docker compose --profile test run --rm ingestion-test
```

## Frontend
Esegui dalla root del repo (workspace npm):

```bash
[ -d node_modules ] || npm ci
npm run -w apps/web-ui lint
npm run -w apps/web-ui test -- --run
npm run -w apps/web-ui build
```

## Riepilogo
Riporta una tabella con controllo, esito (✅/❌) e dettaglio. Per ogni fallimento indica le prime righe d'errore significative e il file:line coinvolto. Non dichiarare "verde" se un comando non è stato eseguito: in quel caso scrivi "non eseguito" e il motivo.
