---
title: Backup e ripristino
description: Backup cifrati del database e dei caricamenti, verifica mensile e ripristino, anche su un server nuovo.
sidebar:
  order: 11
---

`scripts/backup.sh` crea un archivio cifrato con gpg (AES256) che contiene il database
(`pg_dump` in formato custom) e i caricamenti (il volume `media`). `scripts/restore.sh` lo
rimette nello stack. Entrambi si lanciano dalla cartella del repository e usano
`docker compose -f docker-compose.prod.yml --env-file .env`.

## Cosa c'è nel backup e cosa no

| Nel backup | Fuori dal backup |
|---|---|
| Tutto il database: clienti, pesate, partite, documenti, registro SIAN, audit. Anche l'archivio protetto (certificati, XML delle fatture elettroniche e ricevute SdI, FIR, allegati HACCP), che sta nel database. | Il file `.env`: chiave segreta, password del database, chiavi dei dispositivi. |
| I caricamenti in `media` (il logo del frantoio). | Redis: code dei lavori e contatori, che si ricostruiscono. |
| | Gli spool dei dispositivi (`scale_spool`, `forklift_state`). |
| | Con HTTPS, il volume di Caddy `caddy_data`: certificati e, in modalità `internal`, la CA locale. |
| | Il codice e le immagini Docker: si ricostruiscono dal repository. |

:::danger
Senza la passphrase il backup è inutilizzabile, e senza il `.env` serve ricostruire la
configurazione a mano. Conserva passphrase e copia cifrata del `.env` fuori dal server.
:::

Con HTTPS in modalità `internal`, salva a parte anche il volume `caddy_data`: se lo perdi,
Caddy crea una CA nuova e il certificato radice va reinstallato su ogni dispositivo (vedi
[HTTPS](/manuale/installazione/https/#modalità-internal-ca-locale)). Per esempio, a stack avviato:

```sh
docker run --rm -v oilmill_caddy_data:/data -v /srv/backups:/out alpine \
  tar -C /data -czf /out/caddy_data-$(date +%Y%m%d).tar.gz .
```

Il file contiene la chiave privata della CA: proteggilo come la passphrase.

Il volume si chiama `oilmill_caddy_data` perché il progetto del compose di produzione si chiama
`oilmill`; `scripts/backup.sh` non lo include.

## Preparare

1. Crea il file della passphrase, leggibile solo da root:
   ```sh
   install -m 600 /dev/null /root/.oilmill-backup-pass
   python3 -c "import secrets; print(secrets.token_urlsafe(32))" > /root/.oilmill-backup-pass
   ```
2. Copia la passphrase fuori dal server (un gestore di password, una busta in cassaforte).
3. Prepara la cartella dei backup su un disco diverso da quello dei volumi, per esempio `/srv/backups`.
4. Salva una copia cifrata del `.env`, e rifallo a ogni modifica del `.env`:
   ```sh
   cd /opt/oilmillsoft
   gpg --batch --yes --pinentry-mode loopback --passphrase-file /root/.oilmill-backup-pass \
       --symmetric --cipher-algo AES256 -o /srv/backups/oilmill-env.gpg .env
   ```

## Fare un backup

Lo stack deve essere in piedi (il dump si fa dal container `postgres`):

```sh
cd /opt/oilmillsoft
OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/backup.sh /srv/backups
```

Il risultato è `backup written: /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg`. Senza argomento lo
script scrive in `./backups`. Il backup non ferma il lavoro: l'ufficio può continuare.

### Backup notturno

```sh
# /etc/cron.d/oilmill
30 2 * * * root cd /opt/oilmillsoft && OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/backup.sh /srv/backups >> /var/log/oilmill-backup.log 2>&1
```

Le 2:30 vengono prima dei [compiti notturni](/manuale/installazione/esercizio/#compiti-periodici),
che partono alle 3:15.

- Copia `/srv/backups` su un secondo supporto: un NAS o un disco esterno a rotazione.
- Lo script non cancella i backup vecchi. Decidi con il titolare quanti tenerne e aggiungi una
  pulizia al cron, per esempio
  `find /srv/backups -name 'oilmill-*.tar.gpg' -mtime +30 -delete` per tenere gli ultimi 30 giorni.
- Controlla ogni tanto `/var/log/oilmill-backup.log`: un errore lascia il cron muto.

## Verificare un backup ogni mese

Un backup mai provato non è un backup. Due livelli di prova.

**1. L'archivio si apre e contiene il dump.**

```sh
gpg --batch --pinentry-mode loopback --passphrase-file /root/.oilmill-backup-pass \
    --decrypt /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg | tar -tvf -
```

Devono comparire `db.dump` (non vuoto) e `media.tar`.

**2. Il dump si ripristina.** In un Postgres usa e getta, senza toccare lo stack:

```sh
PROVA=$(mktemp -d)
gpg --batch --pinentry-mode loopback --passphrase-file /root/.oilmill-backup-pass \
    --decrypt /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg | tar -C "$PROVA" -xf -
docker run -d --name oilmill-prova-restore -e POSTGRES_PASSWORD=prova postgres:16
until docker exec oilmill-prova-restore pg_isready -h 127.0.0.1 -U postgres; do sleep 2; done
docker exec -i oilmill-prova-restore pg_restore -U postgres -d postgres --no-owner < "$PROVA/db.dump"
docker exec oilmill-prova-restore psql -U postgres -c "select count(*) from oilmill_customer;" -c "select count(*) from oilmill_weighing;"
docker rm -f oilmill-prova-restore
rm -rf "$PROVA"
```

I conteggi devono corrispondere, all'incirca, a clienti e pesate del programma.

:::caution
Il dump estratto contiene i dati personali dei clienti: cancella la cartella temporanea e il
container appena finito, come negli ultimi due comandi.
:::

La prova completa è un ripristino su un secondo server ([sotto](#ripristinare-su-un-server-nuovo)).
Su una copia completa `worker` e `beat` partono subito e inviano davvero email, SMS e promemoria
delle prenotazioni con i canali salvati nel database: fai la prova su un server senza accesso a
internet in uscita.

## Ripristinare

:::danger
Il ripristino sostituisce il database e i caricamenti attuali. Tutto quello che è stato registrato
dopo il backup va perso.
:::

### Sullo stesso stack, stessa versione

Il caso normale: lo stack gira con la stessa versione del programma che ha fatto il backup.

```sh
cd /opt/oilmillsoft
OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/restore.sh /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg --yes
```

Lo script:

1. senza `--yes` si ferma subito con `This replaces the current data. Re-run with --yes to confirm.`, prima di toccare qualsiasi cosa;
2. decifra l'archivio;
3. ferma `web`, `backend`, `worker`, `beat`, `socket-reader` e `forklift-daemon`, lasciando su Postgres e Redis;
4. ripristina il database con `pg_restore --clean --if-exists`;
5. sostituisce i caricamenti;
6. riavvia lo stack con `up -d` e scrive `restored from <file>`.

L'`up -d` finale non riavvia la bilancia e il muletto, che hanno un profilo. Riavviali tu:

```sh
docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift up -d
```

### Ripristinare su un database vuoto

Serve quando il database attuale ha uno schema diverso da quello del backup, per esempio dopo un
aggiornamento andato male: `pg_restore --clean` non riesce a eliminare le tabelle che hanno
dipendenze create dalla versione più recente, e lo script si ferma.

<!-- DA VERIFICARE: il fallimento di pg_restore --clean su un database con tabelle più recenti è dedotto da come funziona pg_restore e da set -e in scripts/restore.sh, non provato. -->

1. Verifica il backup (livello 1 sopra).
2. Ferma lo stack ed elimina il volume del database:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift down
   docker volume rm oilmill_postgres_data
   ```
3. Avvia solo Postgres e Redis: il database nasce vuoto.
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env up -d postgres redis
   ```
4. Lancia `scripts/restore.sh` come sopra. All'avvio il backend applica le migrazioni mancanti
   della versione del codice presente sul server.
5. Riavvia bilancia e muletto con i profili.

:::danger
`docker volume rm oilmill_postgres_data` cancella il database attuale. Fallo solo dopo aver
verificato che il backup si apre.
:::

### Ripristinare su un server nuovo

1. Prepara il server come nella [prima installazione](/manuale/installazione/prima-installazione/), fino al clone del codice.
2. Decifra la copia del `.env`:
   ```sh
   gpg --batch --pinentry-mode loopback --passphrase-file /root/.oilmill-backup-pass \
       --decrypt /srv/backups/oilmill-env.gpg > /opt/oilmillsoft/.env
   chmod 600 /opt/oilmillsoft/.env
   ```
3. Costruisci le immagini e avvia solo Postgres e Redis:
   ```sh
   cd /opt/oilmillsoft
   docker compose -f docker-compose.prod.yml --env-file .env build
   docker compose -f docker-compose.prod.yml --env-file .env up -d postgres redis
   ```
4. Lancia `scripts/restore.sh`, poi avvia i profili dei dispositivi.

Non creare il primo superuser: gli account arrivano con il database.

## Dopo un ripristino

- **Pesate del muletto.** Il daemon ricorda di aver già inviato le righe arrivate dopo il backup,
  che però non sono più nel database. Fagli rileggere il log dall'inizio
  ([Muletto](/manuale/installazione/muletto/#rileggere-il-log-dallinizio)): i doppioni vengono
  riconosciuti.
- **Pesate della bilancia.** Quelle confermate dal backend dopo il backup sono perse, e il lettore
  non ha un log da rileggere: vanno registrate a mano dall'ufficio.
- **Sessioni.** Valgono quelle salvate nel backup: chi è entrato dopo deve rientrare.
- Avvisa l'ufficio dell'ora del backup ripristinato, così controlla le operazioni fatte dopo.
