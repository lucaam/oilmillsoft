---
title: Esercizio
description: Controlli di ogni giorno sul server - stato dei servizi, log, compiti periodici, dispositivi, pesate doppie, account bloccati, conservazione dell'audit.
sidebar:
  order: 13
---

I controlli e le operazioni ricorrenti sul server in produzione. I comandi si lanciano dalla
radice del repository (`/opt/oilmillsoft`), dove compose trova il `.env` con i file e i profili
dello stack. La sintassi completa dei comandi è in [Comandi](/manuale/riferimento/comandi/).

## Stato dei servizi

```sh
docker compose ps
```

| Servizio | Stato atteso | Cosa controlla il compose |
|---|---|---|
| `postgres`, `redis` | `healthy` | `pg_isready`, `redis-cli ping` |
| `backend` | `healthy` | `/healthz` risponde: migrazioni applicate e server attivo. Risponde anche con Postgres fermo. |
| `worker` | `healthy` | risponde sul broker (`celery inspect ping`) |
| `beat` | `healthy` | ha aggiornato il file della pianificazione negli ultimi 15 minuti |
| `web` | `healthy` | nginx serve la pagina |
| `caddy`, `socket-reader`, `forklift-daemon` | `Up` | nessun controllo: per i dispositivi vale l'"ultimo contatto N min fa" della **Dashboard** |

Un servizio che riparte in continuazione mostra `Restarting`, uno che non passa il controllo
`unhealthy`: leggi il suo log.

## Log

I servizi scrivono su stdout, e Docker conserva i log.

```sh
# backend, worker e beat, in diretta
docker compose logs -f backend worker beat
# lettore della bilancia e daemon del muletto (solo i servizi dei profili attivi)
docker compose logs -f socket-reader forklift-daemon
# solo le ultime righe
docker compose logs --tail 200 backend
```

`OILMILL_LOG_LEVEL` (valore predefinito `INFO`) regola il livello dei messaggi del programma; Django resta a
`WARNING`. Dopo un cambio applica con `docker compose up -d`.

Docker ruota i log di ogni container di `docker-compose.prod.yml`: al massimo
`OILMILL_LOG_MAX_FILES` file (valore predefinito 5) da `OILMILL_LOG_MAX_SIZE` (valore predefinito `10m`). I messaggi
più vecchi si perdono: se ti serve un'indagine, salva il log prima con
`docker compose logs backend > backend.log`.

:::note
L'override HTTPS non imposta la rotazione per `caddy`, che usa le impostazioni del demone Docker
(`/etc/docker/daemon.json`).
:::

### Log di accesso e token

I link delle ricevute, delle partite e delle prenotazioni portano un token nell'indirizzo: chi lo
conosce apre la pagina o annulla la prenotazione. Per questo i log non lo scrivono in chiaro:

- il log di accesso è quello di nginx, nel servizio `web`. Non scrive le query string (`?t=…`, il
  `code` del rientro dall'SSO), scrive come `***` il token dei percorsi pubblici
  (`/api/v1/public/links/***/qr/`) e scrive il referer senza query string:
  ```sh
  docker compose logs -f web
  ```
- Daphne, il server del backend, non scrive un log di accesso (`--access-log /dev/null` in
  `docker-compose.prod.yml` e nell'immagine): le richieste riuscite non compaiono nel log del
  backend. Django vi scrive solo le risposte di errore (4xx e 5xx), con il percorso senza query
  string, per esempio `Not Found: /api/v1/…`. Prima di scrivere una riga, il backend sostituisce
  con `***` il token nei percorsi dei link pubblici (`/public/links/`, `/public/partite/`,
  `/public/booking/`) e il valore dei parametri `t` e `token`, anche nel traceback di un errore:
  `Not Found: /api/v1/public/links/***/`. Il backend toglie solo i token: un errore 500 scrive nel
  log il traceback con il testo dell'errore, che può riportare i valori dei dati su cui il
  programma lavorava. Per questo tratta il log del backend come riservato, e rileggilo prima di
  mandarlo a qualcuno;
- Caddy (`infra/https`) non tiene un log di accesso. Un proxy che aggiungi tu davanti a nginx non
  deve scrivere in chiaro query string e percorsi pubblici.

Per capire se una richiesta è arrivata, guarda quindi il log di `web`, non quello del backend.

## Compiti periodici

Il servizio `beat` lancia questi compiti, eseguiti dal `worker`. Gli orari sono di Roma.

| Orario | Compito | Cosa fa |
|---|---|---|
| ogni 30 minuti | `booking-no-shows` | Le prenotazioni confermate finite da più di due ore diventano assenze. |
| 3:15 | `purge-audit-events` | Cancella gli eventi di audit tecnici più vecchi della conservazione impostata ([sotto](#conservazione-dello-storico)). |
| 3:30 | `booking-retention` | Toglie nome e contatti dalle prenotazioni mai diventate conferimento, dopo il periodo di conservazione delle regole amministrative. |
| 3:45 | `clear-expired-sessions` | Cancella le sessioni scadute. |
| 4:00 | `purge-idempotency-keys` | Cancella le chiavi delle operazioni offline più vecchie di 72 ore. |
| 6:30 | `sian-deadline-refresh` | Ricalcola le scadenze del registro SIAN. |
| 6:45 | `reconciliation-nightly-scan` | Ricalcola i punti da riconciliare tra documenti e registro. |
| 7:30 | `staff-daily-digest` | Avvisa il personale d'ufficio di crediti scaduti, correzioni dell'olio in attesa, punti da riconciliare, scadenze SIAN e documenti HACCP scaduti o in scadenza (se il riepilogo è attivo nelle regole amministrative). |
| 17:00 | `booking-reminders` | Invia il promemoria alle prenotazioni confermate del giorno dopo. |

Se `beat` è fermo, nessuno di questi compiti parte. Se è fermo il `worker`, non partono nemmeno gli
avvisi ai clienti (email e SMS) e le notifiche delle prenotazioni: restano in attesa e partono
quando il worker torna. Controlla entrambi con `logs --tail 50 worker beat`.

## Conservazione dello storico

Gli eventi di audit (le azioni visibili nel **Registro attività**) sono di due classi. La classe
dipende dal tipo di evento e si scrive con l'evento:

- eventi tecnici: i tipi dell'elenco chiuso `TECHNICAL_EVENT_TYPES` in
  `apps/backend/oilmill/audit_retention.py` (coda, link pubblici delle ricevute, prenotazioni,
  richieste di invio degli avvisi, riepilogo giornaliero). Un evento della coda che registra i chili
  o i litri dell'olio di una molitura è normativo. Ogni notte si cancellano quelli oltre la
  conservazione impostata dal frantoio: dal menu **Impostazioni**, sezione **Coda, archivio e
  storico**, campo **Conservazione degli eventi tecnici** (in giorni; valore predefinito 400; `0` = conserva
  tutto). Lo modificano Superuser e Amministratore
  ([Impostazioni](/manuale/amministrazione/impostazioni/));
- eventi normativi: tutti gli altri tipi, compreso un tipo nuovo che non è nell'elenco. Non si
  cancellano mai in automatico: solo a mano, con `purge_regulatory_audit`, e solo quelli di almeno
  10 anni solari interi prima.

Cosa resta e cosa si perde è elencato in
[Registro delle attività](/manuale/funzioni/controllo/registro-attivita/#conservazione). La
migrazione `0138_audit_retention_data` porta a 400 il vecchio valore predefinito di 30 giorni; un
altro valore scelto dal frantoio resta. La migrazione `0148_audit_queue_oil_regulatory` rende
normativi gli eventi della coda già scritti che registrano l'olio (cambi di stato, avanzamenti e
loro annullamenti), così la pulizia notturna non li cancella. I backup conservano gli eventi
cancellati finché tieni quei backup.

Per lanciare la pulizia degli eventi tecnici a mano, con il valore impostato:

```sh
docker compose exec backend python manage.py purge_audit_events
```

Per gli eventi normativi, quando il titolare lo decide, prima conta quelli che si
cancellerebbero, poi cancellali con `--yes`:

```sh
docker compose exec backend python manage.py purge_regulatory_audit --older-than-years 10
docker compose exec backend python manage.py purge_regulatory_audit --older-than-years 10 --yes
```

Con 10 nel 2026 si cancellano gli eventi fino al 31/12/2015; il comando non accetta meno di 10
anni. Fai prima un backup. La pulizia resta nel registro come evento `audit.regulatory_purged`, che nel
**Registro attività** compare come **Eventi normativi oltre il termine di conservazione eliminati a mano**, con il numero di eventi, la data e gli anni: "Eliminati a mano … eventi normativi anteriori al … (oltre … anni)". Uscite e opzioni in
[Comandi](/manuale/riferimento/comandi/#purge_regulatory_audit).

## Dispositivi

Nella **Dashboard**, riquadro **Dispositivi**, ogni dispositivo mostra quando ha chiamato il server
l'ultima volta ("ultimo contatto … min fa"), **nessun contatto** o **Revocato**. **Revocato** vuol dire che la
sua variabile nel `.env` è vuota, o che un Superuser lo ha disattivato dall'admin di Django: il
backend rifiuta le sue chiamate.

- Bilancia e muletto inviano un segnale ogni 5 minuti anche senza pesate. Un dispositivo senza
  segnali da più di 12 minuti, o con **nessun contatto**, è fermo.
- Le sonde di temperatura aggiornano l'ultimo contatto a ogni invio di letture. Il repository non
  contiene il programma che le collega: se quel programma non manda anche un segnale periodico, con
  `OILMILL_TEMPERATURE_DEVICE_TOKEN` impostato le sonde risultano ferme nei periodi senza molitura.
  Per tenerle verdi, fai chiamare al programma delle sonde `POST /api/v1/devices/heartbeat/` con
  `Authorization: Device <chiave delle sonde>` ogni 5 minuti, come fanno bilancia e muletto: il
  backend accetta il segnale da ogni dispositivo con un token attivo e risponde `204`.
- Un dispositivo fermo: segui [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/#dispositivo-fermo-nella-dashboard).

Per spegnere un dispositivo svuota la sua variabile nel `.env` e lancia `docker compose up -d`:
il backend riparte e revoca la chiave. Le chiavi si cambiano e si revocano come in
[Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo).
Cosa vede l'amministratore è in [Dispositivi](/manuale/amministrazione/dispositivi/).

## Pesate doppie

```sh
docker compose exec backend python manage.py weighing_duplicates
```

Il comando cerca tre tipi di doppioni:

- **stesso riferimento** (`same reference`): copie rinominate `<riferimento>#dup-<id>` da una
  migrazione vecchia;
- **ripetizioni della bilancia** (`scale repeats`): stessa bilancia, stesso peso e stesso cliente a
  meno di 60 secondi, come le produceva il lettore vecchio (`--scale-window` cambia la finestra);
- **stesso evento del muletto con due riferimenti** (`same event, different reference`): un
  evento K54 salvato con il riferimento vecchio e con quello nuovo, per esempio dopo l'import di un
  backup.

Per ogni gruppo indica la pesata da tenere (`keep`) e le copie: `delete` quelle sicure, `MANUAL`
quelle da decidere a mano. Con `--resolve` cancella solo le copie sicure, cioè non validate e non
in una partita, e scrive per ognuna l'evento di audit `weighing.duplicate_removed`:

```sh
docker compose exec backend python manage.py weighing_duplicates --resolve
```

Le copie `MANUAL` passale all'ufficio, che le corregge dalla pagina **Pesate**.

## Account bloccati

Il login conta le password sbagliate in finestre di 15 minuti, che partono dal primo errore e non
si allungano:

- per utente e IP (`OILMILL_LOGIN_MAX_FAILURES`, valore predefinito 10): blocca solo quell'IP per
  quell'utente e scade da solo entro 15 minuti;
- per utente da qualsiasi IP (`OILMILL_LOGIN_MAX_FAILURES_TOTAL`, valore predefinito 50): blocca l'utente
  ovunque. Chiunque può tenerlo bloccato apposta con password sbagliate.

Il messaggio per l'utente è "Troppi tentativi di accesso: riprova tra qualche minuto.". Per
sbloccare subito il contatore generale:

```sh
docker compose exec backend python manage.py unlock_login <username>
```

Il comando non azzera il contatore per IP: da un tablet che ha sbagliato 10 volte bisogna
aspettare la fine della finestra. Per una password dimenticata usa `changepassword`
([Comandi](/manuale/riferimento/comandi/#comandi-di-django)); per un account disattivato, la
pagina **Utenti** ([Utenti](/manuale/amministrazione/utenti/)).

## Spazio su disco

```sh
docker system df          # immagini, container, volumi
docker volume ls          # i volumi oilmill_*
du -sh /srv/backups       # i backup
```

Le immagini vecchie degli aggiornamenti si liberano con `docker image prune`. `scripts/backup.sh`
cancella i backup più vecchi di 30 giorni, o di `OILMILL_BACKUP_KEEP_DAYS`
([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#backup-notturno)). Dopo un
ripristino il database sostituito resta in Postgres come `oilmill_before_restore` fino al
ripristino successivo, e occupa spazio nel volume `postgres_data`. Con
`OILMILL_BACKUP_VERIFY_RESTORE=1`, durante il backup lo stesso volume ospita anche una copia
temporanea del database.

## Il manuale

Questo manuale è servito dal nginx dell'immagine `web` all'indirizzo `https://<server>/manuale/`
(in HTTP semplice `http://<server>/manuale/`).
