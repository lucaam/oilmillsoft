---
title: HTTPS
description: La configurazione attuale in HTTP sulla LAN, cosa comporta per il funzionamento senza rete, e come attivare HTTPS con un proxy davanti a nginx.
sidebar:
  order: 5
---

nginx (servizio `web`) ascolta solo in HTTP sulla porta 80 del container. HTTPS, quando serve, lo
termina un router o un reverse proxy davanti a nginx: il repository non contiene certificati né
una configurazione TLS di nginx.

<!-- DA VERIFICARE: il passaggio a HTTPS anche sulla LAN (Caddy davanti a nginx) è in lavorazione su un altro branch: questa pagina descrive il codice attuale e va riscritta quando quel lavoro entra. -->

## La configurazione attuale: HTTP sulla LAN

Con i file attuali l'installazione sulla LAN funziona in HTTP. Il `.env` resta
con i valori di [Configurazione](/manuale/installazione/configurazione/#https):
`OILMILL_SECURE_PROXY_SSL_HEADER=false`, `OILMILL_SECURE_COOKIES=false`,
`OILMILL_HSTS_SECONDS=0`, e indirizzi `http://` in `OILMILL_CSRF_TRUSTED_ORIGINS` e
`OILMILL_PUBLIC_BASE_URL`.

### Cosa comporta

In HTTP il browser considera la pagina un contesto non sicuro e non offre service worker,
`crypto.randomUUID`, Web Locks e `crypto.subtle`. Il programma lavora lo stesso anche senza rete,
con questi limiti:

- **Solo a pagina aperta.** I dati letti di recente (in IndexedDB, ridotti al minimo) e le
  operazioni in attesa restano sul dispositivo. L'invio parte appena il server risponde, finché
  la pagina è aperta, oppure al primo caricamento con la rete.
- **Niente ricaricamento senza rete.** Senza service worker, un ricaricamento della pagina senza
  rete mostra la pagina d'errore del browser.
- **Avvio con il server giù.** Se nginx risponde ma il backend no (errore 502), l'app parte con la
  sessione salvata sul dispositivo, segnalata come **Sessione da verificare: l'app è partita senza poter contattare il server.**,
  e la rilegge appena il server torna.
- **Conflitti sui clienti.** Senza `crypto.subtle` il dispositivo non salva le impronte dei valori
  di partenza: una modifica fatta offline su un cliente cambiato nel frattempo finisce sempre
  nella scelta campo per campo, senza fusione automatica.
- **Più schede.** Al posto di Web Locks, un accordo in IndexedDB fa inviare una scheda alla volta.
- **Uscita.** Senza rete il logout è disabilitato. Al logout le operazioni con dati dei clienti
  vengono eliminate; le altre restano, se l'utente sceglie di tenerle, e le invia solo lui al
  rientro.
- **Notifiche push.** Non funzionano: le chiavi `OILMILL_VAPID_*` restano vuote.

:::caution
Di' agli operatori dei tablet: con la rete assente non si ricarica la pagina e non si chiude la
scheda. Come si lavora senza rete è spiegato in [Lavorare senza rete](/manuale/per-iniziare/senza-rete/).
:::

### Cosa si aggiungerebbe con HTTPS

- le notifiche push (con le chiavi VAPID);
- le impronte per la fusione automatica delle modifiche offline ai clienti;
- Web Locks per coordinare le schede.

Il ricaricamento della pagina senza rete richiede anche un service worker che conservi
l'applicazione: è descritto nella specifica `docs/specs/fase-2-ux-offline.md` (§3.2) ma **non è
ancora disponibile**. Oggi il service worker gestisce solo le notifiche push.

## Attivare HTTPS con un proxy davanti a nginx

### Prerequisiti

- Un nome DNS interno per il server (per esempio `frantoio.lan`).
- Un certificato per quel nome riconosciuto da **tutti** i dispositivi: tablet, PC, TV. Con una CA
  locale, il suo certificato va installato su ogni dispositivo.
- Un reverse proxy (o il router) che:
  - termina TLS e inoltra a `http://<server>:<OILMILL_HTTP_PORT>`;
  - inoltra i websocket su `/ws/` (header `Upgrade` e `Connection`);
  - reindirizza HTTP su HTTPS: il backend non lo fa da sé;
  - invia `X-Forwarded-Proto: https`.

### Passi

1. Configura il proxy e verifica che `https://frantoio.lan/healthz` risponda
   `{"status": "ok", ...}`.
2. Nel `.env`:
   ```sh
   OILMILL_CSRF_TRUSTED_ORIGINS=https://frantoio.lan
   OILMILL_PUBLIC_BASE_URL=https://frantoio.lan
   OILMILL_SECURE_PROXY_SSL_HEADER=true
   OILMILL_SECURE_COOKIES=true
   OILMILL_HSTS_SECONDS=0
   ```
   Con l'SSO imposta anche `OILMILL_OIDC_CALLBACK_URL=https://frantoio.lan/api/v1/auth/oidc/callback/`.
3. Applica:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env up -d
   ```

### Verificare

- Il login funziona da `https://frantoio.lan/` e un salvataggio qualsiasi va a buon fine.
- L'indicatore di connessione non mostra **Aggiornamenti in tempo reale non disponibili: i dati si aggiornano a intervalli.**
- Il QR della TV apre un indirizzo `https://`.
- Il controllo di Django non mostra errori:
  ```sh
  docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py check --deploy
  ```
  Gli avvisi attesi sono `security.W008` (il redirect su HTTPS lo fa il proxy) e, finché
  `OILMILL_HSTS_SECONDS` vale 0, `security.W004`. Con HSTS attivo compaiono invece
  `security.W005` e `security.W021` (sottodomini e preload), ammessi per un'installazione in LAN.

### Limiti della configurazione attuale

:::caution
Due punti dei file attuali limitano un proxy HTTPS davanti a nginx:

- **Il protocollo.** nginx (`apps/web-ui/nginx/default.conf`) riscrive `X-Forwarded-Proto` con il
  proprio schema, cioè `http`. Il backend quindi vede richieste HTTP anche con
  `OILMILL_SECURE_PROXY_SSL_HEADER=true`: non invia HSTS e costruisce in `http://` i link che
  ricava dalla richiesta. Per questo `OILMILL_PUBLIC_BASE_URL` e `OILMILL_OIDC_CALLBACK_URL` vanno
  scritti per esteso. Login e salvataggi funzionano grazie a `OILMILL_CSRF_TRUSTED_ORIGINS`.
- **L'IP dei client.** Il compose fissa `OILMILL_NUM_PROXIES=1`, cioè un solo proxy di fiducia.
  Con un proxy in più il backend vede come IP del client quello del proxy: i limiti del login
  (`OILMILL_THROTTLE_LOGIN`, `OILMILL_LOGIN_MAX_FAILURES`) valgono per tutti i dispositivi
  insieme.
:::

<!-- DA VERIFICARE: i due limiti sopra vengono da apps/web-ui/nginx/default.conf (proxy_set_header X-Forwarded-Proto $scheme) e da docker-compose.prod.yml (OILMILL_NUM_PROXIES "1" nel blocco environment). Riallineare quando quei file cambiano. -->

### HSTS

`OILMILL_HSTS_SECONDS` dice ai browser di usare solo HTTPS per quel nome, per quei secondi.
Impostalo solo quando HTTPS funziona stabilmente su tutti i dispositivi: finché il valore non
scade, un browser che lo ha ricevuto rifiuta di tornare in HTTP.

## Tornare a HTTP

1. Rimetti nel `.env` i valori della [configurazione attuale](#la-configurazione-attuale-http-sulla-lan) e gli
   indirizzi `http://`.
2. Applica con `up -d` e togli il proxy HTTPS.
3. Su ogni dispositivo controlla che non ci siano operazioni in attesa (indicatore di
   connessione), poi cancella i dati del sito dal browser e rientra. Cancellare i dati del sito
   elimina anche le operazioni in attesa.

I cookie ricevuti in HTTPS sono marcati "secure": il browser non li invia in HTTP e non li lascia
sostituire da una pagina HTTP, quindi senza cancellarli l'accesso può non riuscire. Un browser
che ha ricevuto HSTS, poi, non apre più il sito in HTTP finché la durata non scade.

I QR delle ricevute già stampate contengono l'indirizzo che valeva al momento della stampa.
