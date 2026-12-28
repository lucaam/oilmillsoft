---
title: Risoluzione dei problemi
description: Sintomo, causa e rimedio per i problemi più comuni del server - avvio, accesso, bilancia, muletto, tempo reale, TV della coda, backup.
sidebar:
  order: 14
---

Per ogni sintomo: la causa probabile, come controllarla e il rimedio. Nei comandi `dc` sta per
`docker compose -f docker-compose.prod.yml --env-file .env` con i profili dei dispositivi. Puoi
scriverlo per esteso, oppure creare l'alias nella tua shell:

```sh
alias dc='docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift'
```

Togli dall'alias i profili dei dispositivi che non hai: con l'alias, `dc up -d` avvia anche i
loro servizi. Lancia i comandi dalla cartella del repository.

## Avvio e aggiornamenti

**`up -d` termina con `dependency failed to start: container oilmill-backend-1 is unhealthy`.**
Il controllo di salute del backend chiama `http://127.0.0.1:8010/healthz` dentro il container.

- Se `dc logs backend` mostra `Invalid HTTP_HOST header: '127.0.0.1:8010'`, manca `127.0.0.1` in
  `OILMILL_ALLOWED_HOSTS`. Aggiungilo, insieme a `backend`, e rilancia `dc up -d`.
- Se il log mostra le migrazioni ancora in corso, aspetta: il compose concede 5 minuti.
- Altrimenti il backend non è partito: vedi il punto successivo.

**Il backend riparte in continuazione (`Restarting` in `dc ps`).**
Un passo del comando di avvio è fallito. Leggi la causa con `dc logs --tail 200 backend`:

| Messaggio nel log | Rimedio |
|---|---|
| `OILMILL_SECRET_KEY must be set to a strong value when OILMILL_DEBUG is off.` | Metti una chiave generata in `OILMILL_SECRET_KEY`. |
| `OILMILL_IDEMPOTENCY_TTL_HOURS must be longer than OILMILL_OFFLINE_MAX_AGE_HOURS.` | Togli le due variabili dal `.env` (default 72 e 48). |
| `OILMILL_SCALE_DEVICE_TOKEN: Device keys must be at least 24 characters long.` (o un'altra chiave) | Genera una chiave più lunga. |
| `... is the public development key: set a real key when OILMILL_DEBUG is off.` | Hai copiato una chiave di sviluppo: generane una nuova. |
| `password authentication failed for user "oilmill"` | `POSTGRES_PASSWORD` è cambiata dopo la creazione del database: rimetti quella di prima ([Configurazione](/manuale/installazione/configurazione/#segreti-e-database-obbligatori)). |
| un errore durante `Applying oilmill.<numero>...` | Una migrazione è fallita: torna alla versione precedente ([Aggiornamenti](/manuale/installazione/aggiornamenti/#tornare-indietro)). |

Per lanciare un comando di gestione mentre il backend non sta in piedi usa `run` al posto di
`exec`: `dc run --rm --no-deps backend python manage.py showmigrations oilmill`.

**Nel log del backend compare `!!! SSO CONFIGURATION ERROR`.**
Una variabile `OILMILL_OIDC_*` è sbagliata. Il backend parte lo stesso, con le impostazioni SSO di
prima. Il messaggio dice quale variabile correggere ([SSO](/manuale/installazione/sso/)).

## Accesso

**Il browser mostra `502 Bad Gateway`.**
nginx risponde ma il backend no: è fermo, sta ripartendo o sta applicando le migrazioni.
Controlla con `dc ps` e `dc logs --tail 100 backend`. Durante un aggiornamento aspetta che torni
`healthy`. I tablet già aperti continuano con i dati salvati e mostrano **Server non raggiungibile**.

**La pagina si apre, ma l'accesso non funziona e il log mostra `Invalid HTTP_HOST header`.**
Il nome usato dal browser non è in `OILMILL_ALLOWED_HOSTS`, e l'API risponde "Bad Request (400)".
Aggiungi il nome o l'IP e applica con `dc up -d`.

**Il login o un salvataggio viene rifiutato con `CSRF Failed: Origin checking failed`.**
L'indirizzo del browser (schema, nome e porta) non è in `OILMILL_CSRF_TRUSTED_ORIGINS`. Succede
con una porta diversa da 80 (`http://frantoio.lan:8080`) o con un proxy HTTPS davanti. Aggiungi
l'origine esatta e applica.

**"Troppi tentativi di accesso: riprova tra qualche minuto."**
Troppe password sbagliate. Il blocco scade entro 15 minuti; il contatore generale si azzera con
`dc exec backend python manage.py unlock_login <username>` ([Esercizio](/manuale/installazione/esercizio/#account-bloccati)).

**Non trovo il codice per creare il primo superuser.**
Il backend lo stampa a ogni avvio solo finché non esiste nessun account di persona:
`dc logs backend | grep -A 3 "setup code"`. Se non compare, un account esiste già: entra con
quello, oppure creane uno con `dc exec backend python manage.py createsuperuser`.

**L'accesso con l'SSO non riesce.**
La pagina di accesso mostra il motivo (per esempio **Il provider SSO non risponde: riprova tra poco.**).
I dettagli sono in `dc logs backend | grep -i sso`. Cause e rimedi in [SSO](/manuale/installazione/sso/).

## Bilancia

### La bilancia non pesa

Segui il log del lettore: `dc logs -f socket-reader`.

1. **Il servizio non c'è.** `dc ps` non mostra `socket-reader`: avvialo con `--profile scale`.
2. **`SCALE_ALLOWED_IPS not set: every connection is refused`.** `OILMILL_SCALE_ALLOWED_IPS` è
   vuota: mettici l'IP dell'indicatore e applica con `dc up -d`.
3. **`Rejected connection from <ip> (not in SCALE_ALLOWED_IPS)`.** L'indicatore si collega da un
   IP diverso da quello in lista: correggi la lista o l'IP dell'indicatore. Se l'IP rifiutato è
   della rete di Docker (`172.x.x.x`) e non dell'indicatore, Docker non sta passando l'IP
   sorgente al container.
   <!-- DA VERIFICARE: in quali configurazioni di Docker (rootless, userland-proxy, IPv6) il container vede l'IP del proxy di Docker invece di quello dell'indicatore. -->
4. **Nessuna riga `Scale connected from`.** L'indicatore non arriva al server: controlla IP e
   porta configurati sull'indicatore, che `OILMILL_SCALE_PORT` coincida con **Porta TCP** in
   **Configurazione bilancia**, e che la rete tra i due funzioni.
5. **Connesso, ma nessun `Ingest OK`.** I frame non vengono riconosciuti (lunghezza diversa da 83,
   48 o 17 caratteri) oppure non sono stabili. Il lettore scrive i frame non riconosciuti solo a
   livello di debug, quindi nel log non compaiono: controlla il formato impostato sull'indicatore
   e, per prova, togli **Solo frame stabili (stability = ST)**.
6. **`Ingest refused with 401` (o 403).** La chiave del lettore non è valida o il dispositivo è
   disattivato: controlla `OILMILL_SCALE_DEVICE_TOKEN` e l'admin di Django. Le pesate restano
   nello spool e partono quando la chiave è giusta.
7. **`Backend unreachable`.** Il backend è fermo: le pesate aspettano nello spool.
8. **Hai cambiato la configurazione nella pagina e non è cambiato nulla.** Il lettore la legge
   solo all'avvio: `dc restart socket-reader`.

In modalità client TCP, `Connection failed: ... retrying in 5s` vuol dire che l'indicatore non
accetta la connessione; con **Indirizzo IP della bilancia** vuoto il lettore prova `0.0.0.0`.
In modalità seriale, `Serial error` vuol dire che il dispositivo non è montato nel container o che
l'utente del container non può aprirlo ([Bilancia](/manuale/installazione/bilancia/#collegamento-seriale)).

**Due pesate per lo stesso carico, o nessuna per il secondo carico.**
Il lettore si riarma solo quando la piattaforma torna sotto 2 kg. Se tra due carichi la
piattaforma non si svuota del tutto, il secondo non viene preso; se il peso oscilla attorno ai
2 kg con il carico sopra, ne possono nascere due. Le copie si trovano con `weighing_duplicates`
([Esercizio](/manuale/installazione/esercizio/#pesate-doppie)).

## Muletto

**Le pesate del muletto non arrivano.**

1. `dc ps` non mostra `forklift-daemon`: avvialo con `--profile forklift`.
2. Il log (`dc logs -f forklift-daemon`) dice `start log=/data/forklift/extrim.log`, ma non compare
   mai `pushed batch`: il file nel container è vuoto o non esiste. Controlla che
   `OILMILL_FORKLIFT_LOG_DIR` sia la cartella giusta (percorso assoluto) e che il file si chiami
   esattamente `extrim.log`: `dc exec forklift-daemon ls -l /data/forklift/`.
3. Il log mostra `skip line at ...`: le righe non hanno il formato atteso ([Muletto](/manuale/installazione/muletto/#formato-delle-righe)).
4. Il log mostra `delivery failed (HTTPError: 401 ...)`: la chiave del muletto non è valida o il
   dispositivo è disattivato.

**Le pesate del muletto arrivano senza cliente.**
Il codice cliente della riga non esiste nel programma, o manca. La pesata resta da assegnare:
l'ufficio la assegna dalla pagina **Pesate**.

## Dispositivi

### Dispositivo fermo nella dashboard

Il dispositivo non chiama il server da più di 12 minuti, o non l'ha mai chiamato.

- Bilancia o muletto: il servizio è fermo o non raggiunge il backend. Controlla `dc ps` e il suo log.
- **disattivato**: è stato disattivato dall'admin di Django; riattivalo da lì se serve.
- **mai visto** per un dispositivo che non hai: togli la sua chiave dal `.env` e disattivalo
  dall'admin di Django ([Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo)).

## Tempo reale e schermi

**Le pagine non si aggiornano da sole quando un altro dispositivo salva.**
L'indicatore di connessione mostra **Aggiornamenti in tempo reale non disponibili: i dati si aggiornano a intervalli.**
Il websocket (`/ws/`) non si apre. Cause, dalla più frequente:

- Redis è fermo o pieno: `dc ps redis`, `dc logs --tail 50 redis`.
- Un proxy davanti a nginx non inoltra i websocket: deve passare gli header `Upgrade` e
  `Connection` su `/ws/`.
- Il nome usato dal browser non è in `OILMILL_ALLOWED_HOSTS` né in `OILMILL_CSRF_TRUSTED_ORIGINS`:
  il backend rifiuta l'origine. Con `*` in `OILMILL_ALLOWED_HOSTS` valgono solo le origini CSRF.
- La sessione è scaduta: esci e rientra.

Nel frattempo le pagine si aggiornano a intervalli e il lavoro non si ferma.

**Il QR della TV apre un indirizzo sbagliato.**
Il QR contiene `OILMILL_PUBLIC_BASE_URL`; se è vuota, l'indirizzo con cui la TV ha aperto la
pagina (per esempio `localhost`). Metti in `OILMILL_PUBLIC_BASE_URL` l'indirizzo che i telefoni
dei clienti raggiungono, con lo schema giusto, applica con `dc up -d` e ricarica la pagina della
TV: le immagini dei QR restano in cache per un'ora. Le ricevute già stampate tengono l'indirizzo
vecchio.

**La TV mostra Coda non disponibile o Dati non aggiornati.**
La TV non riceve risposta da `/api/v1/public-queue/` e riprova ogni 30 secondi. Controlla la rete
della TV e lo stato del backend.

## Avvisi ai clienti e notifiche

**Gli avvisi ai clienti (email, SMS) restano in attesa.**
Li invia il `worker`: controlla `dc ps worker` e `dc logs --tail 100 worker`. Poi controlla
server di posta e servizio SMS: dal menu apri **Configurazione**, scheda **Notifiche cliente**
([Configurazione](/manuale/amministrazione/configurazione/)).

**Nei modelli di notifica compare l'avviso sull'indirizzo pubblico mancante.**
Il testo usa `{portal_url}` e `OILMILL_PUBLIC_BASE_URL` è vuota: i link userebbero la prima
origine di `OILMILL_CSRF_TRUSTED_ORIGINS`. Imposta la variabile.

**Le notifiche push non arrivano.**
In HTTP il browser non le supporta ([HTTPS](/manuale/installazione/https/)).

## Backup e ripristino

**`backup.sh` si ferma con `OILMILL_BACKUP_PASSPHRASE_FILE: set OILMILL_BACKUP_PASSPHRASE_FILE (file with the passphrase)`.**
Manca la variabile con il percorso del file della passphrase: lancialo come nel cron
([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#backup-notturno)).

**`backup.sh` fallisce sul dump.**
Lo stack non è in piedi, o il comando non parte dalla cartella del repository: il dump si fa con
`exec` nel container `postgres`. Controlla `dc ps postgres`.

**`restore.sh` si ferma con `This replaces the current data. Re-run with --yes to confirm.`**
Aggiungi `--yes` come secondo argomento.

**`restore.sh` si ferma durante `pg_restore`.**
Il database ha uno schema diverso da quello del backup. Ripristina su un database vuoto
([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#ripristinare-su-un-database-vuoto)).

**Dopo il ripristino bilancia e muletto sono fermi.**
Lo script riavvia lo stack senza i profili: lancia `dc up -d`, con i profili.
