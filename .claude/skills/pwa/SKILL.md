---
name: pwa
description: "Audit di installabilità e configurazione della PWA di OilMillSoft su uno stack in esecuzione (HTTPS, cache, manifest e icone, denylist del service worker, chiave VAPID fuori dalla build) più i controlli statici sul sorgente. Usala dopo modifiche a service worker, manifest, icone, nginx o Caddy, prima di un merge che le contiene, o quando l'utente chiede se l'app è installabile."
argument-hint: "<origine https://...> [--cacert file] [--dist apps/web-ui/dist]"
allowed-tools: Bash(.claude/skills/pwa/scripts/pwa-audit.sh *), Bash(bash .claude/skills/pwa/scripts/pwa-audit.sh *), Bash(curl -s *), Bash(grep -rn *), Bash(grep -rnE *), Bash(npm run -w apps/web-ui *)
---

# Audit della PWA

Obiettivo: `$ARGUMENTS`.

Riferimenti:
- `docs/specs/pwa-notifiche.md`: decisione del titolare del 2026-12-28, HTTPS sulla LAN con Caddy;
- `docs/development-guidelines.md` §9;
- `infra/https/README.md`.

Nascono tutti sul branch `feat/pwa`. Se il tuo checkout non li ha, fermati con `SERVE_CONTESTO`.

## 1. Sullo stack in esecuzione
Lo script `scripts/pwa-audit.sh` interroga un'origine con curl ed esce con 1 se un controllo fallisce.
```sh
.claude/skills/pwa/scripts/pwa-audit.sh https://<host> [--cacert oilmill-ca.crt] [--dist apps/web-ui/dist]
```
- Su uno stack HTTPS con la CA locale: scarica prima la radice con `curl -s -o /tmp/ca.crt http://<host>/oilmill-ca.crt` e passala con `--cacert`.
- Su `http://localhost:<porta>` salta il controllo del redirect, perché localhost è già un contesto sicuro.
- Su un'origine HTTP che non sia localhost si ferma al primo controllo con uscita 1: lì l'app non si installa.

Verificato il 2026-12-28:
- passa tutti i 23 controlli sulla build `feat/pwa-frontend` `79a30bc`, servita dall'nginx di produzione dietro Caddy con la CA interna;
- contro una UI senza PWA (`http://localhost:5176`) arriva in fondo con i FAIL attesi ed esce con 1.

Cosa controlla:
- HTTPS, e il redirect da HTTP con percorso e query;
- `/` risponde 200;
- `index.html`, `/sw.js` e `/manifest.webmanifest` hanno `Cache-Control: no-cache`;
- un `/assets/*.js` è `immutable`;
- il manifest ha `Content-Type: application/manifest+json` e i campi `id`, `name`, `short_name`, `start_url`, `scope`, `display`, i colori, icone 192 e 512 e una maskable; ogni icona risponde 200 con un tipo `image/*`;
- `/sw.js` è servito come JavaScript, non con il fallback della SPA;
- nel worker compilato compaiono i prefissi della denylist (`/api`, `/ws`, `/admin`, `/static`, `/media`, `/healthz`, `/manuale`). È un controllo euristico: la prova vera sono i test vitest della denylist;
- con `--dist`: nella build non c'è la chiave privata VAPID né il nome della sua variabile.

## 2. Sul sorgente
```sh
grep -rn "skipWaiting" apps/web-ui/src/sw/                      # solo nel gestore del messaggio SKIP_WAITING
grep -rnE "registerRoute|NavigationRoute" apps/web-ui/src/sw/    # nessuna route su /api, /ws, /admin
grep -rn "VAPID_PRIVATE" apps/web-ui/                             # nessun risultato
grep -rnE "localStorage|indexedDB" apps/web-ui/src/pwa/           # nessuna copia della sottoscrizione push
npm run -w apps/web-ui test -- --run src/sw src/pwa src/features/pwa   # con altri agenti in parallelo: --maxWorkers=2
```

## 3. Cosa non si controlla da qui
- La consegna reale di un push ai servizi di Google, Mozilla e Apple. Si prova dal pannello delle notifiche con "Invia prova", su un dispositivo vero con HTTPS e le chiavi VAPID impostate.
- L'installazione su iOS: va provata su un iPhone o iPad (Safari › Condividi › Aggiungi alla schermata Home).
- Il flusso completo è coperto dagli E2E del progetto Playwright `pwa`.

## Esito
Riporta l'output dello script (le righe PASS e FAIL e l'ultima riga) e, per ogni FAIL, il file da correggere:
- nginx: `apps/web-ui/nginx/default.conf`;
- manifest e build: `apps/web-ui/vite.config.js`;
- service worker: `apps/web-ui/src/sw/`;
- Caddy: `infra/https/`.

Chiudi con lo stato `FATTO` (nessun FAIL), `FATTO_CON_DUBBI` (FAIL spiegati, per esempio una build vecchia), `BLOCCATO` (stack non raggiungibile) o `SERVE_CONTESTO`.
