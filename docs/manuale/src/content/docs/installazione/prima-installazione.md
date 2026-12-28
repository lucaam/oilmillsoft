---
title: Prima installazione
description: Dal codice sul server al primo superuser, con le verifiche e la prova di accettazione.
sidebar:
  order: 3
---

Questa pagina porta lo stack di produzione da zero al primo accesso. I comandi si lanciano sul
server, come `root` o come un utente del gruppo `docker`, dalla cartella del repository. Negli
esempi la cartella è `/opt/oilmillsoft`, la stessa del cron dei backup.

## Prerequisiti

- I [requisiti](/manuale/installazione/requisiti/) del server: Docker con compose v2, git, gpg.
- Accesso a internet dal server per il build delle immagini.
- Il nome o l'IP fisso del server nella LAN (negli esempi `frantoio.lan` e `192.168.1.10`).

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

I valori minimi sono questi. L'installazione consigliata è in HTTPS con Caddy: completa
anche il blocco "HTTPS e notifiche push" e gli indirizzi `https://` come spiega
[HTTPS](/manuale/installazione/https/). L'esempio qui sotto è quello in HTTP, che resta possibile
ma senza notifiche e senza ricaricamento della pagina senza rete:

```sh
OILMILL_SECRET_KEY=<chiave generata>
POSTGRES_DB=oilmill
POSTGRES_USER=oilmill
POSTGRES_PASSWORD=<password generata>
OILMILL_ALLOWED_HOSTS=frantoio.lan,192.168.1.10,backend,127.0.0.1
OILMILL_CSRF_TRUSTED_ORIGINS=http://frantoio.lan,http://192.168.1.10
OILMILL_PUBLIC_BASE_URL=http://frantoio.lan
OILMILL_SECURE_PROXY_SSL_HEADER=false
OILMILL_SECURE_COOKIES=false
OILMILL_HSTS_SECONDS=0
```

Aggiungi le chiavi dei dispositivi che hai (`OILMILL_SCALE_DEVICE_TOKEN`,
`OILMILL_FORKLIFT_DEVICE_TOKEN`) e, con la bilancia in modalità server TCP,
`OILMILL_SCALE_ALLOWED_IPS`. Ogni gruppo è spiegato in [Configurazione](/manuale/installazione/configurazione/).

:::caution
`OILMILL_ALLOWED_HOSTS` deve contenere anche `127.0.0.1` e `backend`. Il controllo di salute del
container chiama `http://127.0.0.1:8010/healthz`: senza `127.0.0.1` il backend risponde 400,
resta "unhealthy" e nginx non parte. `backend` è il nome con cui lo chiamano il lettore della
bilancia e il daemon del muletto. Il valore di `.env.example` non contiene `127.0.0.1`.
:::

`.env.example` propone indirizzi `https://`, quelli dell'installazione con Caddy. Se installi in
HTTP vanno cambiati in `http://`, altrimenti i QR e i link dei messaggi puntano a un indirizzo
che non risponde.

## 3. Costruisci e avvia lo stack

```sh
docker compose -f docker-compose.prod.yml --env-file .env up -d --build
```

Il primo build scarica le immagini base e i pacchetti e compila l'interfaccia: richiede alcuni
minuti. All'avvio il backend applica le migrazioni, raccoglie i file statici e registra le chiavi
dei dispositivi presenti nel `.env`. Con debug spento rifiuta le chiavi di sviluppo pubbliche.

Con la bilancia e il muletto aggiungi i profili, che puoi attivare anche più tardi:

```sh
docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift up -d --build
```

Configurali seguendo [Bilancia](/manuale/installazione/bilancia/) e [Muletto](/manuale/installazione/muletto/).

## 4. Verifica che lo stack sia in piedi

```sh
docker compose -f docker-compose.prod.yml --env-file .env ps
```

`backend` deve risultare `healthy` e `web` `Up`. Il backend può restare `starting` fino a 5
minuti mentre applica le migrazioni. Poi, dal server:

```sh
curl -s http://127.0.0.1/healthz
```

La risposta attesa è `{"status": "ok", "timestamp": "..."}`. Da un PC della LAN apri
`http://frantoio.lan/`: deve comparire la pagina di accesso.

Se il backend non diventa `healthy`, leggi il log:

```sh
docker compose -f docker-compose.prod.yml --env-file .env logs --tail 100 backend
```

e cerca il messaggio in [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/).

## 5. Crea il primo superuser

Finché non esiste nessun account di persona, il backend stampa a ogni avvio un codice di
configurazione. Le chiavi dei dispositivi creano utenti di servizio, che non contano.

**Dalla pagina di accesso.**

1. Leggi il codice dal log del backend:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env logs backend | grep -A 3 "setup code"
   ```
   Il codice ha la forma `XXXX-XXXX-XXXX`.
2. Apri `http://frantoio.lan/`. La pagina dice **Primo avvio: crea il primo utente, che sarà il superuser.**
3. Compila **Codice di configurazione**, **Nome**, **Cognome**, **Username** e **Password (almeno 8 caratteri)**.
4. Premi **Crea il primo utente**. Entri come **Superuser**.

**Dal server**, in alternativa:

```sh
docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py createsuperuser
```

Il comando chiede username, email e password. L'account nasce con il ruolo Superuser e può
entrare anche nell'admin di Django (`/admin/`).

Dopo il primo account il codice non viene più stampato e la pagina di accesso non propone più la
creazione.

## 6. Configura il frantoio dall'interfaccia

Entra come Superuser e prepara i dati che il `.env` non contiene:

- nome e logo del frantoio, bilancia, SSO, canali degli avvisi ai clienti: dal menu apri
  **Configurazione** ([Configurazione](/manuale/amministrazione/configurazione/));
- dati legali e fiscali del frantoio (senza quelli non si emettono DDT e fatture elettroniche),
  tara, prezzi, coda, conservazione dello storico, vista pubblica: dal menu apri
  **Impostazioni** ([Impostazioni](/manuale/amministrazione/impostazioni/));
- gli account del personale: dal menu apri **Utenti** ([Utenti](/manuale/amministrazione/utenti/));
- la campagna ([Campagna](/manuale/amministrazione/campagna/)) e le
  [regole amministrative](/manuale/amministrazione/regole-amministrative/).

Poi importa i clienti del gestionale precedente ([Migrazione dei dati](/manuale/installazione/migrazione-dati/))
e attiva il [backup notturno](/manuale/installazione/backup-e-ripristino/).

## 7. Prova di accettazione

Prima di aprire la campagna controlla, con dati di prova:

1. l'accesso con un account per ogni ruolo;
2. una pesata manuale;
3. un carico sulla bilancia: un carico fermo deve produrre una sola pesata;
4. una [partita](/manuale/riferimento/glossario/) con due pesate, la molitura con i litri e il ritiro;
5. sulla TV (`/public_queue`), il QR della partita deve aprire l'indirizzo di `OILMILL_PUBLIC_BASE_URL`;
6. nella **Dashboard**, riquadro **Dispositivi**, la bilancia e il muletto devono risultare visti da pochi minuti;
7. un backup e la sua verifica ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/)).

Cancella i dati di prova prima di iniziare a lavorare, oppure ripeti l'installazione da zero come
descritto sotto.

## Tornare indietro

Prima di mettere dati veri puoi ripartire da zero eliminando i container e i volumi:

```sh
docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift down -v
```

:::danger
`down -v` cancella il database, i caricamenti e gli spool dei dispositivi. Usalo solo prima di
mettere dati veri, o dopo aver verificato un backup.
:::

Il `.env` resta: al nuovo avvio il database nasce con la `POSTGRES_PASSWORD` che contiene in quel
momento.
