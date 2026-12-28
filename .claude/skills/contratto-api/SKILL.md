---
name: contratto-api
description: Fotografa il contratto HTTP e websocket del backend di OilMillSoft (URL, metodi, viste e action, permission_classes con ruoli e capability, throttle, paginazione, serializer con i campi, rotte websocket, insieme dei code d'errore con gli status) in un JSON, e confronta due fotografie (exit 1 se differiscono). Usala prima e dopo un refactoring o una pulizia del backend, in revisione per dimostrare che il contratto non è cambiato, o quando serve l'elenco degli endpoint con i loro permessi.
argument-hint: "[dump|confronta|base <ref>]"
allowed-tools: Bash(docker compose *), Bash(python3 *), Bash(git worktree *), Bash(git rev-parse *), Bash(mkdir -p *)
---

# Contratto API

## Contesto
- Checkout: !`git rev-parse --show-toplevel`
- Commit: !`git rev-parse --short HEAD`

Lo script è [scripts/contratto_api.py](scripts/contratto_api.py). Fa due cose:
- **dump**: dentro il container del backend, che ha Django, legge lo script da stdin e scrive il JSON su stdout;
- **confronto**: sull'host, solo libreria standard.

`--help` stampa l'uso.

## Cosa fotografa
- **endpoint**: ogni URL di `config/urls.py`, cioè i moduli `views/<funzione>.py`, il router e `oilmill_dev` se installata (lo è nelle impostazioni di test). Per ogni URL:
  - vista e nome;
  - per ogni metodo HTTP: action del viewset, permessi (classe più `roles`, `read_roles`, `capability`, `policy_field`, `device_scope`, ottenuti da `get_permissions()` con una richiesta finta);
  - throttle e paginazione;
  - serializer con i campi (`tipo`, `read_only`, `write_only`, `required`).
- **websocket**: le rotte di `oilmill/routing.py` con il consumer e gli `allowed_roles`.
- **codici_errore**: ogni `code` snake_case che compare nei sorgenti di `oilmill/` (test e migrazioni esclusi), con gli status noti. Le fonti sono: `code=` nelle chiamate, la chiave `"code"` nei dict letterali, `code`/`default_code` di classe, il secondo argomento posizionale di `XError(status, code, ...)`.
- Non ci sono numeri di riga: spostare codice non cambia la fotografia.

Cosa **non** vede, da coprire con i test di caratterizzazione (skill `refactor-sicuro`):
- il corpo delle risposte costruito a mano nelle view;
- i `detail`;
- l'ordine delle liste;
- le query;
- gli eventi websocket e l'audit.

Su `3d385a0`: 557 URL (471 sotto `api/v1/`), 711 coppie URL-metodo, 3 rotte websocket, 716 `code` d'errore (528 con uno status noto).

## Dump
Dalla root del checkout, con un progetto compose **tuo**. Mai `-p oilmillsoft`, che è lo stack di sviluppo del titolare.

`<nome>` è il nome del tuo pacchetto o worktree (es. `be-credits`), uguale in tutti i comandi della skill. Più agenti usano questa skill in parallelo: cartelle, worktree e progetti con lo stesso nome si sovrascriverebbero a vicenda.

```bash
mkdir -p /tmp/contratto-<nome>
docker compose --progress quiet -p oilmill-contratto-<nome> --profile test run --rm --no-deps -T backend-test \
  python - < .claude/skills/contratto-api/scripts/contratto_api.py > /tmp/contratto-<nome>/testa.json
```
- `--progress quiet` serve: senza, il log di build di compose finisce su stdout e sporca il JSON.
- `--no-deps` non avvia Postgres, perché il dump non apre connessioni al database.
- `-T` serve perché stdin è un file.
- Il riepilogo (`# endpoint: ..., code d'errore: ...`) va su stderr.

## Confronto base contro testa
La base si fotografa da un worktree temporaneo, così il checkout di lavoro non cambia:

```bash
git worktree add --detach /tmp/contratto-base-<nome> <ref-base>
( cd /tmp/contratto-base-<nome> && docker compose --progress quiet -p oilmill-contratto-base-<nome> --profile test run --rm --no-deps -T backend-test \
    python - < <checkout>/.claude/skills/contratto-api/scripts/contratto_api.py > /tmp/contratto-<nome>/base.json )
python3 .claude/skills/contratto-api/scripts/contratto_api.py confronta /tmp/contratto-<nome>/base.json /tmp/contratto-<nome>/testa.json
```

Uscita: una riga per differenza, con exit 1 se ce ne sono, 0 se il contratto è identico.
- `RIMOSSO` / `AGGIUNTO`: un endpoint, una rotta websocket o un `code`.
- `CAMBIATO`: per esempio `CAMBIATO endpoint api/v1/^weighings/$ :: metodi.get.permessi: [...] -> [...]`.

## Pulizia
```bash
git worktree remove --force /tmp/contratto-base-<nome> && git worktree prune
docker compose -p oilmill-contratto-base-<nome> --profile test down -v --remove-orphans --rmi local
docker compose -p oilmill-contratto-<nome> --profile test down -v --remove-orphans --rmi local
```

## Come leggere le differenze
- In un **refactoring** ogni riga del confronto è un rilievo, a meno che il brief non la elenchi come voluta.
- Un `code` **rimosso** che in realtà è stato spostato in una costante o costruito dinamicamente compare come `RIMOSSO`: il dump legge solo i letterali. Verifica nel codice prima di riportarlo, e riportalo comunque come "code non più letterale". Un `code` costruito per stringa non si trova più con grep.
- `CAMBIATO ... permessi` è sempre almeno ALTO.
- `CAMBIATO ... serializer.campi.<campo>` (read_only, required, tipo): il frontend e gli E2E potrebbero dipendere da quel campo. Cerca il nome in `apps/web-ui/src` e in `tests/e2e`.
- Un endpoint con `"errore"` nel serializer non si è lasciato istanziare senza una richiesta vera. Non è un cambio di contratto, ma quel punto non è coperto dalla fotografia: dichiaralo nel report.
