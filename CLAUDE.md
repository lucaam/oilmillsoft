# OilMillSoft — guida per Claude

Gestionale on-prem per frantoio oleario (molitura conto terzi e conto proprio, cooperativa, imbottigliamento, sottoprodotti).

Documenti di riferimento:
- stato e bug noti: [docs/audit/2026-11-stato-progetto.md](docs/audit/2026-11-stato-progetto.md);
- fasi e normativa: [docs/ROADMAP.md](docs/ROADMAP.md);
- regole di sviluppo: [docs/development-guidelines.md](docs/development-guidelines.md);
- stato, regole e decisioni del titolare, prossimi passi e ripresa su un altro PC: [docs/piano-ripresa.md](docs/piano-ripresa.md).

## Mappa
- `apps/backend/` — Django 5 + DRF + Channels + Celery.
  - `config/`: settings, urls, asgi, celery.
  - `oilmill/`: models, serializers, `views/` (package), signals, consumers, tasks, socket_reader_service (bilancia), migrations, tests.
  - `oilmill_dev/`: **solo sviluppo ed E2E**. Endpoint di debug (`/api/v1/debug/`), `seeding.py`, `manage.py seed_e2e`. Installata solo con `OILMILL_ENABLE_DEBUG_ENDPOINTS=true`, che richiede `OILMILL_DEBUG`; i test la installano sempre; l'immagine di produzione non la contiene (`apps/backend/.dockerignore`). Mai importarla da `oilmill/` (i test esclusi).
  - `oilmill/views/<funzione>.py` (Fase 2: `provenance`, `pricing`, `receipts`, `portal`, `molenda`, `campaign_stats`, `notices`): ognuno con i propri `urlpatterns`, relativi a `/api/v1/` e inclusi da `config/urls.py` prima del router.
  - Logica di business in `oilmill/services/` (tra gli altri `queue`, `partita`, `weighings`, `oil`, `pricing`, `pins`, `notices`), permessi in `oilmill/permissions.py` (anche `PortalKeyRequired` per il portale), websocket con `oilmill/realtime.publish_after_commit`.
- `apps/web-ui/` — React 18 + Vite 7 + Mantine 8 + react-router 7 + i18next. Design system in `src/ui/` (tema dai colori del frantoio, DataTable, Page, Notice, ErrorAlert, modali, FormDrawer, CustomerPicker).
  - `src/pages/`, `src/components/` (shell), `src/ui/` (design system: tema, Page, DataTable, FormDrawer, ConfirmModal, ReasonModal, ErrorAlert, notify, DecimalInput, DateField), `src/lib/` (helper condivisi), `src/notifications/`, `src/locales/{it,en}/translation.json`.
  - `src/features/<pacchetto>/`: slot e hook delle funzioni di Fase 2, uno per pacchetto, montati nelle pagine.
  - `src/capabilities.js`: `CAPABILITIES` e `can(user, capability)`, lo specchio di `permissions.py` (`routes.jsx` li riesporta).
- `services/ingestion/` — import legacy (ACCDB, Excel) e daemon dei log del muletto Extrim K54.
- `tests/e2e/` — Playwright (configurazione in `playwright.config.js`, runner `dev/e2e/run.sh`).
- **Sviluppo**: `docker-compose.yml` (stack di sviluppo) e `dev/`: `compose.linux.yml` (rete dell'host), `e2e/` (stack E2E e runner), `sso/` (Dex), `simulators/` (attività di sottofondo).
- **Produzione**: `docker-compose.prod.yml`, `.env.example`, `infra/` (esempi nginx), `scripts/` (backup, restore, import clienti legacy), runbook `docs/go-live.md`.
- `docs/` — documentazione.

## Comandi
- **Stack di sviluppo**: `docker compose up --build`. Su Linux con VPN aggiungi `-f dev/compose.linux.yml`. Backend su :8010, UI su :5176.
- **Test backend** (Postgres, mai SQLite): `flock /tmp/oilmill-suite.lock docker compose -p oilmill-<nome>-test --profile test run --rm backend-test` (ruff + makemigrations --check + pytest senza i test di migrazione), con un nome di progetto tuo. Se tocchi migrazioni o modelli, anche `... backend-test pytest -q -p no:cacheprovider -n auto --dist worksteal -m migrations`, sotto lo stesso lock. Le suite complete (pytest, vitest) girano una alla volta sotto quel lock; gli E2E sotto `/tmp/oilmill-e2e.lock`. Mentre iteri, solo test mirati. Mai il progetto `oilmillsoft` (cioè `docker compose` senza `-p`): è lo stack di sviluppo del titolare. Oppure la skill `/verifica`, che calcola il nome dal worktree.
- **Test ingestion**: `docker compose -p oilmill-<nome>-test --profile test run --rm ingestion-test` (ruff + pytest su una copia dei sorgenti).
- **Nuove migrazioni** (file di proprietà dell'utente host): `docker compose -p oilmill-<nome>-test --profile test run --rm --user "$(id -u):$(id -g)" backend-test python manage.py makemigrations oilmill --name <descrizione>`.
- **Token dei dispositivi** (bilancia, muletto): `OILMILL_SCALE_DEVICE_TOKEN` e `OILMILL_FORKLIFT_DEVICE_TOKEN`, creati all'avvio da `manage.py ensure_device_tokens`; i dispositivi li inviano con `Authorization: Device <chiave>`.
- **Lint e migrazioni**: `ruff check apps/backend`; `python manage.py makemigrations --check --dry-run`.
- **Frontend** (dalla root, workspace npm): `npm ci`, poi `npm run -w apps/web-ui lint`, `flock /tmp/oilmill-suite.lock npm run -w apps/web-ui test -- --run` (il vitest completo, sotto il lock), `npm run -w apps/web-ui build`.
- **E2E**: `flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-<nome>-e2e dev/e2e/run.sh` (override `dev/e2e/compose.yml`). Il lock serializza gli stack E2E della macchina, e il progetto finisce sempre in `-e2e`. Lo stack è isolato, con volumi propri: non tocca i dati di sviluppo. `E2E_FRESH=1`: database vuoto.
- **Simulatori e SSO di sviluppo**: `-f dev/simulators/compose.yml`, `-f dev/sso/compose.yml` (vedi i loro README).
- **Verifica completa**: skill `/verifica`. **E2E**: skill `/e2e`.

## Glossario di dominio
- **Pesata**: lordo − tara = netto. La tara si calcola sulle cassette: `box_tare_kg` per cassetta, con numero di cassette dato da `ceil(lordo/limite)` se non indicato.
- **Partita**: `QueueTicket`. Raccoglie N pesate di **un solo cliente**, molite insieme.
- **Molitura**: `MillingBatch`. Registra olio prodotto e resa.
- **Campagna**: la campagna SIAN va dal 1/7 al 30/6; i ticket sono numerati per campagna. La "campagna di raccolta" che compare in etichetta è un concetto distinto.
- **Sansa, acque di vegetazione, nocciolino**: sottoprodotti.
- **Molenda**: pagamento della molitura in olio.
- **Conto terzi / conto proprio / conto deposito**: chi possiede olive e olio.
- **SIAN / RTO**: registro telematico degli oli. Usa i **kg**, ha codici operazione e un termine di registrazione di 6 giorni.
- **Muletto K54**: il campo del log che il parser chiama `netto` è in realtà il **lordo**.

## Ruoli (matrice target della Fase 1)
- `superuser` ⊇ `admin` ⊇ `office`.
- `tablet`: coda e vista tablet.
- `forklift`: crea pesate, senza prezzi e senza cancellare pesate validate.
- `viewer`: sola lettura.
- I controlli stanno solo in `oilmill/permissions.py` lato backend e in `routes.jsx` (`canAccess`) lato UI. Mai `AllowAny` con controlli dentro i metodi.

## Invarianti obbligatorie
- **Quantità**: kg ed euro sempre in `Decimal` con `quantize`, mai float. Le API restituiscono i decimali come stringhe; li formatta `src/lib/format.js`.
- **Date**: usa `timezone.localdate()` e `timezone.localtime()` (Europe/Rome) per tutto ciò che è "oggi" o "campagna".
- **Concorrenza**: contatori, numerazioni, capienza e transizioni di stato solo dentro `transaction.atomic()` con `select_for_update()`.
- **Pubblicazione**: broadcast su websocket e push solo in `transaction.on_commit`, protetti da try/except. Un Redis non raggiungibile non deve mai causare un 500.
- **Audit**: ogni mutazione di dominio scrive un `AuditEvent`, con l'attore passato esplicitamente.
- **Dati personali**: mai CF, P.IVA, telefono, indirizzo o nome completo in endpoint pubblici o anonimi, payload websocket o push, audit, localStorage.
- **Migrazioni**: reversibili; nuove colonne nullable o con `db_default`; data migration separate dallo schema; non modificare migrazioni già committate su `main`.
- **Frontend**:
  - solo componenti Mantine e quelli di `src/ui/` (Elastic UI, Emotion e moment non sono più dipendenze); stili dal tema, non per componente; la modalità touch è un tema;
  - kg, litri ed euro si digitano con `DecimalInput` (stringhe, mai `NumberInput`); errori con `ErrorAlert`, conferme di successo con `notify`;
  - testi brevi: titolo e al massimo una riga di descrizione per pagina; le spiegazioni normative stanno nel manuale (link "Guida"), non nella pagina;
  - ogni stringa con `t()` e chiave sia in `it` sia in `en`;
  - `data-test-subj` sugli elementi interattivi;
  - l'undo si registra solo dopo una risposta `ok`;
  - le fetch passano da `src/lib/api.js`.
- **Test**: ogni modifica ha test backend (pytest-django + factory_boy) e, se tocca un flusso UI, un E2E. Gli assert devono verificare davvero qualcosa.

## Workflow
- **Branch e commit**: un branch per lavoro (`fase-1/...`, `feat/...`, `fix/...`); Conventional Commits; template PR in `docs/development-guidelines.md` §8.
- **Sezioni verticali**: quando cambia un contratto API, backend, frontend ed E2E cambiano nello stesso commit.
- **Prima del commit**: `/verifica` e la review dell'agente `revisore`.
- **Remoto**: push, merge e PR solo su conferma esplicita dell'utente.

## Agenti (`.claude/agents/`)
Indice completo di agenti e skill, con i flussi di lavoro: [.claude/README.md](.claude/README.md).

| Agente | Quando usarlo |
|---|---|
| `esperto-frantoio` | Prima di implementare funzioni normative o di dominio (SIAN, fisco, sottoprodotti, etichette): produce specifiche e criteri di accettazione con le fonti; rivede il dominio di un'implementazione |
| `backend-django` | Funzioni nuove nel backend: modelli, migrazioni, API, servizi, Celery, Channels, ingestion, bilancia |
| `refactor-backend` | Refactoring e pulizie del backend a comportamento invariato (contratto API congelato, test di caratterizzazione) |
| `cacciatore-slop-backend` | Misurare e trovare slop, duplicati e codice morto nel backend, in sola lettura |
| `frontend-mantine` | Funzioni nuove nella web-ui: pagine e componenti React con Mantine e il design system di `src/ui/`, i18n, client API |
| `refactor-frontend` | Refactoring della web-ui a comportamento invariato (duplicati, slop, aggiornamenti di libreria; dove resta EUI, la migrazione a Mantine) senza rompere i `data-test-subj` |
| `cacciatore-slop-frontend` | Misurare e trovare slop, duplicati e codice morto nella web-ui, in sola lettura |
| `revisore-ux` | Revisione UX e accessibilità delle pagine su desktop, tablet e telefono, con catture dallo stack E2E |
| `e2e-playwright` | Scrivere e correggere test E2E ed eseguirli sullo stack isolato |
| `revisore` | Review di ogni diff prima del commit, con la checklist delle invarianti sopra (modalità funzione o refactor) |
| `revisore-sicurezza` | Sicurezza e privacy del backend (OWASP API Top 10): prima di un rilascio o di fondere modifiche a endpoint pubblici, auth, permessi o file |
| `verificatore-manuale` | Controllare che il manuale in `docs/manuale/` corrisponda al codice e a `STILE.md` |
| `redattore-manuale` | Scrivere pagine del manuale utente seguendo `docs/manuale/STILE.md` |
| `pwa-notifiche` | PWA installabile, service worker, notifiche Web Push e HTTPS sulla LAN |
| `ci-github-actions` | Workflow di GitHub Actions: job rossi, controlli mancanti, sicurezza e tempi della CI |
| `release-helm` | Release: versione dai titoli delle PR (`scripts/release/version.py`), immagini GHCR firmate, chart OCI, formato Flux del cluster |
| `renovate-deps` | Renovate e dipendenze: configurazione, automerge, triage delle PR rosse e degli alert di sicurezza |
