---
title: Configurazione
description: Il file .env di produzione spiegato per gruppi, con i valori obbligatori e come applicare una modifica.
sidebar:
  order: 4
---

Il `.env` nella radice del repository configura lo stack di produzione. Il modello è
`.env.example`. Compose lo usa in tre modi:

- per scegliere i file di compose e i profili (`COMPOSE_FILE`, `COMPOSE_PROFILES`, sotto);
- per sostituire le variabili nei file di compose, per esempio `${OILMILL_HTTP_PORT:-80}`;
- come ambiente dei container `backend`, `worker` e `beat`
  (`env_file: ${OILMILL_ENV_FILE:-.env}`). Il lettore della bilancia riceve solo le sue variabili.

Compose legge il `.env` della cartella da cui lo lanci: lancia ogni comando dalla radice del
repository. Questa pagina spiega cosa mettere in ogni gruppo. L'elenco completo, con i valori predefiniti
veri del codice, è in [Variabili d'ambiente](/manuale/riferimento/variabili/).

:::danger
Il `.env` contiene la chiave segreta, la password del database e le chiavi dei dispositivi.
Tienilo con permessi `600`, fuori dal controllo di versione. `scripts/backup.sh` ne mette una
copia cifrata in ogni backup; tienine una anche fuori dal server, con la passphrase dei backup
([Backup e ripristino](/manuale/installazione/backup-e-ripristino/)).
:::

## Stack

| Variabile | Cosa mettere |
|---|---|
| `COMPOSE_FILE` | I file di compose, separati da `:`. Con HTTPS (il valore di `.env.example`) `docker-compose.prod.yml:infra/https/compose.yml`; in HTTP semplice `docker-compose.prod.yml`. Con un override tuo, per esempio per la [bilancia seriale](/manuale/installazione/bilancia/#collegamento-seriale), aggiungilo in fondo. |
| `COMPOSE_PROFILES` | I dispositivi: `scale` (lettore della bilancia), `forklift` (daemon del muletto), separati da virgole. Vuota: nessun dispositivo. |
| `COMPOSE_PROJECT_NAME` | Lasciala commentata: il progetto si chiama `oilmill`. Serve solo per una copia di prova sullo stesso server. |
| `OILMILL_IMAGE_TAG` | Commentata: le immagini hanno il tag `prod`. Un tag nuovo a ogni aggiornamento tiene le immagini precedenti per tornare indietro ([Aggiornamenti](/manuale/installazione/aggiornamenti/)). |

Questi valori valgono per ogni `docker compose …` lanciato dalla radice del repository, per gli
aggiornamenti e per gli script di backup e ripristino. Senza `COMPOSE_FILE` compose userebbe
`docker-compose.yml`, lo stack di sviluppo; gli script si rifiutano di partire se `COMPOSE_FILE`
nomina `docker-compose.yml`.

`OILMILL_ENV_FILE` non va nel `.env` di produzione: indica a compose e agli script un altro file
d'ambiente, quello di una copia di prova ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#provare-il-ripristino-ogni-mese)).

## Segreti e database (obbligatori)

| Variabile | Cosa mettere |
|---|---|
| `OILMILL_SECRET_KEY` | Una chiave casuale lunga: `python3 -c "import secrets; print(secrets.token_urlsafe(50))"`. Vuota, o uguale a una chiave di sviluppo, e il backend non parte. |
| `OILMILL_SECRET_KEY_FALLBACKS` | Vuota. Serve solo durante il cambio della chiave (sotto). |
| `POSTGRES_DB`, `POSTGRES_USER` | `oilmill`, come nel modello. |
| `POSTGRES_PASSWORD` | Una password casuale: `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`. |

Se una delle tre `POSTGRES_*` manca o è vuota, compose si ferma prima di avviare qualsiasi
servizio con `set POSTGRES_PASSWORD in .env` (o il nome della variabile che manca).

La password del database entra nell'indirizzo `postgresql://utente:password@postgres:5432/...`:
evita i caratteri `@`, `:`, `/`, `#`, `?` e `%`. `token_urlsafe` usa solo lettere, cifre, `-` e `_`.

:::caution
Postgres legge `POSTGRES_PASSWORD` solo quando crea il database, al primo avvio sul volume vuoto.
Se la cambi dopo nel `.env`, il backend non si collega più. Per cambiarla davvero, cambiala prima
nel database e poi nel `.env`: vedi [Cambiare la password del database](#cambiare-la-password-del-database).
:::

## Indirizzi (obbligatori)

| Variabile | Cosa mettere |
|---|---|
| `OILMILL_ALLOWED_HOSTS` | I nomi e gli IP con cui i browser aprono il programma, separati da virgole. Esempio: `frantoio.example.it`, oppure in HTTP `frantoio.lan,192.168.1.10`. `localhost`, `127.0.0.1`, `[::1]` e `backend` sono sempre accettati e non vanno aggiunti. |
| `OILMILL_CSRF_TRUSTED_ORIGINS` | Gli stessi indirizzi con lo schema, e con la porta se non è 80 o 443: `https://frantoio.example.it`, oppure `http://frantoio.lan,http://192.168.1.10`. |
| `OILMILL_PUBLIC_BASE_URL` | L'indirizzo che finisce nei QR della TV, nelle ricevute e nei link dei messaggi ai clienti: `https://frantoio.example.it`. Senza barra finale. |
| `OILMILL_HTTP_PORT` | La porta pubblicata sull'host: da nginx in HTTP semplice, da Caddy per il rimando su HTTPS. Valore predefinito `80`. |
| `OILMILL_NUM_PROXIES` | Lasciala commentata: vale `1` con nginx esposto direttamente, e con Caddy l'override la porta a `2`. Impostala a `2` solo con un tuo proxy HTTPS davanti a nginx ([HTTPS](/manuale/installazione/https/#con-un-proxy-https-che-hai-già)). |

Cosa succede se sbagli:

- con un nome che manca in `OILMILL_ALLOWED_HOSTS` l'interfaccia si apre, ma l'API risponde
  "Bad Request (400)" e l'accesso non funziona;
- un'origine che manca in `OILMILL_CSRF_TRUSTED_ORIGINS` blocca il login e i salvataggi quando
  la porta non è 80 o 443, o quando c'è un proxy HTTPS davanti;
- senza `OILMILL_PUBLIC_BASE_URL` il QR della TV usa l'indirizzo con cui la TV ha aperto la pagina
  (per esempio `localhost`), e i link nei messaggi ai clienti usano la prima origine di
  `OILMILL_CSRF_TRUSTED_ORIGINS`;
- `OILMILL_NUM_PROXIES=2` con nginx raggiungibile direttamente dai browser permette a un client di
  scegliersi l'IP con cui contano i limiti del login e lo schema `https`.

Non usare `*` in `OILMILL_ALLOWED_HOSTS`: oltre a togliere il controllo, i websocket
accetterebbero solo le origini di `OILMILL_CSRF_TRUSTED_ORIGINS`.

## HTTPS

Con Caddy (`infra/https/`, incluso da `COMPOSE_FILE`) compili il blocco "HTTPS e notifiche push"
(`OILMILL_TLS_MODE`, `OILMILL_DOMAIN`, `OILMILL_ACME_EMAIL`, `OILMILL_DNS_PROVIDER`,
`OILMILL_DNS_API_TOKEN`, `OILMILL_CADDY_DNS_MODULE`). L'override imposta da solo, per il
backend, `OILMILL_SECURE_PROXY_SSL_HEADER=true` e `OILMILL_SECURE_COOKIES=true`, e per backend e
nginx `OILMILL_NUM_PROXIES=2`. Tutti i passi sono in [HTTPS](/manuale/installazione/https/).

Con l'installazione in HTTP semplice lascia i valori del modello:

```sh
OILMILL_SECURE_PROXY_SSL_HEADER=false
OILMILL_SECURE_COOKIES=false
OILMILL_HSTS_SECONDS=0
```

## Protezione del login

I valori predefiniti vanno bene per un frantoio: cambiali solo se un caso concreto lo richiede.

| Variabile | Predefinito | Effetto |
|---|---|---|
| `OILMILL_THROTTLE_LOGIN` | `10/min` | Tentativi di login per IP, anche con una sessione già aperta. |
| `OILMILL_LOGIN_MAX_FAILURES` | `10` | Password sbagliate per utente e IP in 15 minuti, poi quell'IP non può più provare quell'utente. |
| `OILMILL_LOGIN_MAX_FAILURES_TOTAL` | `50` | Password sbagliate per utente da qualsiasi IP in 15 minuti. Si azzera con `unlock_login` ([Esercizio](/manuale/installazione/esercizio/#account-bloccati)). |
| `OILMILL_THROTTLE_PUBLIC_UNLOCK` | `10/min` | Tentativi per IP di sblocco del nome sulla pagina pubblica della pesata. |

## Prenotazione online

La prenotazione online è spenta per impostazione predefinita nelle [regole amministrative](/manuale/amministrazione/regole-amministrative/).
Queste variabili limitano gli abusi quando è accesa:

| Variabile | Predefinito | Effetto |
|---|---|---|
| `OILMILL_THROTTLE_PUBLIC_BOOKING` | `10/hour` | Richieste di prenotazione e reinvii del codice per IP. |
| `OILMILL_THROTTLE_PUBLIC_BOOKING_READ` | `120/min` | Letture delle pagine pubbliche della prenotazione per IP. |
| `OILMILL_BOOKING_VERIFICATIONS_PER_DAY` | `300` | Codici di verifica (SMS o email) inviati in un giorno a tutti i contatti. |
| `OILMILL_BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY` | `6` | Codici inviati in un giorno allo stesso contatto. Oltre uno dei due limiti la prenotazione aspetta la conferma dell'ufficio. |

## Dati verso terzi e messaggi in uscita

| Variabile | Predefinito | Effetto |
|---|---|---|
| `OILMILL_ADDRESS_LOOKUP_ENABLED` | `true` | Il suggerimento degli indirizzi della scheda cliente manda quello che l'ufficio digita a `nominatim.openstreetmap.org`. Con `false` non esce niente: al primo indirizzo cercato il campo **Cerca indirizzo** sparisce dalla scheda cliente e l'indirizzo si scrive nei suoi campi. |
| `OILMILL_OUTBOUND_MESSAGES_ENABLED` | `true` | Email e SMS degli avvisi ai clienti e delle prenotazioni, e notifiche push. Con `false` non parte niente: ogni avviso risulta non inviato con il motivo **Canale non abilitato in Configurazione**. Va a `false` su una copia ripristinata o su uno stack di prova, il cui database contiene i contatti veri dei clienti. |

Decidi `OILMILL_ADDRESS_LOOKUP_ENABLED` con il titolare: è un dato che lascia il frantoio
([Installazione ed esercizio](/manuale/installazione/#dati-che-escono-dal-server)).

## Dispositivi

| Variabile | Cosa mettere |
|---|---|
| `OILMILL_SCALE_DEVICE_TOKEN` | La chiave del lettore della bilancia: almeno 24 caratteri, generata come sopra. Vuota: bilancia spenta. |
| `OILMILL_FORKLIFT_DEVICE_TOKEN` | La chiave del daemon del muletto. Vuota: muletto spento. |
| `OILMILL_TEMPERATURE_DEVICE_TOKEN` | La chiave delle sonde di temperatura della molitura, solo se ci sono. Vuota: nessuna sonda. |
| `OILMILL_SCALE_PORT` | La porta del server a cui si collega l'indicatore in modalità server TCP. Valore predefinito `9001`. Nel container il lettore ascolta sempre sulla 9001, qualunque sia la **Porta TCP** di **Configurazione bilancia**. |
| `OILMILL_SCALE_ALLOWED_IPS` | Obbligatoria con la bilancia in modalità server TCP: l'IP dell'indicatore (più IP separati da virgole; `*` = qualsiasi host). Vuota: il lettore rifiuta ogni connessione. |
| `OILMILL_SCALE_ZERO_BAND_KG` | Commentata: vale `2.0`. Sotto questo peso, in kg, la piattaforma è vuota e il lettore si riarma. |
| `OILMILL_FORKLIFT_LOG_DIR` | La cartella dell'host che contiene `extrim.log`. Valore predefinito `./data/forklift`, relativo alla radice del repository. |

Una variabile vuota o assente spegne il dispositivo: al successivo avvio del backend la sua
chiave viene revocata e nella **Dashboard** il dispositivo risulta **Revocato**. Imposta una
chiave solo per i dispositivi che esistono davvero: un dispositivo con la chiave ma che non
chiama mai il server resta su **nessun contatto**. `OILMILL_PLANT_DEVICE_TOKEN` non serve più: il backend
la ignora e revoca un token dell'impianto emesso da una versione precedente. I dettagli sono in
[Bilancia](/manuale/installazione/bilancia/) e [Muletto](/manuale/installazione/muletto/).

## Notifiche push

Le notifiche push arrivano sui dispositivi solo con HTTPS (vedi [HTTPS](/manuale/installazione/https/))
e solo con le chiavi VAPID nel `.env`. Cosa vedono gli utenti è in
[Notifiche](/manuale/per-iniziare/notifiche/).

1. Genera le chiavi, una volta sola:
   ```sh
   docker compose run --rm backend python manage.py generate_vapid_keys
   ```
   Il comando stampa le due righe `OILMILL_VAPID_PUBLIC_KEY=…` e `OILMILL_VAPID_PRIVATE_KEY=…`.
2. Copiale nel `.env`. Servono tutte e due: con una sola le notifiche push restano spente.
3. Lascia vuota `OILMILL_VAPID_SUBJECT`, il contatto dichiarato ai servizi push: vuota, il
   contatto è l'indirizzo https del sito, senza percorso, preso da `OILMILL_PUBLIC_BASE_URL` o,
   se manca, dalla prima origine https di `OILMILL_CSRF_TRUSTED_ORIGINS`. Non serve scrivere un
   indirizzo email. Per un contatto diverso scrivi `mailto:<indirizzo>` o `https://<dominio>`:
   vale al posto dell'indirizzo del sito.
4. Riavvia backend e worker:
   ```sh
   docker compose up -d backend worker
   ```
5. Controlla con `docker compose exec backend python manage.py check`:
   - `oilmill.W001`: c'è una chiave sola;
   - `oilmill.W002`: il contatto è un dominio di esempio, che il servizio push di Apple rifiuta.
     Succede quando il sito non ha un indirizzo https in quelle variabili, e il contatto resta
     `mailto:admin@example.com`, o quando l'indirizzo è di esempio. Imposta
     `OILMILL_PUBLIC_BASE_URL` con l'indirizzo https del sito;
   - `oilmill.W003`: `OILMILL_VAPID_SUBJECT` non comincia con `mailto:` né con `https://`, e
     tutti i servizi push la rifiutano. Correggila o lasciala vuota.

Il worker deve poter uscire su internet verso i servizi push: `fcm.googleapis.com`,
`*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`. Il server consegna solo a
quelli di `OILMILL_PUSH_ALLOWED_HOSTS`, una difesa contro le richieste verso indirizzi arbitrari: di
norma non si cambia. Anche i dispositivi devono raggiungere internet.

:::caution
La chiave privata resta segreta. Se cambi le chiavi, tutte le iscrizioni dei dispositivi decadono:
gli utenti riaprono il programma e riattivano le notifiche.
:::

Con `OILMILL_OUTBOUND_MESSAGES_ENABLED=false` le notifiche push sono spente insieme a email e SMS,
come serve nelle prove di ripristino.

## SSO

Spento per impostazione predefinita (`OILMILL_OIDC_ENABLED=false`): ogni endpoint OIDC risponde 404 e la pagina
di accesso non mostra **Accedi con SSO**. Le variabili `OILMILL_OIDC_*` sono spiegate in
[SSO](/manuale/installazione/sso/).

## Log

`OILMILL_LOG_LEVEL` (valore predefinito `INFO`) regola il livello dei log del programma (logger `oilmill`).
Django e le altre librerie restano a `WARNING`, Celery a `INFO`.

`OILMILL_LOG_MAX_SIZE` (valore predefinito `10m`) e `OILMILL_LOG_MAX_FILES` (valore predefinito `5`) regolano la
rotazione dei log che Docker tiene per ogni container dello stack.

## Cosa il `.env` non cambia

- **Fissate dal compose.** `OILMILL_DEBUG`, `OILMILL_ENABLE_DEBUG_ENDPOINTS`,
  `OILMILL_USE_X_FORWARDED_HOST`, `OILMILL_DATABASE_URL` e `OILMILL_REDIS_URL` sono scritte nel
  blocco `environment` di `docker-compose.prod.yml`, che ha la precedenza sul `.env`. Con
  l'override HTTPS lo stesso vale per `OILMILL_SECURE_PROXY_SSL_HEADER`, `OILMILL_SECURE_COOKIES`
  e `OILMILL_NUM_PROXIES`. Elenco in
  [Variabili d'ambiente](/manuale/riferimento/variabili/#fissate-dal-compose).
- **Impostazioni nel database.** Server di posta e servizio SMS, collegamento della bilancia,
  logo e dati del frantoio, conservazione dello storico, regole amministrative si configurano
  dall'interfaccia: dal menu, in **Sistema**, apri **Configurazione** o **Impostazioni**
  ([Amministrazione](/manuale/amministrazione/)). L'SSO si può configurare in entrambi i modi.

## Applicare una modifica

Dopo aver cambiato il `.env`, ricrea i container interessati:

```sh
docker compose up -d
```

Compose ricrea solo i container la cui configurazione è cambiata, dispositivi compresi se il loro
profilo è in `COMPOSE_PROFILES`. Controlla poi il log del backend:

```sh
docker compose logs --tail 50 backend
```

Per tornare indietro rimetti il valore precedente e ripeti lo stesso comando.

### Cambiare la chiave segreta

Un cambio secco di `OILMILL_SECRET_KEY` chiude le sessioni di tutti. Per farlo senza
disconnettere nessuno:

1. Sposta la chiave attuale in `OILMILL_SECRET_KEY_FALLBACKS` e metti la nuova in `OILMILL_SECRET_KEY`.
2. Applica la modifica con `docker compose up -d`.
3. Dopo qualche settimana, quando le sessioni vecchie sono scadute, svuota `OILMILL_SECRET_KEY_FALLBACKS` e applica di nuovo.

La chiave serve anche a riconoscere i contatti della prenotazione online: con la chiave nuova i
limiti per contatto ripartono da zero. Un backup fatto con la chiave vecchia, ripristinato con la
nuova, perde le chiavi del portale e l'impronta dei contatti delle prenotazioni.

### Cambiare la password del database

Fallo fuori dall'orario di lavoro: dal passo 3 al passo 5 il backend non riesce ad aprire nuove
connessioni al database e le richieste falliscono.

1. Fai un backup ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#fare-un-backup)).
2. Genera la password nuova:
   ```sh
   python3 -c "import secrets; print(secrets.token_urlsafe(32))"
   ```
3. Cambiala nel database. Apri `psql` nel container `postgres`, con l'utente e il database del
   `.env`:
   ```sh
   docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
   ```
   Al prompt scrivi `\password` (cambia la password dell'utente con cui sei entrato, quello di
   `POSTGRES_USER`), incolla due volte la password nuova, poi esci con `\q`. `\password` manda
   al server la password già cifrata: non resta né nella cronologia della shell né nel log di
   Postgres.
4. Nel `.env` scrivi la password nuova in `POSTGRES_PASSWORD`.
5. Applica la modifica:
   ```sh
   docker compose up -d
   ```
   Compose ricrea i servizi che leggono la password: `postgres` (il volume del database resta, e
   Postgres ignora la variabile su un database che esiste già), `backend`, `worker`, `beat` e,
   con la bilancia, `socket-reader`.
6. Controlla che il backend si colleghi: `docker compose ps` mostra `backend` "healthy", e
   `docker compose logs --tail 50 backend` non contiene `password authentication failed`.
7. Fai un backup nuovo: quelli vecchi contengono una copia del `.env` con la password di prima.

Se il backend non si collega, il database e il `.env` hanno password diverse: ripeti il passo 3
con la password scritta nel `.env`.

### Cambiare o revocare la chiave di un dispositivo

- **Cambiare.** Metti la nuova chiave nel `.env` e applica con `docker compose up -d`: il backend
  registra la nuova chiave all'avvio e il servizio del dispositivo riceve la nuova variabile. La
  vecchia smette di funzionare.
- **Revocare.** Svuota la variabile e applica con `docker compose up -d`. All'avvio il backend
  cancella la chiave del dispositivo, che da quel momento viene rifiutato, e nella **Dashboard**
  risulta **Revocato**. Nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) compare **Dispositivo disattivato**. Una chiave impostata
  di nuovo lo riattiva al successivo avvio (**Dispositivo attivato**).
- **Disattivare dall'admin di Django.** Entra in `https://<server>/admin/` con un Superuser,
  apri "Device tokens", scegli il dispositivo e togli la spunta a "Is active". Il dispositivo
  resta disattivato ai riavvii finché la sua variabile resta impostata; si riattiva dallo stesso
  punto. Se svuoti la variabile e poi la imposti di nuovo, il dispositivo torna attivo.

Ogni cambio scrive nell'audit `device.activated` o `device.deactivated`.
