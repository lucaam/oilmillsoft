---
title: Requisiti
description: Server, software, rete e dispositivi che servono per installare OilMillSoft in produzione.
sidebar:
  order: 2
---

Controlla questi punti prima della [prima installazione](/manuale/installazione/prima-installazione/).
Sono ricavati dal repository (compose di produzione, Dockerfile, script); dove il repository non
dice nulla la voce è segnata come da verificare.

## Server

- Linux con **Docker Engine** e il **plugin compose** 2.24 o successivo (`docker compose`, non il
  vecchio `docker-compose`). I file usano i profili, i controlli di salute, `depends_on` con
  `condition: service_healthy` e, nell'override HTTPS, `!reset` per togliere le porte di `web`.
  <!-- DA VERIFICARE: versione minima di Docker Engine; docs/go-live.md §1 fissa solo compose 2.24. -->
- **git**, per scaricare il codice e per gli aggiornamenti.
- **gpg**, per i backup cifrati (`scripts/backup.sh`, `scripts/restore.sh`).
- **Orologio sincronizzato** (NTP). Le pesate della bilancia prendono l'ora del server; le
  scadenze del registro SIAN, la campagna e le attività notturne usano l'ora di Roma.
- **Python 3** sull'host, solo per generare i segreti con il comando della
  [prima installazione](/manuale/installazione/prima-installazione/). Si può usare anche un
  container (`python:3.12-slim`).
- Un **secondo supporto** per le copie dei backup: un NAS o un disco esterno a rotazione.

### Risorse

<!-- DA VERIFICARE: RAM, CPU e disco minimi. Il repository non fissa numeri: servono una misura su
un server di prova durante una campagna e la durata del build. -->

Cosa si sa dal repository:

- in esercizio girano 7 container con HTTPS (6 in HTTP semplice, senza Caddy), più 2 con
  bilancia e muletto;
- Redis è limitato a 256 MB;
- il worker usa 2 processi;
- il build delle immagini avviene sul server: compila l'interfaccia e il manuale con Node,
  installa i pacchetti Python e, con HTTPS, compila Caddy con il modulo del provider DNS
  (`xcaddy`), quindi richiede più memoria e tempo dell'esercizio normale;
- Docker conserva per ogni container al massimo 5 file di log da 10 MB
  (`OILMILL_LOG_MAX_FILES`, `OILMILL_LOG_MAX_SIZE`);
- il disco ospita i volumi Docker (database, caricamenti, Redis) e le immagini; i backup vanno su
  un altro supporto.

## Immagini e versioni

| Immagine | Uso |
|---|---|
| `postgres:16` | database |
| `redis:7` | code e canale dei websocket |
| `nginx:1.27-alpine` | base dell'immagine `web` |
| `python:3.12-slim` | base delle immagini `backend` e `ingestion` |
| `node:24-slim` | solo durante il build dell'interfaccia e del manuale |
| `ghcr.io/astral-sh/uv:0.9.30` | solo durante il build del backend |
| `caddy:2.11.9`, `caddy:2.11.9-builder` | base dell'immagine `caddy` e suo build, solo con l'override HTTPS |

Il backend usa Django 5 (`apps/backend/pyproject.toml`). I pacchetti Python del backend si
installano da `uv.lock`, quelli del daemon del muletto da `services/ingestion/requirements.lock`,
entrambi con il controllo degli hash.

## Rete

| Direzione | Porta o destinazione | Quando |
|---|---|---|
| Entrata | 443 TCP e UDP, più `OILMILL_HTTP_PORT` (default 80), TCP | con HTTPS (Caddy): browser della LAN |
| Entrata | `OILMILL_HTTP_PORT` (default 80), TCP | in HTTP semplice: browser della LAN |
| Entrata | `OILMILL_SCALE_PORT` (default 9001), TCP | bilancia in modalità server TCP: solo dall'indicatore |
| Uscita | porta TCP dell'indicatore | bilancia in modalità client TCP |
| Uscita | Docker Hub, `ghcr.io`, `pypi.org`, registro npm, moduli Go di `xcaddy` | prima installazione e aggiornamenti (build) |
| Uscita | Let's Encrypt e l'API del provider DNS | HTTPS in modalità `acme_dns`: certificato e rinnovi |
| Uscita | `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com` | notifiche push, dal container `worker` |
| Uscita | server SMTP, servizio SMS | se il frantoio invia avvisi ai clienti |
| Uscita | provider SSO, in `https` | solo con l'[SSO](/manuale/installazione/sso/) |
| Uscita | `nominatim.openstreetmap.org` (HTTPS) | suggerimenti degli indirizzi nella scheda cliente, se `OILMILL_ADDRESS_LOOKUP_ENABLED` non è `false`; senza rete la scheda funziona lo stesso |

La porta 8010 del backend non è pubblicata e non va aperta.

### Nome del server

Dai al server un **indirizzo IP fisso** o un **nome DNS** nella LAN (per esempio `frantoio.lan`).
Lo stesso nome va in `OILMILL_ALLOWED_HOSTS`, `OILMILL_CSRF_TRUSTED_ORIGINS` e
`OILMILL_PUBLIC_BASE_URL`, e va usato da tutti i browser: il QR della TV e i link dei messaggi lo
contengono.

## Dispositivi del frantoio

| Dispositivo | Cosa serve |
|---|---|
| Indicatore della bilancia | Un indicatore EGT/Extrim che invia frame RALL, PID o READ, via TCP (LAN o WiFi, IP fisso) oppure via seriale RS-232 (per esempio un adattatore USB-seriale collegato al server). Dettagli in [Bilancia](/manuale/installazione/bilancia/). |
| Muletto Extrim K54 | Il file di log `extrim.log` deve trovarsi in una cartella del server. Dettagli in [Muletto](/manuale/installazione/muletto/). |
| Tablet, PC dell'ufficio, TV | Un browser aggiornato con JavaScript e IndexedDB attivi. |
| Sonde di temperatura della molitura | Facoltative: inviano le letture all'API con la chiave `OILMILL_TEMPERATURE_DEVICE_TOKEN` (contratto in `docs/ingest-contract.md`). |

<!-- DA VERIFICARE: browser e versioni minime supportati per tablet, PC e TV; il repository non li elenca. -->

## Per la migrazione dei clienti

Serve una sola volta, prima della campagna ([Migrazione dei dati](/manuale/installazione/migrazione-dati/)):

- un computer (anche il server) con **Python 3.11 o successivo**;
- **mdb-tools** (il comando `mdb-export`), per leggere il file `.accdb` del gestionale Access;
  in alternativa il pacchetto Python `pyodbc` con il driver ODBC MDBTools;
- la copia del file `.accdb`;
- l'accesso a `https://<server>/api/v1` (in HTTP semplice `http://<server>/api/v1`) e un account
  con ruolo **Ufficio** o superiore.
