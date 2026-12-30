# HTTPS con Caddy

Senza HTTPS, sulla LAN l'app non si installa, non riceve notifiche push e non si ricarica senza rete. Caddy si mette davanti al container `web` (nginx), ottiene e rinnova il certificato, e rimanda l'HTTP su HTTPS.

L'override è già incluso da `COMPOSE_FILE` in `.env` (`docker-compose.prod.yml:infra/https/compose.yml`, il default di `.env.example`), quindi i comandi non vogliono `-f`:
```sh
docker compose up -d --build
```
Per un'installazione in HTTP, con nginx pubblicato direttamente: `COMPOSE_FILE=docker-compose.prod.yml`.

Variabili in `.env` (blocco "HTTPS e notifiche push" di `.env.example`):

| Variabile | Valore |
|---|---|
| `OILMILL_TLS_MODE` | `acme_dns` oppure `internal` |
| `OILMILL_DOMAIN` | il nome che i dispositivi aprono, ad esempio `frantoio.example.it`. In `internal` anche un nome LAN o un IP |
| `OILMILL_ACME_EMAIL` | solo `acme_dns`: indirizzo per gli avvisi di Let's Encrypt |
| `OILMILL_DNS_PROVIDER`, `OILMILL_DNS_API_TOKEN` | solo `acme_dns`: provider DNS e token |
| `OILMILL_CADDY_DNS_MODULE` | solo `acme_dns` con un provider diverso da Cloudflare: il modulo Caddy da compilare |

Caddy gira come utente 1000, con la sola capability `NET_BIND_SERVICE` per le porte 80 e 443, e inoltra a `web:8080` (nginx, utente 101). Un volume `caddy_data` creato da un Caddy di root va dato all'utente nuovo una volta: [docs/go-live.md](../../docs/go-live.md) §4.

Aggiorna di conseguenza `OILMILL_ALLOWED_HOSTS`, `OILMILL_CSRF_TRUSTED_ORIGINS=https://<dominio>` e `OILMILL_PUBLIC_BASE_URL=https://<dominio>`. L'override imposta da solo, per il backend, i cookie sicuri, l'header del proxy TLS e `OILMILL_NUM_PROXIES=2`.

## Modalità `acme_dns`: dominio e Let's Encrypt
Sui dispositivi non si installa nulla. Il server non deve essere raggiungibile da internet: Let's Encrypt verifica il dominio con un record DNS creato via API.

1. Registra un dominio o un sottodominio e affidane il DNS a un provider con un modulo Caddy. Il default è Cloudflare, il cui token deve avere il permesso Zone › DNS › Edit sulla zona.
2. Crea un record A dal nome a quello dell'IP LAN del server, ad esempio `frantoio.example.it → 192.168.1.10`. Se il router blocca le risposte DNS con IP privati (protezione dal DNS rebinding), aggiungi un'eccezione per il nome oppure un record locale nel DNS della LAN.
3. Per un altro provider:
   - imposta `OILMILL_CADDY_DNS_MODULE` (ad esempio `github.com/caddy-dns/ovh`) e `OILMILL_DNS_PROVIDER`;
   - se il modulo vuole parametri diversi da un token, adatta la riga `dns` di `mode-acme_dns.caddy`.
4. Il rinnovo è automatico e richiede internet in uscita.

## Modalità `internal`: CA locale
Niente dominio. Caddy crea una CA propria, e ogni dispositivo deve fidarsi del suo certificato radice.

1. Avvia lo stack e annota l'impronta SHA-256 del certificato radice, letta sul server e non dalla rete:
   ```sh
   docker compose exec caddy sh -c "sed '/-----/d' /data/caddy/pki/authorities/local/root.crt | base64 -d | sha256sum | cut -d' ' -f1 | sed 's/../&:/g; s/:\$//' | tr a-f A-F"
   ```
   Poi su ogni dispositivo apri `http://<dominio>/oilmill-ca.crt`, l'unica pagina servita in HTTP. Il download non è protetto: chi controlla la rete potrebbe sostituire il certificato. Per questo, prima di dare la fiducia, confronta l'impronta SHA-256 mostrata dal dispositivo con quella annotata. Se non coincide, non installarlo. Se la LAN è condivisa con altri (per esempio un Wi-Fi aperto ai clienti), preferisci la modalità `acme_dns`.
2. Installa il certificato:
   - **Android**: Impostazioni › Sicurezza › Crittografia e credenziali › Installa un certificato › Certificato CA. Il percorso cambia un po' da marca a marca. Dopo, in Credenziali attendibili › Utente, il certificato mostra l'impronta SHA-256 da confrontare: se non coincide, rimuovilo.
   - **iPhone e iPad**: apri il link in Safari e consenti il download del profilo. In Impostazioni › Profilo scaricato, sotto Altri dettagli, controlla l'impronta SHA-256, poi Installa. Infine, in Impostazioni › Generali › Info › Impostazioni certificati, attiva la fiducia completa per "Caddy Local Authority".
   - **Windows**: doppio clic sul file › Installa certificato › Computer locale › "Autorità di certificazione radice attendibili".
   - **macOS**: apri il file in Accesso Portachiavi, poi imposta "Fidati sempre".
3. La radice dura 10 anni e sta nel volume `caddy_data`. **Fai il backup del volume**: se lo perdi, va reinstallata una radice nuova su ogni dispositivo.

## Notifiche push
- Le notifiche passano dai servizi push di Google, Mozilla, Apple e Microsoft. Servono:
  - internet in uscita dal container `worker` verso `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com` e `*.notify.windows.com`;
  - internet sui dispositivi.
- Genera le chiavi una sola volta:
  ```sh
  docker compose run --rm backend python manage.py generate_vapid_keys
  ```
  Copia le due righe nel `.env`, lascia vuoto `OILMILL_VAPID_SUBJECT`: il contatto per i servizi push diventa `https://<dominio>` da `OILMILL_PUBLIC_BASE_URL`. Oppure scrivi `mailto:<un indirizzo reale>`. Poi riavvia backend e worker. Se cambi le chiavi, i dispositivi si risottoscrivono al prossimo accesso.
- iPhone e iPad ricevono notifiche solo con l'app aggiunta alla schermata Home (iOS 16.4 o successivo).

## Verifica
```sh
curl -sI https://<dominio>/ | head -1                                              # HTTP/2 200
curl -sI https://<dominio>/sw.js | grep -iE '^HTTP|^content-type|^cache-control'      # 200, javascript, no-cache
curl -sI https://<dominio>/manifest.webmanifest | grep -iE '^HTTP|^content-type'      # 200, application/manifest+json
curl -sI http://<dominio>/queue | grep -i location                                 # https://<dominio>/queue
```
Su `/sw.js` contano tutte e tre le righe: nginx manda `Cache-Control: no-cache` anche su un 404, e una risposta `text/html` vuol dire che è arrivata la pagina della SPA al posto del service worker.
In modalità `internal` aggiungi `--cacert oilmill-ca.crt`, oppure prova da un dispositivo che ha già installato la radice. Il controllo completo è lo script della skill `/pwa`: `.claude/skills/pwa/scripts/pwa-audit.sh https://<dominio> [--cacert oilmill-ca.crt]`.
