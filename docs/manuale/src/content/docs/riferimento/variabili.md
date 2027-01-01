---
title: Variabili d'ambiente
description: Tutte le variabili d'ambiente dello stack di produzione, per gruppo, con obbligo, valore predefinito reale del codice ed effetto.
sidebar:
  order: 2
---

Le variabili dello stack di produzione (`docker-compose.prod.yml`, con l'override HTTPS
`infra/https/compose.yml`) si scrivono nel `.env`, che nasce da `.env.example`
([Configurazione](/manuale/installazione/configurazione/)). Il valore predefinito, nella colonna
«Predefinito», è quello del codice (`apps/backend/config/settings.py`, file di compose, comandi
di gestione, servizi dei dispositivi), cioè il valore usato se la variabile manca; dove `.env.example` propone un valore
diverso, è indicato nell'effetto.

I valori booleani accettano `true`, `1`, `yes`, `on` (vero) e qualsiasi altra cosa come falso;
`OILMILL_OIDC_ENABLED` accetta solo `true`.

## Stack

Le legge compose, dal `.env` della cartella da cui lo lanci (la radice del repository), e le
leggono anche `scripts/backup.sh` e `scripts/restore.sh`.

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `COMPOSE_FILE` | sì | `docker-compose.prod.yml:infra/https/compose.yml` in `.env.example` | File di compose, separati da `:`. In HTTP semplice `docker-compose.prod.yml`. Senza, compose usa `docker-compose.yml`, lo stack di sviluppo; gli script la leggono come `docker-compose.prod.yml` e si fermano se nomina `docker-compose.yml`. |
| `COMPOSE_PROFILES` | no | vuota | Profili dei dispositivi, separati da virgole: `scale` (lettore della bilancia), `forklift` (daemon del muletto). |
| `COMPOSE_PROJECT_NAME` | no | `oilmill` (il `name` di `docker-compose.prod.yml`) | Nome del progetto: prefisso di container, volumi e rete. Un altro nome solo per una copia di prova sullo stesso server. |
| `OILMILL_ENV_FILE` | no | `.env` | File d'ambiente dei servizi (`env_file`) e degli script di backup e ripristino. Per una copia di prova: impostala nella shell e scrivila anche nel file della copia ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#provare-il-ripristino-ogni-mese)). |
| `OILMILL_IMAGE_TAG` | no | `prod` | Tag delle immagini costruite (`oilmill-backend`, `oilmill-web`, `oilmill-ingestion`). Un tag nuovo a ogni aggiornamento tiene le immagini precedenti per tornare indietro. Non vale per `oilmill-caddy`, sempre `prod`. |
| `OILMILL_LOG_MAX_SIZE` | no | `10m` | Dimensione massima di un file di log di ogni container (driver `json-file` di Docker). |
| `OILMILL_LOG_MAX_FILES` | no | `5` | Numero di file di log tenuti per ogni container. L'override HTTPS non imposta la rotazione per `caddy`. |

## Segreti e database

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_SECRET_KEY` | sì | nessuno | Chiave di Django: firma sessioni e token, ricava il codice del primo avvio e l'impronta dei contatti della prenotazione. Vuota o uguale a `unsafe-dev-key` / `dev-secret-key`: il backend non parte. |
| `OILMILL_SECRET_KEY_FALLBACKS` | no | vuota | Chiavi precedenti, separate da virgole, ancora accettate durante un cambio di chiave. |
| `POSTGRES_DB` | sì | nessuno (`.env.example`: `oilmill`) | Nome del database. Il compose costruisce con esso `OILMILL_DATABASE_URL`. Mancante o vuota: compose si ferma con `set POSTGRES_DB in .env`. |
| `POSTGRES_USER` | sì | nessuno (`.env.example`: `oilmill`) | Utente del database. Mancante o vuota: compose si ferma. |
| `POSTGRES_PASSWORD` | sì | nessuno | Password del database. Postgres la legge solo alla creazione del volume. Va nell'URL del database: niente `@ : / # ? %`. Mancante o vuota: compose si ferma. |

## Indirizzi e proxy

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_ALLOWED_HOSTS` | sì | `localhost,127.0.0.1,[::1],backend` | Nomi accettati nell'header Host, separati da virgole: quelli usati dai browser. `localhost`, `127.0.0.1`, `[::1]` e `backend` (controllo di salute del container, lettore della bilancia, daemon del muletto) vengono sempre aggiunti, tranne con `*`. Anche questi nomi possono aprire i websocket. |
| `OILMILL_CSRF_TRUSTED_ORIGINS` | sì | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:5176,http://127.0.0.1:5176` (origini di sviluppo) | Origini (schema, nome, porta) ammesse per scritture e websocket. Serve con una porta diversa da 80 o con un proxy HTTPS. È anche la base dei link nei messaggi se manca `OILMILL_PUBLIC_BASE_URL`. |
| `OILMILL_PUBLIC_BASE_URL` | consigliata | vuota | Base assoluta dei QR della TV e delle ricevute e dei link nei messaggi; in https, senza `OILMILL_VAPID_SUBJECT`, anche il contatto dichiarato ai servizi push. Vuota: l'indirizzo della richiesta (per il worker, la prima origine CSRF). |
| `OILMILL_HTTP_PORT` | no | `80` | Porta pubblicata sull'host: da nginx in HTTP semplice, da Caddy per il rimando su HTTPS con l'override. |
| `OILMILL_NUM_PROXIES` | no | `0` nel codice; `1` nel compose | Proxy davanti al backend che aggiungono l'IP del client a `X-Forwarded-For`, nginx compreso. Il compose la passa al backend e a nginx con valore predefinito `1`; l'override HTTPS la fissa a `2` per tutti e due. Con `1` nginx manda il proprio schema in `X-Forwarded-Proto`; con `2` o più inoltra quello del proxy davanti. Sopra `1` solo se i browser non raggiungono nginx direttamente. |
| `OILMILL_CORS_ALLOWED_ORIGINS` | no | vuota | Solo se l'interfaccia è servita da un'altra origine. |

## HTTPS

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_SECURE_PROXY_SSL_HEADER` | no | `false` | Considera HTTPS le richieste con `X-Forwarded-Proto: https`. Con Caddy lo imposta l'override `infra/https/compose.yml` ([HTTPS](/manuale/installazione/https/)). |
| `OILMILL_SECURE_COOKIES` | no | `false` | Cookie di sessione e CSRF solo su HTTPS. Con Caddy lo imposta l'override. |
| `OILMILL_HSTS_SECONDS` | no | `0` | Durata dell'header HSTS. Inviato dal backend solo su richieste riconosciute come HTTPS. |

Con Caddy (override `infra/https/compose.yml`, blocco "HTTPS e notifiche push" di
`.env.example`); le legge il servizio `caddy`:

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_TLS_MODE` | sì, con l'override | `acme_dns` in `.env.example` | `acme_dns` (dominio e Let's Encrypt via DNS) oppure `internal` (CA locale). Senza, il compose si ferma con un errore. |
| `OILMILL_DOMAIN` | sì, con l'override | `frantoio.example.it` in `.env.example` | Il nome che i dispositivi aprono. In `internal` anche un nome della LAN o un IP. |
| `OILMILL_ACME_EMAIL` | solo `acme_dns` | vuota | Indirizzo per gli avvisi di Let's Encrypt. |
| `OILMILL_DNS_PROVIDER` | solo `acme_dns` | `cloudflare` | Il provider DNS del dominio. |
| `OILMILL_DNS_API_TOKEN` | solo `acme_dns` | vuota | Token API del provider DNS; per Cloudflare con il permesso Zone › DNS › Edit. |
| `OILMILL_CADDY_DNS_MODULE` | no | `github.com/caddy-dns/cloudflare`, con la versione fissata in `infra/https/Dockerfile` | Il modulo DNS compilato nell'immagine di Caddy, per un provider diverso da Cloudflare. |

L'override fissa per il backend `OILMILL_SECURE_PROXY_SSL_HEADER=true`,
`OILMILL_SECURE_COOKIES=true` e `OILMILL_NUM_PROXIES=2`, e per nginx `OILMILL_NUM_PROXIES=2`.
Vedi [HTTPS](/manuale/installazione/https/).

## Sessioni e login

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_SESSION_DAYS` | no | `30` | Giorni di validità di una sessione con password, rinnovati a ogni richiesta. |
| `OILMILL_THROTTLE_LOGIN` | no | `10/min` | Tentativi di login per IP (API e admin di Django), anche con una sessione aperta. |
| `OILMILL_LOGIN_MAX_FAILURES` | no | `10` | Password sbagliate per utente e IP in 15 minuti. |
| `OILMILL_LOGIN_MAX_FAILURES_TOTAL` | no | `50` | Password sbagliate per utente da qualsiasi IP in 15 minuti; si azzera con `unlock_login`. |
| `OILMILL_THROTTLE_PUBLIC_READ` | no | `120/min` | Letture anonime per IP senza un limite proprio: coda pubblica, link delle ricevute, nome e logo del frantoio, comuni ISTAT. Le sessioni e i dispositivi non contano. |
| `OILMILL_THROTTLE_PUBLIC_UNLOCK` | no | `10/min` | Tentativi per IP sulle pagine pubbliche: sblocco del nome, PIN dell'area cliente, verifica del codice e annullamento di una prenotazione. |
| `OILMILL_THROTTLE_SSO` | no | `30/min` | Avvii e ritorni dell'accesso SSO per IP. |
| `OILMILL_LOGOUT_REDIRECT_URL` | no | `/` | Pagina dopo l'uscita dall'admin di Django. |

## Prenotazione online

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_THROTTLE_PUBLIC_BOOKING` | no | `10/hour` | Richieste e reinvii del codice per IP. |
| `OILMILL_THROTTLE_PUBLIC_BOOKING_READ` | no | `120/min` | Letture pubbliche della prenotazione per IP. |
| `OILMILL_BOOKING_VERIFICATIONS_PER_DAY` | no | `300` | Codici di verifica inviati in un giorno, a tutti i contatti. |
| `OILMILL_BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY` | no | `6` | Codici inviati in un giorno a un contatto. Oltre uno dei limiti la prenotazione aspetta l'ufficio. |

## Dati verso terzi e messaggi in uscita

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_ADDRESS_LOOKUP_ENABLED` | no | `true` | Suggerimento degli indirizzi della scheda cliente, con i dati digitati inviati a `nominatim.openstreetmap.org`. `false`: `GET /api/v1/address/suggestions/` risponde 404 con il codice `address_lookup_disabled`, non esce niente e nella scheda cliente il campo **Cerca indirizzo** sparisce: l'indirizzo si scrive nei suoi campi. La ricerca è solo del personale d'ufficio: per Tablet, Mulettista e Visualizzatore risponde 403 (`permission_denied`), con la variabile accesa o spenta. |
| `OILMILL_OUTBOUND_MESSAGES_ENABLED` | no | `true` | Email e SMS degli avvisi (partite e prenotazioni) e notifiche push. `false`: un avviso finisce non inviato con il codice `channel_disabled`, la chiave privata VAPID viene ignorata, non parte niente. Per le copie ripristinate e gli stack di prova. |

## Dispositivi

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_SCALE_DEVICE_TOKEN` | con la bilancia | vuota | Chiave del lettore della bilancia (almeno 24 caratteri). Registrata a ogni avvio da `ensure_device_tokens`. Vuota o assente: il token già emesso viene revocato e il dispositivo risulta disattivato. |
| `OILMILL_FORKLIFT_DEVICE_TOKEN` | con il muletto | vuota | Chiave del daemon del muletto. Vuota o assente: come sopra. |
| `OILMILL_TEMPERATURE_DEVICE_TOKEN` | no | vuota | Chiave delle sonde di temperatura della molitura (`POST /api/v1/quality/temperature-readings/ingest/`). Vuota o assente: come sopra. |
| `OILMILL_SCALE_PORT` | no | `9001` | Porta del server pubblicata per il lettore (profilo `scale`), a cui si collega l'indicatore in modalità server TCP. Nel container il lettore ascolta sempre sulla 9001 (`SCALE_LISTEN_PORT`), qualunque sia la **Porta TCP** della pagina **Configurazione bilancia**, che vale solo in modalità client TCP. |
| `OILMILL_SCALE_ALLOWED_IPS` | con la bilancia in modalità server TCP | vuota | IP ammessi a collegarsi al lettore, separati da virgole; `*` = qualsiasi. Vuota in produzione: tutte le connessioni rifiutate. |
| `OILMILL_SCALE_ZERO_BAND_KG` | no | `2.0` | Sotto questo peso, in kg, la piattaforma è vuota e il lettore si riarma. |
| `OILMILL_SCALE_MAX_CONNECTIONS` | no | `4` | Connessioni aperte insieme al lettore in modalità server TCP. Una in più viene chiusa subito e il log scrive `Connection from <ip> closed: 4 already open`. L'indicatore ne tiene una sola. |
| `OILMILL_SCALE_IDLE_TIMEOUT_SECONDS` | no | `300` | Secondi senza dati dopo i quali il lettore chiude una connessione, in modalità server e client TCP. `0`: mai, per un indicatore che trasmette solo su richiesta. |
| `OILMILL_FORKLIFT_LOG_DIR` | no | `./data/forklift` | Cartella dell'host con `extrim.log`, montata in sola lettura nel daemon (profilo `forklift`). Il file deve essere leggibile dall'uid 1000. |

`OILMILL_PLANT_DEVICE_TOKEN` non esiste più: il backend la ignora, non emette un token per il
gateway dell'impianto e revoca quello emesso da una versione precedente.

## Notifiche push

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_VAPID_PUBLIC_KEY` | no | vuota | Chiave pubblica VAPID, data al browser. |
| `OILMILL_VAPID_PRIVATE_KEY` | no | vuota | Chiave privata VAPID. Vuota: nessuna notifica push. |
| `OILMILL_PUSH_ALLOWED_HOSTS` | no | `fcm.googleapis.com,updates.push.services.mozilla.com,*.push.services.mozilla.com,web.push.apple.com,*.push.apple.com,*.notify.windows.com` | Servizi push a cui il server consegna; `*.dominio` per i sottodomini. Difesa contro le richieste verso indirizzi arbitrari: di norma non si cambia. |
| `OILMILL_THROTTLE_PUSH_TEST` | no | `6/min` | Prove di notifica (**Invia prova**) per utente. |
| `OILMILL_THROTTLE_PUSH_SUBSCRIBE` | no | `30/hour` | Attivazioni delle notifiche per utente. |
| `OILMILL_VAPID_SUBJECT` | no | vuota (anche in `.env.example`): l'indirizzo https del sito, da `OILMILL_PUBLIC_BASE_URL` o dalla prima origine https di `OILMILL_CSRF_TRUSTED_ORIGINS`; senza nessuno dei due `mailto:admin@example.com` | Contatto dichiarato ai servizi push, `mailto:<indirizzo>` o `https://<sito>`: scritta, vale al posto dell'indirizzo del sito. Apple rifiuta un dominio di esempio (avviso `oilmill.W002`); un valore che non comincia con `mailto:` o `https://` lo rifiutano tutti (`oilmill.W003`). Le notifiche push funzionano solo in HTTPS. |

## SSO

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_OIDC_ENABLED` | no | `false` | Interruttore dell'installazione. Diverso da `true`: endpoint OIDC a 404 e pulsante SSO nascosto. |
| `OILMILL_OIDC_ISSUER` | no | vuota | Se impostata, `configure_sso` scrive a ogni avvio le impostazioni SSO da queste variabili. Vuota: SSO configurato dalla scheda **Impostazioni SSO**. |
| `OILMILL_OIDC_CLIENT_ID` | con l'issuer | vuota | Client ID presso il provider. |
| `OILMILL_OIDC_CLIENT_SECRET` | con l'issuer | vuota | Segreto del client. Il segreto pubblico di sviluppo è rifiutato. |
| `OILMILL_OIDC_CALLBACK_URL` | no | vuota | Redirect URI registrato presso il provider. Vuota: `/api/v1/auth/oidc/callback/` sull'indirizzo in uso. |
| `OILMILL_OIDC_SCOPES` | no | `openid email profile groups` | Scope richiesti; deve contenere `openid`. |
| `OILMILL_OIDC_GROUPS_CLAIM` | no | `groups` | Claim con i gruppi (massimo 64 caratteri). |
| `OILMILL_OIDC_ROLE_MAP` | no | `{}` | JSON ruolo → gruppi. Ruoli: `superuser`, `admin`, `office`, `tablet`, `forklift`, `viewer`. |
| `OILMILL_OIDC_DEFAULT_ROLE` | no | vuota | Ruolo di chi non è in un gruppo mappato: `viewer`, `forklift`, `tablet` o `office`. Vuota: accesso negato. |
| `OILMILL_OIDC_ALLOW_LOCAL_LOGIN` | no | `true` | `false`: solo SSO; la password resta ai superuser. |
| `OILMILL_OIDC_AUTO_CREATE_USERS` | no | `true` | Crea l'account al primo accesso SSO. |
| `OILMILL_OIDC_LOGIN_REDIRECT_URL` | no | `/` | Pagina dopo l'accesso SSO; solo un percorso dell'applicazione. |
| `OILMILL_SSO_SESSION_HOURS` | no | `12` | Ore dopo l'accesso SSO in cui la sessione finisce. |
| `OILMILL_OIDC_ALLOW_INSECURE_ISSUER` | no | `false` | `true`: accetta un provider in `http://` su una LAN fidata. |
| `OILMILL_OIDC_HTTP_TIMEOUT_SECONDS` | no | `10` | Timeout delle chiamate del backend al provider. |
| `OILMILL_OIDC_BACKCHANNEL_URL` | no | vuota | Solo sviluppo: con debug spento viene ignorata e il log lo segnala. Non impostarla. |

## Archivio, offline e log

| Variabile | Obbligatoria | Predefinito | Effetto |
|---|---|---|---|
| `OILMILL_PROTECTED_FILE_MAX_BYTES` | no | `10485760` (10 MiB) | File più grande dell'archivio protetto (certificati, XML e ricevute SdI, FIR, documenti HACCP). nginx rifiuta prima le richieste oltre 11 MB (`client_max_body_size 11m` in `apps/web-ui/nginx/default.conf`, nell'immagine): per alzarlo va cambiato anche quello. |
| `OILMILL_OFFLINE_MAX_AGE_HOURS` | no | `48` | Quanto indietro può andare l'ora di un'operazione della coda fatta offline. L'interfaccia conserva le operazioni 48 ore in ogni caso: lascia il valore predefinito. |
| `OILMILL_IDEMPOTENCY_TTL_HOURS` | no | `72` | Ore di conservazione delle chiavi delle operazioni offline. Deve superare `OILMILL_OFFLINE_MAX_AGE_HOURS`, altrimenti il backend non parte. |
| `OILMILL_LOG_LEVEL` | no | `INFO` | Livello dei log del programma (logger `oilmill`). Django resta a `WARNING`, Celery a `INFO`. |

## Fissate dal compose

Queste variabili sono scritte nel blocco `environment` dei file di compose, che ha la precedenza
sul `.env`: impostarle nel `.env` non ha effetto.

| Variabile | Valore | Servizi | Effetto |
|---|---|---|---|
| `OILMILL_DEBUG` | `false` | backend, worker, beat, socket-reader | Debug spento. Con debug spento il backend rifiuta chiavi e segreti di sviluppo, l'API risponde solo in JSON (niente pagine HTML dell'API navigabile) e `/media/` lo serve solo nginx, dal volume. |
| `OILMILL_ENABLE_DEBUG_ENDPOINTS` | `false` | backend, worker, beat | Strumenti di sviluppo (`oilmill_dev`, pagina **Debug**). Con `true` e debug spento il backend non parte; l'immagine non contiene comunque l'app. |
| `OILMILL_USE_X_FORWARDED_HOST` | `true` | backend, worker, beat | Usa l'host inoltrato da nginx per i link assoluti. Valore predefinito del codice: `false`. |
| `OILMILL_DATABASE_URL` | `postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}` | backend, worker, beat | Database. Valore predefinito del codice: `postgresql://oilmill:oilmill@localhost:5432/oilmill`. |
| `OILMILL_REDIS_URL` | `redis://redis:6379/0` | backend, worker, beat | Redis per Celery, websocket e cache. Valore predefinito del codice: `redis://localhost:6379/0`. |
| `OILMILL_SECURE_PROXY_SSL_HEADER`, `OILMILL_SECURE_COOKIES` | `true` | backend, solo con l'override HTTPS | Vedi [HTTPS](/manuale/riferimento/variabili/#https). |
| `OILMILL_NUM_PROXIES` | `2` | backend e web, solo con l'override HTTPS | Senza l'override vale quella del `.env`, valore predefinito `1`. |
| `SCALE_LISTEN_PORT` | `9001` | socket-reader | Porta su cui il lettore ascolta nel container in modalità server TCP, pubblicata su `OILMILL_SCALE_PORT`. Prevale sulla **Porta TCP** della pagina. |
| `SCALE_ALLOWED_IPS` | `${OILMILL_SCALE_ALLOWED_IPS}` | socket-reader | Vedi `OILMILL_SCALE_ALLOWED_IPS`. |
| `SCALE_DEVICE_TOKEN` | `${OILMILL_SCALE_DEVICE_TOKEN}` | socket-reader | Chiave con cui il lettore chiama il backend. |
| `SCALE_ZERO_BAND_KG` | `${OILMILL_SCALE_ZERO_BAND_KG:-2.0}` | socket-reader | Vedi `OILMILL_SCALE_ZERO_BAND_KG`. |
| `SCALE_MAX_CONNECTIONS` | `${OILMILL_SCALE_MAX_CONNECTIONS:-4}` | socket-reader | Vedi `OILMILL_SCALE_MAX_CONNECTIONS`. |
| `SCALE_IDLE_TIMEOUT_SECONDS` | `${OILMILL_SCALE_IDLE_TIMEOUT_SECONDS:-300}` | socket-reader | Vedi `OILMILL_SCALE_IDLE_TIMEOUT_SECONDS`. |
| `BACKEND_URL` | `http://backend:8010/api/v1` (lettore), `http://backend:8010` (muletto) | socket-reader, forklift-daemon | Indirizzo interno del backend. |
| `SCALE_SPOOL_PATH` | `/var/lib/oilmill/scale-spool.jsonl` | socket-reader | Spool delle pesate, sul volume `scale_spool`. |
| `INGEST_DEVICE_TOKEN` | `${OILMILL_FORKLIFT_DEVICE_TOKEN}` | forklift-daemon | Chiave con cui il daemon chiama il backend. |
| `FORKLIFT_LOG_PATH` | `/data/forklift/extrim.log` | forklift-daemon | Il log seguito. |
| `INGEST_STATE_FILE` | `/data/state/forklift_offset.json` | forklift-daemon | Posizione nel log, sul volume `forklift_state`. |

## Variabili dei servizi non esposte

Il codice dei dispositivi legge anche queste variabili, che il compose non imposta: valgono i
valori predefiniti. Per cambiarle va aggiunto il blocco `environment` del servizio in un override.

| Variabile | Predefinito | Servizio | Effetto |
|---|---|---|---|
| `SCALE_TRANSPORT`, `SCALE_HOST`, `SCALE_PORT`, `SCALE_LISTEN_HOST`, `SCALE_SERIAL_PORT`, `SCALE_BAUDRATE`, `SCALE_PARITY`, `SCALE_DATA_BITS`, `SCALE_STOP_BITS` | `tcp_listen`, vuota, `9001`, `0.0.0.0`, vuota, `9600`, `N`, `8`, `1` | socket-reader | Usate solo per un campo vuoto della pagina **Configurazione bilancia**, o se il backend non fornisce la configurazione all'avvio (15 tentativi ogni 4 secondi). |
| `SCALE_DEAD_LETTER_PATH` | `scale-rejected.jsonl` nella cartella dello spool | socket-reader | File delle pesate rifiutate. |
| `INGEST_POLL_SECONDS` | `2` | forklift-daemon | Ogni quanti secondi il daemon guarda il log. |
| `INGEST_BATCH_SIZE` | `100` | forklift-daemon | Righe inviate per blocco, da 1 a 500: un valore più alto vale 500, il massimo che il backend accetta in una richiesta. |

## Variabili degli strumenti

Non vanno nel `.env`: si impostano sulla riga di comando o nel cron.

| Variabile | Strumento | Effetto |
|---|---|---|
| `OILMILL_BACKUP_PASSPHRASE_FILE` | `scripts/backup.sh`, `scripts/restore.sh` | Obbligatoria: file con la passphrase di gpg. |
| `OILMILL_BACKUP_KEEP_DAYS` | `scripts/backup.sh` | Giorni dopo i quali i backup `oilmill-*.tar.gpg` della cartella di destinazione vengono cancellati. Valore predefinito `30`; `0` li tiene tutti. |
| `OILMILL_BACKUP_VERIFY_RESTORE` | `scripts/backup.sh` | Con `1` il dump viene caricato in un database temporaneo dello stesso Postgres, poi cancellato ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#verificare-che-il-dump-si-ricarichi)). Valore predefinito `0`. |
| `OILMILL_ENV_FILE` | `scripts/backup.sh`, `scripts/restore.sh` | File d'ambiente dello stack su cui lavorare. Valore predefinito: `.env` nella radice del repository. |
| `OILMILL_MIGRATE_PASSWORD` | `scripts/migrate_customers.py` | Password dell'account, solo per esecuzioni non presidiate; senza, viene chiesta al prompt. |
| `OILMILL_SUPERUSER_USERNAME`, `OILMILL_SUPERUSER_PASSWORD` | `manage.py ensure_superuser` | Credenziali se mancano `--username` e `--password`. Le usano gli stack di sviluppo ed E2E: in produzione non metterle nel `.env`. |

La sintassi dei comandi e degli script è in [Comandi](/manuale/riferimento/comandi/).
