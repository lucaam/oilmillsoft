# Linee guida di sviluppo: modelli, schema DB, backend, frontend e test

Scopo: fornire regole chiare per lo sviluppo dei modelli Django, dello schema DB, del backend e del frontend, e le procedure di test (inclusi test end-to-end Playwright). Le regole qui contenute sono obbligatorie per ogni PR e modifica significativa.

1) Principi generali
- Piccole modifiche: aprire una branch, aggiungere test che coprano il cambiamento, fare PR e far passare la pipeline CI.
- Ogni modifica al modello o alle migrazioni richiede test che verifichino il comportamento del DB (creazione, aggiornamento, cancellazione, vincoli).
- Evitare breaking change senza migrazioni incrementalmente compatibili; documentare i rischi e la procedura di migrazione.

2) Regole per i modelli e lo schema DB
- Nome: usare nomi chiari e singolari per i modelli (es. `Customer`, `StorageTank`).
- Campi: preferire campi espliciti; evitare `null=True` su `CharField` (usare `blank=True`), usare `null=True` solo quando necessario per tipi non-str (es. DateTime).
- Relazioni: sempre definire `related_name` su `ForeignKey` e `ManyToManyField` per evitare naming collision.
- on_delete: scegliere con criterio `models.PROTECT` o `models.CASCADE`; non usare `SET_NULL` senza motivo. Documentare la scelta in una docstring sul modello.
- Meta: definire `ordering` quando ha senso, e impostare `indexes` su campi usati spesso in query/filter.
- Vincoli: usare `unique=True` o `UniqueConstraint` per vincoli multi-colonna; aggiungere test che verificano che il DB rifiuti violazioni.
- Tipi e validazione: usare `DecimalField` con `max_digits`/`decimal_places` adeguati per quantità/valori monetari; aggiungere `validators` per regole di business rilevanti.

3) Migrazioni
- Ogni cambiamento ai modelli deve generare migrazioni via `python manage.py makemigrations`.
- Controllare le migrazioni generate: non includere cambiamenti non intenzionali (es. auto-generated `blank`/`null` cambiati). Se necessario, modificare la migrazione manualmente.
- Non modificare migrazioni già pubblicate su main senza coordinazione (creare migrazioni che trasformano lo stato precedente).
- Migrazioni destructive (es. drop column) richiedono piano di roll-out e backup.

4) Test backend (unit e integrazione)
- Framework: `pytest` + `pytest-django`, dati con `factory_boy` (`oilmill/tests/factories.py`), **solo su PostgreSQL**.
- Le nuove funzionalità hanno test per modelli, serializer e endpoint: caso felice, permessi per ruolo, validazione, concorrenza se rilevante.
- Test di migrazione: per i cambiamenti complessi, test che applicano le migrazioni in sequenza e verificano l'integrità dei dati, in `oilmill/tests/migrations/` (marker `migrations`, che `-m "not migrations"` esclude).
- Esecuzione: `docker compose --profile test run --rm backend-test` (ruff, `makemigrations --check`, pytest), oppure `cd apps/backend && pytest -q` con `OILMILL_DATABASE_URL` verso un Postgres.

5) Strumenti di sviluppo e dati di prova
- Gli strumenti che cancellano dati stanno nell'app `apps/backend/oilmill_dev/`, mai caricata in produzione:
  - gli endpoint `/api/v1/debug/reset-production-clean/` e `/api/v1/debug/seed-test-data/` della pagina Debug;
  - `seeding.py`: `wipe_operational_data`, `seed_extended` (storico pseudo-casuale), `seed_e2e` (dati deterministici delle E2E);
  - `manage.py seed_e2e`, che rifiuta di partire senza `--yes-wipe-data` o `OILMILL_ALLOW_SEED_WIPE=true`.
- L'app è installata solo con `OILMILL_ENABLE_DEBUG_ENDPOINTS=true`, che richiede `OILMILL_DEBUG` (stack di sviluppo ed E2E). Le impostazioni di test la installano sempre; l'immagine di produzione non la contiene.
- Il codice di `oilmill/` non importa mai `oilmill_dev`. Gli account creati dai comandi passano da `oilmill.services.accounts.ensure_user`.
- Dati in più per le E2E: si estende `seed_e2e` (e `test_seeding.py`), non si creano via UI in un `beforeAll`.

6) Test end-to-end (Playwright)
- Gli spec stanno in `tests/e2e/`, la configurazione in `playwright.config.js` (progetti `setup`, `chromium`, `tablet`, `phone`, `fresh`).
- Si eseguono solo sullo stack isolato: `dev/e2e/run.sh [spec] [--grep ...]`. Lo script avvia `docker compose -p oilmill-e2e -f docker-compose.yml -f dev/e2e/compose.yml`, applica le migrazioni, crea il superuser e il seed, esegue Playwright nel container ufficiale e smonta lo stack (`KEEP_STACK=1` per lasciarlo su).
- `E2E_PROJECT=<nome>-e2e` per stack paralleli, `E2E_PROJECTS=chromium,tablet` per alcuni progetti, `E2E_FRESH=1` per il primo avvio su database vuoto.
- Regole dei test: locator per ruolo, etichetta o `data-test-subj`; asserzioni web-first; persistenza verificata dopo un reload o via API; nessun `waitForTimeout`; nelle viste pubbliche, verifica esplicita che non compaiano dati personali. I dettagli sono nella skill `.claude/skills/e2e` e nell'agente `e2e-playwright`.

7) CI e controllo qualità
- `.github/workflows/ci.yml`: backend (ruff, migrazioni, pytest su Postgres), ingestion, simulatori di sviluppo, web-ui (lint, vitest, build), manuale, sito della documentazione, chart Helm, stack di produzione, smoke E2E, lint dei workflow e scansione dei segreti, a ogni PR. Gli E2E completi girano di notte e su richiesta (`e2e.yml`).
- Analisi statica, in `.github/workflows/code-scanning.yml`: gira a ogni PR, a ogni push su main e ogni settimana, con strumenti liberi e senza account.
  - CodeQL su Python, JavaScript/TypeScript e workflow, con le query `security-extended` (`.github/codeql/codeql-config.yml`).
  - Semgrep CE con i ruleset del registry (`.semgrepignore`).
  - Trivy: vulnerabilità dei lock file e segreti; configurazione dei Dockerfile e del chart Helm (`.trivyignore.yaml`).
  - Hadolint sui Dockerfile (`.hadolint.yaml`).
  - Dependency review: la PR fallisce se aggiunge una dipendenza con una vulnerabilità almeno high o con licenza GPL o AGPL.
  - OpenSSF Scorecard, solo su main (`scorecard.yml`): il punteggio è nel badge del README.
- Nel codice: le regole `S` (bandit) e `B` (bugbear) di ruff nei tre progetti Python; in ESLint niente `eval`, URL `javascript:` o HTML scritto da stringhe.
- Dove si leggono i risultati:
  - nel repository, in **Security → Code scanning**, filtrando per strumento (`tool:Semgrep OSS`, `tool:Trivy`...) e per branch;
  - nella PR, come annotazioni sulle righe e nei controlli "Code scanning results";
  - da riga di comando: `gh api repos/lucaam/oilmillsoft/code-scanning/alerts`.
- Un falso positivo si sopprime nel punto più vicino, sempre con il motivo:
  - ruff: `# noqa: S105` sulla riga; `per-file-ignores` nel `pyproject.toml` solo per un tipo di file (i test);
  - Semgrep: `nosemgrep: <id della regola>` in un commento sulla riga o su quella sopra; un percorso intero in `.semgrepignore`;
  - Trivy: una voce di `.trivyignore.yaml` con `paths` e `statement`, più `expired_at` per una vulnerabilità ancora senza correzione;
  - Hadolint: `# hadolint ignore=DL3008` sulla riga sopra l'istruzione; una regola per tutto il repository in `.hadolint.yaml`;
  - CodeQL: "Dismiss alert" nell'avviso, con il motivo.
- Prima del commit: skill `/verifica` e review dell'agente `revisore`.
- Ogni PR che tocca modelli, migrazioni, API o comportamento della UI include test backend ed E2E dei flussi toccati. Le modifiche breaking richiedono approvazione esplicita.

8) Commit e template di PR
- Branch per lavoro (`fase-N/...`, `feat/...`, `fix/...`), Conventional Commits (`feat(models): ...`, `fix(api): ...`, `test(e2e): ...`).
- Le migrazioni già su `main` non si modificano; le operazioni distruttive hanno un piano di rollback e un backup.
- Template di PR:
  ```md
  ## Changes
  - Breve elenco delle modifiche

  ## Why
  - Motivazione

  ## Novità
  - Che cosa vede o può fare di nuovo chi usa il gestionale

  ## Migration plan
  - `python manage.py migrate` (effetti sui dati)

  ## Testing done
  - `docker compose --profile test run --rm backend-test` ✅
  - `dev/e2e/run.sh` (se applicabile) ✅

  ## Checklist
  - [ ] Migrazioni generate e controllate
  - [ ] Test unitari aggiunti/aggiornati
  - [ ] Test E2E aggiunti/aggiornati (se frontend coinvolto)
  - [ ] Build frontend verificata
  ```
- `## Novità` è facoltativa: in italiano, per l'utente, da 1 a 3 righe di al massimo 160 caratteri, omessa quando per l'utente non cambia nulla (la leggono le note della release, il banner dell'app e la pagina «Novità» del manuale: [RELEASE.md](../RELEASE.md), «Le novità delle versioni»).

9) PWA, service worker e notifiche push
Riferimento: [specs/pwa-notifiche.md](specs/pwa-notifiche.md), che riporta la decisione del titolare del 2026-12-28: HTTPS sulla LAN con Caddy, che supera "offline senza HTTPS" del 2026-11-12.
- Il service worker (`apps/web-ui/src/sw/`, servito come `/sw.js`) mette in precache solo l'app shell. Non intercetta né mette in cache `/api/`, `/ws/`, `/admin/`, `/static/`, `/media/` (tranne `/media/branding/`), `/healthz` e `/manuale/`. I dati offline stanno solo nella cache di lettura minimizzata in IndexedDB.
- Niente `skipWaiting` automatico. La nuova versione parte quando l'utente conferma "Aggiorna", e solo con l'outbox ferma.
- `/sw.js`, `/index.html`, `/manifest.webmanifest` e `/novita.json` sono serviti con `Cache-Control: no-cache`; `/assets/` è immutabile. `/novita.json` non è nella precache del service worker.
- Il permesso di notifica si chiede solo dentro un gesto dell'utente, come prima istruzione del gestore, senza `await` di rete prima. La sottoscrizione del browser è l'unica fonte: niente copie in `localStorage` o IndexedDB.
- Ogni push mostra una notifica, silenziosa se l'app è in primo piano. Il clic apre solo percorsi dello stesso dominio, e il link si risolve con la stessa mappa dei toast.
- Payload push: titolo e testo generici decisi dal server, più evento, id, stato e conteggio. Mai nomi, CF, P.IVA, telefoni, indirizzi o importi.
- Il server salva solo endpoint `https://` sulla porta 443 con l'host nell'allowlist `OILMILL_PUSH_ALLOWED_HOSTS`, mai un URL arbitrario (SSRF). Invia solo da Celery, dopo il commit, con timeout e TTL. 404 e 410 cancellano la sottoscrizione.
- Un nuovo evento push si aggiunge in `oilmill/push_notifications.py` (testo, destinatari, urgenza) e nella mappa dei link del frontend. Ha test sui destinatari per ruolo: `viewer` mai, l'attore mai, solo chi ha l'evento tra le preferenze.
- Test: vitest per `src/pwa/` e per i gestori del service worker su un worker finto; E2E nel progetto Playwright `pwa`, sulla build di produzione in HTTPS.
