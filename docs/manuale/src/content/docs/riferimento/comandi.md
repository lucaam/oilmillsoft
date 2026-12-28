---
title: Comandi
description: I comandi manage.py utili in esercizio e gli script di scripts/ e services/ingestion, con la sintassi esatta.
sidebar:
  order: 3
---

I comandi si lanciano dalla cartella del repository sul server (`/opt/oilmillsoft`). Con lo
stack in piedi si usano con `exec` nel container `backend`:

```sh
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py <comando> [opzioni]
```

Se il backend non sta in piedi (per esempio riparte in continuazione), usa `run`, che crea un
container temporaneo con la stessa immagine e lo stesso `.env`:

```sh
docker compose -f docker-compose.prod.yml --env-file .env run --rm --no-deps backend python manage.py <comando> [opzioni]
```

`--no-deps` non avvia altri servizi: Postgres e Redis devono essere già in piedi.

## Comandi del programma

I sorgenti sono in `apps/backend/oilmill/management/commands/`.

| Comando | Sintassi | Cosa fa |
|---|---|---|
| `configure_sso` | `configure_sso [--strict]` | Scrive le impostazioni SSO dalle variabili `OILMILL_OIDC_*`. Gira a ogni avvio del backend. |
| `ensure_device_tokens` | `ensure_device_tokens` | Crea o aggiorna le chiavi dei dispositivi dalle variabili del `.env`. Gira a ogni avvio. |
| `ensure_superuser` | `ensure_superuser [--username U] [--password P] [--email E] [--reset-password]` | Crea un superuser, o rende superuser un account esistente. |
| `first_run_setup` | `first_run_setup` | Finché non esiste un account di persona, stampa il codice per creare il primo superuser. Gira a ogni avvio. |
| `purge_audit_events` | `purge_audit_events` | Cancella gli eventi di audit oltre la conservazione impostata. |
| `unlock_login` | `unlock_login <username>` | Azzera il contatore generale delle password sbagliate di un utente. |
| `weighing_duplicates` | `weighing_duplicates [--resolve] [--scale-window SECONDI]` | Elenca le pesate doppie; con `--resolve` cancella le copie sicure. |

### configure_sso

Senza `OILMILL_OIDC_ISSUER` non fa nulla e stampa `OILMILL_OIDC_ISSUER not set: SSO settings unchanged`
(o l'elenco delle variabili impostate senza issuer). Con l'issuer, le variabili descrivono tutta
la configurazione: quelle non impostate prendono il default.

- Esito: `SSO configured for <issuer>: <campi cambiati>` oppure `SSO settings for <issuer> unchanged`.
  Ogni cambio scrive l'evento di audit `sso.configured`, con i nomi dei campi e mai i valori.
- Variabile sbagliata: `!!! SSO CONFIGURATION ERROR: ...` sullo standard error e nel log, impostazioni
  invariate, codice di uscita 0 (il backend parte lo stesso).
- `--strict`: con una variabile sbagliata esce con errore. Utile per provare una configurazione.

```sh
docker compose -f docker-compose.prod.yml --env-file .env run --rm --no-deps backend python manage.py configure_sso --strict
```

### ensure_device_tokens

Per ogni dispositivo (`scale`, `forklift`, `temperature`, `plant`) legge la variabile
corrispondente (`OILMILL_SCALE_DEVICE_TOKEN`, `OILMILL_FORKLIFT_DEVICE_TOKEN`,
`OILMILL_TEMPERATURE_DEVICE_TOKEN`, `OILMILL_PLANT_DEVICE_TOKEN`).

- Variabile vuota: `<variabile> not set: device '<nome>' unchanged`. Il dispositivo non viene
  disattivato.
- Chiave registrata: `Device token '<nome>' ready (<primi 8 caratteri>…)`. Il database conserva
  solo l'hash della chiave.
- Errori, che fermano l'avvio del backend: chiave sotto i 24 caratteri
  (`Device keys must be at least 24 characters long.`) o chiave pubblica di sviluppo con debug
  spento.
- Un dispositivo disattivato dall'admin di Django resta disattivato anche se la chiave cambia.

### ensure_superuser

```sh
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py ensure_superuser --username <username> --password <password>
```

- Credenziali da `--username`/`--password`, oppure da `OILMILL_SUPERUSER_USERNAME`/`OILMILL_SUPERUSER_PASSWORD`.
  Senza: `Username and password are required (options or OILMILL_SUPERUSER_* env vars).`
- Un account esistente diventa superuser attivo, con accesso all'admin di Django; la password
  cambia solo con `--reset-password`.
- Senza `--email` l'email è `<username>@example.com`.
- Esito: `Superuser '<username>' ready`.

:::caution
Una password scritta sulla riga di comando resta nella cronologia della shell. Per creare un
superuser a mano preferisci `createsuperuser`, che la chiede al prompt; per cambiare una password,
`changepassword`.
:::

### first_run_setup

Stampa, finché nessuna persona ha un account:

```text
OilMillSoft: no user account yet.
Open the web interface and create the first superuser with this setup code:

    XXXX-XXXX-XXXX
```

Il codice è ricavato da `OILMILL_SECRET_KEY`: resta uguale ai riavvii e cambia con la chiave. Gli
utenti di servizio dei dispositivi non contano come account. Per leggerlo:

```sh
docker compose -f docker-compose.prod.yml --env-file .env logs backend | grep -A 3 "setup code"
```

### purge_audit_events

Usa il valore di **Conservazione dello storico azioni** (**Impostazioni**). Con `0`:
`Retention unlimited (audit_history_days=0): nothing purged.`; altrimenti
`Purged <n> audit events older than <data>`. Lo stesso lavoro lo fa ogni notte alle 3:15 il
servizio `beat`.

### unlock_login

```sh
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py unlock_login <username>
```

Azzera il contatore per utente da qualsiasi IP (`OILMILL_LOGIN_MAX_FAILURES_TOTAL`). Non tocca il
contatore per utente e IP, che scade da solo entro 15 minuti. Lo username è confrontato senza
distinguere maiuscole e minuscole. Esito: `Login unlocked for '<username>'`.

### weighing_duplicates

```sh
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py weighing_duplicates
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py weighing_duplicates --resolve
```

| Opzione | Default | Effetto |
|---|---|---|
| `--resolve` | spento | Cancella le copie sicure: non validate e non in una partita (per lo stesso riferimento, anche con peso, ora e cliente uguali alla pesata tenuta). Ogni cancellazione scrive `weighing.duplicate_removed` nell'audit. |
| `--scale-window` | `60` | Secondi massimi tra due pesate uguali della bilancia per considerarle ripetizioni. |

L'uscita elenca per sezione (`same reference`, `scale repeats`, `same event, different reference`)
i gruppi, con `keep` per la pesata tenuta e `delete` o `MANUAL` per le copie, e termina con
`<n> can be deleted with --resolve; <n> need a manual decision` (con `--resolve`:
`<n> deleted; ...`). Spiegazione in [Esercizio](/manuale/installazione/esercizio/#pesate-doppie).

## Comandi di Django

Comandi standard di Django usati in queste pagine.

| Comando | Uso |
|---|---|
| `createsuperuser` | Crea un superuser chiedendo username, email e password al prompt. L'account riceve il ruolo Superuser. |
| `changepassword <username>` | Cambia la password di un account, chiedendola al prompt. |
| `showmigrations oilmill` | Elenca le migrazioni del programma, con `[X]` per quelle applicate. |
| `migrate oilmill <numero>` | Porta il database a una migrazione precedente ([Aggiornamenti](/manuale/installazione/aggiornamenti/#tornare-indietro)). Il backend lancia `migrate` da sé a ogni avvio. |
| `check --deploy` | Controlla le impostazioni di sicurezza ([HTTPS](/manuale/installazione/https/)). |

## Script di esercizio

### scripts/backup.sh

```sh
OILMILL_BACKUP_PASSPHRASE_FILE=<file della passphrase> scripts/backup.sh [cartella]
```

- `cartella`: dove scrivere l'archivio; default `./backups`, creata se manca.
- `OILMILL_BACKUP_PASSPHRASE_FILE`: obbligatoria.
- Va lanciato dalla radice del repository, con lo stack in piedi. Usa
  `docker compose -f docker-compose.prod.yml --env-file .env`.
- Scrive `oilmill-AAAAMMGG-HHMMSS.tar.gpg`: un tar con `db.dump` (`pg_dump -Fc`) e `media.tar`,
  cifrato con gpg simmetrico AES256.
- Non cancella i backup vecchi e non include il `.env`.

### scripts/restore.sh

```sh
OILMILL_BACKUP_PASSPHRASE_FILE=<file della passphrase> scripts/restore.sh <archivio.tar.gpg> --yes
```

- Senza `--yes` come secondo argomento esce con codice 2 e non tocca nulla.
- Ferma `web`, `backend`, `worker`, `beat`, `socket-reader`, `forklift-daemon`; ripristina il
  database con `pg_restore --clean --if-exists --no-owner`; sostituisce i caricamenti; riavvia con
  `up -d`, senza i profili dei dispositivi.
- Se l'archivio non contiene `db.dump` esce con `no database dump in <archivio>`.

Procedure in [Backup e ripristino](/manuale/installazione/backup-e-ripristino/).

### scripts/migrate_customers.py

```sh
python3 scripts/migrate_customers.py <customers.jsonl> [opzioni]
```

Richiede il pacchetto Python `requests`.

| Opzione | Default | Effetto |
|---|---|---|
| `input` (posizionale) | | Il file `customers.jsonl` prodotto da `services/ingestion`. |
| `--backend-url` | `http://localhost:8010/api/v1` | Indirizzo dell'API. In produzione: `http://<server>/api/v1`. |
| `--username` | | Account con ruolo Ufficio o superiore. Obbligatorio senza `--dry-run`. |
| `--dry-run` | spento | Controlla e stampa i clienti (codice fiscale, partita IVA e telefoni mascherati) senza inviare nulla. |
| `--error-file` | `errors.json` | File dei clienti rifiutati. |
| `--warning-file` | `warnings.json` | File degli avvisi. |
| `--retry-errors` | | File di errori di una corsa precedente: riprova solo quei codici cliente. |
| `--force-invalid-phone` | spento | Omette i telefoni non validi invece di rifiutare il cliente. |
| `--force-invalid-fiscal` | spento | Omette codice fiscale e partita IVA non validi invece di rifiutare il cliente. |

La password viene chiesta al prompt; `OILMILL_MIGRATE_PASSWORD` solo per esecuzioni non
presidiate. Procedura in [Migrazione dei dati](/manuale/installazione/migrazione-dati/).

## services/ingestion

Il pacchetto si installa con `pip install .` dalla cartella `services/ingestion` (Python 3.11 o
successivo). Il comando è `python -m ingestion.main <modo>`; senza modo parte `daemon`.

### once

Legge file del vecchio gestionale e scrive `customers.jsonl`, `weighings.jsonl` e `issues.jsonl`.

| Opzione | Default | Effetto |
|---|---|---|
| `--accdb` | | File Access `.accdb` con l'anagrafica clienti (serve `mdb-export`). |
| `--accdb-table` | `TB1` | Tabella dei clienti nel file Access. |
| `--forklift-log` | | Un log del K54. |
| `--forklift-backup` | | Un file di backup del K54 (TXT/TSV). |
| `--excel` | | Una cartella di lavoro con il foglio `LAVORO`. |
| `--pesate-csv` | | Un CSV di pesate. |
| `--out-dir` | `./data/ingestion` | Cartella dei file prodotti. |

Solo `customers.jsonl` ha uno strumento che lo invia al backend (`migrate_customers.py`).

### daemon

Il modo del servizio `forklift-daemon`. Le opzioni hanno un default da variabile d'ambiente,
impostata dal compose ([Variabili d'ambiente](/manuale/riferimento/variabili/#fissate-dal-compose)).

| Opzione | Variabile | Default |
|---|---|---|
| `--forklift-log` | `FORKLIFT_LOG_PATH` | `/data/forklift/extrim.log` |
| `--backend-url` | `BACKEND_URL` | `http://backend:8010` |
| `--state-file` | `INGEST_STATE_FILE` | `./data/state/forklift_offset.json` |
| `--poll-seconds` | `INGEST_POLL_SECONDS` | `2` |
| `--batch-size` | `INGEST_BATCH_SIZE` | `100` |
| (chiave del dispositivo) | `INGEST_DEVICE_TOKEN` | nessuno: obbligatoria |
