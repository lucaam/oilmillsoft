---
title: Requisiti
description: Server, software, rete e dispositivi che servono per installare OilMillSoft in produzione.
sidebar:
  order: 2
---

Controlla questi punti prima della [prima installazione](/manuale/installazione/prima-installazione/).
Sono ricavati dal repository (compose di produzione, Dockerfile, script) e, dove il repository
non dice nulla, dalla documentazione dei fornitori o da una stima, segnata come tale.

## Server

- Linux con **Docker Engine** e il **plugin compose** 2.24 o successivo (`docker compose`, non il
  vecchio `docker-compose`). I file usano i profili, i controlli di salute, `depends_on` con
  `condition: service_healthy` e `restart: true` e, nell'override HTTPS, `!reset` per togliere le
  porte di `web`: sono tutte funzioni del plugin compose, non del motore.
- Il repository non richiede una versione minima di Docker Engine: usa una serie ancora
  mantenuta, installata dal repository di Docker come in `docs.docker.com/engine/install/`. I
  pacchetti delle distribuzioni li prepara la distribuzione, non Docker, e possono differire. A
  dicembre 2026 la serie mantenuta distribuita da Docker è la 29 (tabella in
  `github.com/moby/moby/blob/master/project/BRANCHES-AND-TAGS.md`). Controlla con
  `docker version` e `docker compose version`.
- **git**, per scaricare il codice e per gli aggiornamenti.
- **gpg**, per i backup cifrati (`scripts/backup.sh`, `scripts/restore.sh`).
- **Orologio sincronizzato** (NTP). Le pesate della bilancia prendono l'ora del server; le
  scadenze del registro SIAN, la campagna e le attività notturne usano l'ora di Roma.
- **Python 3** sull'host, solo per generare i segreti con il comando della
  [prima installazione](/manuale/installazione/prima-installazione/). Si può usare anche un
  container (`python:3.12-slim`).
- Un **secondo supporto** per le copie dei backup: un NAS o un disco esterno a rotazione.

### Risorse

Il repository fissa solo i limiti di memoria dei container (sotto). Questi valori sono una stima
per un frantoio, ricavata dai servizi dello stack e dal build:

| Risorsa | Minimo | Consigliato |
|---|---|---|
| CPU | 2 core | 4 core |
| RAM | 4 GB | 8 GB |
| Disco | 64 GB, SSD | 128 GB, SSD |

- **CPU.** In esercizio girano 7 container con HTTPS (6 in HTTP semplice, senza Caddy), più 2 con
  bilancia e muletto. Nelle ore delle pesate lavorano insieme il backend, il worker con 2
  processi, beat, Postgres e i lettori dei dispositivi. Il build delle immagini avviene sul server
  a ogni aggiornamento: compila l'interfaccia e il manuale con Node, installa i pacchetti Python e,
  con HTTPS, compila Caddy con il modulo del provider DNS (`xcaddy`). Con 2 core il build dura di
  più e, se lo lanci in orario di lavoro, rallenta il programma.
- **RAM.** Backend, worker e beat sono processi Python con Django caricato; il lettore della
  bilancia e il daemon del muletto sono processi Python più piccoli. Il compose ne limita la
  memoria: 768 MB per backend e worker, 256 MB per beat, 192 MB per il lettore della bilancia,
  128 MB per il daemon del muletto. Redis arriva fino a 256 MB, e Postgres usa la memoria libera
  come cache dei dati. Il build è il momento in cui serve più
  memoria: con 4 GB lancialo fuori dall'orario di lavoro.
- **Disco.** Ospita i volumi Docker (database, caricamenti, Redis), le immagini e la cache del
  build. Con un tag nuovo a ogni aggiornamento (`OILMILL_IMAGE_TAG`) le immagini precedenti
  restano, per tornare indietro. Docker conserva per ogni container al massimo 5 file di log da
  10 MB (`OILMILL_LOG_MAX_FILES`, `OILMILL_LOG_MAX_SIZE`). Il database cresce a ogni campagna. Le
  copie dei backup vanno su un altro supporto; se `scripts/backup.sh` scrive prima sul server,
  aggiungi lo spazio dei backup degli ultimi 30 giorni (`OILMILL_BACKUP_KEEP_DAYS`). Con
  `OILMILL_BACKUP_VERIFY_RESTORE=1` il backup ricarica il database in una copia temporanea: lascia
  libero almeno lo spazio di un secondo database. Usa un SSD: Postgres scrive a ogni pesata.

<!-- PROVVISORIO: stima, da confermare con una misura in campagna (docker stats nelle ore di punta, docker system df e dimensione del database a fine campagna, durata e memoria del build). -->

## Immagini e versioni

| Immagine | Uso |
|---|---|
| `postgres:16` | database |
| `redis:7` | code e canale dei websocket |
| `nginx:1.31-alpine` | base dell'immagine `web` |
| `python:3.12-slim` | base delle immagini `backend` e `ingestion` |
| `node:24-slim` | solo durante il build dell'interfaccia e del manuale |
| `ghcr.io/astral-sh/uv:0.9.30` | solo durante il build del backend |
| `caddy:2.11.9`, `caddy:2.11.9-builder` | base dell'immagine `caddy` e suo build, solo con l'override HTTPS |

Le versioni esatte, con il digest, sono nei `Dockerfile` e nei file compose del repository, che
Renovate tiene aggiornati: in caso di dubbio valgono quelle.

Il backend usa Django 5 (`apps/backend/pyproject.toml`). I pacchetti Python del backend si
installano da `uv.lock`, quelli del daemon del muletto da `services/ingestion/requirements.lock`,
entrambi con il controllo degli hash.

## Rete

| Direzione | Porta o destinazione | Quando |
|---|---|---|
| Entrata | 443 TCP e UDP, più `OILMILL_HTTP_PORT` (valore predefinito 80), TCP | con HTTPS (Caddy): browser della LAN |
| Entrata | `OILMILL_HTTP_PORT` (valore predefinito 80), TCP | in HTTP semplice: browser della LAN |
| Entrata | `OILMILL_SCALE_PORT` (valore predefinito 9001), TCP | bilancia in modalità server TCP: solo dall'indicatore |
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
| Muletto Extrim K54 | Il file di log `extrim.log` deve trovarsi in una cartella del server. Come portarlo lì è in [Muletto](/manuale/installazione/muletto/#portare-il-log-sul-server). |
| Tablet, PC dell'ufficio, TV | Un browser aggiornato con JavaScript e IndexedDB attivi: versioni in [Browser](#browser). |
| Sonde di temperatura della molitura | Facoltative: inviano le letture all'API con la chiave `OILMILL_TEMPERATURE_DEVICE_TOKEN` (contratto in `docs/ingest-contract.md`). |

### Browser

| Dispositivo | Browser | Versione minima |
|---|---|---|
| PC dell'ufficio | Chrome, Edge, Firefox; Safari sul Mac | Chrome ed Edge 108, Firefox 104, Safari 16 |
| Tablet e telefoni Android | Chrome | 108 |
| iPad e iPhone | Safari | iPadOS e iOS 16; 16.4 per le notifiche push |
| TV della coda | Chrome o Edge su un PC o mini PC collegato alla TV | Chrome ed Edge 108 |

Le versioni vengono da due vincoli, e vale il più alto:

- l'interfaccia è compilata con Vite 7 senza un target proprio (`apps/web-ui/vite.config.js`), quindi
  per Chrome ed Edge 107, Firefox 104 e Safari 16 (`v7.vite.dev/guide/build`, "Browser Compatibility");
- la libreria dei componenti, Mantine 8, è provata su Chromium 108, Firefox 101 e Safari 15.4
  (`v8.mantine.dev/browser-support/`).

Altre condizioni, valide per tutti i dispositivi:

- **HTTPS.** App installabile, notifiche push e riapertura senza rete usano il service worker, che i
  browser attivano solo su HTTPS ([HTTPS](/manuale/installazione/https/)). In HTTP semplice il
  programma funziona nel browser senza queste funzioni.
- **iPad e iPhone.** Le notifiche push arrivano solo all'app aggiunta alla schermata Home, da iOS e
  iPadOS 16.4 (`webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/`). Sul Mac le
  notifiche push richiedono Safari 16 su macOS 13 (`webkit.org/blog/12945/meet-web-push/`).
- **Navigazione privata.** Non usarla: le operazioni fatte senza rete e non ancora inviate si
  perdono quando chiudi la finestra privata.
- **TV.** I browser integrati nei televisori spesso non si aggiornano: collega alla TV un PC o un
  mini PC con Chrome o Edge aggiornato. La pagina della coda tiene acceso lo schermo solo dove il
  browser lo permette, e solo in HTTPS.

## Per la migrazione dei clienti

Serve una sola volta, prima della campagna ([Migrazione dei dati](/manuale/installazione/migrazione-dati/)):

- un computer (anche il server) con **Python 3.11 o successivo**;
- **mdb-tools** (il comando `mdb-export`), per leggere il file `.accdb` del gestionale Access;
  in alternativa il pacchetto Python `pyodbc` con il driver ODBC MDBTools;
- la copia del file `.accdb`;
- l'accesso a `https://<server>/api/v1` (in HTTP semplice `http://<server>/api/v1`) e un account
  con ruolo **Ufficio** o superiore.
