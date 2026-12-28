---
title: Installazione ed esercizio
description: I servizi dello stack di produzione, cosa è esposto sulla rete del frantoio e in che ordine leggere le pagine di installazione.
sidebar:
  order: 1
---

Queste pagine sono per chi installa e mantiene il server del frantoio. Lo stack di produzione è
`docker-compose.prod.yml`, nella radice del repository; le impostazioni stanno in un file `.env`
ricavato da `.env.example`. Gli strumenti di esercizio sono in `scripts/` (backup, ripristino,
import dei clienti) e l'esempio di proxy per la coda pubblica è in `infra/reverse-proxy/`.

Lo stack di sviluppo (`docker-compose.yml`) e la cartella `dev/` non servono in produzione: non
usarli sul server del frantoio. La pagina **Debug** e l'app `oilmill_dev` non esistono in
produzione: il compose forza `OILMILL_DEBUG=false` e `OILMILL_ENABLE_DEBUG_ENDPOINTS=false`, il
backend rifiuta di partire se gli strumenti di sviluppo sono attivi senza debug, e l'immagine del
backend non li contiene (`apps/backend/.dockerignore`).

## I servizi dello stack

Il progetto compose si chiama `oilmill`: i container si chiamano `oilmill-<servizio>-1` e i
volumi `oilmill_<volume>`.

| Servizio | Immagine | Cosa fa | Volumi |
|---|---|---|---|
| `postgres` | `postgres:16` | Il database. | `postgres_data` |
| `redis` | `redis:7` | Coda dei lavori di Celery, canale dei websocket, contatori della protezione del login. Limite di 256 MB, nessuna chiave scartata (`noeviction`), salvataggio su disco (`appendonly`). | `redis_data` |
| `backend` | `oilmill-backend:prod` (Python 3.12, Django, Daphne sulla porta 8010) | API, websocket, admin di Django. All'avvio applica le migrazioni, raccoglie i file statici, registra le chiavi dei dispositivi (`ensure_device_tokens`), scrive le impostazioni SSO dall'ambiente (`configure_sso`) e, finché non esiste un account, stampa il codice per creare il primo superuser (`first_run_setup`). | `media`, `static` |
| `worker` | `oilmill-backend:prod` | Celery con 2 processi: invia gli avvisi ai clienti (email, SMS), le notifiche delle prenotazioni ed esegue le attività lanciate da `beat`. | `media` |
| `beat` | `oilmill-backend:prod` | Lancia i [compiti periodici](/manuale/installazione/esercizio/#compiti-periodici): pulizia dell'audit, scadenze SIAN, riconciliazione notturna, promemoria delle prenotazioni. | nessuno |
| `web` | `oilmill-web:prod` (nginx 1.27) | L'interfaccia compilata. Inoltra `/api/`, `/ws/`, `/admin/` e `/healthz` al backend e serve `/static/` e `/media/` dai volumi. Parte solo quando il backend risulta sano. | `static`, `media` (sola lettura) |
| `socket-reader` | `oilmill-backend:prod` | Solo con `--profile scale`. Legge la [bilancia](/manuale/installazione/bilancia/) via TCP o seriale. | `scale_spool` |
| `forklift-daemon` | `oilmill-ingestion:prod` | Solo con `--profile forklift`. Segue il log del [muletto Extrim K54](/manuale/installazione/muletto/). | `forklift_state`, più la cartella dell'host `OILMILL_FORKLIFT_LOG_DIR` in sola lettura |
| `caddy` | `oilmill-caddy:prod` (Caddy 2) | Solo con l'override `infra/https/compose.yml`. Termina HTTPS davanti a `web`, ottiene e rinnova il certificato, rimanda l'HTTP su HTTPS. Vedi [HTTPS](/manuale/installazione/https/). | `caddy_data` (certificati e CA locale), `caddy_config` |

`backend`, `worker`, `beat` e `socket-reader` usano la stessa immagine e lo stesso `.env`.

## Cosa è esposto sulla rete

Il compose pubblica solo queste porte:

| Porta sull'host | Servizio | Chi deve raggiungerla |
|---|---|---|
| 443 TCP e UDP, più `OILMILL_HTTP_PORT` (default 80) per il rimando su HTTPS, con l'override HTTPS | `caddy` | i browser della LAN: PC dell'ufficio, tablet, TV |
| `OILMILL_HTTP_PORT` (default 80), TCP, senza l'override HTTPS | `web` | i browser della LAN |
| `OILMILL_SCALE_PORT` (default 9001), TCP, solo con `--profile scale` | `socket-reader` | solo l'indicatore della bilancia |

Postgres, Redis e il backend (porta 8010) restano sulla rete interna di Docker (`oilmill_default`).
Tutto passa da nginx: senza HTTPS è l'unico proxy di fiducia del backend
(`OILMILL_NUM_PROXIES=1`), con Caddy davanti i proxy sono due (`OILMILL_NUM_PROXIES=2`, lo
imposta l'override).

Attraverso nginx sono raggiungibili dalla LAN anche l'admin di Django (`/admin/`, per i
Superuser) e `/healthz`, che risponde `{"status": "ok", ...}` quando il backend è in piedi.

:::caution
Docker scrive le proprie regole `iptables` per le porte pubblicate: un firewall come `ufw` sul
server non le blocca da solo. Per la porta della bilancia la protezione vera è
`OILMILL_SCALE_ALLOWED_IPS` ([Bilancia](/manuale/installazione/bilancia/)).
:::

## Schema tipico della rete del frantoio

```text
                      LAN del frantoio
  ┌──────────────┐                         ┌──────────────────────────────┐
  │ PC ufficio   │── https://<nome>/ ─────▶│ server (Docker)              │
  │ tablet       │── https://<nome>/ ─────▶│  caddy :443 ─▶ web :80       │
  │              │                         │   ─▶ backend :8010           │
  │ TV della coda│── /public_queue ───────▶│        postgres, redis       │
  └──────────────┘                         │        worker, beat          │
  ┌──────────────┐  TCP :9001 (o seriale)  │  socket-reader :9001         │
  │ indicatore   │────────────────────────▶│                              │
  │ della bilancia                         │  forklift-daemon             │
  └──────────────┘                         │   legge <cartella>/extrim.log│
  ┌──────────────┐  file extrim.log        │                              │
  │ muletto K54  │────────────────────────▶│                              │
  └──────────────┘                         └──────────────────────────────┘
```

- **Server**: un indirizzo fisso o un nome DNS nella LAN. Lo stesso nome va usato dai browser e
  nel `.env` ([Configurazione](/manuale/installazione/configurazione/)).
- **Bilancia**: l'indicatore EGT/Extrim si collega al server sulla porta 9001, oppure il server si
  collega all'indicatore, oppure un cavo seriale arriva al server. Ogni carico diventa una
  [pesata](/manuale/riferimento/glossario/).
- **Muletto Extrim K54**: il suo log deve trovarsi in una cartella del server, che il daemon legge.
- **Tablet e PC dell'ufficio**: un browser su `http://<server>/`. Non serve installare nulla.
- **TV della coda**: un browser a schermo intero su `http://<server>/public_queue`, senza login.
- **Accesso da internet**: non serve. Se il titolare vuole che i clienti vedano la coda da fuori,
  si espone solo la parte pubblica con un proxy separato ([Coda pubblica su internet](/manuale/installazione/coda-pubblica/)).

Connessioni in uscita dal server, tutte facoltative: il server di posta (SMTP) e il servizio SMS
degli avvisi ai clienti, il provider SSO, `nominatim.openstreetmap.org` per i suggerimenti degli
indirizzi nella scheda cliente. Durante il build delle immagini servono invece Docker Hub,
`ghcr.io`, `pypi.org` e il registro npm ([Requisiti](/manuale/installazione/requisiti/)).

## Ordine di lettura

1. [Requisiti](/manuale/installazione/requisiti/): server, rete, dispositivi.
2. [Prima installazione](/manuale/installazione/prima-installazione/): dal clone al primo superuser.
3. [Configurazione](/manuale/installazione/configurazione/): il `.env` spiegato per gruppi.
4. [HTTPS](/manuale/installazione/https/): Caddy davanti a nginx, con un dominio e Let's Encrypt o con una CA locale.
5. [Bilancia](/manuale/installazione/bilancia/) e [Muletto](/manuale/installazione/muletto/), se ci sono.
6. [Migrazione dei dati](/manuale/installazione/migrazione-dati/): i clienti dal gestionale Access, prima di aprire la campagna.
7. [Backup e ripristino](/manuale/installazione/backup-e-ripristino/): prima di mettere dati veri.
8. [SSO](/manuale/installazione/sso/) e [Coda pubblica su internet](/manuale/installazione/coda-pubblica/), solo se servono.
9. [Aggiornamenti](/manuale/installazione/aggiornamenti/), [Esercizio](/manuale/installazione/esercizio/) e [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/), per la manutenzione.

Le tabelle complete sono nel riferimento: [Variabili d'ambiente](/manuale/riferimento/variabili/)
e [Comandi](/manuale/riferimento/comandi/). La configurazione fatta dall'interfaccia (dati del
frantoio, utenti, regole, dispositivi) è in [Amministrazione](/manuale/amministrazione/).
