---
title: HTTPS
description: "HTTPS sulla rete del frantoio con Caddy davanti a nginx: dominio con Let's Encrypt o CA locale, il certificato sui dispositivi, la verifica e il ritorno a HTTP."
sidebar:
  order: 5
---

Il titolare ha scelto HTTPS anche sulla rete del frantoio (decisione del 2026-12-28,
`docs/specs/pwa-notifiche.md`). Lo fa Caddy, un server che si mette davanti a nginx (servizio
`web`): ottiene e rinnova il certificato e rimanda l'HTTP su HTTPS. I file sono in `infra/https/`;
l'override `infra/https/compose.yml` entra nello stack da `COMPOSE_FILE` nel `.env`, e
`.env.example` lo include nel suo `COMPOSE_FILE`.

Senza HTTPS il programma funziona, ma il browser considera la pagina un contesto non sicuro:
niente app installabile, niente notifiche del desktop né push, e una pagina ricaricata senza rete
non si riapre (vedi [Installare l'app](/manuale/per-iniziare/installare-app/) e
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/)). Per le notifiche push servono anche le
chiavi VAPID: vedi [Notifiche push](/manuale/installazione/configurazione/#notifiche-push).

## Scegliere la modalità

`OILMILL_TLS_MODE` decide da dove viene il certificato.

| | `acme_dns`: dominio e Let's Encrypt | `internal`: CA locale |
|---|---|---|
| Serve | un dominio o sottodominio, il token API del provider DNS | niente |
| Sui dispositivi | non si installa nulla | si installa e si rende attendibile il certificato radice, su ognuno |
| Internet | in uscita, per ottenere e rinnovare il certificato | non serve per il certificato |
| Raggiungibile da internet | no: Let's Encrypt verifica il dominio con un record DNS creato via API | no |
| Da salvare nel backup | il volume `caddy_data` (certificati) | il volume `caddy_data`, che contiene la CA |

Con molti dispositivi, o dispositivi che non sono del frantoio, conviene `acme_dns`: non c'è
niente da installare. `internal` va bene quando non c'è un dominio e i dispositivi sono pochi.

## Prima di iniziare

- Il server ha un IP fisso nella LAN, per esempio `192.168.1.10`.
- Scegli il nome che i dispositivi apriranno, per esempio `frantoio.example.it`. Con `internal`
  può essere anche un nome della LAN o un IP.
- Le porte 443 e `OILMILL_HTTP_PORT` (valore predefinito 80) del server sono libere: con l'override le
  prende Caddy e il servizio `web` non è più pubblicato.
- Fai un backup: vedi [Backup e ripristino](/manuale/installazione/backup-e-ripristino/).

## Configurare il `.env`

1. Controlla che `COMPOSE_FILE` includa l'override, come in `.env.example`:
   ```sh
   COMPOSE_FILE=docker-compose.prod.yml:infra/https/compose.yml
   ```
2. Compila il blocco "HTTPS e notifiche push" in fondo a `.env.example`, copiato nel tuo `.env`:
   ```sh
   OILMILL_TLS_MODE=acme_dns            # oppure internal
   OILMILL_DOMAIN=frantoio.example.it
   # solo acme_dns:
   OILMILL_ACME_EMAIL=<indirizzo per gli avvisi di Let's Encrypt>
   OILMILL_DNS_PROVIDER=cloudflare
   OILMILL_DNS_API_TOKEN=<token del provider DNS>
   # solo per un provider diverso da Cloudflare:
   # OILMILL_CADDY_DNS_MODULE=github.com/caddy-dns/ovh
   ```
3. Aggiorna gli indirizzi con il nome scelto:
   ```sh
   OILMILL_ALLOWED_HOSTS=frantoio.example.it
   OILMILL_CSRF_TRUSTED_ORIGINS=https://frantoio.example.it
   OILMILL_PUBLIC_BASE_URL=https://frantoio.example.it
   OILMILL_HSTS_SECONDS=0
   ```
   Con l'SSO aggiorna anche `OILMILL_OIDC_CALLBACK_URL=https://frantoio.example.it/api/v1/auth/oidc/callback/`
   e l'indirizzo di ritorno registrato presso il provider (vedi [SSO](/manuale/installazione/sso/)).

Non serve impostare `OILMILL_SECURE_PROXY_SSL_HEADER`, `OILMILL_SECURE_COOKIES` e
`OILMILL_NUM_PROXIES`. L'override fissa i primi due a `true` per il backend, e
`OILMILL_NUM_PROXIES=2` per il backend e per nginx, perché davanti al backend ci sono Caddy e
nginx. Con `2` nginx inoltra al backend l'`X-Forwarded-Proto: https` di Caddy, e il backend
riconosce le richieste come HTTPS: cookie sicuri, HSTS e link assoluti in `https://`. Prende
l'IP del client dal penultimo indirizzo di `X-Forwarded-For`, quello aggiunto da Caddy.

## Modalità `acme_dns`: dominio e Let's Encrypt

1. Registra un dominio o un sottodominio e affidane il DNS a un provider che ha un modulo per
   Caddy. Il valore predefinito è Cloudflare: il suo token deve avere il permesso **Zone › DNS › Edit**
   sulla zona.
2. Crea un record A dal nome scelto all'IP della LAN del server, per esempio
   `frantoio.example.it → 192.168.1.10`.
3. Se il router blocca le risposte DNS con IP privati (protezione dal DNS rebinding), aggiungi
   un'eccezione per quel nome, oppure un record locale nel DNS della LAN.
4. Con un provider diverso da Cloudflare imposta `OILMILL_CADDY_DNS_MODULE` e
   `OILMILL_DNS_PROVIDER`. Se il modulo vuole parametri diversi da un token, adatta la riga
   `dns` di `infra/https/mode-acme_dns.caddy`.

Il rinnovo del certificato è automatico e richiede internet in uscita dal server.

## Modalità `internal`: CA locale

Caddy crea una sua autorità di certificazione. Ogni dispositivo deve fidarsi del suo
certificato radice, altrimenti il browser segnala la pagina come non sicura.

1. Avvia lo stack (vedi sotto).
2. Su ogni dispositivo apri `http://<nome scelto>/oilmill-ca.crt`: è l'unica pagina servita in
   HTTP.
3. Installa il certificato:
   - **Android**: Impostazioni › Sicurezza › Crittografia e credenziali › Installa un
     certificato › Certificato CA. Il percorso cambia un po' da marca a marca.
   - **iPhone e iPad**: apri il link in Safari e consenti il download del profilo. Poi
     Impostazioni › Profilo scaricato › Installa, e Impostazioni › Generali › Info ›
     Impostazioni certificati, dove attivi la fiducia completa per "Caddy Local Authority".
   - **Windows**: doppio clic sul file › Installa certificato › Computer locale › "Autorità di
     certificazione radice attendibili".
   - **macOS**: apri il file in Accesso Portachiavi, poi imposta "Fidati sempre".

:::danger[Salva il volume `caddy_data`]
La radice dura 10 anni e sta nel volume `caddy_data`. Se il volume si perde, Caddy ne crea una
nuova e va reinstallata su ogni dispositivo. Mettilo nel backup insieme al resto.
:::

## Avviare

```sh
docker compose up -d --build
```

I file vengono da `COMPOSE_FILE` e i dispositivi da `COMPOSE_PROFILES`: lo stesso comando serve
negli aggiornamenti. Non lanciare comandi con `-f docker-compose.prod.yml` da solo: senza
l'override il compose non conosce più Caddy, che resta acceso come container "orfano", e ricrea
`web` con la porta 80 pubblicata; la porta è già occupata da Caddy e `web` non riparte.

### Volume di Caddy di una versione precedente

Fino a dicembre 2026 Caddy girava come root. Ora gira come utente con uid 1000, e un volume
`caddy_data` creato allora contiene file di root che il nuovo utente non legge: Caddy si
riavvia di continuo e nel suo log (`docker compose logs caddy`) compare `permission denied`.
Docker non cambia i permessi di un volume che esiste già. Dopo il primo aggiornamento, una volta:

```sh
docker compose stop caddy
docker compose run --rm --no-deps --user 0:0 --cap-add CHOWN caddy chown -R 1000:1000 /data /config
docker compose up -d
```

`docker compose ps caddy` torna `healthy`. Certificati e CA locale restano gli stessi: sui
dispositivi non si reinstalla nulla.

## Verificare

1. Dal server o da un PC della LAN:
   ```sh
   curl -sI https://frantoio.example.it/ | head -1                                 # HTTP/2 200
   curl -sI http://frantoio.example.it/queue | grep -i location                    # https://frantoio.example.it/queue
   curl -sI https://frantoio.example.it/index.html | grep -i cache-control         # no-cache
   curl -sI https://frantoio.example.it/ | grep -i content-security-policy         # default-src 'self'; ...
   curl -sI https://frantoio.example.it/api/v1/auth/state/ | grep -i content-security-policy   # default-src 'none'; frame-ancestors 'none'
   ```
   In modalità `internal` aggiungi `--cacert oilmill-ca.crt`, oppure prova da un dispositivo che
   ha già installato la radice.
2. Da un tablet apri `https://frantoio.example.it/`: il browser non deve segnalare problemi di
   certificato. Entra e salva qualcosa, per esempio una preferenza.
3. Lo stato della connessione nella barra in alto non deve mostrare
   **Aggiornamenti in tempo reale non disponibili: i dati si aggiornano a intervalli.**
4. Il QR della **Vista pubblica** e delle ricevute deve aprire un indirizzo `https://`.
5. Il controllo di Django:
   ```sh
   docker compose exec backend python manage.py check --deploy
   ```
   Finché `OILMILL_HSTS_SECONDS` vale 0 compare l'avviso `security.W004`; con HSTS attivo
   compaiono invece `security.W005` e `security.W021` (sottodomini e preload), ammessi per
   un'installazione in LAN.

## HSTS

`OILMILL_HSTS_SECONDS` dice ai browser di usare solo HTTPS per quel nome, per quei secondi.
Impostalo solo quando HTTPS funziona stabilmente su tutti i dispositivi: finché il valore non
scade, un browser che lo ha ricevuto rifiuta di tornare in HTTP.

Lo manda il backend, quindi le risposte di `/api/`, `/admin/` e `/healthz`. Dopo averlo impostato
e applicato con `docker compose up -d`, controlla:

```sh
curl -sI https://frantoio.example.it/healthz | grep -i strict-transport-security   # max-age=<secondi>
```

Se la riga manca, il backend non vede la richiesta come HTTPS: controlla che `COMPOSE_FILE`
includa `infra/https/compose.yml` e che `docker compose ps` elenchi `caddy`.

## Con un proxy HTTPS che hai già

Se il frantoio ha già un router o un reverse proxy che termina TLS, puoi usarlo al posto di Caddy.
Il proxy deve:

- avere un certificato riconosciuto da tutti i dispositivi;
- inoltrare a `http://<server>:<OILMILL_HTTP_PORT>`, compresi i websocket su `/ws/` (header
  `Upgrade` e `Connection`);
- reindirizzare l'HTTP su HTTPS: il backend non lo fa da sé;
- inviare `X-Forwarded-Proto: https` e aggiungere l'IP del client a `X-Forwarded-For`;
- non scrivere nel suo log di accesso le query string e i percorsi pubblici in chiaro: i link
  delle ricevute, delle partite e delle prenotazioni portano un token
  ([Log di accesso e token](/manuale/installazione/esercizio/#log-di-accesso-e-token)).

Nel `.env`:

```sh
COMPOSE_FILE=docker-compose.prod.yml          # senza l'override di Caddy
OILMILL_NUM_PROXIES=2                         # il tuo proxy e nginx
OILMILL_SECURE_PROXY_SSL_HEADER=true
OILMILL_SECURE_COOKIES=true
```

più gli stessi indirizzi `https://` di sopra, e applica con `docker compose up -d`. Impostata nel
`.env`, `OILMILL_NUM_PROXIES` arriva sia al backend sia a nginx. Conta tutti i proxy davanti al
backend, nginx compreso: con due proxy in fila davanti a nginx vale `3`.

:::caution
La porta di nginx (`OILMILL_HTTP_PORT`) deve essere raggiungibile solo dal proxy. Con
`OILMILL_NUM_PROXIES=2` nginx inoltra lo schema e l'IP che riceve: un browser che raggiunge nginx
direttamente può scegliersi l'IP con cui contano i limiti del login e farsi passare per HTTPS. Se
il proxy gira sullo stesso server, `OILMILL_HTTP_PORT=127.0.0.1:8080` pubblica nginx solo sul
loopback.
:::

## Tornare a HTTP

1. Su ogni dispositivo controlla che non ci siano operazioni in attesa (stato della connessione).
2. Nel `.env` metti `COMPOSE_FILE=docker-compose.prod.yml`, rimetti gli indirizzi `http://` in
   `OILMILL_CSRF_TRUSTED_ORIGINS` e `OILMILL_PUBLIC_BASE_URL` (e nell'SSO), e
   `OILMILL_HSTS_SECONDS=0`. Se avevi impostato `OILMILL_NUM_PROXIES`, toglila.
3. Riavvia senza l'override; `--remove-orphans` elimina il container di Caddy:
   ```sh
   docker compose up -d --remove-orphans
   ```
4. Su ogni dispositivo cancella i dati del sito dal browser e rientra. Cancellare i dati del sito
   elimina anche le operazioni in attesa: per questo il passo 1.

I cookie ricevuti in HTTPS sono marcati "secure": il browser non li invia in HTTP, quindi senza
cancellarli l'accesso può non riuscire. Un browser che ha ricevuto HSTS non apre più il sito in
HTTP finché la durata non scade. I QR delle ricevute già stampate contengono l'indirizzo che
valeva al momento della stampa.
