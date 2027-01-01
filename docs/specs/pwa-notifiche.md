# PWA installabile e notifiche push

Stato: specifica di lavoro, 2026-12-28. Branch `feat/pwa`.

## 1. Decisioni del titolare (2026-12-28)
- OilMillSoft diventa una PWA installabile su tablet, telefoni e PC, con notifiche di sistema anche ad app chiusa.
- **HTTPS sulla LAN**. Supera la scelta "offline senza HTTPS" del 12/11 ([go-live.md](../go-live.md) §2). Caddy sta davanti a nginx, in due modalità scelte in installazione:
  - `acme_dns`: dominio con certificato Let's Encrypt ottenuto via DNS-01. Sui dispositivi non si configura nulla.
  - `internal`: CA locale di Caddy. Il certificato radice va installato su ogni dispositivo.
- **Destinatari del push**:
  - ufficio, admin e superuser, con gli eventi staff esistenti;
  - tablet e muletto, con gli eventi operativi.
- **Escluso**: niente push ai clienti dal portale. La sola lettura (`viewer`) non riceve push.

Il push richiede internet comunque: il server consegna ai servizi push di Google, Mozilla, Apple e Microsoft, e i dispositivi li ricevono da lì.

## 2. Punto di partenza
| C'è | Manca o è sbagliato |
|---|---|
| `pywebpush`, `PushSubscription`, task Celery, `send_staff_push` con ruoli e preferenze | `send_push_event` manda a **tutte** le sottoscrizioni (viewer compresi) e a ogni salvataggio di `Customer`, `Weighing` e `QueueTicket` |
| `GET/POST/DELETE /api/v1/notifications/push/` | nessun controllo sull'endpoint, che il server poi contatta (SSRF); nessun invio di prova; nessun modo di generare le chiavi VAPID |
| `public/manifest.json` | il manifest non ha icone, quindi l'app non è installabile |
| `public/service-worker.js` scritto a mano | niente precache, `skipWaiting` immediato, byte identici a ogni build (gli aggiornamenti non si vedono), l'icona della notifica punta al manifest, la navigazione al clic va verso URL arbitrari |
| `requestPermission` dentro `NotificationProvider` | nessuna risincronizzazione al login, nessuna pulizia al logout, nessuna gestione della rotazione della chiave e di `pushsubscriptionchange`; con l'app aperta la notifica si duplica (socket e push) |
| specifica [fase-2-ux-offline.md](fase-2-ux-offline.md) §3.2 (solo app shell, mai `/api/`) | mai implementata |

## 3. Cosa prendiamo dall'open source
- **TREK** (mauriceboe/TREK, React + Vite, PWA con push):
  - `vite-plugin-pwa` con un budget esplicito sulla precache;
  - nessun fallback di navigazione nel service worker di sviluppo: altrimenti si ricarica la versione vecchia;
  - un push mostra **sempre** una notifica, perché WebKit revoca le sottoscrizioni silenziose;
  - il clic apre solo percorsi dello stesso dominio;
  - `pushsubscriptionchange` rinnova la sottoscrizione;
  - dopo il login la sottoscrizione viene ripresentata al server (upsert per endpoint);
  - una sottoscrizione fatta con una chiave server precedente viene rifatta;
  - la logica push sta fuori da React, in un modulo testabile;
  - su iOS fuori dalla Home le API mancano: va spiegato "aggiungi alla Home", non detto "non supportato";
  - il permesso si chiede una volta, poco dopo il login, e poi solo dalle impostazioni;
  - la richiesta del permesso parte dentro il gesto dell'utente, prima di ogni `await` di rete.
- **vite-plugin-pwa e Workbox**:
  - modalità `injectManifest`, così il service worker importa i moduli dell'app e la mappa evento → pagina resta una sola;
  - `registerType: 'prompt'` con `virtual:pwa-register`.
- **Mastodon e ntfy**:
  - TTL e header `Urgency` e `Topic`: un evento superato sostituisce quello non ancora consegnato;
  - cancellazione delle sottoscrizioni su 404 e 410;
  - istruzioni per iOS 16.4 e successivi.
- **Home Assistant (html5)**:
  - `tag` e `renotify` per raggruppare;
  - notifica silenziosa quando l'app è in primo piano.
- **web.dev, MDN, WebKit blog**:
  - manifest con `id`, icone `maskable` e `shortcuts`;
  - Badging API.

## 4. Architettura

### 4.1 HTTPS (`infra/https/`)
```
dispositivo ──https──► caddy :443 ──http──► web (nginx :8080) ──► backend :8010
               http :80 ─► redirect a https; in modalità internal anche /oilmill-ca.crt
```
- File:
  - `infra/https/Dockerfile`: Caddy 2 con il modulo DNS scelto via `xcaddy`; build arg `CADDY_DNS_MODULE`, default `github.com/caddy-dns/cloudflare`;
  - `infra/https/Caddyfile`, con gli snippet `tls-acme_dns.caddy` e `tls-internal.caddy` importati come `tls-{$OILMILL_TLS_MODE}.caddy`;
  - `infra/https/compose.yml`, un override di `docker-compose.prod.yml` che toglie le porte di `web` (`ports: !reset []`), aggiunge `caddy` (porte 80, 443 e 443/udp; volumi `caddy_data` e `caddy_config`) e imposta l'ambiente HTTPS del backend;
  - `infra/https/README.md`.
- Avvio: `COMPOSE_FILE=docker-compose.prod.yml:infra/https/compose.yml` in `.env`, il default di `.env.example`; poi `docker compose up -d --build`. L'override imposta anche `OILMILL_NUM_PROXIES=2` per `web`: nginx si fida dell'`X-Forwarded-Proto` di Caddy solo quando conta due proxy.
- Variabili, in `.env.example`:
  - `OILMILL_TLS_MODE` (`acme_dns` | `internal`);
  - `OILMILL_DOMAIN` (dominio, nome LAN o IP in modalità `internal`);
  - `OILMILL_ACME_EMAIL`;
  - `OILMILL_DNS_API_TOKEN`.
- Backend dietro Caddy: `OILMILL_SECURE_PROXY_SSL_HEADER=true`, `OILMILL_SECURE_COOKIES=true`, `OILMILL_CSRF_TRUSTED_ORIGINS=https://<dominio>`, `OILMILL_PUBLIC_BASE_URL=https://<dominio>`, `OILMILL_NUM_PROXIES=2`.
- nginx (`apps/web-ui/nginx/default.conf`) inoltra l'`X-Forwarded-Proto` ricevuto, oppure `$scheme` se manca: oggi manda sempre `$scheme`, che dietro Caddy vale `http`. Il caso diretto, senza Caddy, resta invariato.
- Caddy non aggiunge header di sicurezza propri: CSP e gli altri header restano quelli di nginx, compresa la CSP dedicata a `/manuale/`.
- Modalità `internal`:
  - il certificato radice (`/data/caddy/pki/authorities/local/root.crt`) si scarica in HTTP da `http://<dominio>/oilmill-ca.crt`, l'unico percorso non rediretto;
  - istruzioni per installarlo: Android (Impostazioni › Sicurezza › Installa certificato CA) e iOS (profilo, poi Impostazioni › Generali › Info › Impostazioni certificati › fiducia completa).
- Modalità `acme_dns`:
  - il record A del dominio punta all'IP LAN del server;
  - i router con protezione dal DNS rebinding vanno configurati con un'eccezione, oppure serve un DNS locale;
  - il rinnovo è automatico e richiede internet.
- Sviluppo: `dev/https/compose.yml` mette Caddy `internal` su `:8443` davanti a Vite, per provare la PWA su un telefono della LAN. `localhost` è già un contesto sicuro.

### 4.2 Manifest e icone
- `vite-plugin-pwa` genera `/manifest.webmanifest`. Si cancella `public/manifest.json`.
- Campi:
  - `id: '/'`, `start_url: '/'`, `scope: '/'`, `display: 'standalone'`, `lang: 'it'`;
  - `name: 'OilMill'`, `short_name: 'OilMill'`;
  - `theme_color` e `background_color` dalla tavolozza predefinita (terracotta `#a95a18`, beige `#f8edd8`);
  - `shortcuts`: Coda (`/queue`), Pesate (`/weighings`), Vista tablet (`/tablet_customers`). Un ruolo senza accesso viene rediretto dalle rotte, come sempre.
- Icone in `public/icons/`: 192 e 512 `any`, 192 e 512 `maskable` (zona sicura 80 %), `apple-touch-icon` 180, `favicon.svg`. Il motivo è la foglia d'olivo di `src/ui`, **senza riferimenti all'azienda del titolare**.
- `index.html`:
  - `theme-color`, `apple-touch-icon`, `apple-mobile-web-app-title`;
  - `mobile-web-app-capable` e `apple-mobile-web-app-capable`;
  - `<link rel="manifest">`, iniettato dal plugin.
- Fuori ambito per ora: manifest dinamico con nome e colori del frantoio dalle impostazioni; screenshot nel manifest.

### 4.3 Service worker (`src/sw/`)
- Sorgente `src/sw/sw.js`, compilato da `vite-plugin-pwa` (`strategies: 'injectManifest'`) e servito come `/sw.js`, scope `/`.
- **Precache**:
  - `index.html` e `dist/assets/**` (`*.js`, `*.css`, font, svg, png), più le icone;
  - `maximumFileSizeToCacheInBytes` poco sopra il chunk più grande: con EUI ancora presente il bundle principale supera 7 MB;
  - la build fallisce se la precache totale supera 15 MB (fase-2-ux-offline §3.2).
- **Navigazioni**:
  - `NetworkFirst` con timeout di 3 s, poi `index.html` dalla precache;
  - denylist: `/api/`, `/ws/`, `/admin/`, `/static/`, `/media/`, `/healthz`, `/manuale/`. Il sito dei manuali non deve mai ricevere l'`index.html` della SPA.
- **Runtime**:
  - `/media/branding/`: `StaleWhileRevalidate`, al massimo 10 voci;
  - **mai** `/api/`, `/ws/` e `/admin/`. I dati offline restano nella cache di lettura in IndexedDB, che c'è già (§3.2 della specifica offline);
  - nessuna risposta autenticata nella Cache Storage.
- **Aggiornamento**:
  - niente `skipWaiting` automatico: il nuovo worker aspetta;
  - l'app mostra "Nuova versione disponibile" con il pulsante "Aggiorna";
  - `SKIP_WAITING` parte solo su conferma e **con l'outbox ferma** (nessun invio in corso; le operazioni in attesa restano in IndexedDB e ripartono dopo il reload);
  - controllo degli aggiornamenti al `visibilitychange` e ogni 60 minuti, perché i tablet restano aperti tutto il giorno.
  - controllo legato alla versione del server (`pwa/register.js`, `offerUpdateFor`). La risposta autenticata di `/api/v1/auth/state/` porta la release del server (`app`: versione e commit, mai nella risposta anonima). Quando è diversa da quella del bundle (`lib/appVersion.js`), l'aggiornamento si cerca subito, senza aspettare il controllo orario. Succede una volta per release, comunque la si scopra: dopo il login, alla rilettura della sessione, o con la sonda di connettività al ritorno della rete. Una versione sconosciuta o di sviluppo conta come uguale: si aggiorna solo con una prova;
    - con il service worker: una sola `registration.update()`. Se il worker nuovo si installa e aspetta, compare il banner di sempre. Se non trova niente, il front web serve ancora l'immagine vecchia (un deploy graduale, prima il backend e poi il web), e ci riprova il controllo orario o al ritorno in primo piano. Una chiamata che arriva prima della registrazione aspetta la registrazione;
    - senza service worker (HTTP, o registrazione fallita): lo stesso banner, e "Aggiorna" ricarica la pagina, solo su clic e con l'outbox ferma. `index.html` non è mai in cache, quindi il ricaricamento porta il bundle del server. Se il ricaricamento non l'ha portato (il web non ancora aggiornato), la stessa release si riofferta solo dopo 10 minuti (`sessionStorage`, `oilmill:pwa-reloaded-for`, senza dati personali): mai un ciclo di ricaricamenti;
    - la versione dell'app si vede nel menu utente.
- **Ripristino**: reload automatico al primo chunk che non carica, poi "Ripara l'app" nel `RootErrorBoundary` (§10, decisioni del 2026-12-29).
- **Sviluppo**: `devOptions.enabled` per provare manifest e push su `localhost`, ma senza fallback di navigazione (§3, TREK). La vecchia `serviceWorkerRegistration.js`, che cancellava i worker in sviluppo, si toglie.

### 4.4 Installazione (`src/pwa/install.js`, `src/features/pwa/`)
- `beforeinstallprompt` (Chrome ed Edge, Android e desktop): l'evento si cattura in `main.jsx` prima del montaggio di React e si espone con un piccolo store. L'azione "Installa app" sta nel menu utente.
- iOS e iPadOS in Safari, fuori dalla Home: la stessa azione apre le istruzioni (Condividi › Aggiungi alla schermata Home). Si riconosce iPadOS anche quando si presenta come Mac (`maxTouchPoints > 1`).
- L'azione resta nascosta se l'app è già installata (`display-mode: standalone` o `navigator.standalone`) o se il browser non permette di installare. `appinstalled` la nasconde.
- Nessun banner automatico all'avvio: l'azione sta solo nel menu utente.

### 4.5 Push

**Client (`src/pwa/push.js`, senza React)**
- `pushSupport()` restituisce `{ supported, reason }`. Motivi:
  - `insecure`: niente HTTPS;
  - `ios_not_installed`: iOS fuori dalla Home;
  - `unsupported`;
  - `denied`: bloccate nel browser;
  - `server_disabled`: il server ha VAPID spento o il ruolo non riceve push.

  La scheda mostra la frase giusta per ciascun motivo.
- `enablePush({ publicKey, registration })` va chiamata **dal gestore del clic**, con chiave e registrazione già caricate. L'ordine è: `Notification.requestPermission()`, poi `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`, poi `POST /notifications/push/`. Se il POST fallisce, la sottoscrizione del browser si annulla, perché la scheda legge quella. Se `subscribe` fallisce per una chiave precedente, si annulla e si riprova una volta.
- `disablePush()`: prima `DELETE` sul server (finché la sessione può nominare l'endpoint), poi `unsubscribe()` nel browser, anche se il `DELETE` è fallito.
- `resyncPush(publicKey)`, dopo il login e all'avvio con la sessione valida: se il browser ha una sottoscrizione e il permesso è `granted`, la ripresenta (upsert per endpoint, quindi su un tablet condiviso passa al nuovo utente). Se la chiave è cambiata, la rifà.
- Logout: `DELETE` della riga di questo dispositivo, con un timeout di 2 s e best effort. La sottoscrizione del browser resta e torna al prossimo login. Il push segue il dispositivo, che può essere spento dalle impostazioni.
- Niente copia della sottoscrizione in `localStorage` o IndexedDB: il browser è l'unica fonte.
- Le chiamate passano da `src/lib/api.js`.

**Service worker (`src/sw/push.js`)**
- `push`:
  - legge `{ title, body, tag, data }` e mostra **sempre** una notifica: icona `/icons/icon-192.png`, badge monocromatico, `tag` e `renotify: true` se c'è un `tag`;
  - se una finestra dell'app è visibile e in primo piano, la notifica è `silent: true`, perché il toast in-app c'è già;
  - imposta il badge dell'app (`setAppBadge()`) dove è supportato.
- `notificationclick`:
  - chiude la notifica;
  - cerca una finestra dell'app, escluse quelle su `/manuale/`;
  - se la trova, la porta in primo piano con `focus()` e le manda `postMessage({ type: 'oilmill:notification-click', event, data })`. L'app risolve il link con la stessa mappa dei toast (`features/notifications/staffEvents.js` più la mappa operativa per ruolo) e naviga con il router, senza ricaricare;
  - altrimenti apre `/?notification=<evento>&<id>=<valore>`. L'app legge i parametri all'avvio, risolve, naviga con `replace` e li toglie dall'URL;
  - non apre mai un URL di un'altra origine.
- `pushsubscriptionchange`: si risottoscrive con la stessa chiave, `POST` della nuova sottoscrizione, poi `DELETE` della vecchia. Le fetch usano `credentials: 'same-origin'`. Se fallisce, rimedia `resyncPush` al prossimo avvio.

**Doppioni con l'app aperta**
`NotificationProvider` non crea la notifica di sistema per un evento del socket solo se questo dispositivo ha una sottoscrizione push attiva **e** l'evento è tra i `push_events` del server: in quel caso la fornisce il push. Per tutti gli altri eventi, per esempio quelli d'ufficio con la politica spenta, la notifica di sistema resta. Il toast in-app c'è sempre.

**Badge**
- L'app imposta `navigator.setAppBadge(nonLetti)` quando cambia il numero dei non letti, e `clearAppBadge()` a zero.
- È solo un numero: nessun dato. Funziona solo dove è supportato (app installata).

**Server**
- Ruoli che ricevono push: `superuser`, `admin`, `office`, `tablet`, `forklift`. Mai `viewer`.
- Destinatari di un evento: utenti e profili attivi, ruolo tra quelli sopra, evento tra i tipi del ruolo (`types_for`) **e** tra le sue preferenze. L'attore resta escluso.
- Eventi operativi che generano un push. Tutti gli altri, compresi `customer.*`, `weighing.updated`, una partita creata in un altro stato e i salvataggi senza cambio di stato, restano solo socket e toast:

  | Evento | Quando | Titolo / testo | Preferenza |
  |---|---|---|---|
  | `weighing.created` | nuova pesata | "Nuova pesata" / "Cliente {numero cliente}" | `weighing.created` |
  | `queue.created` | partita creata già `queued` | "Partita {n} in coda" / "Apri la coda di OilMill." | `queue.created` |
  | `queue.updated` | stato → `queued` | "Partita {n} in coda" / idem | `queue.updated` |
  | `queue.updated` | stato → `milling` | "Partita {n} in molitura" / idem | `queue.updated` |
  | `queue.updated` | stato → `completed` | "Partita {n} pronta" / idem | `queue.updated` |

  Il cambio di stato si rileva dallo stato caricato dal database, non da ogni `post_save`. Le preferenze predefinite di tablet e muletto includono `queue.created` e `queue.updated`. Gli account già esistenti li ricevono con la data migration `0146_push_prefs_existing_accounts`, che completa solo le preferenze ancora uguali al vecchio default del ruolo: una lista cambiata a mano resta com'è.
- Eventi staff: come oggi (`STAFF_PUSH_TEXTS`). Il payload `data` contiene solo l'evento, gli id, lo stato e il conteggio (`STAFF_PUSH_DATA_KEYS`).
- Testi: generici, mai nomi, CF, P.IVA, telefoni o importi. Il numero cliente e il numero partita sono codici e sono ammessi, come nel socket. I testi del server sono in italiano.
- Consegna:
  - TTL di 1 h;
  - `Urgency: high` per gli eventi staff che chiedono un'azione (correzioni olio, deroghe, link bloccati), `normal` per gli altri;
  - `Topic` pari a evento più id: un aggiornamento sostituisce quello non ancora consegnato;
  - timeout di 5 s;
  - 404 e 410 cancellano la sottoscrizione;
  - sempre in Celery, dopo il commit.
- **Allowlist degli endpoint (SSRF)**:
  - il `POST` accetta solo `https://` sulla porta 443, senza IP letterali, con l'host in `OILMILL_PUSH_ALLOWED_HOSTS`;
  - default: `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.services.mozilla.com`, `web.push.apple.com`, `*.push.apple.com`, `*.notify.windows.com`;
  - `http://` è ammesso solo con `OILMILL_DEBUG`, per il ricevitore finto degli E2E;
  - altrimenti 400 con `code: push_endpoint_not_allowed`.
- **Invio di prova**: `POST /notifications/push/test/`.
  - Corpo facoltativo: `{ endpoint }`, solo questo dispositivo.
  - Invia "Notifica di prova" alle sottoscrizioni del chiamante, in modo sincrono con il timeout per sottoscrizione, e risponde `{ sent, failed }`.
  - Throttle `push_test`, 6 al minuto.
  - Errori: 409 `push_not_configured` senza VAPID; 404 `push_no_subscription`; 403 per `viewer`.
- **Chiavi**:
  - `manage.py generate_vapid_keys` stampa le righe `OILMILL_VAPID_PUBLIC_KEY=` e `OILMILL_VAPID_PRIVATE_KEY=` (base64url);
  - il soggetto (RFC 8292) è `OILMILL_VAPID_SUBJECT`, altrimenti l'origine https pubblica del sito (`OILMILL_PUBLIC_BASE_URL`, o la prima origine https di `OILMILL_CSRF_TRUSTED_ORIGINS`), così non serve scrivere un indirizzo email da nessuna parte; `mailto:admin@example.com` solo senza nessuno dei due;
  - un check di Django avvisa se c'è una sola delle due chiavi (W001), se il soggetto è di un dominio d'esempio, che Apple rifiuta (W002), o se non è né `mailto:` né `https:` (W003).

## 5. Contratto API (solo aggiunte)
| Metodo e URL | Ruoli | Richiesta | Risposta |
|---|---|---|---|
| `GET /api/v1/notifications/push/` | autenticati | — | `{ "public_key": "…", "enabled": true, "push_events": ["weighing.created", …] }`. `enabled` vale false, `public_key` "" e `push_events` vuoto senza VAPID, con `OILMILL_OUTBOUND_MESSAGES_ENABLED=false`, con l'interruttore generale `AdminPolicy.push_enabled` spento o per `viewer`. `push_events` elenca gli eventi che il server può spingere a questo utente: quelli operativi del suo ruolo, più gli eventi d'ufficio solo con `AdminPolicy.push_staff_events` acceso |
| `POST /api/v1/notifications/push/` | ruoli push | `{ "subscription": { endpoint, keys: { p256dh, auth } } }` | `{ "subscribed": true }`; 400 `push_endpoint_not_allowed` o `push_subscription_invalid`; 409 `push_subscription_conflict` se l'endpoint è di un altro utente con chiavi diverse; 403 per `viewer`; 429 (throttle `push_subscribe`). L'endpoint si salva normalizzato (host minuscolo, senza `:443` né fragment); al massimo 10 sottoscrizioni per utente, oltre si sostituisce la più vecchia |
| `DELETE /api/v1/notifications/push/` | autenticati | `{ "endpoint": "…" }` | 204 |
| `POST /api/v1/notifications/push/test/` | ruoli push | `{ "endpoint"?: "…" }` | `{ "sent": 1, "failed": 0 }`, al più ai 5 dispositivi più recenti del chiamante; 409 `push_not_configured`; 404 `push_no_subscription`; 429 |

Errori nel formato del progetto: `{ "detail": "<frase breve>", "code": "<codice>" }`.

## 6. Regole (vanno in [development-guidelines.md](../development-guidelines.md) e in CLAUDE.md)
1. Il service worker non mette mai in cache e non intercetta `/api/`, `/ws/`, `/admin/` e `/manuale/`. I dati offline stanno solo nella cache di lettura minimizzata in IndexedDB.
2. Niente `skipWaiting` automatico. L'aggiornamento parte su conferma dell'utente e con l'outbox ferma.
3. `/sw.js`, `/index.html` e `/manifest.webmanifest` sono serviti con `Cache-Control: no-cache`; `/assets/` è immutabile.
4. Payload push: testo generico, ids e stati, mai dati personali o importi. Il testo è deciso dal server.
5. Ogni push mostra una notifica. Il clic apre solo percorsi dello stesso dominio.
6. Il permesso si chiede solo su gesto dell'utente, e la richiesta è la prima cosa del gestore.
7. Gli endpoint push sono validati sull'allowlist prima di essere salvati. Il server non contatta mai un URL arbitrario.
8. Il push degli eventi parte solo da Celery, dopo il commit, con un tempo massimo per task. Un servizio push lento o assente non causa mai un errore per l'utente. L'unica eccezione è l'invio di prova: è sincrono, perché l'utente vede l'esito, ma limitato ai 5 dispositivi più recenti del chiamante e al timeout per invio.
9. La sottoscrizione del browser è l'unica fonte. Il server la riceve con upsert per endpoint, e non esiste una copia locale.
10. Ogni nuovo evento push si aggiunge in un solo posto per parte: `push_notifications.py` (testo e destinatari) e la mappa dei link del frontend. Ha test sui destinatari per ruolo.

## 7. Criteri di accettazione
1. Con HTTPS, Chrome per Android e per desktop mostra "Installa app". L'app installata si apre in finestra propria, con icona e colori corretti.
2. Su iPhone in Safari, "Installa app" mostra le istruzioni. Dall'app aggiunta alla Home si attivano le notifiche e la prova arriva.
3. Con la rete assente, il reload di una pagina dell'app mostra l'app (stato offline) e non l'errore del browser. `/manuale/` offline non mostra la SPA.
4. Dopo un nuovo deploy compare "Nuova versione disponibile". Con operazioni in invio il pulsante aspetta. Dopo "Aggiorna" gira la nuova build.
5. "Notifiche su questo dispositivo": si attivano, l'invio di prova arriva, si disattivano. In ogni caso non supportato compare il motivo giusto.
6. Un tablet con le notifiche attive e l'app chiusa riceve "Partita 12 pronta". Il clic apre la coda.
7. Un viewer non riceve mai push. Un utente non riceve i propri eventi. Gli eventi `customer.*`, `weighing.updated` e i salvataggi senza cambio di stato non generano push.
8. Un endpoint `http://10.0.0.1/…`, `https://evil.example/…` o con una porta diversa viene rifiutato con 400.
9. Al logout la riga del dispositivo sparisce dal server. Al login successivo, anche di un altro utente, torna e appartiene a lui.
10. Con l'app aperta e in primo piano un evento produce il toast e al più una notifica di sistema silenziosa, mai due notifiche sonore.
11. Le E2E esistenti restano verdi e il bundle non cresce oltre il budget.

## 8. Test
- **Backend (pytest)**:
  - matrice dei destinatari (ruolo × preferenze × attore × utente o profilo inattivo);
  - eventi che generano push o no;
  - cambio di stato della partita;
  - testi senza dati personali;
  - allowlist (schema, porta, IP, host, suffissi);
  - invio di prova (configurazione, nessuna sottoscrizione, throttle, viewer);
  - `enabled` per ruolo;
  - 404 e 410 cancellano;
  - header TTL, Urgency e Topic passati a `webpush`;
  - `generate_vapid_keys` produce chiavi con cui `pywebpush` firma.
- **Vitest**:
  - `src/pwa/push.js` (motivi del supporto, ordine permesso → subscribe → POST, rollback, chiave ruotata, risincronizzazione, logout);
  - `src/pwa/install.js` (Chromium, iOS, iPadOS, già installata);
  - `src/sw/push.js` su un worker finto (notifica sempre mostrata, silenziosa in primo piano, clic con `postMessage` o `openWindow`, mai un'altra origine, `pushsubscriptionchange`);
  - componenti di `features/pwa`;
  - nessuna notifica doppia in `NotificationProvider`.
- **E2E**: nuovo progetto Playwright `pwa`, sulla build di produzione dietro Caddy `internal` nello stack E2E. I casi:
  - manifest e icone;
  - header di cache;
  - service worker che controlla la pagina;
  - reload offline;
  - denylist (`/manuale/`, `/api/`);
  - attivazione push con permesso concesso e `PushManager.subscribe` finto: la riga arriva al server;
  - invio di prova verso il ricevitore push finto dello stack E2E (registra la POST cifrata con l'header VAPID);
  - consegna via CDP `ServiceWorker.deliverPushMessage`, poi `getNotifications()`;
  - permesso negato;
  - logout e login con la riga che passa all'altro utente;
  - istruzioni iOS con lo user agent di un iPhone.

## 9. Pacchetti e proprietà dei file
| Pacchetto | Branch | File | Dipende da |
|---|---|---|---|
| **PWA-BE** | `feat/pwa-backend`, da `feat/pwa` | `oilmill/push_notifications.py`, `notification_prefs.py`, `signals.py` (cambio di stato; rimozione del canale `/ws/customers/` e del broadcast dei clienti, concordata con l'integratore e con la sessione UI), nuovo `oilmill/views/push.py` con i propri urlpatterns (URL invariati; la parte push esce da `profile_public.py`), `config/urls.py` (solo le righe nuove), `management/commands/generate_vapid_keys.py`, check, test | spec |
| **PWA-FE** | `feat/pwa-frontend`, dal commit della sessione UI su `refactor/web-ui` | file nuovi: `apps/web-ui/src/pwa/`, `src/sw/`, `src/features/pwa/`, `public/icons/` (da `src/ui/assets/leaf-olive.svg`; maskable con sfondo pieno `#f8edd8`), `locales/{it,en}/pwa.json`. Modifiche minime: `vite.config.js`, `index.html`, `package.json`, `main.jsx` (registrazione; il logout continua a chiamare la disiscrizione), `NotificationProvider.jsx` (permesso e sottoscrizione passano a `src/pwa/push.js`; badge; niente doppioni), `src/notifications/pushSubscription.js` (confluisce in `src/pwa/push.js`). Montaggio: il banner in `AppShell.jsx` sotto `<SyncBanner />` dentro `Shell.Main`; "Installa app" nel popover di `UserMenu`, prima di "Guida"; "Notifiche su questo dispositivo" nella sezione preferenze di `NotificationPanel` | spec, commit UI |
| **PWA-INFRA** | `feat/pwa` | `infra/https/`, `dev/https/`, blocco nuovo in fondo a `.env.example` | spec |
| **nginx e produzione** | integratore (`fix/produzione`) | `apps/web-ui/nginx/default.conf`: no-cache per `/index.html`, `/sw.js` e `/manifest.webmanifest`; `application/manifest+json`; `X-Forwarded-Proto` inoltrato; CSP con `worker-src 'self'` e `manifest-src 'self'`; `OILMILL_NUM_PROXIES` configurabile. `docker-compose.prod.yml` e `docs/go-live.md` §2, con il testo di questa sessione | spec |
| **PWA-E2E** | `feat/pwa-e2e` | `tests/e2e/pwa/`, `playwright.config.js` (progetto `pwa`), `dev/e2e/` (Caddy e ricevitore push finto) | BE, FE, INFRA |
| **Regole** | `feat/pwa` e sessione agenti | questa specifica e `docs/development-guidelines.md` in `feat/pwa`; agente `pwa-notifiche`, skill `/pwa`, checklist del revisore (punto 13) e `CLAUDE.md` li scrive la sessione "Agenti e skill" dalle bozze di questa sessione | — |

Sessioni parallele: la web-ui (Mantine) è della sessione UI; nginx, il compose di produzione, `go-live.md` e le migrazioni sono dell'integratore (`release/produzione`, dove confluiscono tutti i branch); `.claude/` e `CLAUDE.md` sono della sessione agenti; `docs/manuale/` è della sessione manuali, che riceve contenuti, chiavi it e `data-test-subj` a implementazione finita. Ogni modifica a un loro file si concorda prima.

Percorsi della build: il service worker è `/sw.js`, il manifest `/manifest.webmanifest`, le icone `/icons/`. `public/service-worker.js` e `public/manifest.json` si cancellano: in HTTP nessun browser li ha mai registrati, perché il contesto non era sicuro, quindi non serve un worker di dismissione.

## 10. Fuori ambito, per dopo
- Push ai clienti (rifiutato il 2026-12-28).
- Matrice evento × canale (in-app, push), come TREK. Oggi una sola preferenza vale per toast e push.
- Background Sync dell'outbox ad app chiusa: solo Chromium, la coda riparte già all'apertura.
- Manifest dinamico con il nome e i colori del frantoio.
- Elenco dei dispositivi registrati nel profilo (richiede una migrazione per etichetta e ultimo uso).
- CSRF nel `pushsubscriptionchange` del service worker: il token si legge con la Cookie Store API. Dove manca (Firefox, Safari) il rinnovo dal worker fallisce, e rimedia `resyncPush` al prossimo avvio dell'app.

### Decisioni del titolare, delegate il 2026-12-29
Il titolare ha chiesto di decidere i punti aperti seguendo le migliori PWA open source, a partire da TREK.

- **Interruttore generale "Notifiche push"**, come in TREK, dove un canale consegna solo se l'amministratore l'ha acceso (`server/src/nest/notifications/channel-gate.ts`).
  - `AdminPolicy.push_enabled` (migrazione `0157_admin_policy_push_enabled`, acceso di default): casella "Notifiche push" in Regole amministrative › Notifiche, prima di "Notifiche push degli eventi dell'ufficio", che vale solo con il generale acceso.
  - Spento: `GET /notifications/push/` risponde come senza VAPID per tutti, nessun push operativo né d'ufficio parte, l'invio di prova risponde 409 `push_not_configured`. Le sottoscrizioni restano salvate e tornano a ricevere alla riaccensione. Una lettura fallita della politica vale acceso, il default.
  - Una pagina aperta rilegge lo stato quando torna visibile e ogni 5 minuti (`PUSH_CONFIG_REFRESH_MS`), quindi si accorge del cambio senza ricaricare.
- **Installazione senza banner automatico**, come TREK, che non ne ha, e come raccomanda web.dev, che sconsiglia il prompt all'apertura. "Installa app" sta nel menu utente e nel tastierino delle viste a schermo intero: il muletto atterra su `/tablet_customers`, che non ha il menu utente. Su iOS apre le istruzioni per la schermata Home.
- **Ripristino dell'app**, come in TREK (`client/src/utils/serviceWorkerShell.ts`) e come documenta Vite ("Load Error Handling"), in `src/pwa/repair.js`. Il caso tipico è un chunk che non si carica: una pagina aperta prima di un deploy, o una copia rovinata nella precache del dispositivo. Il caso di TREK, la precache che salva l'HTML della SPA al posto di un file di build, con il nostro nginx non si presenta: risponde 404 su `/assets/`, `/icons/` e `/sw.js` mancanti.
  - Al primo `vite:preloadError` la pagina si ricarica da sola, una sola volta per build in quella scheda. `sessionStorage` (`oilmill-pwa-chunk-reload`) tiene solo la build che ha già ricaricato, cioè l'URL del modulo d'ingresso, `/assets/index-<hash>.js`. Un secondo errore della stessa build arriva ai boundary e a "Ripara l'app", comunque sia durato il caricamento: non c'è un timer, che su un tablet lento ricaricherebbe all'infinito. Dopo un deploy la build nuova ha il suo unico ricaricamento.
  - Il boundary della pagina passa al `RootErrorBoundary` solo questi errori, cioè i chunk che non caricano nemmeno dopo il reload automatico. Gli errori di una pagina restano nel suo boundary.
  - Il `RootErrorBoundary` mostra "Ripara l'app" (`root-error-repair`), azione secondaria accanto a "Ricarica la pagina", solo se il dispositivo ha un service worker o una cache `workbox-precache-*` e se il front web serve `/sw.js` come JavaScript entro 3 s: una richiesta HEAD a un file statico di nginx, che non dipende dal backend e che il service worker non serve dalla sua cache. Offline il pulsante non c'è: la precache è l'unico modo di avviare l'app.
  - Il clic cancella solo le cache `workbox-precache-*` (la cache del branding resta), annulla le registrazioni del service worker dell'origine e ricarica. La navigazione va al server, e l'app registra un worker nuovo. IndexedDB resta: outbox con le operazioni in attesa e cache di lettura.
  - Con la registrazione se ne va anche la sottoscrizione push del dispositivo. Il server cancella la riga al primo 404/410, e l'utente riattiva le notifiche dalla scheda, come in TREK.
  - Un bundle principale rovinato non arriva a nessun boundary: senza il JavaScript dell'app la pagina resta bianca. Lì resta l'aggiornamento del worker al deploy successivo: il browser lo cerca alle navigazioni, e il worker nuovo si attiva quando tutte le finestre dell'app sono chiuse.

## 11. Fonti
- TREK: <https://github.com/mauriceboe/TREK>: `client/vite.config.js`, `client/public/sw-push.js`, `client/src/push/webPush.ts`, `client/src/mobile/components/MPushPrompt.tsx`, `client/src/utils/serviceWorkerShell.ts`.
- Vite, Load Error Handling (`vite:preloadError`): <https://vite.dev/guide/build#load-error-handling>.
- vite-plugin-pwa: <https://vite-pwa-org.netlify.app/guide/inject-manifest>, <https://vite-pwa-org.netlify.app/guide/prompt-for-update>.
- Workbox: <https://developer.chrome.com/docs/workbox/>.
- Web Push, RFC 8030 (TTL, Urgency, Topic) e RFC 8292 (VAPID): <https://www.rfc-editor.org/rfc/rfc8030>, <https://www.rfc-editor.org/rfc/rfc8292>.
- WebKit, Web Push per le web app su iOS 16.4: <https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/>.
- Installabilità: <https://web.dev/articles/install-criteria>; icone maskable: <https://web.dev/articles/maskable-icon>.
- Badging API: <https://developer.mozilla.org/docs/Web/API/Badging_API>.
- Caddy: `tls internal` <https://caddyserver.com/docs/automatic-https#local-https>, DNS challenge <https://caddyserver.com/docs/automatic-https#dns-challenge>.
