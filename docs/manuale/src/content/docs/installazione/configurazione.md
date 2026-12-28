---
title: Configurazione
description: Il file .env di produzione spiegato per gruppi, con i valori obbligatori e come applicare una modifica.
sidebar:
  order: 4
---

Il `.env` nella radice del repository configura lo stack di produzione. Il modello è
`.env.example`. Compose lo usa in due modi: per sostituire le variabili del file
`docker-compose.prod.yml` (`--env-file .env`) e come ambiente dei container `backend`, `worker`,
`beat` e `socket-reader` (`env_file: .env`).

Questa pagina spiega cosa mettere in ogni gruppo. L'elenco completo, con i default veri del
codice, è in [Variabili d'ambiente](/manuale/riferimento/variabili/).

:::danger
Il `.env` contiene la chiave segreta, la password del database e le chiavi dei dispositivi.
Tienilo con permessi `600`, fuori dal controllo di versione, e conservane una copia cifrata
insieme ai backup ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/)).
:::

## Segreti e database (obbligatori)

| Variabile | Cosa mettere |
|---|---|
| `OILMILL_SECRET_KEY` | Una chiave casuale lunga: `python3 -c "import secrets; print(secrets.token_urlsafe(50))"`. Vuota, o uguale a una chiave di sviluppo, e il backend non parte. |
| `OILMILL_SECRET_KEY_FALLBACKS` | Vuota. Serve solo durante il cambio della chiave (sotto). |
| `POSTGRES_DB`, `POSTGRES_USER` | `oilmill`, come nel modello. |
| `POSTGRES_PASSWORD` | Una password casuale: `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`. |

La password del database entra nell'indirizzo `postgresql://utente:password@postgres:5432/...`:
evita i caratteri `@`, `:`, `/`, `#`, `?` e `%`. `token_urlsafe` usa solo lettere, cifre, `-` e `_`.

:::caution
Postgres legge `POSTGRES_PASSWORD` solo quando crea il database, al primo avvio sul volume vuoto.
Se la cambi dopo nel `.env`, il backend non si collega più. Per cambiarla davvero, cambiala prima
nel database e poi nel `.env`.
<!-- DA VERIFICARE: procedura di cambio della password di Postgres (ALTER USER) non descritta nel repository. -->
:::

## Indirizzi (obbligatori)

| Variabile | Cosa mettere |
|---|---|
| `OILMILL_ALLOWED_HOSTS` | I nomi e gli IP con cui i browser aprono il programma, separati da virgole, più `backend` e `127.0.0.1`. Esempio: `frantoio.lan,192.168.1.10,backend,127.0.0.1`. |
| `OILMILL_CSRF_TRUSTED_ORIGINS` | Gli stessi indirizzi con lo schema, e con la porta se non è 80 o 443: `http://frantoio.lan,http://192.168.1.10`. |
| `OILMILL_PUBLIC_BASE_URL` | L'indirizzo che finisce nei QR della TV, nelle ricevute e nei link dei messaggi ai clienti: `http://frantoio.lan`. Senza barra finale. |
| `OILMILL_HTTP_PORT` | La porta che nginx pubblica sull'host. Default `80`. |

Cosa succede se sbagli:

- con un nome che manca in `OILMILL_ALLOWED_HOSTS` l'interfaccia si apre, ma l'API risponde
  "Bad Request (400)" e l'accesso non funziona;
- senza `127.0.0.1` il controllo di salute del backend fallisce e nginx non parte;
- un'origine che manca in `OILMILL_CSRF_TRUSTED_ORIGINS` blocca il login e i salvataggi quando
  la porta non è 80 o quando c'è un proxy HTTPS davanti;
- senza `OILMILL_PUBLIC_BASE_URL` il QR della TV usa l'indirizzo con cui la TV ha aperto la pagina
  (per esempio `localhost`), e i link nei messaggi ai clienti usano la prima origine di
  `OILMILL_CSRF_TRUSTED_ORIGINS`.

Non usare `*` in `OILMILL_ALLOWED_HOSTS`: oltre a togliere il controllo, i websocket
accetterebbero solo le origini di `OILMILL_CSRF_TRUSTED_ORIGINS`.

## HTTPS

Con Caddy (`infra/https/`) compili il blocco "HTTPS e notifiche push" (`OILMILL_TLS_MODE`,
`OILMILL_DOMAIN`, `OILMILL_ACME_EMAIL`, `OILMILL_DNS_PROVIDER`, `OILMILL_DNS_API_TOKEN`,
`OILMILL_CADDY_DNS_MODULE`); l'override imposta da solo `OILMILL_SECURE_PROXY_SSL_HEADER`,
`OILMILL_SECURE_COOKIES` e `OILMILL_NUM_PROXIES`. Tutti i passi sono in
[HTTPS](/manuale/installazione/https/).

Con l'installazione in HTTP lascia i valori del modello:

```sh
OILMILL_SECURE_PROXY_SSL_HEADER=false
OILMILL_SECURE_COOKIES=false
OILMILL_HSTS_SECONDS=0
```

## Protezione del login

I default vanno bene per un frantoio: cambiali solo se un caso concreto lo richiede.

| Variabile | Default | Effetto |
|---|---|---|
| `OILMILL_THROTTLE_LOGIN` | `10/min` | Tentativi di login per IP, anche con una sessione già aperta. |
| `OILMILL_LOGIN_MAX_FAILURES` | `10` | Password sbagliate per utente e IP in 15 minuti, poi quell'IP non può più provare quell'utente. |
| `OILMILL_LOGIN_MAX_FAILURES_TOTAL` | `50` | Password sbagliate per utente da qualsiasi IP in 15 minuti. Si azzera con `unlock_login` ([Esercizio](/manuale/installazione/esercizio/#account-bloccati)). |
| `OILMILL_THROTTLE_PUBLIC_UNLOCK` | `10/min` | Tentativi per IP di sblocco del nome sulla pagina pubblica della pesata. |

## Prenotazione online

La prenotazione online è spenta per default nelle [regole amministrative](/manuale/amministrazione/regole-amministrative/).
Queste variabili limitano gli abusi quando è accesa:

| Variabile | Default | Effetto |
|---|---|---|
| `OILMILL_THROTTLE_PUBLIC_BOOKING` | `10/hour` | Richieste di prenotazione e reinvii del codice per IP. |
| `OILMILL_THROTTLE_PUBLIC_BOOKING_READ` | `120/min` | Letture delle pagine pubbliche della prenotazione per IP. |
| `OILMILL_BOOKING_VERIFICATIONS_PER_DAY` | `300` | Codici di verifica (SMS o email) inviati in un giorno a tutti i contatti. |
| `OILMILL_BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY` | `6` | Codici inviati in un giorno allo stesso contatto. Oltre uno dei due limiti la prenotazione aspetta la conferma dell'ufficio. |

## Dispositivi

| Variabile | Cosa mettere |
|---|---|
| `OILMILL_SCALE_DEVICE_TOKEN` | La chiave del lettore della bilancia: almeno 24 caratteri, generata come sopra. Vuota: nessuna bilancia. |
| `OILMILL_FORKLIFT_DEVICE_TOKEN` | La chiave del daemon del muletto. Vuota: nessun muletto. |
| `OILMILL_TEMPERATURE_DEVICE_TOKEN` | La chiave delle sonde di temperatura della molitura, solo se ci sono. |
| `OILMILL_PLANT_DEVICE_TOKEN` | Lasciala vuota: il collegamento con l'impianto non è ancora disponibile. |
| `OILMILL_SCALE_PORT` | La porta TCP del lettore della bilancia. Default `9001`. Deve coincidere con **Porta TCP** in **Configurazione bilancia**. |
| `OILMILL_SCALE_ALLOWED_IPS` | Obbligatoria con la bilancia in modalità server TCP: l'IP dell'indicatore (più IP separati da virgole; `*` = qualsiasi host). Vuota: il lettore rifiuta ogni connessione. |
| `OILMILL_FORKLIFT_LOG_DIR` | La cartella dell'host che contiene `extrim.log`. Default `./data/forklift`, relativo alla cartella del compose. |

Imposta una chiave solo per i dispositivi che esistono davvero: un dispositivo con la chiave ma
che non chiama mai il server resta **mai visto** nella **Dashboard**. I dettagli
sono in [Bilancia](/manuale/installazione/bilancia/) e [Muletto](/manuale/installazione/muletto/).

## Notifiche push

`OILMILL_VAPID_PUBLIC_KEY`, `OILMILL_VAPID_PRIVATE_KEY` e `OILMILL_VAPID_SUBJECT` abilitano le
notifiche push del browser. Il browser le accetta solo in HTTPS: con l'installazione in HTTP
lasciale vuote.
<!-- DA VERIFICARE: come generare la coppia di chiavi VAPID nel formato atteso (il backend usa pywebpush; nell'immagine c'è il comando vapid di py-vapid). -->

## SSO

Spento per default (`OILMILL_OIDC_ENABLED=false`): ogni endpoint OIDC risponde 404 e la pagina
di accesso non mostra **Accedi con SSO**. Le variabili `OILMILL_OIDC_*` sono spiegate in
[SSO](/manuale/installazione/sso/).

## Log

`OILMILL_LOG_LEVEL` (default `INFO`) regola il livello dei log del programma (logger `oilmill`).
Django e le altre librerie restano a `WARNING`, Celery a `INFO`.

## Cosa il `.env` non cambia

- **Fissate dal compose.** `OILMILL_DEBUG`, `OILMILL_ENABLE_DEBUG_ENDPOINTS`, `OILMILL_NUM_PROXIES`,
  `OILMILL_USE_X_FORWARDED_HOST`, `OILMILL_DATABASE_URL` e `OILMILL_REDIS_URL` sono scritte nel
  blocco `environment` di `docker-compose.prod.yml`, che ha la precedenza sul `.env`. Elenco in
  [Variabili d'ambiente](/manuale/riferimento/variabili/#fissate-dal-compose).
- **Impostazioni nel database.** Server di posta e servizio SMS, collegamento della bilancia,
  logo e dati del frantoio, conservazione dello storico, regole amministrative si configurano
  dall'interfaccia: dal menu apri **Configurazione** o **Impostazioni**
  ([Amministrazione](/manuale/amministrazione/)). L'SSO si può configurare in entrambi i modi.

## Applicare una modifica

Dopo aver cambiato il `.env`, ricrea i container interessati:

```sh
docker compose -f docker-compose.prod.yml --env-file .env up -d
# con bilancia e muletto, aggiungi i profili in uso:
docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift up -d
```

Compose ricrea solo i container la cui configurazione è cambiata. Controlla poi il log del
backend:

```sh
docker compose -f docker-compose.prod.yml --env-file .env logs --tail 50 backend
```

Per tornare indietro rimetti il valore precedente e ripeti lo stesso comando.

### Cambiare la chiave segreta

Un cambio secco di `OILMILL_SECRET_KEY` chiude le sessioni di tutti. Per farlo senza
disconnettere nessuno:

1. Sposta la chiave attuale in `OILMILL_SECRET_KEY_FALLBACKS` e metti la nuova in `OILMILL_SECRET_KEY`.
2. Applica la modifica con `up -d`.
3. Dopo qualche settimana, quando le sessioni vecchie sono scadute, svuota `OILMILL_SECRET_KEY_FALLBACKS` e applica di nuovo.

La chiave serve anche a riconoscere i contatti della prenotazione online: con la chiave nuova i
limiti per contatto ripartono da zero.

### Cambiare o revocare la chiave di un dispositivo

- **Cambiare.** Metti la nuova chiave nel `.env` e applica con `up -d` e il profilo del
  dispositivo: il backend registra la nuova chiave all'avvio e il servizio riceve la nuova
  variabile. La vecchia smette di funzionare.
- **Revocare.** Svuotare la variabile non revoca la chiave: il backend lascia il dispositivo com'era. Entra
  nell'admin di Django (`http://<server>/admin/`) con un Superuser, apri "Device tokens", scegli
  il dispositivo e togli la spunta a "Is active". Il dispositivo resta disattivato anche dopo i
  riavvii; si riattiva dallo stesso punto. Ogni cambio scrive nell'audit `device.activated` o
  `device.deactivated`.
