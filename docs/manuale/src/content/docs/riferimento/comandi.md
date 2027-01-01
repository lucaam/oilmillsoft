---
title: Comandi
description: I comandi manage.py utili in esercizio e gli script di scripts/ e services/ingestion, con la sintassi esatta.
sidebar:
  order: 3
---

I comandi si lanciano dalla radice del repository sul server (`/opt/oilmillsoft`). Lì compose
legge il `.env`, che con `COMPOSE_FILE` e `COMPOSE_PROFILES` sceglie i file di compose e i
dispositivi: per questo i comandi non hanno `-f` né `--profile`
([Configurazione](/manuale/installazione/configurazione/#stack)). Con lo stack in piedi si usano
con `exec` nel container `backend`:

```sh
docker compose exec backend python manage.py <comando> [opzioni]
```

Se il backend non sta in piedi (per esempio riparte in continuazione), usa `run`, che crea un
container temporaneo con la stessa immagine e lo stesso file d'ambiente:

```sh
docker compose run --rm --no-deps backend python manage.py <comando> [opzioni]
```

`--no-deps` non avvia altri servizi: Postgres e Redis devono essere già in piedi.

## Comandi del programma

I sorgenti sono in `apps/backend/oilmill/management/commands/`.

| Comando | Sintassi | Cosa fa |
|---|---|---|
| `configure_sso` | `configure_sso [--strict]` | Scrive le impostazioni SSO dalle variabili `OILMILL_OIDC_*`. Gira a ogni avvio del backend. |
| `ensure_device_tokens` | `ensure_device_tokens` | Crea, aggiorna o revoca le chiavi dei dispositivi secondo le variabili del `.env`. Gira a ogni avvio. |
| `ensure_superuser` | `ensure_superuser [--username U] [--password P] [--email E] [--reset-password]` | Crea un superuser, o rende superuser un account esistente. |
| `generate_vapid_keys` | `generate_vapid_keys` | Stampa una coppia nuova di chiavi VAPID per le notifiche push, come le due righe del `.env`. |
| `first_run_setup` | `first_run_setup` | Finché non esiste un account di persona, stampa il codice per creare il primo superuser. Gira a ogni avvio. |
| `purge_audit_events` | `purge_audit_events` | Cancella gli eventi di audit tecnici oltre la conservazione impostata. |
| `purge_regulatory_audit` | `purge_regulatory_audit --older-than-years N [--yes]` | Conta, e con `--yes` cancella, gli eventi di audit normativi più vecchi di N anni solari interi, con N almeno 10. |
| `unlock_login` | `unlock_login <username>` | Azzera il contatore generale delle password sbagliate di un utente. |
| `weighing_duplicates` | `weighing_duplicates [--resolve] [--scale-window SECONDI]` | Elenca le pesate doppie; con `--resolve` cancella le copie sicure. |

### configure_sso

Senza `OILMILL_OIDC_ISSUER` non fa nulla e stampa `OILMILL_OIDC_ISSUER not set: SSO settings unchanged`
(o l'elenco delle variabili impostate senza issuer). Con l'issuer, le variabili descrivono tutta
la configurazione: quelle non impostate prendono il valore predefinito.

- Esito: `SSO configured for <issuer>: <campi cambiati>` oppure `SSO settings for <issuer> unchanged`.
  Ogni cambio scrive l'evento di audit `sso.configured`, con i nomi dei campi e mai i valori.
- Variabile sbagliata: `!!! SSO CONFIGURATION ERROR: ...` sullo standard error e nel log, impostazioni
  invariate, codice di uscita 0 (il backend parte lo stesso).
- `--strict`: con una variabile sbagliata esce con errore. Utile per provare una configurazione.

```sh
docker compose run --rm --no-deps backend python manage.py configure_sso --strict
```

### ensure_device_tokens

Per ogni dispositivo (`scale`, `forklift`, `temperature`) legge la variabile corrispondente
(`OILMILL_SCALE_DEVICE_TOKEN`, `OILMILL_FORKLIFT_DEVICE_TOKEN`,
`OILMILL_TEMPERATURE_DEVICE_TOKEN`).

| Caso | Uscita | Effetto |
|---|---|---|
| Chiave impostata | `Device token '<nome>' ready` | Crea o aggiorna il token. Il database conserva solo l'hash della chiave. Un token revocato da una variabile vuota torna attivo, con l'evento di audit `device.activated`. |
| Variabile vuota o assente, token con una chiave registrata | `<variabile> empty: device '<nome>' revoked` | Cancella la chiave e disattiva il token, con l'evento di audit `device.deactivated`. Nella **Dashboard** il dispositivo risulta **Revocato**. |
| Variabile vuota o assente, nessun token o già revocato | `<variabile> empty: device '<nome>' off` | Nulla. |
| Chiave sotto i 24 caratteri | `<variabile>: Device keys must be at least 24 characters long.` | Errore: l'avvio del backend si ferma. |
| Chiave pubblica di sviluppo con debug spento | `<variabile> is the public development key: set a real key when OILMILL_DEBUG is off.` | Errore: l'avvio del backend si ferma. |

Il gateway dell'impianto (`plant`) non ha ancora un endpoint: il comando non gli emette un token,
qualunque cosa dica `OILMILL_PLANT_DEVICE_TOKEN`, e revoca quello emesso da una versione
precedente (`device 'plant' revoked: its endpoint does not exist yet`).

Un token disattivato dall'admin di Django resta disattivato a ogni avvio finché la sua variabile
resta impostata, e nella **Dashboard** risulta **Revocato**. Se la variabile viene svuotata e poi impostata di nuovo, il token torna attivo.

### ensure_superuser

```sh
docker compose exec backend python manage.py ensure_superuser --username <username> --password <password>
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
docker compose logs backend | grep -A 3 "setup code"
```

### generate_vapid_keys

```sh
docker compose run --rm backend python manage.py generate_vapid_keys
```

Stampa `OILMILL_VAPID_PUBLIC_KEY=…` e `OILMILL_VAPID_PRIVATE_KEY=…`, da copiare nel `.env`, e
avvisa che la chiave privata è segreta. Chiavi nuove annullano tutte le iscrizioni dei
dispositivi: gli utenti riattivano le notifiche. Vedi
[Notifiche push](/manuale/installazione/configurazione/#notifiche-push).

### purge_audit_events

Usa il valore di **Conservazione degli eventi tecnici** (**Impostazioni**) e cancella gli eventi
tecnici più vecchi ([quali sono](/manuale/funzioni/controllo/registro-attivita/#conservazione)).
Gli eventi normativi non li tocca. Con `0`:
`Retention unlimited (audit_history_days=0): nothing purged.`; altrimenti
`Purged <n> technical audit events older than <data>`. Lo stesso lavoro lo fa ogni notte alle 3:15
il servizio `beat`.

### purge_regulatory_audit

Gli eventi normativi non hanno una pulizia automatica. Questo comando li cancella a mano, solo
quelli di almeno 10 anni solari interi prima ([quali sono](/manuale/funzioni/controllo/registro-attivita/#conservazione)).
Gli eventi tecnici non li tocca.

```sh
docker compose exec backend python manage.py purge_regulatory_audit --older-than-years 10
docker compose exec backend python manage.py purge_regulatory_audit --older-than-years 10 --yes
```

| Opzione | Predefinito | Effetto |
|---|---|---|
| `--older-than-years N` | nessuno: obbligatoria | Quanti anni solari interi tenere prima dell'anno in corso: si cancellano gli eventi fino al 31/12 dell'anno in corso − N − 1. Con 10 nel 2026, gli eventi fino al 31/12/2015. Sotto 10 il comando si ferma con `--older-than-years must be at least 10.` |
| `--yes` | spento | Cancella gli eventi. Senza, li conta e non cancella nulla. |

- Senza `--yes`: `<n> regulatory audit events before <data>: none deleted (add --yes to delete them).`,
  con `<data>` il primo giorno che resta (`2016-01-01` con 10 nel 2026).
- Con `--yes`: `Deleted <n> regulatory audit events before <data>.` La cancellazione scrive a sua
  volta l'evento di audit `audit.regulatory_purged`, normativo, con il numero di eventi cancellati,
  gli anni e la data; nel **Registro attività** compare come **Eventi normativi oltre il termine di conservazione eliminati a mano**, con operatore "—" e la descrizione "Eliminati a mano … eventi normativi anteriori al … (oltre … anni)".
- Il limite di 10 anni è quello dell'art. 2220 del Codice civile per le scritture contabili. Se e
  quando cancellare lo decide il titolare. Prima fai un backup: gli eventi cancellati si
  recuperano solo da lì.

### unlock_login

```sh
docker compose exec backend python manage.py unlock_login <username>
```

Azzera il contatore per utente da qualsiasi IP (`OILMILL_LOGIN_MAX_FAILURES_TOTAL`). Non tocca il
contatore per utente e IP, che scade da solo entro 15 minuti. Lo username è confrontato senza
distinguere maiuscole e minuscole. Esito: `Login unlocked for '<username>'`.

### weighing_duplicates

```sh
docker compose exec backend python manage.py weighing_duplicates
docker compose exec backend python manage.py weighing_duplicates --resolve
```

| Opzione | Predefinito | Effetto |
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

| Parametro | Predefinito | Effetto |
|---|---|---|
| `cartella` | `./backups` | Dove scrivere l'archivio, relativa alla cartella da cui lanci lo script; creata se manca. |
| `OILMILL_BACKUP_PASSPHRASE_FILE` | nessuno: obbligatoria | File con la passphrase di gpg. |
| `OILMILL_BACKUP_KEEP_DAYS` | `30` | Cancella dalla cartella gli archivi `oilmill-*.tar.gpg` più vecchi di questi giorni. `0` li tiene tutti; un valore non numerico ferma lo script. |
| `OILMILL_BACKUP_VERIFY_RESTORE` | `0` | Con `1` carica il dump in un database temporaneo dello stesso Postgres, controlla che abbia le migrazioni applicate e lo cancella, anche se il backup fallisce. Serve lo spazio per una seconda copia del database. Un valore diverso da `0` o `1` ferma lo script. |
| `OILMILL_ENV_FILE` | `.env` | File d'ambiente dello stack da salvare. |

- Si sposta da solo nella radice del repository e usa i file di `COMPOSE_FILE` del file
  d'ambiente. Lo stack deve essere in piedi.
- Scrive `oilmill-AAAAMMGG-HHMMSS.tar.gpg`, cifrato con gpg simmetrico AES256, con `meta.txt`
  (data, commit, progetto), `db.dump` (`pg_dump -Fc`), `media.tar`, `env` e, con l'override
  HTTPS, `caddy_data.tar`.
- Rilegge il dump con `pg_restore --list` prima di cifrarlo, e dopo la scrittura decifra
  l'archivio e controlla che contenga tutti i file. Se la verifica fallisce l'archivio non viene
  tenuto e lo script esce con errore.
- Con `OILMILL_BACKUP_VERIFY_RESTORE=1`, prima di cifrare, carica il dump in
  `<POSTGRES_DB>_backup_verify_<numero del processo>` e scrive
  `the dump restores (<N> migrations applied) into a scratch database, dropped`
  ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#verificare-che-il-dump-si-ricarichi)).
- Esito: `backup written and verified: <archivio> (<file>)`, poi una riga
  `removed (older than <giorni> days): <archivio>` per ogni backup cancellato.

### scripts/restore.sh

```sh
OILMILL_BACKUP_PASSPHRASE_FILE=<file della passphrase> scripts/restore.sh <archivio.tar.gpg> --yes
```

- Senza `--yes` come secondo argomento scrive `This replaces the data of the target stack. Re-run with --yes to confirm.`,
  esce con codice 2 e non tocca nulla.
- `OILMILL_ENV_FILE` (valore predefinito `.env`) sceglie lo stack di destinazione. Lo script scrive progetto,
  file di compose, file d'ambiente e lo stato degli invii in uscita
  (`outgoing e-mails, SMS and pushes of this stack: ON` oppure `off`).
- Avvisa con `WARNING:` se il commit del backup è diverso da quello del checkout, o se la
  `OILMILL_SECRET_KEY` del file d'ambiente è diversa da quella del backup. Il file d'ambiente non
  viene mai sovrascritto.
- Ferma tutti i servizi attivi tranne `postgres` e `redis`; carica il dump in un database nuovo
  (`pg_restore --no-owner --exit-on-error --single-transaction`) e solo a caricamento finito lo
  scambia con quello corrente, che resta come `<POSTGRES_DB>_before_restore` fino al ripristino
  successivo; sostituisce i caricamenti e, con l'override HTTPS, `caddy_data`.
- Alla fine riavvia i servizi che erano attivi, dispositivi compresi, più quelli di
  `COMPOSE_PROFILES`, e scrive `restored from <archivio>`.
- Se il caricamento fallisce: `the restore failed: the current data is untouched`, con i servizi
  riavviati. Se l'archivio non contiene `db.dump` o `media.tar` esce con
  `no database dump in <archivio>` o `no uploads in <archivio>`.

Procedure in [Backup e ripristino](/manuale/installazione/backup-e-ripristino/).

### scripts/migrate_customers.py

```sh
python3 scripts/migrate_customers.py <customers.jsonl> [opzioni]
```

Richiede il pacchetto Python `requests`.

| Opzione | Predefinito | Effetto |
|---|---|---|
| `input` (posizionale) | | Il file `customers.jsonl` prodotto da `services/ingestion`. |
| `--backend-url` | `http://localhost:8010/api/v1` | Indirizzo dell'API. In produzione: `https://<server>/api/v1` (in HTTP semplice `http://<server>/api/v1`). |
| `--username` | | Account con ruolo Ufficio o superiore. Obbligatorio senza `--dry-run`. |
| `--dry-run` | spento | Controlla e stampa i clienti (codice fiscale, partita IVA e telefoni mascherati) senza inviare nulla. |
| `--error-file` | `data/ingestion/errors.json` | File dei clienti rifiutati, sotto la cartella corrente; la cartella si crea da sola. Codice fiscale, partita IVA, telefoni ed email sono mascherati. |
| `--warning-file` | `data/ingestion/warnings.json` | File degli avvisi, con gli stessi dati mascherati. |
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

| Opzione | Predefinito | Effetto |
|---|---|---|
| `--accdb` | | File Access `.accdb` con l'anagrafica clienti (serve `mdb-export`, oppure `pyodbc` con il driver ODBC MDBTools). |
| `--accdb-table` | `TB1` | Tabella dei clienti nel file Access. |
| `--forklift-log` | | Un log del K54. |
| `--forklift-backup` | | Un file di backup del K54 (TXT/TSV). |
| `--excel` | | Una cartella di lavoro con il foglio `LAVORO`. |
| `--pesate-csv` | | Un CSV di pesate. |
| `--out-dir` | `./data/ingestion` | Cartella dei file prodotti. |

Solo `customers.jsonl` ha uno strumento che lo invia al backend (`migrate_customers.py`).

### daemon

Il modo del servizio `forklift-daemon`, che nell'immagine gira come utente con uid 1000. Le
opzioni prendono il valore predefinito da una variabile d'ambiente, impostata dal compose
([Variabili d'ambiente](/manuale/riferimento/variabili/#fissate-dal-compose)).

| Opzione | Variabile | Predefinito |
|---|---|---|
| `--forklift-log` | `FORKLIFT_LOG_PATH` | `/data/forklift/extrim.log` |
| `--backend-url` | `BACKEND_URL` | `http://backend:8010` |
| `--state-file` | `INGEST_STATE_FILE` | `./data/state/forklift_offset.json` |
| `--poll-seconds` | `INGEST_POLL_SECONDS` | `2` |
| `--batch-size` | `INGEST_BATCH_SIZE` | `100`; da 1 a 500, un valore più alto vale 500 |
| (chiave del dispositivo) | `INGEST_DEVICE_TOKEN` | nessuno: obbligatoria |
