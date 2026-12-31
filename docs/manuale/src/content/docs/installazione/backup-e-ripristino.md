---
title: Backup e ripristino
description: Backup cifrati e verificati del database, dei caricamenti, del .env e dei certificati, il dump ricaricato in un database temporaneo, la prova mensile su una copia isolata e il ripristino, anche su un server nuovo.
sidebar:
  order: 11
---

`scripts/backup.sh` crea un archivio cifrato con gpg (AES256), lo verifica e cancella i backup
più vecchi. `scripts/restore.sh` lo rimette in uno stack. Entrambi si spostano da soli nella
radice del repository e usano lo stack del `.env`: i file di `COMPOSE_FILE`, i profili di
`COMPOSE_PROFILES` e il progetto. Con `OILMILL_ENV_FILE=/percorso/.env` lavorano su un altro
stack, per esempio una copia di prova.

## Cosa c'è nel backup e cosa no

| Nel backup | Fuori dal backup |
|---|---|
| `db.dump`: tutto il database (`pg_dump` in formato custom): clienti, pesate, partite, documenti, registro SIAN, audit. Anche l'archivio protetto (certificati, XML delle fatture elettroniche e ricevute SdI, FIR, allegati HACCP), che sta nel database. | Gli spool dei dispositivi (`scale_spool`, `forklift_state`): le pesate in attesa le reinviano i dispositivi, e uno spool vecchio rimanderebbe pesate già registrate. |
| `media.tar`: i caricamenti (il logo del frantoio). | Redis: code dei lavori e contatori, che si ricostruiscono. |
| `env`: il file d'ambiente dello stack. | Il codice e le immagini Docker: si ricostruiscono dal repository. |
| `caddy_data.tar`, con l'override HTTPS: certificati e, in modalità `internal`, la CA locale. | |
| `meta.txt`: data, commit e progetto compose del backup. | |

La `OILMILL_SECRET_KEY` del `.env` firma le sessioni, le chiavi del portale, il codice di primo
avvio e l'impronta dei contatti delle prenotazioni: dati ripristinati con un'altra chiave li
perdono. Per questo il `.env` entra nel backup.

:::danger
Senza la passphrase il backup è inutilizzabile, anche il `.env` che contiene. Conserva la
passphrase fuori dal server, insieme a una copia del `.env`, per esempio in un gestore di
password.
:::

Il file `caddy_data.tar` contiene la chiave privata della CA: un archivio di backup va protetto
come la passphrase. Se `caddy_data` non esiste ancora, perché Caddy non è mai partito, lo script
lo scrive nel log e fa il backup senza.

## Preparare

1. Crea il file della passphrase, leggibile solo da root:
   ```sh
   install -m 600 /dev/null /root/.oilmill-backup-pass
   python3 -c "import secrets; print(secrets.token_urlsafe(32))" > /root/.oilmill-backup-pass
   ```
2. Copia la passphrase e il `.env` fuori dal server (un gestore di password, una busta in
   cassaforte). Rifallo a ogni modifica del `.env`.
3. Prepara la cartella dei backup su un disco diverso da quello dei volumi, per esempio `/srv/backups`.

## Fare un backup

Lo stack deve essere in piedi (il dump si fa dal container `postgres`):

```sh
OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass /opt/oilmillsoft/scripts/backup.sh /srv/backups
```

Lo script:

1. scrive `backup of project 'oilmill' (<file di COMPOSE_FILE>)`;
2. fa il dump e lo rilegge con `pg_restore --list`: un dump illeggibile ferma tutto con
   `the database dump does not read back`;
3. solo con `OILMILL_BACKUP_VERIFY_RESTORE=1`, carica il dump in un database temporaneo (vedi
   [Verificare che il dump si ricarichi](#verificare-che-il-dump-si-ricarichi));
4. raccoglie caricamenti, `.env` e, con HTTPS, `caddy_data`;
5. cifra l'archivio, poi lo decifra e controlla che contenga tutti i file. Un archivio che non
   passa la verifica non viene tenuto e lo script esce con errore;
6. scrive `backup written and verified: /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg (...)`;
7. cancella dalla cartella i backup `oilmill-*.tar.gpg` più vecchi di `OILMILL_BACKUP_KEEP_DAYS`
   giorni (valore predefinito 30; `0` li tiene tutti), con una riga `removed (older than 30 days): ...` per
   ognuno.

Senza argomento lo script scrive nella cartella `backups` della cartella da cui lo lanci. Il
backup non ferma il lavoro: l'ufficio può continuare.

### Verificare che il dump si ricarichi

La lettura con `pg_restore --list` dice che il file è un dump valido, non che si ricarica. Con
`OILMILL_BACKUP_VERIFY_RESTORE=1` lo script lo carica davvero, nello stesso Postgres:

```sh
OILMILL_BACKUP_VERIFY_RESTORE=1 OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass /opt/oilmillsoft/scripts/backup.sh /srv/backups
```

1. crea un database temporaneo `<POSTGRES_DB>_backup_verify_<numero del processo>`, per esempio
   `oilmill_backup_verify_4242`, e ci carica il dump in una sola transazione;
2. controlla che la copia contenga le migrazioni applicate: un dump vuoto o di un altro database
   ferma tutto con `the restored dump has no applied migrations`;
3. cancella il database temporaneo e scrive
   `the dump restores (<N> migrations applied) into a scratch database, dropped`.

Il database temporaneo viene cancellato anche se il backup fallisce o viene interrotto. Un dump
che non si carica ferma il backup con `the database dump does not restore`, e l'archivio non viene
scritto. Il valore predefinito è `0`, nessun caricamento; un valore diverso da `0` o `1` ferma lo
script con `OILMILL_BACKUP_VERIFY_RESTORE must be 0 or 1`.

Durante la verifica il volume `postgres_data` deve avere spazio per una seconda copia del
database, e il backup dura di più. Non sostituisce la
[prova mensile del ripristino](#provare-il-ripristino-ogni-mese): non controlla caricamenti,
`.env` e certificati, né che il programma parta sui dati.

### Backup notturno

```sh
# /etc/cron.d/oilmill
30 2 * * * root OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass /opt/oilmillsoft/scripts/backup.sh /srv/backups >> /var/log/oilmill-backup.log 2>&1
```

Le 2:30 vengono prima dei [compiti notturni](/manuale/installazione/esercizio/#compiti-periodici),
che partono alle 3:15.

- Copia `/srv/backups` su un secondo supporto: un NAS o un disco esterno a rotazione.
- Per tenere i backup più o meno di 30 giorni, aggiungi `OILMILL_BACKUP_KEEP_DAYS=<giorni>` alla
  riga del cron. Decidilo con il titolare.
- Per ricaricare ogni notte il dump in un database temporaneo, aggiungi
  `OILMILL_BACKUP_VERIFY_RESTORE=1` alla riga del cron, se il disco di Postgres ha spazio per una
  seconda copia del database ([Verificare che il dump si ricarichi](#verificare-che-il-dump-si-ricarichi)).
- Controlla ogni tanto `/var/log/oilmill-backup.log`: un errore di verifica non lascia un backup
  a metà, ma va visto.

## Provare il ripristino ogni mese

La prova gira sullo stesso server, in un progetto compose separato, con volumi propri, un'altra
porta e gli invii spenti: il database ripristinato contiene i contatti veri dei clienti e la
configurazione vera di posta e SMS, e con worker e beat accesi partirebbero email e SMS veri. La
produzione non si ferma.

1. Prepara un file d'ambiente per la copia, fuori dal repository:
   ```sh
   install -d -m 700 /srv/oilmill-restore-test
   cp /opt/oilmillsoft/.env /srv/oilmill-restore-test/.env && chmod 600 /srv/oilmill-restore-test/.env
   ```
2. In quel file cambia, o aggiungi in fondo, queste righe:
   ```sh
   COMPOSE_PROJECT_NAME=oilmill-restoretest
   COMPOSE_FILE=docker-compose.prod.yml
   COMPOSE_PROFILES=
   OILMILL_HTTP_PORT=8081
   OILMILL_OUTBOUND_MESSAGES_ENABLED=false
   OILMILL_ENV_FILE=/srv/oilmill-restore-test/.env
   ```
   - `COMPOSE_FILE` senza l'override HTTPS: il Caddy della copia occuperebbe le porte 80 e 443.
   - `COMPOSE_PROFILES` vuota: nessun dispositivo nella copia.
   - `OILMILL_ENV_FILE` fa caricare ai container della copia questo file e non il `.env` della
     produzione, anche nei comandi lanciati a mano.
   - `OILMILL_SECRET_KEY` resta quella della produzione: i dati ripristinati restano leggibili.
3. Controlla il progetto della copia, dalla radice del repository:
   ```sh
   cd /opt/oilmillsoft
   docker compose --env-file /srv/oilmill-restore-test/.env config | head -n 1   # name: oilmill-restoretest
   ```
   Se la riga dice `name: oilmill`, il file della copia è sbagliato: correggilo prima di andare
   avanti.
4. Lancia il ripristino nella copia:
   ```sh
   OILMILL_ENV_FILE=/srv/oilmill-restore-test/.env OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass \
     scripts/restore.sh /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg --yes
   ```
   Lo script deve scrivere `project 'oilmill-restoretest'` e
   `outgoing e-mails, SMS and pushes of this stack: off`. Prosegue senza chiedere altro: se
   scrive altro, interrompilo subito con `Ctrl+C`. Il database corrente viene sostituito solo a
   caricamento finito.
5. Da un browser apri `http://<server>:8081`, con un nome che sia in `OILMILL_ALLOWED_HOSTS` del
   file della copia. Controlla accesso, clienti, partite e documenti dell'ultimo giorno del backup.
   Per provare anche i salvataggi aggiungi l'origine `http://<server>:8081` a
   `OILMILL_CSRF_TRUSTED_ORIGINS` del file della copia e applica con
   `docker compose --env-file /srv/oilmill-restore-test/.env up -d`.
6. Smonta la copia con i suoi volumi:
   ```sh
   docker compose --env-file /srv/oilmill-restore-test/.env ps
   docker compose --env-file /srv/oilmill-restore-test/.env down -v
   ```

:::caution
Prima di `down -v` controlla che `ps` elenchi solo container `oilmill-restoretest-…`. `down -v`
sul progetto sbagliato cancella il database della produzione.
:::

Nella copia gli avvisi ai clienti non partono: risultano non inviati con il motivo
**Canale non abilitato in Configurazione**. Il file `/srv/oilmill-restore-test/.env` contiene i
segreti della produzione: cancellalo a prova finita, se non lo riusi il mese dopo.

## Ripristinare

:::danger
Il ripristino sostituisce il database e i caricamenti dello stack del file d'ambiente (valore
predefinito `.env`). Tutto quello che è stato registrato dopo il backup va perso.
:::

### Sullo stesso stack

```sh
OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass /opt/oilmillsoft/scripts/restore.sh /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg --yes
```

Lo script:

1. senza `--yes` si ferma subito con `This replaces the data of the target stack. Re-run with --yes to confirm.`, prima di toccare qualsiasi cosa;
2. decifra l'archivio e scrive progetto, file di compose e file d'ambiente, e se gli invii in
   uscita (email, SMS, push) dello stack sono accesi (`ON`) o spenti (`off`);
3. avvisa con `WARNING:` se il backup viene da un altro commit, o se la `OILMILL_SECRET_KEY` del
   file d'ambiente è diversa da quella del backup;
4. se lo lanci da un terminale, chiede di scrivere il nome del progetto
   (`Type the project name '<progetto>' to restore into it:`): se il nome non coincide si ferma
   con `not confirmed, nothing changed`, senza toccare nulla. Da cron o da uno script, cioè
   senza terminale, non chiede;
5. ferma tutti i servizi attivi tranne Postgres e Redis;
6. carica il dump in un database nuovo e, solo a caricamento finito, lo mette al posto di quello
   corrente. Il database sostituito resta come `<POSTGRES_DB>_before_restore` (per esempio
   `oilmill_before_restore`) fino al ripristino successivo;
7. sostituisce i caricamenti e, se lo stack ha l'override HTTPS, il volume `caddy_data`;
8. riavvia i servizi che erano attivi, dispositivi compresi, più quelli di `COMPOSE_PROFILES`, e
   scrive `restored from <file>`.

Se il caricamento del dump fallisce, lo script cancella il database nuovo, riavvia i servizi e
scrive `the restore failed: the current data is untouched`: i dati restano com'erano.

Il file d'ambiente non viene mai sovrascritto. All'avvio il backend applica le migrazioni del
codice presente sul server ai dati ripristinati: un backup di una versione precedente viene
portato alla versione attuale. Per tornare invece alla versione del backup, fai prima
`git checkout` del commit scritto in `meta.txt`, poi il ripristino
([Aggiornamenti](/manuale/installazione/aggiornamenti/#tornare-indietro)).

### Su un server nuovo

1. Prepara il server come nella [prima installazione](/manuale/installazione/prima-installazione/),
   fino al clone del codice, e copia sul server il file della passphrase e il backup.
2. Estrai dal backup il `.env` e leggi il commit del backup:
   ```sh
   cd /opt/oilmillsoft
   gpg --decrypt --passphrase-file /root/.oilmill-backup-pass --pinentry-mode loopback /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg | tar -xOf - env > .env
   chmod 600 .env
   gpg --decrypt --passphrase-file /root/.oilmill-backup-pass --pinentry-mode loopback /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg | tar -xOf - meta.txt
   ```
3. Se vuoi la stessa versione del backup, `git checkout <commit di meta.txt>`.
4. Costruisci e avvia lo stack:
   ```sh
   docker compose up -d --build
   ```
5. Lancia il ripristino:
   ```sh
   OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/restore.sh /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg --yes
   ```

Non creare il primo superuser: gli account arrivano con il database. Con HTTPS in modalità
`internal` la CA arriva con `caddy_data`: i dispositivi che si fidavano della radice vecchia non
devono reinstallarla.

## Dopo un ripristino

- **Pesate del muletto.** Il daemon ricorda di aver già inviato le righe arrivate dopo il backup,
  che però non sono più nel database. Fagli rileggere il log dall'inizio
  ([Muletto](/manuale/installazione/muletto/#rileggere-il-log-dallinizio)): i doppioni vengono
  riconosciuti.
- **Pesate della bilancia.** Quelle confermate dal backend dopo il backup sono perse, e il lettore
  non ha un log da rileggere: vanno registrate a mano dall'ufficio.
- **Sessioni.** Valgono quelle salvate nel backup: chi è entrato dopo deve rientrare.
- Avvisa l'ufficio dell'ora del backup ripristinato, così controlla le operazioni fatte dopo.
