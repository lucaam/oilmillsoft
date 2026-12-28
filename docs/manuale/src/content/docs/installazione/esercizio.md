---
title: Esercizio
description: Controlli di ogni giorno sul server - stato dei servizi, log, compiti periodici, dispositivi, pesate doppie, account bloccati, conservazione dell'audit.
sidebar:
  order: 13
---

I controlli e le operazioni ricorrenti sul server in produzione. I comandi si lanciano dalla
cartella del repository (`/opt/oilmillsoft`). La sintassi completa dei comandi è in
[Comandi](/manuale/riferimento/comandi/). Con HTTPS (Caddy) aggiungi
`-f infra/https/compose.yml` dopo `-f docker-compose.prod.yml`.

## Stato dei servizi

```sh
docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift ps
```

`backend` deve essere `healthy`; `postgres` e `redis` `healthy`; gli altri `Up`. Un servizio che
riparte in continuazione mostra `Restarting`: leggi il suo log.

## Log

I servizi scrivono su stdout, e Docker conserva i log.

```sh
# backend, worker e beat, in diretta
docker compose -f docker-compose.prod.yml --env-file .env logs -f backend worker beat
# lettore della bilancia e daemon del muletto
docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift logs -f socket-reader forklift-daemon
# solo le ultime righe
docker compose -f docker-compose.prod.yml --env-file .env logs --tail 200 backend
```

`OILMILL_LOG_LEVEL` (default `INFO`) regola il livello dei messaggi del programma; Django resta a
`WARNING`. Dopo un cambio applica con `up -d`.

:::tip
Il compose non limita la dimensione dei log: con il driver predefinito di Docker crescono senza
fine. Imposta la rotazione nel demone Docker (`/etc/docker/daemon.json`, opzioni `log-opts`
`max-size` e `max-file`) e riavvia Docker in un momento senza lavoro.
:::

## Compiti periodici

Il servizio `beat` lancia questi compiti, eseguiti dal `worker`. Gli orari sono di Roma.

| Orario | Compito | Cosa fa |
|---|---|---|
| ogni 30 minuti | `booking-no-shows` | Le prenotazioni confermate finite da più di due ore diventano assenze. |
| 3:15 | `purge-audit-events` | Cancella gli eventi di audit più vecchi della conservazione impostata ([sotto](#conservazione-dello-storico)). |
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

Gli eventi di audit (le azioni visibili nel **Registro attività**) si cancellano ogni notte oltre la
conservazione impostata dal frantoio. Il valore si cambia dal menu **Impostazioni**, sezione
**Coda, archivio e storico**, campo **Conservazione dello storico azioni** (in giorni; `0` =
conserva tutto). Lo modificano Superuser e Amministratore
([Impostazioni](/manuale/amministrazione/impostazioni/)).

:::caution
Il valore predefinito è **30 giorni**: senza cambiarlo, lo storico delle azioni più vecchio di un
mese si cancella ogni notte e non torna. Fai decidere al titolare quanto tenerlo prima di aprire
la campagna. I backup conservano gli eventi cancellati finché tieni quei backup.
:::

Per lanciare la pulizia a mano, con il valore impostato:

```sh
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py purge_audit_events
```

## Dispositivi

Nella **Dashboard**, riquadro **Dispositivi**, ogni dispositivo mostra quando ha chiamato il server
l'ultima volta ("visto … min fa"), **mai visto** o **disattivato**.

- Bilancia e muletto inviano un segnale ogni 5 minuti anche senza pesate. Un dispositivo senza
  segnali da più di 12 minuti, o mai visto, è fermo.
- Le sonde di temperatura chiamano il server solo quando inviano letture: con
  `OILMILL_TEMPERATURE_DEVICE_TOKEN` impostato possono risultare fermi nei periodi senza molitura.
  <!-- DA VERIFICARE: se le sonde vere inviano un segnale periodico; il repository descrive solo l'endpoint delle letture. -->
- Un dispositivo fermo: segui [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/#dispositivo-fermo-nella-dashboard).

<!-- screenshot: dashboard-dispositivi | /dashboard | superuser | Riquadro Dispositivi della dashboard con bilancia e muletto -->

Le chiavi si cambiano e si revocano come in [Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo).
Cosa vede l'amministratore è in [Dispositivi](/manuale/amministrazione/dispositivi/).

## Pesate doppie

```sh
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py weighing_duplicates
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
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py weighing_duplicates --resolve
```

Le copie `MANUAL` passale all'ufficio, che le corregge dalla pagina **Pesate**.

## Account bloccati

Il login conta le password sbagliate in finestre di 15 minuti, che partono dal primo errore e non
si allungano:

- per utente e IP (`OILMILL_LOGIN_MAX_FAILURES`, default 10): blocca solo quell'IP per
  quell'utente e scade da solo entro 15 minuti;
- per utente da qualsiasi IP (`OILMILL_LOGIN_MAX_FAILURES_TOTAL`, default 50): blocca l'utente
  ovunque. Chiunque può tenerlo bloccato apposta con password sbagliate.

Il messaggio per l'utente è "Troppi tentativi di accesso: riprova tra qualche minuto.". Per
sbloccare subito il contatore generale:

```sh
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py unlock_login <username>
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

Le immagini vecchie degli aggiornamenti si liberano con `docker image prune`. I backup vecchi non
si cancellano da soli ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/#backup-notturno)).

## Il manuale

Questo manuale è servito dal nginx dell'immagine `web` all'indirizzo `http://<server>/manuale/`.
