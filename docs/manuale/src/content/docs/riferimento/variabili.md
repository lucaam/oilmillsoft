---
title: Variabili d'ambiente
description: Tutte le variabili d'ambiente dello stack di produzione, per gruppo, con obbligo, default reale del codice ed effetto.
sidebar:
  order: 2
---

Le variabili dello stack di produzione (`docker-compose.prod.yml`) si scrivono nel `.env`, che
nasce da `.env.example` ([Configurazione](/manuale/installazione/configurazione/)). Il **default**
è quello del codice (`apps/backend/config/settings.py`, comandi di gestione, servizi dei
dispositivi), cioè il valore usato se la variabile manca; dove `.env.example` propone un valore
diverso, è indicato nell'effetto.

I valori booleani accettano `true`, `1`, `yes`, `on` (vero) e qualsiasi altra cosa come falso;
`OILMILL_OIDC_ENABLED` accetta solo `true`.

## Segreti e database

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_SECRET_KEY` | sì | nessuno | Chiave di Django: firma sessioni e token, ricava il codice del primo avvio e l'impronta dei contatti della prenotazione. Vuota o uguale a `unsafe-dev-key` / `dev-secret-key`: il backend non parte. |
| `OILMILL_SECRET_KEY_FALLBACKS` | no | vuota | Chiavi precedenti, separate da virgole, ancora accettate durante un cambio di chiave. |
| `POSTGRES_DB` | sì | nessuno (`.env.example`: `oilmill`) | Nome del database. Il compose costruisce con esso `OILMILL_DATABASE_URL`. |
| `POSTGRES_USER` | sì | nessuno (`.env.example`: `oilmill`) | Utente del database. |
| `POSTGRES_PASSWORD` | sì | nessuno | Password del database. Postgres la legge solo alla creazione del volume. Va nell'URL del database: niente `@ : / # ? %`. |

## Indirizzi e proxy

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_ALLOWED_HOSTS` | sì | `localhost,127.0.0.1,backend` | Nomi accettati nell'header Host, separati da virgole. Deve contenere i nomi usati dai browser, `backend` (lettore della bilancia, daemon del muletto) e `127.0.0.1` (controllo di salute del container). Anche questi nomi possono aprire i websocket. `.env.example` propone `frantoio.example.it,backend`, senza `127.0.0.1`. |
| `OILMILL_CSRF_TRUSTED_ORIGINS` | sì | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:5176,http://127.0.0.1:5176` (origini di sviluppo) | Origini (schema, nome, porta) ammesse per scritture e websocket. Serve con una porta diversa da 80 o con un proxy HTTPS. È anche la base dei link nei messaggi se manca `OILMILL_PUBLIC_BASE_URL`. |
| `OILMILL_PUBLIC_BASE_URL` | consigliata | vuota | Base assoluta dei QR della TV e delle ricevute e dei link nei messaggi. Vuota: l'indirizzo della richiesta (per il worker, la prima origine CSRF). |
| `OILMILL_HTTP_PORT` | no | `80` | Porta pubblicata da nginx sull'host. |
| `OILMILL_CORS_ALLOWED_ORIGINS` | no | vuota | Solo se l'interfaccia è servita da un'altra origine. Non è in `.env.example`. |

## HTTPS

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_SECURE_PROXY_SSL_HEADER` | no | `false` | Considera HTTPS le richieste con `X-Forwarded-Proto: https`. Con Caddy lo imposta l'override `infra/https/compose.yml` ([HTTPS](/manuale/installazione/https/)). |
| `OILMILL_SECURE_COOKIES` | no | `false` | Cookie di sessione e CSRF solo su HTTPS. |
| `OILMILL_HSTS_SECONDS` | no | `0` | Durata dell'header HSTS. Inviato solo su richieste riconosciute come HTTPS. |

Con Caddy (override `infra/https/compose.yml`, blocco "HTTPS e notifiche push" di
`.env.example`); le legge il servizio `caddy`:

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_TLS_MODE` | sì, con l'override | `acme_dns` in `.env.example` | `acme_dns` (dominio e Let's Encrypt via DNS) oppure `internal` (CA locale). Senza, il compose si ferma con un errore. |
| `OILMILL_DOMAIN` | sì, con l'override | `frantoio.example.it` in `.env.example` | Il nome che i dispositivi aprono. In `internal` anche un nome della LAN o un IP. |
| `OILMILL_ACME_EMAIL` | solo `acme_dns` | vuota | Indirizzo per gli avvisi di Let's Encrypt. |
| `OILMILL_DNS_PROVIDER` | solo `acme_dns` | `cloudflare` | Il provider DNS del dominio. |
| `OILMILL_DNS_API_TOKEN` | solo `acme_dns` | vuota | Token API del provider DNS; per Cloudflare con il permesso Zone › DNS › Edit. |
| `OILMILL_CADDY_DNS_MODULE` | no | `github.com/caddy-dns/cloudflare@v0.2.4` | Il modulo DNS compilato nell'immagine di Caddy, per un provider diverso da Cloudflare. |

L'override fissa per il backend `OILMILL_SECURE_PROXY_SSL_HEADER=true`,
`OILMILL_SECURE_COOKIES=true` e `OILMILL_NUM_PROXIES=2`. Vedi [HTTPS](/manuale/installazione/https/).

## Sessioni e login

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_SESSION_DAYS` | no | `30` | Giorni di validità di una sessione con password, rinnovati a ogni richiesta. Non è in `.env.example` né in `ENV_CONFIG.md`. |
| `OILMILL_THROTTLE_LOGIN` | no | `10/min` | Tentativi di login per IP (API e admin di Django), anche con una sessione aperta. |
| `OILMILL_LOGIN_MAX_FAILURES` | no | `10` | Password sbagliate per utente e IP in 15 minuti. |
| `OILMILL_LOGIN_MAX_FAILURES_TOTAL` | no | `50` | Password sbagliate per utente da qualsiasi IP in 15 minuti; si azzera con `unlock_login`. |
| `OILMILL_THROTTLE_PUBLIC_UNLOCK` | no | `10/min` | Tentativi per IP di sblocco del nome sulle pagine pubbliche. |
| `OILMILL_THROTTLE_SSO` | no | `30/min` | Avvii e ritorni dell'accesso SSO per IP. Non è in `.env.example`. |
| `OILMILL_LOGOUT_REDIRECT_URL` | no | `/` | Pagina dopo l'uscita dall'admin di Django. Non documentata altrove. |

## Prenotazione online

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_THROTTLE_PUBLIC_BOOKING` | no | `10/hour` | Richieste e reinvii del codice per IP. |
| `OILMILL_THROTTLE_PUBLIC_BOOKING_READ` | no | `120/min` | Letture pubbliche della prenotazione per IP. |
| `OILMILL_BOOKING_VERIFICATIONS_PER_DAY` | no | `300` | Codici di verifica inviati in un giorno, a tutti i contatti. |
| `OILMILL_BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY` | no | `6` | Codici inviati in un giorno a un contatto. Oltre uno dei limiti la prenotazione aspetta l'ufficio. |

## Dispositivi

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_SCALE_DEVICE_TOKEN` | con la bilancia | vuota | Chiave del lettore della bilancia (almeno 24 caratteri). Registrata a ogni avvio da `ensure_device_tokens`; vuota: dispositivo lasciato com'era. |
| `OILMILL_FORKLIFT_DEVICE_TOKEN` | con il muletto | vuota | Chiave del daemon del muletto. |
| `OILMILL_TEMPERATURE_DEVICE_TOKEN` | no | vuota | Chiave delle sonde di temperatura della molitura (`POST /api/v1/quality/temperature-readings/ingest/`). |
| `OILMILL_PLANT_DEVICE_TOKEN` | no | vuota | Chiave del gateway dell'impianto. Il token viene creato, ma oggi non esiste un endpoint che lo usi. |
| `OILMILL_SCALE_PORT` | no | `9001` | Porta TCP pubblicata per il lettore (`--profile scale`), uguale dentro e fuori dal container. Deve coincidere con **Porta TCP** della pagina **Configurazione bilancia**. |
| `OILMILL_SCALE_ALLOWED_IPS` | con la bilancia in modalità server TCP | vuota | IP ammessi a collegarsi al lettore, separati da virgole; `*` = qualsiasi. Vuota in produzione: tutte le connessioni rifiutate. |
| `OILMILL_FORKLIFT_LOG_DIR` | no | `./data/forklift` | Cartella dell'host con `extrim.log`, montata in sola lettura nel daemon (`--profile forklift`). |

## Notifiche push

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_VAPID_PUBLIC_KEY` | no | vuota | Chiave pubblica VAPID, data al browser. |
| `OILMILL_VAPID_PRIVATE_KEY` | no | vuota | Chiave privata VAPID. Vuota: nessuna notifica push. |
| `OILMILL_VAPID_SUBJECT` | no | `mailto:admin@example.com` | Contatto dichiarato ai servizi push. Funzionano solo in HTTPS. |

## SSO

| Variabile | Obbligatoria | Default | Effetto |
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
| `OILMILL_OIDC_LOGIN_REDIRECT_URL` | no | `/` | Pagina dopo l'accesso SSO; solo un percorso dell'applicazione. Non è in `.env.example`. |
| `OILMILL_SSO_SESSION_HOURS` | no | `12` | Ore dopo l'accesso SSO in cui la sessione finisce. |
| `OILMILL_OIDC_ALLOW_INSECURE_ISSUER` | no | `false` | `true`: accetta un provider in `http://` su una LAN fidata. |
| `OILMILL_OIDC_HTTP_TIMEOUT_SECONDS` | no | `10` | Timeout delle chiamate del backend al provider. Non è in `.env.example`. |
| `OILMILL_OIDC_BACKCHANNEL_URL` | no | vuota | Solo sviluppo: con debug spento viene ignorata e il log lo segnala. Non impostarla. |

## Archivio, offline e log

| Variabile | Obbligatoria | Default | Effetto |
|---|---|---|---|
| `OILMILL_PROTECTED_FILE_MAX_BYTES` | no | `10485760` (10 MiB) | File più grande dell'archivio protetto (certificati, XML e ricevute SdI, FIR, documenti HACCP). nginx rifiuta prima le richieste oltre 11 MB (`client_max_body_size 11m` in `apps/web-ui/nginx/default.conf`, nell'immagine): per alzarlo va cambiato anche quello. Non è in `.env.example`. |
| `OILMILL_OFFLINE_MAX_AGE_HOURS` | no | `48` | Quanto indietro può andare l'ora di un'operazione della coda fatta offline. L'interfaccia conserva le operazioni 48 ore in ogni caso: lascia il default. |
| `OILMILL_IDEMPOTENCY_TTL_HOURS` | no | `72` | Ore di conservazione delle chiavi delle operazioni offline. Deve superare `OILMILL_OFFLINE_MAX_AGE_HOURS`, altrimenti il backend non parte. |
| `OILMILL_LOG_LEVEL` | no | `INFO` | Livello dei log del programma (logger `oilmill`). Django resta a `WARNING`, Celery a `INFO`. |

## Fissate dal compose

Queste variabili sono scritte nel blocco `environment` di `docker-compose.prod.yml`, che ha la
precedenza sul `.env`: impostarle nel `.env` non ha effetto.

| Variabile | Valore | Servizi | Effetto |
|---|---|---|---|
| `OILMILL_DEBUG` | `false` | backend, worker, beat, socket-reader | Debug spento. Con debug spento il backend rifiuta chiavi e segreti di sviluppo. |
| `OILMILL_ENABLE_DEBUG_ENDPOINTS` | `false` | idem | Strumenti di sviluppo (`oilmill_dev`, pagina **Debug**). Con `true` e debug spento il backend non parte; l'immagine non contiene comunque l'app. |
| `OILMILL_NUM_PROXIES` | `1` | idem | Proxy di fiducia che aggiungono l'IP del client a `X-Forwarded-For` (nginx). Default del codice: `0`. |
| `OILMILL_USE_X_FORWARDED_HOST` | `true` | idem | Usa l'host inoltrato da nginx per i link assoluti. Default del codice: `false`. |
| `OILMILL_DATABASE_URL` | `postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}` | idem | Database. Default del codice: `postgresql://oilmill:oilmill@localhost:5432/oilmill`. |
| `OILMILL_REDIS_URL` | `redis://redis:6379/0` | idem | Redis per Celery, websocket e cache. Default del codice: `redis://localhost:6379/0`. |
| `SCALE_HOST` | `0.0.0.0` | socket-reader | Il lettore la usa come indirizzo della bilancia in modalità client TCP, se la pagina non ne indica uno. |
| `SCALE_PORT` | `${OILMILL_SCALE_PORT:-9001}` | socket-reader | Porta usata solo se il backend non risponde all'avvio del lettore; altrimenti vale **Porta TCP** della pagina. |
| `SCALE_ALLOWED_IPS` | `${OILMILL_SCALE_ALLOWED_IPS}` | socket-reader | Vedi `OILMILL_SCALE_ALLOWED_IPS`. |
| `SCALE_DEVICE_TOKEN` | `${OILMILL_SCALE_DEVICE_TOKEN}` | socket-reader | Chiave con cui il lettore chiama il backend. |
| `BACKEND_URL` | `http://backend:8010/api/v1` (lettore), `http://backend:8010` (muletto) | socket-reader, forklift-daemon | Indirizzo interno del backend. |
| `SCALE_SPOOL_PATH` | `/var/lib/oilmill/scale-spool.jsonl` | socket-reader | Spool delle pesate, sul volume `scale_spool`. |
| `INGEST_DEVICE_TOKEN` | `${OILMILL_FORKLIFT_DEVICE_TOKEN}` | forklift-daemon | Chiave con cui il daemon chiama il backend. |
| `FORKLIFT_LOG_PATH` | `/data/forklift/extrim.log` | forklift-daemon | Il log seguito. |
| `INGEST_STATE_FILE` | `/data/state/forklift_offset.json` | forklift-daemon | Posizione nel log, sul volume `forklift_state`. |

## Variabili dei servizi non esposte

Il codice dei dispositivi legge anche queste variabili, che il compose non imposta: valgono i
default. Per cambiarle va modificato il blocco `environment` del servizio.

| Variabile | Default | Servizio | Effetto |
|---|---|---|---|
| `SCALE_ZERO_BAND_KG` | `2.0` | socket-reader | Sotto questo peso la piattaforma è vuota e il lettore si riarma. |
| `SCALE_TRANSPORT`, `SCALE_LISTEN_HOST`, `SCALE_SERIAL_PORT`, `SCALE_BAUDRATE`, `SCALE_PARITY`, `SCALE_DATA_BITS`, `SCALE_STOP_BITS` | `tcp_listen`, `0.0.0.0`, vuota, `9600`, `N`, `8`, `1` | socket-reader | Usate solo se il backend non fornisce la configurazione della bilancia all'avvio (15 tentativi ogni 4 secondi). |
| `SCALE_DEAD_LETTER_PATH` | `scale-rejected.jsonl` nella cartella dello spool | socket-reader | File delle pesate rifiutate. |
| `INGEST_POLL_SECONDS` | `2` | forklift-daemon | Ogni quanti secondi il daemon guarda il log. |
| `INGEST_BATCH_SIZE` | `100` | forklift-daemon | Righe inviate per blocco. |

## Variabili degli strumenti

Non vanno nel `.env`: si impostano sulla riga di comando o nel cron.

| Variabile | Strumento | Effetto |
|---|---|---|
| `OILMILL_BACKUP_PASSPHRASE_FILE` | `scripts/backup.sh`, `scripts/restore.sh` | Obbligatoria: file con la passphrase di gpg. |
| `OILMILL_MIGRATE_PASSWORD` | `scripts/migrate_customers.py` | Password dell'account, solo per esecuzioni non presidiate; senza, viene chiesta al prompt. |
| `OILMILL_SUPERUSER_USERNAME`, `OILMILL_SUPERUSER_PASSWORD` | `manage.py ensure_superuser` | Credenziali se mancano `--username` e `--password`. |

La sintassi dei comandi e degli script è in [Comandi](/manuale/riferimento/comandi/).
