---
name: cattura-pagine
description: Cattura screenshot PNG di pagine della web-ui di OilMillSoft sullo stack E2E isolato con il seed deterministico, per ruolo (superuser, admin, office, tablet, forklift, viewer, anonimo) e viewport (desktop 1440x900, tablet 1280x800 touch, phone 412x915), in italiano, a partire da un elenco JSON. Usala per la revisione UX, per confrontare una pagina prima e dopo una migrazione, o per gli screenshot del manuale.
argument-hint: "<elenco.json>"
allowed-tools: Bash(node *), Bash(flock *), Bash(dev/e2e/run.sh *), Bash(rm tests/e2e/zz-cattura.spec.js), Bash(docker compose -p *), Bash(docker inspect *), Bash(git rev-parse *), Bash(mkdir -p *), Read
---

# Catture di pagine

Elenco: `$ARGUMENTS`.

## Contesto
- Checkout: !`git rev-parse --show-toplevel`
- Progetto E2E (`<progetto>` nei comandi): `oilmill-<cartella>-e2e`, dove `<cartella>` è l'ultimo pezzo del percorso del checkout qui sopra, in minuscolo, con i caratteri diversi da lettere, cifre, `-` e `_` sostituiti da `-`. Esempio: `.claude/worktrees/agenti-skill` dà `oilmill-agenti-skill-e2e`.

## 1. L'elenco
Un file JSON con una cartella di uscita e le voci:

```json
{
  "uscita": "tmp-catture/prima",
  "voci": [
    {"id": "login", "route": "/", "ruolo": "anonimo", "viewport": "desktop", "attendi": "login-username"},
    {"id": "queue-tablet", "route": "/queue", "ruolo": "tablet", "viewport": "tablet"},
    {"id": "weighings-phone", "route": "/weighings", "ruolo": "office", "viewport": "phone", "pagina_intera": true},
    {"id": "credits-pagamento", "route": "/credits", "ruolo": "office", "viewport": "desktop",
     "attendi": "credits-table", "azioni": [{"click": "credits-new-payment"}, {"attendi": "payment-flyout"}],
     "nascondi": ["app-clock"]}
  ]
}
```

| Campo | Obbligatorio | Valori |
|---|---|---|
| `uscita` | sì | cartella **relativa alla root del checkout** (lo stack monta solo la root). Non `test-results/` né `playwright-report/`: Playwright li svuota |
| `id` | sì | `[a-z0-9-]+`, univoco; diventa `<uscita>/<id>.png` |
| `route` | sì | percorso della web-ui (`BrowserRouter`), con query se serve (`/reconciliation?tab=items`) |
| `ruolo` | sì | `superuser`, `admin`, `office`, `tablet`, `forklift`, `viewer` (gli storageState di `tests/e2e/.auth/`), `anonimo` (nessuna sessione) |
| `viewport` | no, `desktop` | `desktop` 1440×900; `tablet` 1280×800 con touch; `phone` 412×915 mobile e touch (user agent di Pixel 7) |
| `attendi` | no | `data-test-subj` che deve essere visibile prima dello scatto (15 s). Senza, si aspetta il landmark `main`, ma solo come tentativo: indica sempre un `attendi` |
| `azioni` | no | in ordine: `{"click": subj}`, `{"fill": [subj, testo]}` (nel testo `{oggi}`, `{oggi+N}` e `{oggi-N}` diventano la data di Roma del giorno della cattura, AAAA-MM-GG). In ogni subj, route, tasto e testo, `{anno}` e `{anno2}` diventano l'anno di Roma della cattura (2027 e 27), per i codici che seguono il calendario come i lotti (L{anno2}-…), `{"press": "Escape"}`, `{"digita": "testo"}` (scrive un tasto alla volta nell'elemento con il focus, per esempio l'inizio di un'opzione di una select nativa), `{"hover": subj}`, `{"attendi": subj}` |
| `nascondi` | no | `data-test-subj` da mascherare (orologi, dati che cambiano) |
| `colore_maschera` | no | colore delle maschere, `#rrggbb` o `#rrggbbaa` (default `#d9d9d9`, un grigio neutro al posto del fucsia di Playwright) |
| `pagina_intera` | no, `false` | `true` per l'intera altezza (liste sul telefono) |

Lo spec forza la lingua italiana (localStorage `oilmill-language` e `locale` `it-IT`), `Europe/Rome` e il tema chiaro. Gli E2E normali girano in inglese; le catture no.

## 2. Esecuzione
Dalla root del checkout:

```bash
node ${CLAUDE_SKILL_DIR}/scripts/genera_spec.mjs <elenco.json> > tests/e2e/zz-cattura.spec.js
flock /tmp/oilmill-e2e.lock env E2E_PROJECT=<progetto> E2E_PROJECTS=chromium dev/e2e/run.sh tests/e2e/zz-cattura.spec.js
rm tests/e2e/zz-cattura.spec.js
```

- Il generatore controlla l'elenco ed esce con 2, con l'elenco degli errori, se qualcosa non va.
- Per gli screenshot del manuale aggiungi `E2E_SEED=manuale` dopo `E2E_PROJECTS=chromium`: il seed del manuale aggiunge i suoi dati e rinomina gli account `e2e.*` con username neutri. Gli elenchi del manuale (per esempio `users-row-amministratore`) li aspettano.
- `flock` mette in coda la cattura finché l'altro stack E2E della macchina non ha finito. L'avvio dello stack con il seed richiede alcuni minuti: lancialo in background e aspetta la notifica.
- `E2E_PROJECTS=chromium` basta: le viewport sono impostate voce per voce. I titoli dei test non contengono `@tablet` o `@phone`, altrimenti il progetto `chromium` li escluderebbe.
- Mentre lo stack gira, non modificare `apps/backend` e `apps/web-ui/src`: sono montati in bind.
- Lo spec è temporaneo: **non committarlo**. Cancellalo anche se la cattura fallisce.
- **`container ...-backend-1 is unhealthy`** al primo avvio: su un database vuoto il backend applica tutte le migrazioni (oltre 130) prima di rispondere a `/healthz`. Con la macchina carica supera l'attesa di compose, ma non è rotto. Rimedio:
  1. rilancia con `KEEP_STACK=1`;
  2. aspetta che il backend sia healthy:
     ```bash
     c=$(docker compose -p <progetto> -f docker-compose.yml -f dev/e2e/compose.yml ps -q backend)
     until [ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" = healthy ]; do sleep 5; done
     ```
  3. rilancia senza `KEEP_STACK`, sullo stesso progetto: il database è già migrato e lo stack si smonta alla fine.

  Se dopo 10 minuti non è healthy, leggi `docker compose -p <progetto> ... logs backend` e riporta l'errore.

## 3. Attesa senza tempi fissi
Per ogni voce:
1. `goto(route)`;
2. `attendi` visibile, poi le `azioni`;
3. nessun `[role="progressbar"]` visibile (tentativo, 10 s);
4. `document.fonts.ready`;
5. scatto ripetuto finché due catture consecutive sono identiche (al massimo 8), con `animations: 'disabled'`, `caret: 'hide'` e le maschere.

Mai `networkidle` e mai `waitForTimeout`: la pagina ha un websocket e l'attesa di rete non dice quando è pronta.

## 4. Uscite
- I PNG stanno in `<uscita>/<id>.png`, dentro il checkout, con il proprietario dell'utente host.
- Le catture per la **revisione UX** non vanno nel repository: dopo la cattura spostale fuori (`mv <uscita> ~/oilmillsoft-notes/ux/<data>-<pagina>/`) e cancella la cartella. Per le pagine con dati del seed va bene anche tenerle in `/tmp`.
- Le catture del **manuale** vanno in `docs/manuale/src/assets/screenshot/` (skill `screenshot-manuale`, che genera l'elenco dai commenti delle pagine).
- Leggi almeno una cattura per viewport con `Read` prima di dichiarare finito. Una cattura con la pagina di login al posto della pagina chiesta vuol dire ruolo sbagliato o storageState scaduto.

## 5. Riepilogo
Riporta:
- le voci catturate e quelle fallite, con id, motivo (di solito `attendi` non trovato) e percorso del trace in `test-results/`;
- la cartella delle uscite;
- se hai spostato i file, dove.

## Lingua dei campi data
I campi data nativi (`<input type="date">`) seguono la lingua dell'interfaccia del browser, non il `locale` del contesto: con solo `locale: 'it-IT'` escono come `mm/dd/yyyy`. Lo spec generato fa due cose:
- avvia il browser con `LANG=it_IT.UTF-8` e `LANGUAGE=it_IT:it` (`launchOptions.env`);
- usa il Chromium completo (`channel: 'chromium'`) invece della headless shell di default.

Verificato il 2026-12-29 con Playwright 1.60:
- `--lang=it-IT` tra gli argomenti di lancio non basta, e `LANG` da solo nemmeno;
- con la headless shell un campo data compilato esce giusto (`29/12/2026`), ma un campo vuoto mostra `dd/mm/yyyy`;
- con il Chromium completo un campo vuoto mostra `gg/mm/aaaa`.
