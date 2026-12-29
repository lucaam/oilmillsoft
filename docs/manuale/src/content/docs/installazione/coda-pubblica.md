---
title: Coda pubblica su internet
description: La TV della coda, il QR per i clienti e come esporre su internet solo le pagine pubbliche con un proxy separato.
sidebar:
  order: 9
---

Sulla LAN le pagine pubbliche funzionano senza configurazioni in più. Questa pagina spiega come
sono fatte e, se il titolare vuole che i clienti seguano la coda anche fuori dal frantoio, come
esporre su internet **solo** quelle, con il proxy di esempio
`infra/reverse-proxy/nginx.public-queue.conf.example`.

## Le pagine pubbliche

Non richiedono un account:

| Pagina | Cosa mostra | API che usa |
|---|---|---|
| `/public_queue` | La coda per la TV, con un QR per ogni partita in molitura o pronta e la fine prevista delle partite in molitura («A momenti» quando l'ora stimata è passata). Si aggiorna ogni 30 secondi. | `GET /api/v1/public-queue/` |
| `/public/partita?t=<token>` | La partita aperta dal QR della TV: stato, olive, cliente mascherato; per una partita in coda attesa, inizio e fine previsti, per una in molitura la fine prevista. Senza PIN. Dopo una lettura non riuscita mostra «Dati non aggiornati: ultima lettura alle HH:MM.». | `GET /api/v1/public/partite/<token>/` (e `.../qr/`) |
| `/public/weighing?t=<token>` | La pesata e la partita di un cliente, aperta dal QR della ricevuta o dal link dell'avviso «olio pronto»; con il PIN, l'area cliente. | `/api/v1/public/links/<token>/...` |
| `/public/unlock` | Lo sblocco del nome completo con la data di nascita. | `POST /api/v1/public/links/<token>/unlock/` |
| `/public/booking`, `/public/booking/manage` | La prenotazione online, se accesa nelle [regole amministrative](/manuale/amministrazione/regole-amministrative/) (spenta per default). | `/api/v1/public/booking/...` |

Le pagine pubbliche usano anche `GET /api/v1/app-settings/` per il nome e il logo del frantoio.
I nomi dei clienti sono mascherati; il nome completo si vede solo con la data di nascita completa,
e dopo 5 risposte sbagliate il link resta bloccato per un'ora. Cosa vedono i clienti è spiegato in
[Clienti e schermi pubblici](/manuale/ruoli/clienti/) e in [Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/).

## La TV della coda

1. Sul PC o sul dispositivo collegato alla TV apri `https://<server>/public_queue` (in HTTP
   semplice `http://<server>/public_queue`) a schermo intero.
2. Controlla che ogni partita in molitura o pronta mostri il suo QR.
3. Inquadra un QR con un telefono: deve aprire `OILMILL_PUBLIC_BASE_URL` seguito da `/public/partita?t=...`.

<!-- screenshot: tv-coda | /public_queue | viewer | Vista pubblica della coda sulla TV, con i QR delle partite -->

![Vista pubblica della coda sulla TV, con i QR delle partite](../../../assets/screenshot/tv-coda.png)

Il QR contiene `OILMILL_PUBLIC_BASE_URL`. Se la variabile è vuota contiene l'indirizzo con cui la
TV ha aperto la pagina: con `localhost` o con un IP che i telefoni dei clienti non raggiungono, il
QR non serve. Le immagini dei QR restano nella cache del browser per un'ora: dopo un cambio
dell'indirizzo ricarica la pagina della TV.

Se il server non risponde, la TV mostra **Coda non disponibile** e riprova da sola; con i dati
vecchi mostra **Dati non aggiornati**.

## Esporre la coda su internet

### Cosa fa il proxy di esempio

Il file `infra/reverse-proxy/nginx.public-queue.conf.example` è un server nginx separato, che
parla direttamente con i servizi `web` e `backend` sulla rete di Docker:

| Percorso | Comportamento |
|---|---|
| `/admin`, `/ws`, `/healthz`, `/static` | 404 |
| `/api/v1/public-queue/` | solo GET, verso il backend |
| `/api/v1/public/` | verso il backend: pagine dei link, QR, sblocco, portale della ricevuta, prenotazione |
| `/api/v1/app-settings/` | solo GET, verso il backend |
| ogni altro `/api/` | 404 |
| tutto il resto | l'interfaccia, dal servizio `web` |

Le API pubbliche hanno un limite di 20 richieste al secondo per IP (con 20 di margine). Il proxy
scrive in `X-Forwarded-For` solo l'IP del client, al posto di quello che riceve: con un solo
indirizzo nell'header il backend usa quello, sia con `OILMILL_NUM_PROXIES=1` sia con il `2`
dell'override HTTPS, così i limiti per IP restano per cliente. Se metti un altro proxy davanti a
questo, l'IP che arriva al backend diventa quello del proxy.

Dall'esterno l'interfaccia si apre, ma l'accesso con utente e password non funziona: le API
interne rispondono 404.

### Passi

Questi passi mettono il TLS sul proxy pubblico stesso, con un certificato di Let's Encrypt (sfida
HTTP-01, quindi la porta 80 pubblica deve arrivare al proxy). Non mettere un altro proxy davanti:
il backend vedrebbe il suo IP al posto di quello dei clienti.

1. Scegli il nome pubblico (per esempio `coda.example.it`) e fai puntare il DNS all'IP pubblico
   del frantoio.
2. Sul router inoltra la porta pubblica 80 verso la porta 8080 del server e la 443 verso la 8443.
   Non inoltrare mai le porte dello stack (`OILMILL_HTTP_PORT` e, con HTTPS, la 443 di Caddy) né
   quella della bilancia.
3. Prepara le cartelle e copia l'esempio fuori dal repository:
   ```sh
   mkdir -p /opt/oilmill-public/letsencrypt /opt/oilmill-public/acme
   cp /opt/oilmillsoft/infra/reverse-proxy/nginx.public-queue.conf.example /opt/oilmill-public/default.conf
   ```
4. Chiedi il primo certificato. Il comando risponde da solo alla sfida sulla porta 8080:
   ```sh
   docker run --rm -p 8080:80 \
     -v /opt/oilmill-public/letsencrypt:/etc/letsencrypt \
     certbot/certbot certonly --standalone -d coda.example.it \
     -m <email del frantoio> --agree-tos --no-eff-email
   ```
   Alla fine compare `Successfully received certificate`.
5. In `/opt/oilmill-public/default.conf`, nel blocco `server`, sostituisci `listen 80;` con:
   ```nginx
   listen 443 ssl;
   ssl_certificate     /etc/letsencrypt/live/coda.example.it/fullchain.pem;
   ssl_certificate_key /etc/letsencrypt/live/coda.example.it/privkey.pem;
   ```
   Sotto, nello stesso blocco, aggiungi `access_log off;`. L'esempio usa il log di accesso
   predefinito di nginx, che scrive gli indirizzi interi: i token dei link delle ricevute, delle
   partite e delle prenotazioni (`?t=…`, `/api/v1/public/links/<token>/`) finirebbero in chiaro
   in `docker logs oilmill-public`. Il nginx dello stack, invece, li maschera
   ([Log di accesso e token](/manuale/installazione/esercizio/#log-di-accesso-e-token)).

   In fondo al file aggiungi il server della porta 80, che serve i rinnovi e rimanda il resto su
   HTTPS, anche lui senza log di accesso:
   ```nginx
   server {
       listen 80;
       server_name _;
       access_log off;

       location /.well-known/acme-challenge/ {
           root /var/www/certbot;
       }

       location / {
           return 301 https://$host$request_uri;
       }
   }
   ```
6. Avvia nginx sulla rete dello stack (`oilmill_default`):
   ```sh
   docker run -d --name oilmill-public --restart unless-stopped \
     --network oilmill_default -p 8080:80 -p 8443:443 \
     -v /opt/oilmill-public/default.conf:/etc/nginx/conf.d/default.conf:ro \
     -v /opt/oilmill-public/letsencrypt:/etc/letsencrypt:ro \
     -v /opt/oilmill-public/acme:/var/www/certbot:ro \
     nginx:1.27-alpine
   ```
   `docker logs oilmill-public` non deve contenere `emerg`.
7. Affida i rinnovi a nginx, una volta sola: il comando prova un rinnovo sul server di prova di
   Let's Encrypt e, se riesce, salva la cartella della sfida per i rinnovi futuri.
   ```sh
   docker run --rm \
     -v /opt/oilmill-public/letsencrypt:/etc/letsencrypt \
     -v /opt/oilmill-public/acme:/var/www/certbot \
     certbot/certbot reconfigure --cert-name coda.example.it --webroot --webroot-path /var/www/certbot
   ```
8. Pianifica il rinnovo, per esempio ogni notte con cron. certbot rinnova solo quando il
   certificato è vicino alla scadenza:
   ```sh
   docker run --rm \
     -v /opt/oilmill-public/letsencrypt:/etc/letsencrypt \
     -v /opt/oilmill-public/acme:/var/www/certbot \
     certbot/certbot renew --quiet \
     && docker exec oilmill-public nginx -s reload
   ```
9. Nel `.env`:
   - aggiungi il nome pubblico a `OILMILL_ALLOWED_HOSTS`;
   - metti in `OILMILL_PUBLIC_BASE_URL` l'indirizzo pubblico (`https://coda.example.it`): i QR
     della TV e delle ricevute puntano lì.

   Poi applica con `docker compose up -d` e riavvia il proxy: `docker restart oilmill-public`.

nginx cerca l'indirizzo di `web` e `backend` solo all'avvio. Dopo ogni `docker compose up -d` che
ricrea quei servizi, per esempio un aggiornamento, riavvia il proxy: `docker restart oilmill-public`.
Altrimenti può rispondere `502 Bad Gateway`.

<!-- PROVVISORIO: esempio non provato su un'installazione (il repository contiene solo infra/reverse-proxy/nginx.public-queue.conf.example). Da provare su un server di prova prima di aprire la coda su internet: docker run di certbot e di nginx, certbot reconfigure, rinnovo con cron, riavvio del proxy dopo un aggiornamento. Fonte di reconfigure: eff-certbot.readthedocs.io/en/stable/using.html, "Modifying the Renewal Configuration of Existing Certificates". -->

### Verificare

Da una rete esterna (per esempio un telefono senza WiFi del frantoio):

- `https://coda.example.it/public_queue` mostra la coda;
- un QR della TV apre la pagina della partita;
- `https://coda.example.it/api/v1/me/` risponde 404;
- `https://coda.example.it/admin/` risponde 404.

## Tornare indietro

1. Togli l'inoltro delle porte 80 e 443 sul router.
2. Ferma il proxy: `docker rm -f oilmill-public`, e togli il rinnovo pianificato.
3. Rimetti in `OILMILL_PUBLIC_BASE_URL` l'indirizzo della LAN, togli il nome pubblico da
   `OILMILL_ALLOWED_HOSTS` e applica con `docker compose up -d`.

:::caution
Le ricevute già stampate contengono il QR con l'indirizzo pubblico che valeva al momento della
stampa: dopo il ritorno indietro quei QR non funzionano più fuori dalla LAN.
:::

Le regole di privacy delle pagine pubbliche sono in `docs/public-queue-and-privacy.md`.
