---
title: Aggiornamenti
description: Aggiornare OilMillSoft a una nuova versione e tornare alla precedente, con o senza migrazioni del database.
sidebar:
  order: 12
---

Un aggiornamento scarica il codice nuovo, ricostruisce le immagini e ricrea i container. Le
migrazioni del database si applicano da sole all'avvio del backend. I comandi si lanciano dalla
radice del repository (`/opt/oilmillsoft`): file di compose e profili dei dispositivi vengono da
`COMPOSE_FILE` e `COMPOSE_PROFILES` nel `.env`, quindi lo stesso `docker compose up -d --build`
ricrea anche Caddy, il lettore della bilancia e il daemon del muletto.

## Prima di aggiornare

- Scegli un momento senza lavoro in corso. Durante le migrazioni il backend non risponde, e
  worker, beat, `web` e dispositivi ripartono solo quando il backend è di nuovo sano: il compose
  gli concede fino a 20 minuti.
- Leggi le [Novità](/manuale/novita/) della nuova versione.
- Annota la versione attuale e l'ultima migrazione applicata: servono per tornare indietro.
  ```sh
  cd /opt/oilmillsoft
  git log -1 --oneline
  docker compose exec backend python manage.py showmigrations oilmill | tail -n 1
  ```
  La seconda riga ha la forma `[X] 0134_app_brand_colors`: annota il numero.
- Per tenere le immagini della versione attuale, cambia il tag nel `.env` prima del build, per
  esempio `OILMILL_IMAGE_TAG=2027-01`. Le immagini con il tag precedente restano sul disco.
  L'immagine di Caddy ha sempre il tag `prod` e viene ricostruita.

## Aggiornare

1. Fai un backup, prima di scaricare il codice nuovo: il backup registra il commit in uso.
   ```sh
   OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/backup.sh /srv/backups
   ```
2. Scarica il codice nuovo:
   ```sh
   git pull
   ```
   Se hai modificato `docker-compose.prod.yml`, `git pull` può segnalare un conflitto: riapplica
   la tua modifica sul file nuovo, oppure spostala in un `compose.override.yml` come per la
   [bilancia seriale](/manuale/installazione/bilancia/#collegamento-seriale).
3. Controlla se sono arrivate variabili nuove nel modello:
   ```sh
   git diff HEAD@{1} -- .env.example
   ```
   Aggiungi al tuo `.env` quelle che servono.
4. Ricostruisci e ricrea i container:
   ```sh
   docker compose up -d --build
   ```
5. Segui l'avvio del backend fino a `healthy`:
   ```sh
   docker compose logs -f backend
   docker compose ps
   ```
   Nel log compaiono le migrazioni applicate (`Applying oilmill.0135_... OK`) e poi l'avvio di
   Daphne.

## Verificare

- `docker compose ps`: tutti i servizi `healthy`, tranne `socket-reader`, `forklift-daemon` e
  `caddy`, che risultano `Up`.
- Da un PC della LAN: accesso, una pagina con dati (**Pesate**, **Coda**), un salvataggio.
  nginx non lascia in cache `index.html`: una pagina ricaricata prende subito la versione nuova.
  L'ultima riga del **Menu utente** dice la versione in uso, per esempio "Versione 0.5.4
  (1a2b3c4)". Le pagine rimaste aperte mostrano **Nuova versione disponibile** con **Aggiorna**.
- Nella **Dashboard**, riquadro **Dispositivi**: **Bilancia** e **Muletto** visti da pochi minuti.
- I log di `worker` e `beat` senza errori:
  ```sh
  docker compose logs --tail 50 worker beat
  ```

Le immagini vecchie restano sul disco. Quando l'aggiornamento è confermato puoi liberare spazio
con `docker image prune`; le immagini con un tag, come quelle di `OILMILL_IMAGE_TAG`, restano.

## Tornare indietro

Il repository non ha tag di rilascio: si torna al commit annotato prima dell'aggiornamento.

### Senza migrazioni nuove

Se l'ultima migrazione è la stessa di prima:

```sh
git checkout <commit precedente>
docker compose up -d --build
```

Se prima dell'aggiornamento avevi cambiato `OILMILL_IMAGE_TAG`, puoi usare le immagini vecchie
senza ricostruirle: dopo il `git checkout` rimetti nel `.env` il tag precedente e lancia
`docker compose up -d`, senza `--build`. Con `--build` compose ricostruirebbe le immagini con il
tag vecchio.

### Con migrazioni nuove, tenendo i dati

Le migrazioni del progetto sono reversibili. Annullale **con il codice nuovo ancora sul server**,
perché è il codice nuovo che sa come annullarle:

1. Ferma i servizi che scrivono, lasciando su Postgres e Redis:
   ```sh
   docker compose stop web backend worker beat
   docker compose stop socket-reader forklift-daemon    # solo i dispositivi che hai
   ```
2. Riporta il database all'ultima migrazione della versione precedente (il numero annotato):
   ```sh
   docker compose run --rm --no-deps backend python manage.py migrate oilmill 0134
   ```
3. Torna al codice precedente e ricostruisci:
   ```sh
   git checkout <commit precedente>
   docker compose up -d --build
   ```

:::caution
Annullare una migrazione elimina le colonne e le tabelle che aveva creato, con i dati inseriti lì
dopo l'aggiornamento. I dati delle tabelle che esistevano già restano.
:::

Una migrazione che aggiunge un vincolo si annulla solo se i dati registrati dopo l'aggiornamento
entrano nello schema vecchio. Per esempio `0147_spreading_event_live_pomace_movement` non si
annulla finché un'uscita di sansa umida ha un evento di spandimento annullato e uno valido: il
passo 2 si ferma con un errore del database. In quel caso ripristina il backup, come sotto.

### Ripristinando il backup

Se le migrazioni non si annullano, o il database è in uno stato incerto, ripristina il backup fatto
al passo 1. Tutto quello che è stato registrato dopo il backup va perso.

1. Torna al codice del backup e ricostruisci le immagini:
   ```sh
   git checkout <commit precedente>
   docker compose build
   ```
2. Ripristina il backup come in [Ripristinare](/manuale/installazione/backup-e-ripristino/#ripristinare).
   Lo script carica il dump in un database nuovo, quindi lo schema della versione nuova non
   intralcia, e riavvia i servizi con le immagini appena costruite.

## Se l'aggiornamento si ferma

- **Il backend riparte in continuazione.** Una migrazione o un controllo dell'avvio è fallito.
  Leggi la causa con `docker compose logs --tail 200 backend` e cercala in
  [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/#avvio-e-aggiornamenti).
  Se non la risolvi in poco tempo, torna indietro.
- **Una migrazione si ferma su un controllo dei dati.** Alcune migrazioni controllano i dati prima
  di cambiare lo schema e si fermano con un messaggio che dice cosa correggere, per esempio
  `Fatture sostituite da più fatture vive (id …): annulla le copie prima.` Le migrazioni già
  applicate prima di quella restano: torna indietro come in
  [Con migrazioni nuove, tenendo i dati](#con-migrazioni-nuove-tenendo-i-dati), correggi i dati
  con la versione precedente e aggiorna di nuovo.
- **`up -d` termina con `dependency failed to start`.** Il backend non è diventato sano entro 20
  minuti: stesso controllo del punto sopra.
