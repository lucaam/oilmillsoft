---
title: Prima installazione
description: Dal codice sul server al primo superuser, con le verifiche e la prova di accettazione.
sidebar:
  order: 3
---

Questa pagina porta lo stack di produzione da zero al primo accesso. I comandi si lanciano sul
server, come `root` o come un utente del gruppo `docker`, dalla radice del repository. Negli
esempi la cartella è `/opt/oilmillsoft`, la stessa del cron dei backup, e il nome del server è
`frantoio.example.it`.

## Prerequisiti

- I [requisiti](/manuale/installazione/requisiti/) del server: Docker con il plugin compose 2.24
  o successivo, git, gpg.
- Accesso a internet dal server per il build delle immagini.
- Il nome o l'IP fisso del server nella LAN. Per HTTPS in modalità `acme_dns` servono anche il
  dominio e il token del provider DNS ([HTTPS](/manuale/installazione/https/)).

## 1. Scarica il codice

```sh
git clone <url-del-repository> /opt/oilmillsoft
cd /opt/oilmillsoft
git log -1 --oneline     # annota la versione installata
```

Il repository non ha ancora tag di rilascio: annota l'identificativo del commit, ti servirà per
gli [aggiornamenti](/manuale/installazione/aggiornamenti/).

## 2. Prepara il file `.env`

```sh
cp .env.example .env
chmod 600 .env
```

### Da dove vengono i file e i profili

Tutti i comandi del manuale sono nella forma `docker compose …`, senza `-f`, `--env-file` né
`--profile`, e si lanciano dalla radice del repository. Compose legge il `.env` della cartella in
cui lo lanci, e lì trova:

- `COMPOSE_FILE`, i file di compose separati da `:`. Con HTTPS, il default di `.env.example`,
  vale `docker-compose.prod.yml:infra/https/compose.yml`; in HTTP semplice solo
  `docker-compose.prod.yml`;
- `COMPOSE_PROFILES`, i dispositivi: `scale` per il lettore della bilancia, `forklift` per il
  daemon del muletto, `scale,forklift` per tutti e due, vuota per nessuno.

Gli stessi valori li usano gli aggiornamenti, `scripts/backup.sh` e `scripts/restore.sh`. Senza
`COMPOSE_FILE`, oppure lanciato da un'altra cartella, `docker compose` cercherebbe
`docker-compose.yml`, che è lo stack di sviluppo. Un comando senza l'override HTTPS ricreerebbe
`web` sulla porta 80, già occupata da Caddy, e `web` non ripartirebbe.

### I valori da compilare

Genera i segreti, uno per riga, e incollali nel `.env`:

```sh
python3 -c "import secrets; print(secrets.token_urlsafe(50))"   # OILMILL_SECRET_KEY
python3 -c "import secrets; print(secrets.token_urlsafe(32))"   # POSTGRES_PASSWORD
python3 -c "import secrets; print(secrets.token_urlsafe(32))"   # una chiave per ogni dispositivo
```

Senza Python sull'host, lo stesso comando gira in un container:

```sh
docker run --rm python:3.12-slim python -c "import secrets; print(secrets.token_urlsafe(50))"
```

I valori minimi dell'installazione con HTTPS, quella di `.env.example`:

```sh
COMPOSE_FILE=docker-compose.prod.yml:infra/https/compose.yml
COMPOSE_PROFILES=scale,forklift        # solo i dispositivi che hai; vuota per nessuno
OILMILL_SECRET_KEY=<chiave generata>
POSTGRES_DB=oilmill
POSTGRES_USER=oilmill
POSTGRES_PASSWORD=<password generata>
OILMILL_ALLOWED_HOSTS=frantoio.example.it
OILMILL_CSRF_TRUSTED_ORIGINS=https://frantoio.example.it
OILMILL_PUBLIC_BASE_URL=https://frantoio.example.it
```

Completa poi il blocco "HTTPS e notifiche push" (`OILMILL_TLS_MODE`, `OILMILL_DOMAIN` e, in
modalità `acme_dns`, email e token del provider DNS) come spiega
[HTTPS](/manuale/installazione/https/#configurare-il-env).

In HTTP semplice, con nginx esposto direttamente, cambia invece:

```sh
COMPOSE_FILE=docker-compose.prod.yml
OILMILL_ALLOWED_HOSTS=frantoio.lan,192.168.1.10
OILMILL_CSRF_TRUSTED_ORIGINS=http://frantoio.lan,http://192.168.1.10
OILMILL_PUBLIC_BASE_URL=http://frantoio.lan
```

e lascia `OILMILL_SECURE_PROXY_SSL_HEADER=false`, `OILMILL_SECURE_COOKIES=false` e
`OILMILL_HSTS_SECONDS=0` come nel modello. In HTTP l'app non si installa sui dispositivi, non
riceve notifiche push e non si ricarica senza rete, e password e cookie viaggiano in chiaro sul
Wi-Fi.

`localhost`, `127.0.0.1`, `[::1]` e `backend` sono sempre accettati dal backend: in
`OILMILL_ALLOWED_HOSTS` metti solo i nomi che i browser usano.

Aggiungi le chiavi dei dispositivi che hai (`OILMILL_SCALE_DEVICE_TOKEN`,
`OILMILL_FORKLIFT_DEVICE_TOKEN`) e, con la bilancia in modalità server TCP,
`OILMILL_SCALE_ALLOWED_IPS`. Una chiave vuota spegne il dispositivo. Ogni gruppo è spiegato in
[Configurazione](/manuale/installazione/configurazione/).

## 3. Costruisci e avvia lo stack

```sh
docker compose up -d --build
```

Il primo build scarica le immagini base e i pacchetti, compila l'interfaccia, il manuale e, con
HTTPS, Caddy: richiede alcuni minuti. All'avvio il backend applica le migrazioni, raccoglie i
file statici e registra le chiavi dei dispositivi presenti nel `.env`. Con debug spento rifiuta
le chiavi di sviluppo pubbliche. Worker, beat, `web` e i dispositivi partono solo quando il
backend è sano, cioè a migrazioni applicate.

Se manca una variabile obbligatoria del database, compose si ferma prima di avviare qualsiasi
cosa con un messaggio che finisce con `set POSTGRES_PASSWORD in .env` (o `POSTGRES_USER`,
`POSTGRES_DB`). Con l'override HTTPS, senza `OILMILL_TLS_MODE` o `OILMILL_DOMAIN` si ferma allo
stesso modo.

I dispositivi si possono aggiungere anche più tardi: metti il profilo in `COMPOSE_PROFILES` e
rilancia `docker compose up -d`. Configurali seguendo [Bilancia](/manuale/installazione/bilancia/)
e [Muletto](/manuale/installazione/muletto/).

## 4. Verifica che lo stack sia in piedi

```sh
docker compose ps
```

Tutti i servizi devono risultare `healthy`, tranne `socket-reader`, `forklift-daemon` e
`caddy`, che non hanno un controllo di salute e risultano `Up`. Su un database vuoto il backend
può restare `starting` fino a 20 minuti mentre applica le migrazioni: in quel tempo gli altri
servizi aspettano. Poi controlla la risposta del backend attraverso il fronte web:

```sh
curl -s https://frantoio.example.it/healthz     # con HTTPS; in modalità internal aggiungi --cacert oilmill-ca.crt
curl -s http://127.0.0.1/healthz                # in HTTP semplice, dal server
```

La risposta attesa è `{"status": "ok", "timestamp": "..."}`. Da un PC della LAN apri
`https://frantoio.example.it/`: deve comparire la pagina di accesso.

Se il backend non diventa `healthy`, leggi il log:

```sh
docker compose logs --tail 100 backend
```

e cerca il messaggio in [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/).

## 5. Crea il primo superuser

Finché non esiste nessun account di persona, il backend stampa a ogni avvio un codice di
configurazione. Le chiavi dei dispositivi creano utenti di servizio, che non contano.

**Dalla pagina di accesso.**

1. Leggi il codice dal log del backend:
   ```sh
   docker compose logs backend | grep -A 3 "setup code"
   ```
   Il codice ha la forma `XXXX-XXXX-XXXX`.
2. Apri `https://frantoio.example.it/`. La pagina dice **Primo avvio: crea il primo utente, che sarà il superuser.**
3. Compila **Codice di configurazione**, **Nome**, **Cognome**, **Username** e **Password (almeno 8 caratteri)**.
4. Premi **Crea il primo utente**. Entri come **Superuser**.

**Dal server**, in alternativa:

```sh
docker compose exec backend python manage.py createsuperuser
```

Il comando chiede username, email e password. L'account nasce con il ruolo Superuser e può
entrare anche nell'admin di Django (`/admin/`).

Dopo il primo account il codice non viene più stampato e la pagina di accesso non propone più la
creazione.

## 6. Configura il frantoio dall'interfaccia

Entra come Superuser e prepara i dati che il `.env` non contiene:

- bilancia, SSO, canali degli avvisi ai clienti (e anche nome, logo e colori del frantoio): dal menu, in **Sistema**, apri
  **Configurazione** ([Configurazione](/manuale/amministrazione/configurazione/));
- dati legali e fiscali del frantoio (senza quelli non si emettono DDT e fatture elettroniche),
  tara, prezzi, coda, conservazione dello storico, vista pubblica: dal menu, in **Sistema**, apri
  **Impostazioni** ([Impostazioni](/manuale/amministrazione/impostazioni/));
- gli account del personale: dal menu, in **Sistema**, apri **Utenti** ([Utenti](/manuale/amministrazione/utenti/));
- la campagna ([Campagna](/manuale/amministrazione/campagna/)) e le
  [regole amministrative](/manuale/amministrazione/regole-amministrative/).

Poi importa i clienti del gestionale precedente ([Migrazione dei dati](/manuale/installazione/migrazione-dati/)),
attiva il [backup notturno](/manuale/installazione/backup-e-ripristino/) e fai una prova di
ripristino su una copia isolata, prima di caricare i dati veri.

## 7. Prova di accettazione

Prima di aprire la campagna controlla, con dati di prova:

1. l'accesso con un account per ogni ruolo;
2. una pesata manuale;
3. un carico sulla bilancia: un carico fermo deve produrre una sola pesata;
4. una [partita](/manuale/riferimento/glossario/) con due pesate, la molitura con i litri e il ritiro;
5. sulla TV (`/public_queue`), il QR della partita deve aprire l'indirizzo di `OILMILL_PUBLIC_BASE_URL`;
6. nella **Dashboard**, riquadro **Dispositivi**, **Bilancia** e **Muletto** devono risultare visti da pochi minuti;
7. un backup, che lo script verifica da solo ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/)).

Cancella i dati di prova prima di iniziare a lavorare, oppure ripeti l'installazione da zero come
descritto sotto.

## Tornare indietro

Prima di mettere dati veri puoi ripartire da zero eliminando i container e i volumi:

```sh
docker compose down -v
```

:::danger
`down -v` cancella il database, i caricamenti, gli spool dei dispositivi e, con HTTPS, il volume
`caddy_data`: in modalità `internal` la CA locale si perde e il certificato radice nuovo va
reinstallato su ogni dispositivo. Usalo solo prima di mettere dati veri, o dopo aver verificato
un backup.
:::

Il `.env` resta: al nuovo avvio il database nasce con la `POSTGRES_PASSWORD` che contiene in quel
momento.
