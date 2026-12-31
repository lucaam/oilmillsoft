---
title: Risoluzione dei problemi
description: Sintomo, causa e rimedio per i problemi più comuni del server - avvio, accesso, bilancia, muletto, tempo reale, TV della coda, Redis, backup.
sidebar:
  order: 14
---

Per ogni sintomo: la causa probabile, come controllarla e il rimedio. I comandi si lanciano dalla
radice del repository: lì `docker compose` trova il `.env`, con i file di compose
(`COMPOSE_FILE`) e i profili dei dispositivi (`COMPOSE_PROFILES`). Se un comando parla di
`docker-compose.yml` o non trova i servizi, sei in un'altra cartella o `COMPOSE_FILE` manca.

## Avvio e aggiornamenti

**`docker compose up` si ferma subito con `required variable ... is missing a value`.**
Manca una variabile obbligatoria nel `.env`: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
e, con l'override HTTPS, `OILMILL_TLS_MODE` e `OILMILL_DOMAIN`. Il messaggio dice quale.
Compilala e rilancia.

**`up -d` termina con `dependency failed to start: container oilmill-backend-1 is unhealthy`.**
Il controllo di salute del backend chiama `/healthz` dentro il container. I fallimenti non
contano per i primi 20 minuti dall'avvio, il tempo delle migrazioni su un database vuoto.

- Se il log mostra le migrazioni ancora in corso, aspetta e rilancia `docker compose up -d`.
- Altrimenti il backend non è partito: vedi il punto successivo.

**Il backend riparte in continuazione (`Restarting` in `docker compose ps`).**
Un passo del comando di avvio è fallito. Leggi la causa con `docker compose logs --tail 200 backend`:

| Messaggio nel log | Rimedio |
|---|---|
| `OILMILL_SECRET_KEY must be set to a strong value when OILMILL_DEBUG is off.` | Metti una chiave generata in `OILMILL_SECRET_KEY`. |
| `OILMILL_IDEMPOTENCY_TTL_HOURS must be longer than OILMILL_OFFLINE_MAX_AGE_HOURS.` | Togli le due variabili dal `.env` (valori predefiniti 72 e 48). |
| `OILMILL_SCALE_DEVICE_TOKEN: Device keys must be at least 24 characters long.` (o un'altra chiave) | Genera una chiave più lunga. |
| `... is the public development key: set a real key when OILMILL_DEBUG is off.` | Hai copiato una chiave di sviluppo: generane una nuova. |
| `password authentication failed for user "oilmill"` | `POSTGRES_PASSWORD` è cambiata dopo la creazione del database: rimetti quella di prima ([Configurazione](/manuale/installazione/configurazione/#segreti-e-database-obbligatori)). |
| un errore durante `Applying oilmill.<numero>...` | Una migrazione è fallita: torna alla versione precedente ([Aggiornamenti](/manuale/installazione/aggiornamenti/#tornare-indietro)). |
| `RuntimeError: Fatture sostituite da più fatture vive (id […]): annulla le copie prima.` durante `Applying oilmill.0149_einvoice_live_replacement...` | Due fatture elettroniche non scartate sostituiscono la stessa fattura scartata; gli id sono quelli delle fatture sostituite. Torna alla versione precedente ([Aggiornamenti](/manuale/installazione/aggiornamenti/#tornare-indietro)), fai lasciare dall'ufficio una sola fattura valida al posto di ciascuna, poi aggiorna di nuovo. |

Per lanciare un comando di gestione mentre il backend non sta in piedi usa `run` al posto di
`exec`: `docker compose run --rm --no-deps backend python manage.py showmigrations oilmill`.

**Un servizio riparte, o un lavoro si interrompe, senza un errore nel log.**
Può aver superato il suo limite di memoria ([I servizi dello stack](/manuale/installazione/#i-servizi-dello-stack)).
Controlla con `docker inspect --format '{{.State.OOMKilled}}' oilmill-worker-1` (con il nome del
container): `true` vuol dire memoria esaurita. Per alzare il limite scrivi `mem_limit` per quel
servizio in un `compose.override.yml` aggiunto in fondo a `COMPOSE_FILE`, come per la
[bilancia seriale](/manuale/installazione/bilancia/), e applica con `docker compose up -d`.

**`worker` o `beat` risultano `unhealthy`.**
Il worker non risponde sul broker, o beat non aggiorna la sua pianificazione da 15 minuti. Leggi
`docker compose logs --tail 100 worker beat` e controlla Redis (`docker compose ps redis`).
Riavvia il servizio con `docker compose restart worker` (o `beat`).

**Dopo un aggiornamento un dispositivo mostra «L'interfaccia non è riuscita ad avviarsi».**
Il dispositivo non riesce a caricare un file dell'app: una pagina aperta da prima
dell'aggiornamento chiede un file che il server non ha più, oppure la copia dell'app salvata sul
dispositivo è rovinata. L'app si è già ricaricata da sola una volta. Sul
dispositivo premi **Ricarica la pagina** e, se il riquadro torna, **Ripara l'app**: cancella la copia
dell'app nel browser (la cache `workbox-precache` e il service worker) e la riscarica dal server.
Le operazioni in attesa e i dati già letti, in IndexedDB, restano; le notifiche push del
dispositivo vanno riattivate. **Ripara l'app** compare solo in HTTPS, con il dispositivo in rete e
il front web che risponde entro 3 secondi a `HEAD /sw.js`: compare anche con il backend fermo. La
richiesta ha ogni volta un parametro diverso, quindi nessuna cache (del browser o di una CDN
davanti al server) risponde al posto del server. Se
manca, controlla il servizio web (`docker compose ps web`). Vedi
[Se l'app non si avvia dopo un aggiornamento](/manuale/per-iniziare/senza-rete/#se-lapp-non-si-avvia-dopo-un-aggiornamento).

**Nel log del backend compare `!!! SSO CONFIGURATION ERROR`.**
Una variabile `OILMILL_OIDC_*` è sbagliata. Il backend parte lo stesso, con le impostazioni SSO di
prima. Il messaggio dice quale variabile correggere ([SSO](/manuale/installazione/sso/)).

## Accesso

**Il browser mostra `502 Bad Gateway`.**
Il fronte web risponde ma il servizio dietro no: `web` o il backend sono fermi, stanno ripartendo
o il backend sta applicando le migrazioni. Controlla con `docker compose ps` e
`docker compose logs --tail 100 backend`. Durante un aggiornamento aspetta che torni `healthy`. I
tablet già aperti continuano con i dati salvati e mostrano **Server non raggiungibile**.

**La pagina si apre, ma l'accesso non funziona e il log mostra `Invalid HTTP_HOST header`.**
Il nome usato dal browser non è in `OILMILL_ALLOWED_HOSTS`, e l'API risponde "Bad Request (400)".
Aggiungi il nome o l'IP e applica con `docker compose up -d`.

**Il login o un salvataggio viene rifiutato con `CSRF Failed: Origin checking failed`.**
L'indirizzo del browser (schema, nome e porta) non è in `OILMILL_CSRF_TRUSTED_ORIGINS`. Succede
con una porta diversa da 80 (`http://frantoio.lan:8080`) o con un proxy HTTPS davanti. Aggiungi
l'origine esatta e applica.

**"Troppi tentativi di accesso: riprova tra qualche minuto."**
Troppe password sbagliate. Il blocco scade entro 15 minuti; il contatore generale si azzera con
`docker compose exec backend python manage.py unlock_login <username>` ([Esercizio](/manuale/installazione/esercizio/#account-bloccati)).

**"Troppe richieste: riprova tra … secondi."** (o minuti)
Un limite per indirizzo IP o per utente: per il login `OILMILL_THROTTLE_LOGIN` (`10/min`), per PIN
e sblocco del nome `OILMILL_THROTTLE_PUBLIC_UNLOCK` (`10/min`), per le prenotazioni pubbliche
`OILMILL_THROTTLE_PUBLIC_BOOKING` (`10/hour`), per le prove di notifica `OILMILL_THROTTLE_PUSH_TEST`
(`6/min`); l'elenco completo è in [Variabili](/manuale/riferimento/variabili/). La pagina dice
l'attesa letta dall'intestazione `Retry-After` della risposta, in minuti oltre i 90 secondi. Il
blocco scade da solo: `unlock_login` non serve. Se capita a tutti i dispositivi insieme, vedi il
punto successivo.

**Tutti i dispositivi vengono bloccati insieme dai limiti del login.**
Il backend vede lo stesso IP per tutti, quello di un proxy. Con un tuo proxy HTTPS davanti a
nginx imposta `OILMILL_NUM_PROXIES=2` nel `.env` ([HTTPS](/manuale/installazione/https/#con-un-proxy-https-che-hai-già)).

**Non trovo il codice per creare il primo superuser.**
Il backend lo stampa a ogni avvio solo finché non esiste nessun account di persona:
`docker compose logs backend | grep -A 3 "setup code"`. Se non compare, un account esiste già:
entra con quello, oppure creane uno con `docker compose exec backend python manage.py createsuperuser`.

**Uno script che entra con utente e password riceve `415` con il codice `unsupported_media_type`.**
Il login (`/api/v1/auth/login/`) e la creazione del primo account
(`/api/v1/auth/bootstrap-first-user/`) accettano solo un corpo JSON, con
`Content-Type: application/json`: un form (`application/x-www-form-urlencoded` o `multipart`)
viene rifiutato. Manda il corpo in JSON, come fa `scripts/migrate_customers.py`.

**Un indirizzo `/api/` aperto nel browser mostra solo JSON.**
In produzione, con `OILMILL_DEBUG=false`, l'API risponde solo in JSON: la pagina HTML navigabile
di Django REST framework c'è solo con il debug acceso, nello stack di sviluppo. nginx aggiunge alle
risposte di `/api/` la Content-Security-Policy `default-src 'none'; frame-ancestors 'none'`.

**L'accesso con l'SSO non riesce.**
La pagina di accesso mostra il motivo (per esempio **Il provider SSO non risponde: riprova tra poco.**).
I dettagli sono in `docker compose logs backend | grep -i sso`. Cause e rimedi in [SSO](/manuale/installazione/sso/).

## Bilancia

### La bilancia non pesa

Segui il log del lettore: `docker compose logs -f socket-reader`.

1. **Il servizio non c'è.** `docker compose ps` non mostra `socket-reader`: aggiungi `scale` a
   `COMPOSE_PROFILES` nel `.env` e lancia `docker compose up -d`.
2. **`SCALE_ALLOWED_IPS not set: every connection is refused`.** `OILMILL_SCALE_ALLOWED_IPS` è
   vuota: mettici l'IP dell'indicatore e applica con `docker compose up -d`.
3. **`Rejected connection from <ip> (not in SCALE_ALLOWED_IPS)`.** L'indicatore si collega da un
   IP diverso da quello in lista: correggi la lista o l'IP dell'indicatore. Se l'IP rifiutato è
   della rete di Docker (`172.x.x.x`) e non dell'indicatore, Docker non sta passando l'IP
   sorgente al container. La documentazione di Docker descrive due casi:
   - **Docker rootless** (`docker info` mostra `rootless` tra le Security Options): con il port
     driver `builtin` l'IP sorgente passa solo con RootlessKit 3.0 o successivo e con
     `"userland-proxy": false` in `~/.config/docker/daemon.json`; con versioni precedenti serve il
     port driver `slirp4netns` (`docs.docker.com/engine/security/rootless/troubleshoot/`). Su un
     server dedicato al frantoio è più semplice usare Docker installato come root.
   - **Indicatore collegato all'indirizzo IPv6 del server**: con la rete di Docker solo IPv4 e
     `userland-proxy` attivo, il valore predefinito di Docker, la connessione passa dal proxy di Docker
     (`docs.docker.com/engine/network/port-publishing/`). Configura sull'indicatore l'indirizzo
     IPv4 del server.
4. **Nessuna riga `Scale connected from`.** L'indicatore non arriva al server: controlla che IP
   e porta configurati sull'indicatore siano quelli del server e di `OILMILL_SCALE_PORT` (la
   **Porta TCP** di **Configurazione bilancia** non conta in modalità server TCP), e che la rete
   tra i due funzioni.
5. **Connesso, ma nessun `Ingest OK`.** Se il log mostra `Unrecognized frame`, l'indicatore manda
   un formato diverso da RALL, READ o PID (lunghezza diversa da 83, 17 o 48 caratteri): imposta
   l'uscita dell'indicatore su uno di questi. Il messaggio compare al massimo una volta al minuto,
   con il numero di frame scartati. Senza quel messaggio i frame sono riconosciuti ma non stabili:
   per prova togli **Solo frame stabili (stability = ST)**.
6. **`Ingest refused with 401` (o 403).** La chiave del lettore non è valida o il dispositivo è
   disattivato: controlla `OILMILL_SCALE_DEVICE_TOKEN` (vuota vuol dire dispositivo revocato) e
   l'admin di Django. Le pesate restano nello spool e partono quando la chiave è giusta.
7. **`Backend unreachable`.** Il backend è fermo: le pesate aspettano nello spool.
8. **Hai cambiato la configurazione nella pagina e non è cambiato nulla.** Il lettore la legge
   solo all'avvio: `docker compose restart socket-reader`.

In modalità client TCP, `Connection failed: ... retrying in 5s` vuol dire che l'indicatore non
accetta la connessione. Con **Indirizzo IP della bilancia** vuoto il lettore scrive
`scale_host not configured for tcp_connect mode`, si ferma e Docker lo riavvia in continuazione.
In modalità seriale, `Serial error` vuol dire che il dispositivo non è montato nel container o che
l'utente del container non può aprirlo ([Bilancia](/manuale/installazione/bilancia/#collegamento-seriale)).

**Due pesate per lo stesso carico, o nessuna per il secondo carico.**
Il lettore si riarma solo quando la piattaforma torna sotto la banda di zero, 2 kg se
`OILMILL_SCALE_ZERO_BAND_KG` non dice altro. Se tra due carichi la piattaforma non si svuota del
tutto, il secondo non viene preso; se il peso oscilla attorno alla banda con il carico sopra, ne
possono nascere due. Le copie si trovano con `weighing_duplicates`
([Esercizio](/manuale/installazione/esercizio/#pesate-doppie)).

## Muletto

**Le pesate del muletto non arrivano.**

1. `docker compose ps` non mostra `forklift-daemon`: aggiungi `forklift` a `COMPOSE_PROFILES` nel
   `.env` e lancia `docker compose up -d`.
2. Il log (`docker compose logs -f forklift-daemon`) dice `start log=/data/forklift/extrim.log`, ma
   non compare mai `pushed batch`: il file nel container è vuoto, non esiste o non è leggibile.
   Controlla che `OILMILL_FORKLIFT_LOG_DIR` sia la cartella giusta (percorso assoluto), che il file
   si chiami esattamente `extrim.log` e che l'utente con uid 1000 lo possa leggere:
   `docker compose exec forklift-daemon ls -l /data/forklift/`.
3. Il log mostra `skip line at ...`: le righe non hanno il formato atteso ([Muletto](/manuale/installazione/muletto/#formato-delle-righe)).
4. Il log mostra `delivery failed (HTTPError: 401 ...)`: la chiave del muletto non è valida o il
   dispositivo è disattivato.

**Le pesate del muletto arrivano senza cliente.**
Il codice cliente della riga non esiste nel programma, o manca. La pesata resta da assegnare:
l'ufficio la assegna dalla pagina **Pesate**.

## Dispositivi

### Dispositivo fermo nella dashboard

Il dispositivo non chiama il server da più di 12 minuti, o non l'ha mai chiamato.

- Bilancia o muletto: il servizio è fermo o non raggiunge il backend. Controlla
  `docker compose ps` e il suo log.
- **Revocato**: la sua variabile nel `.env` è vuota, o è stato disattivato dall'admin di
  Django. Imposta la chiave e applica con `docker compose up -d`, oppure riattivalo dall'admin.
- **nessun contatto** per un dispositivo che non hai: svuota la sua variabile nel `.env` e applica con
  `docker compose up -d`; il backend lo revoca e risulta **Revocato**
  ([Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo)).
- **Impianto** **Revocato**: è il token dell'integrazione impianti (`plant`) di una versione
  precedente, revocato all'avvio perché la funzione non è ancora disponibile. Non serve fare nulla.

## Tempo reale e schermi

**Le pagine non si aggiornano da sole quando un altro dispositivo salva.**
L'indicatore di connessione mostra **Aggiornamenti in tempo reale non disponibili: i dati si aggiornano a intervalli.**
Il websocket (`/ws/`) non si apre. Cause, dalla più frequente:

- Redis è fermo o pieno: `docker compose ps redis`, `docker compose logs --tail 50 redis`.
- Un proxy davanti a nginx non inoltra i websocket: deve passare gli header `Upgrade` e
  `Connection` su `/ws/`.
- Il nome usato dal browser non è in `OILMILL_ALLOWED_HOSTS` né in `OILMILL_CSRF_TRUSTED_ORIGINS`:
  il backend rifiuta l'origine. Con `*` in `OILMILL_ALLOWED_HOSTS` valgono solo le origini CSRF.
- La sessione è scaduta: esci e rientra.

Nel frattempo le pagine si aggiornano a intervalli e il lavoro non si ferma.

**Il QR della TV apre un indirizzo sbagliato.**
Il QR contiene `OILMILL_PUBLIC_BASE_URL`; se è vuota, l'indirizzo con cui la TV ha aperto la
pagina (per esempio `localhost`). Metti in `OILMILL_PUBLIC_BASE_URL` l'indirizzo che i telefoni
dei clienti raggiungono, con lo schema giusto, applica con `docker compose up -d` e ricarica la pagina della
TV: le immagini dei QR restano in cache per un'ora. Le ricevute già stampate tengono l'indirizzo
vecchio.

**La TV mostra Coda non disponibile o Dati non aggiornati.**
La TV non riceve risposta da `/api/v1/public-queue/` e riprova ogni 30 secondi. Controlla la rete
della TV e lo stato del backend.

## Avvisi ai clienti e notifiche

**Gli avvisi ai clienti (email, SMS) restano in attesa.**
Li invia il `worker`: controlla `docker compose ps worker` e `docker compose logs --tail 100 worker`.
Poi controlla server di posta e servizio SMS: dal menu, in **Sistema**, apri **Configurazione**, scheda
**Notifiche cliente** ([Configurazione](/manuale/amministrazione/configurazione/)).

**Gli avvisi risultano non inviati con Canale non abilitato in Configurazione, anche con il canale acceso.**
`OILMILL_OUTBOUND_MESSAGES_ENABLED` è `false` nel file d'ambiente dello stack: va così solo su una
copia di prova. In produzione toglila, o mettila a `true`, e applica con `docker compose up -d`.

**Gli avvisi risultano non inviati con Coda di invio non raggiungibile.**
Redis era fermo o irraggiungibile quando l'avviso è partito. Le richieste non danno errore, ma
l'avviso non viene messo in coda e gli eventi in tempo reale di quel momento si perdono. Controlla
`docker compose ps redis` e, a Redis in piedi, rimanda l'avviso.

**Nella scheda cliente il campo Cerca indirizzo è sparito.**
`OILMILL_ADDRESS_LOOKUP_ENABLED` è `false`: l'indirizzo si scrive a mano. Per riaccendere i
suggerimenti, con l'accordo del titolare, mettila a `true` e applica con `docker compose up -d`.

**Nei modelli di notifica compare l'avviso sull'indirizzo pubblico mancante.**
Il testo usa `{portal_url}` e `OILMILL_PUBLIC_BASE_URL` è vuota: i link userebbero la prima
origine di `OILMILL_CSRF_TRUSTED_ORIGINS`. Imposta la variabile.

**Le notifiche push non arrivano.**
In HTTP il browser non le supporta ([HTTPS](/manuale/installazione/https/)). In HTTPS controlla
che `OILMILL_VAPID_PRIVATE_KEY` sia impostata, che `OILMILL_OUTBOUND_MESSAGES_ENABLED` non sia
`false` e che il `worker` raggiunga i servizi push ([Requisiti](/manuale/installazione/requisiti/#rete)).

Se la scheda **Notifiche su questo dispositivo** dice **Le notifiche push non sono attive sul server.**
anche con le chiavi a posto, un amministratore ha spento **Notifiche push** nelle Regole
amministrative, scheda **Notifiche**: spento, il server non manda notifiche push a nessun
dispositivo e l'invio di prova risponde `409` con il codice `push_not_configured`. Le iscrizioni dei
dispositivi restano: quando lo riaccendi, le notifiche tornano
([Spegnere le notifiche push](/manuale/amministrazione/regole-amministrative/#spegnere-le-notifiche-push)).

**Dopo «Ripara l'app» le notifiche push di un dispositivo non arrivano più.**
**Ripara l'app** toglie l'iscrizione del dispositivo, e il server cancella la sua riga al primo invio
che il servizio push rifiuta con `404` o `410`. L'utente le riattiva con **Attiva** nella scheda
**Notifiche su questo dispositivo**.

## Redis

**Nel log del backend compare `Cache … failed: Redis unreachable, continuing without it` (o `Attempt counter unavailable`).**
Il backend non raggiunge Redis e continua senza: nessuna richiesta fallisce per questo, tranne il
suggerimento degli indirizzi. Finché Redis non torna:

- accesso e salvataggi funzionano, ma i limiti dei tentativi di accesso
  ([Account bloccati](/manuale/installazione/esercizio/#account-bloccati)) e delle richieste non
  contano;
- il suggerimento degli indirizzi si ferma. Il limite di una ricerca al secondo verso
  `nominatim.openstreetmap.org` si conta in Redis, e senza il conteggio il backend non manda
  ricerche: risponde `503` con il codice `address_lookup_unavailable`, e nel log compare
  `Cache add failed: Redis unreachable, continuing without it`. Nella scheda cliente, sotto
  **Cerca indirizzo**, l'ufficio legge "Il servizio degli indirizzi non è disponibile ora: scrivi
  l'indirizzo a mano." e compila l'indirizzo nei suoi campi;
- le pagine non si aggiornano da sole e gli avvisi ai clienti risultano non inviati: vedi
  [Tempo reale e schermi](#tempo-reale-e-schermi) e
  [Avvisi ai clienti e notifiche](#avvisi-ai-clienti-e-notifiche);
- il `worker` non risponde sul broker e diventa `unhealthy`: avvisi e compiti periodici aspettano.

Controlla con `docker compose ps redis` e `docker compose logs --tail 50 redis`, poi riavvialo
con `docker compose restart redis`.

## Backup e ripristino

**`backup.sh` si ferma con `OILMILL_BACKUP_PASSPHRASE_FILE: set OILMILL_BACKUP_PASSPHRASE_FILE (file with the passphrase)`.**
Manca la variabile con il percorso del file della passphrase: lancialo come nel cron
([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#backup-notturno)).

**`backup.sh` fallisce sul dump.**
Lo stack non è in piedi: il dump si fa con `exec` nel container `postgres`. Controlla
`docker compose ps postgres`. Con `the database dump does not read back` il dump è illeggibile:
leggi il log di Postgres.

**Lo script si ferma con `error: env file '.env' not found (set OILMILL_ENV_FILE)`, o con un errore su `COMPOSE_FILE`.**
Lo script cerca il `.env` nella radice del repository, o il file di `OILMILL_ENV_FILE`. Con
`COMPOSE_FILE names docker-compose.yml, the development stack` il file d'ambiente punta allo
stack di sviluppo; con `compose file '...' not found` nomina un file che non esiste. Correggi
`COMPOSE_FILE` nel file d'ambiente.

**`backup.sh` termina con `verification failed: ... missing from ...`.**
L'archivio scritto non contiene tutti i file: non viene tenuto. Controlla lo spazio libero nella
cartella dei backup e rilancia.

**Con `OILMILL_BACKUP_VERIFY_RESTORE=1`, `backup.sh` si ferma con `the database dump does not restore` o con `the restored dump has no applied migrations`.**
Il dump non si ricarica, oppure si ricarica senza le migrazioni del programma: l'archivio non
viene scritto e il database temporaneo viene cancellato. I backup già nella cartella restano: i
vecchi si cancellano solo dopo un backup riuscito. Con `does not restore` leggi le righe di
`pg_restore` sopra l'errore, e controlla che il volume `postgres_data` abbia spazio per una seconda
copia del database (`docker system df -v`). Con `no applied migrations` controlla che `POSTGRES_DB`
del file d'ambiente sia il database del programma.

**`restore.sh` si ferma con `This replaces the data of the target stack. Re-run with --yes to confirm.`**
Aggiungi `--yes` come secondo argomento.

**`restore.sh` termina con `the restore failed: the current data is untouched`.**
Il caricamento del dump nel database nuovo è fallito: il database corrente non è stato toccato e
i servizi sono ripartiti. Leggi l'errore di `pg_restore` sopra il messaggio.

**`restore.sh` scrive `WARNING: OILMILL_SECRET_KEY of ... differs from the backup's`.**
La chiave del file d'ambiente non è quella del backup: sessioni, chiavi del portale e impronte dei
contatti delle prenotazioni non corrispondono ai dati ripristinati. Su un server nuovo estrai il
`.env` dal backup ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#su-un-server-nuovo)).
