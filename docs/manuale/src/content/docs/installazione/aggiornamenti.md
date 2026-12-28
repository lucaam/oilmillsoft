---
title: Aggiornamenti
description: Aggiornare OilMillSoft a una nuova versione e tornare alla precedente, con o senza migrazioni del database.
sidebar:
  order: 12
---

Un aggiornamento scarica il codice nuovo, ricostruisce le immagini e ricrea i container. Le
migrazioni del database si applicano da sole all'avvio del backend.

:::note
Con HTTPS (Caddy) aggiungi `-f infra/https/compose.yml` dopo `-f docker-compose.prod.yml` in
tutti i comandi di questa pagina: senza l'override `web` viene ricreato sulla porta 80, che
Caddy tiene già occupata, e non riparte. Vedi
[HTTPS](/manuale/installazione/https/#avviare).
:::

## Prima di aggiornare

- Scegli un momento senza lavoro in corso: durante le migrazioni il backend non risponde, e
  nginx dà 502. Il compose concede fino a 5 minuti prima di considerare il backend non sano.
- Leggi le note di rilascio in `docs/release-notes/`, se ce ne sono per la nuova versione.
- Annota la versione attuale e l'ultima migrazione applicata: servono per tornare indietro.
  ```sh
  cd /opt/oilmillsoft
  git log -1 --oneline
  docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py showmigrations oilmill | tail -n 1
  ```
  La seconda riga ha la forma `[X] 0133_...`: annota il numero.

## Aggiornare

1. Fai un backup:
   ```sh
   OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/backup.sh /srv/backups
   ```
2. Scarica il codice nuovo:
   ```sh
   git pull
   ```
   Se hai modificato `docker-compose.prod.yml` (per esempio per la [bilancia seriale](/manuale/installazione/bilancia/#collegamento-seriale)),
   `git pull` può segnalare un conflitto: riapplica la tua modifica sul file nuovo.
3. Controlla se sono arrivate variabili nuove nel modello:
   ```sh
   git diff HEAD@{1} -- .env.example
   ```
   Aggiungi al tuo `.env` quelle che servono.
4. Ricostruisci e ricrea i container, con i profili dei dispositivi che usi:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift up -d --build
   ```
   Senza i profili, `socket-reader` e `forklift-daemon` restano con le immagini vecchie.
5. Segui l'avvio del backend fino a `healthy`:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env logs -f backend
   docker compose -f docker-compose.prod.yml --env-file .env ps
   ```
   Nel log compaiono le migrazioni applicate (`Applying oilmill.0134_... OK`) e poi l'avvio di Daphne.

## Verificare

- `docker compose ... ps`: `backend` `healthy`, gli altri `Up`.
- Da un PC della LAN: accesso, una pagina con dati (**Pesate**, **Coda Attiva**), un salvataggio.
- Nella **Dashboard**, riquadro **Dispositivi**: bilancia e muletto visti da pochi minuti.
- I log di `worker` e `beat` senza errori:
  ```sh
  docker compose -f docker-compose.prod.yml --env-file .env logs --tail 50 worker beat
  ```

Le immagini vecchie restano sul disco. Quando l'aggiornamento è confermato puoi liberare spazio
con `docker image prune`.

## Tornare indietro

Il repository non ha tag di rilascio: si torna al commit annotato prima dell'aggiornamento.

### Senza migrazioni nuove

Se l'ultima migrazione è la stessa di prima:

```sh
git checkout <commit precedente>
docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift up -d --build
```

### Con migrazioni nuove, tenendo i dati

Le migrazioni del progetto sono reversibili. Annullale **con il codice nuovo ancora sul server**,
perché è il codice nuovo che sa come annullarle:

1. Ferma i servizi che scrivono:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift stop web backend worker beat socket-reader forklift-daemon
   ```
2. Riporta il database all'ultima migrazione della versione precedente (il numero annotato):
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env run --rm --no-deps backend python manage.py migrate oilmill 0133
   ```
3. Torna al codice precedente e ricostruisci:
   ```sh
   git checkout <commit precedente>
   docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift up -d --build
   ```

:::caution
Annullare una migrazione elimina le colonne e le tabelle che aveva creato, con i dati inseriti lì
dopo l'aggiornamento. I dati delle tabelle che esistevano già restano.
:::

### Ripristinando il backup

Se le migrazioni non si annullano, o il database è in uno stato incerto, ripristina il backup fatto
al passo 1. Tutto quello che è stato registrato dopo il backup va perso.

1. `git checkout <commit precedente>` e ricostruisci le immagini con
   `docker compose -f docker-compose.prod.yml --env-file .env build`.
2. Segui [Ripristinare su un database vuoto](/manuale/installazione/backup-e-ripristino/#ripristinare-su-un-database-vuoto):
   il database attuale ha lo schema della versione nuova.

## Se l'aggiornamento si ferma

- **Il backend riparte in continuazione.** Una migrazione o un controllo dell'avvio è fallito.
  Leggi la causa con `docker compose ... logs --tail 200 backend` e cercala in
  [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/#avvio-e-aggiornamenti).
  Se non la risolvi in poco tempo, torna indietro.
- **`up -d` termina con `dependency failed to start`.** Il backend non è diventato sano entro 5
  minuti: stesso controllo del punto sopra.
