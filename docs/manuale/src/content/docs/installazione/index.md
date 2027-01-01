---
title: Installazione ed esercizio
description: I servizi dello stack di produzione, cosa è esposto sulla rete del frantoio e in che ordine leggere le pagine di installazione.
sidebar:
  order: 1
---

Queste pagine sono per chi installa e mantiene il server del frantoio. Lo stack di produzione è
`docker-compose.prod.yml`, nella radice del repository, con l'override HTTPS
`infra/https/compose.yml` (Caddy davanti a nginx). Le impostazioni stanno in un file `.env`
ricavato da `.env.example`: lì `COMPOSE_FILE` indica i file di compose e `COMPOSE_PROFILES` i
dispositivi, per cui tutti i comandi di queste pagine sono nella forma `docker compose …`, senza
`-f` né `--profile` ([Prima installazione](/manuale/installazione/prima-installazione/#2-prepara-il-file-env)).
Gli strumenti di esercizio sono in `scripts/` (backup, ripristino, import dei clienti) e l'esempio
di proxy per la coda pubblica è in `infra/reverse-proxy/`.

Lo stack di sviluppo (`docker-compose.yml`) e la cartella `dev/` non servono in produzione: non
usarli sul server del frantoio. La pagina **Debug** e l'app `oilmill_dev` non esistono in
produzione: il compose forza `OILMILL_DEBUG=false` e `OILMILL_ENABLE_DEBUG_ENDPOINTS=false`, il
backend rifiuta di partire se gli strumenti di sviluppo sono attivi senza debug, e l'immagine del
backend non li contiene (`apps/backend/.dockerignore`).

## I servizi dello stack

Il progetto compose si chiama `oilmill`: i container si chiamano `oilmill-<servizio>-1` e i
volumi `oilmill_<volume>`. Una copia di prova sullo stesso server prende un altro nome con
`COMPOSE_PROJECT_NAME` ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#provare-il-ripristino-ogni-mese)).

| Servizio | Immagine | Cosa fa | Controllo di salute | Volumi |
|---|---|---|---|---|
| `postgres` | `postgres:16` | Il database. | `pg_isready` | `postgres_data` |
| `redis` | `redis:7` | Coda dei lavori di Celery, canale dei websocket, contatori della protezione del login e dei limiti delle richieste. Se è fermo, il backend risponde lo stesso ([Redis](/manuale/installazione/risoluzione-problemi/#redis)). Limite di 256 MB, nessuna chiave scartata (`noeviction`), salvataggio su disco (`appendonly`). | `redis-cli ping` | `redis_data` |
| `backend` | `oilmill-backend` (Python 3.12, Django, Daphne sulla porta 8010) | API, websocket, admin di Django. All'avvio applica le migrazioni, raccoglie i file statici, registra o revoca le chiavi dei dispositivi (`ensure_device_tokens`), scrive le impostazioni SSO dall'ambiente (`configure_sso`) e, finché non esiste un account, stampa il codice per creare il primo superuser (`first_run_setup`). Daphne non scrive un log di accesso; senza debug l'API risponde solo in JSON. | `/healthz` risponde. I fallimenti non contano per i primi 20 minuti, il tempo delle migrazioni su un database vuoto. | `media`, `static` |
| `worker` | `oilmill-backend` | Celery con 2 processi: invia gli avvisi ai clienti (email, SMS), le notifiche delle prenotazioni ed esegue le attività lanciate da `beat`. Parte quando il backend è sano. | risponde sul broker (`celery inspect ping`) | `media` |
| `beat` | `oilmill-backend` | Lancia i [compiti periodici](/manuale/installazione/esercizio/#compiti-periodici): pulizia dell'audit, scadenze SIAN, riconciliazione notturna, promemoria delle prenotazioni. Parte quando il backend è sano. | ha aggiornato il file della pianificazione negli ultimi 15 minuti | nessuno |
| `web` | `oilmill-web` (nginx) | L'interfaccia compilata e il manuale (`/manuale/`). Inoltra `/api/`, `/ws/`, `/admin/` e `/healthz` al backend e serve `/static/` e `/media/` dai volumi. Aggiunge gli header di sicurezza, con la Content-Security-Policy dell'interfaccia e, su `/api/`, quella che non lascia eseguire nulla (`default-src 'none'; frame-ancestors 'none'`). Scrive il log di accesso senza query string e con i token dei percorsi pubblici mascherati ([Log di accesso e token](/manuale/installazione/esercizio/#log-di-accesso-e-token)). Comprime le risposte (gzip), non lascia in cache `index.html` e tiene in cache per un anno i file di `/assets/`. Parte quando il backend è sano e riparte quando il backend viene ricreato. | nginx serve la pagina | `static`, `media` (sola lettura) |
| `socket-reader` | `oilmill-backend` | Solo con il profilo `scale`. Legge la [bilancia](/manuale/installazione/bilancia/) via TCP o seriale. Parte quando il backend è sano. | si è segnato vivo negli ultimi 5 minuti (ogni 30 secondi, anche con il backend giù). Se le pesate arrivano lo dice l'"ultimo contatto N min fa" della **Dashboard** | `scale_spool` |
| `forklift-daemon` | `oilmill-ingestion` | Solo con il profilo `forklift`. Segue il log del [muletto Extrim K54](/manuale/installazione/muletto/). Parte quando il backend è sano. | si è segnato vivo negli ultimi 5 minuti (a ogni giro), come la bilancia | `forklift_state`, più la cartella dell'host `OILMILL_FORKLIFT_LOG_DIR` in sola lettura |
| `caddy` | `oilmill-caddy:prod` (Caddy 2.11.9) | Solo con l'override `infra/https/compose.yml`, incluso nel valore predefinito di `COMPOSE_FILE`. Termina HTTPS davanti a `web`, ottiene e rinnova il certificato, rimanda l'HTTP su HTTPS. Vedi [HTTPS](/manuale/installazione/https/). | risponde la sua API di amministrazione, solo dall'interno del container | `caddy_data` (certificati e CA locale), `caddy_config` |

Le immagini costruite dal repository hanno il tag `OILMILL_IMAGE_TAG` (valore predefinito `prod`):
`oilmill-backend:prod`, `oilmill-web:prod`, `oilmill-ingestion:prod`. L'immagine di Caddy ha
sempre il tag `prod`.

`backend`, `worker`, `beat` e `socket-reader` usano la stessa immagine; i primi tre anche lo
stesso file d'ambiente (`.env`, oppure quello indicato da `OILMILL_ENV_FILE`). Il lettore della
bilancia riceve solo le sue variabili: niente database e niente `OILMILL_SECRET_KEY`. Backend, worker, beat, lettore
della bilancia e daemon del muletto girano come utente non root, con uid 1000. nginx gira come il
suo utente (uid 101) e ascolta sulla porta 8080 del container, pubblicata su `OILMILL_HTTP_PORT`;
Caddy come uid 1000, con la sola capability `NET_BIND_SERVICE` per le porte 80 e 443.

Backend, worker, beat, lettore della bilancia, daemon del muletto e nginx girano senza capability
(`cap_drop: [ALL]`) e senza poter acquisire privilegi (`no-new-privileges`). Un comando lanciato
come root in questi container ha quindi bisogno di `--cap-add` per la capability che usa, per
esempio `--cap-add CHOWN` per `chown` ([Muletto](/manuale/installazione/muletto/)). Postgres e
Redis partono come root e tengono le loro capability. Limiti di memoria (`mem_limit`):

| Servizio | Limite |
|---|---|
| `backend`, `worker` | 768 MB |
| `beat` | 256 MB |
| `socket-reader` | 192 MB |
| `forklift-daemon` | 128 MB |

Oltre il limite il kernel termina un processo del container; se è il processo principale, il
container riparte da solo (`restart: unless-stopped`). Il lettore della bilancia e il daemon del muletto girano con `init`
di Docker, che passa loro il segnale di stop: `docker compose stop` li ferma senza aspettare il
timeout.

Docker ruota i log dei container di `docker-compose.prod.yml`: al massimo `OILMILL_LOG_MAX_FILES`
file (valore predefinito 5) da `OILMILL_LOG_MAX_SIZE` (valore predefinito `10m`) ciascuno. L'override HTTPS non imposta
la rotazione per `caddy`.

## Cosa è esposto sulla rete

Il compose pubblica solo queste porte:

| Porta sull'host | Servizio | Chi deve raggiungerla |
|---|---|---|
| 443 TCP e UDP, più `OILMILL_HTTP_PORT` (valore predefinito 80) per il rimando su HTTPS, con l'override HTTPS | `caddy` | i browser della LAN: PC dell'ufficio, tablet, TV |
| `OILMILL_HTTP_PORT` (valore predefinito 80), TCP, senza l'override HTTPS | `web` | i browser della LAN |
| `OILMILL_SCALE_PORT` (valore predefinito 9001), TCP, solo con il profilo `scale` | `socket-reader` | solo l'indicatore della bilancia |

Con l'override HTTPS `web` non pubblica nessuna porta. Postgres, Redis e il backend (porta 8010)
restano sulla rete interna di Docker (`oilmill_default`).

Tutto passa da nginx. `OILMILL_NUM_PROXIES` conta i proxy davanti al backend, nginx compreso, e
vale per il backend e per nginx: `1` (valore predefinito) con nginx esposto direttamente, `2` con Caddy
davanti, che l'override imposta da solo. Con `1` nginx manda al backend il proprio schema in
`X-Forwarded-Proto`; con `2` inoltra quello ricevuto da Caddy.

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
  │ tablet       │── https://<nome>/ ─────▶│  caddy :443 ─▶ web :8080     │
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
- **Bilancia**: l'indicatore EGT/Extrim si collega al server sulla porta `OILMILL_SCALE_PORT`
  (valore predefinito 9001), oppure il server si collega all'indicatore, oppure un cavo seriale arriva al
  server. Ogni carico diventa una [pesata](/manuale/riferimento/glossario/).
- **Muletto Extrim K54**: il suo log deve trovarsi in una cartella del server, che il daemon legge.
- **Tablet e PC dell'ufficio**: un browser su `https://<nome>/` (in HTTP semplice
  `http://<nome>/`). Non serve installare nulla, tranne il certificato radice in modalità
  `internal` ([HTTPS](/manuale/installazione/https/)).
- **TV della coda**: un browser a schermo intero su `https://<nome>/public_queue`, senza login.
- **Accesso da internet**: non serve. Se il titolare vuole che i clienti vedano la coda da fuori,
  si espone solo la parte pubblica con un proxy separato ([Coda pubblica su internet](/manuale/installazione/coda-pubblica/)).

## Dati che escono dal server

L'installazione è on-prem, ma alcune funzioni mandano dati fuori dal server. Dillo al titolare:

| Funzione | Dove vanno i dati | Come spegnerla |
|---|---|---|
| Suggerimento degli indirizzi nella scheda cliente | quello che l'ufficio digita va a `nominatim.openstreetmap.org` (OpenStreetMap Foundation) | `OILMILL_ADDRESS_LOOKUP_ENABLED=false` |
| Email e SMS ai clienti | il server SMTP e il servizio SMS configurati nell'interfaccia, solo con il consenso del cliente | `OILMILL_OUTBOUND_MESSAGES_ENABLED=false` (spegne anche le notifiche push) |
| Notifiche push | i servizi push di Google, Mozilla, Apple e Microsoft, con titolo e testo generici | l'interruttore **Notifiche push** delle Regole amministrative, chiavi VAPID vuote, oppure `OILMILL_OUTBOUND_MESSAGES_ENABLED=false` |
| Certificato HTTPS in modalità `acme_dns` | il nome del dominio verso Let's Encrypt e il provider DNS | modalità `internal` |
| Accesso SSO | il provider SSO | `OILMILL_OIDC_ENABLED=false` (valore predefinito) |

Durante il build delle immagini servono invece Docker Hub, `ghcr.io`, `pypi.org` e il registro
npm ([Requisiti](/manuale/installazione/requisiti/)).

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
