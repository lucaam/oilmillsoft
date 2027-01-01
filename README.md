# OilMillSoft

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/lucaam/oilmillsoft/badge)](https://scorecard.dev/viewer/?uri=github.com/lucaam/oilmillsoft)

Gestionale on-prem per frantoio oleario: pesate, coda delle partite e molitura, clienti e soci, stoccaggio dell'olio, ricavi, schermi pubblici della coda per i clienti.

- **Conferimento.** Pesate dalla bilancia (lettore TCP o seriale), dal muletto Extrim K54 (daemon dei log) e a mano, con tara delle cassette e validazione.
- **Coda e molitura.** Una partita raccoglie le pesate di un solo cliente, molite insieme. I numeri ripartono a ogni campagna (1 luglio – 30 giugno) e la coda segue la posizione. La molitura registra olio e resa; i tempi stimati compaiono sulla TV e sulla pagina QR del cliente.
- **Ufficio.** Anagrafica con controllo di codice fiscale e partita IVA e filtri sulla qualità dei dati, ricavi per cliente su qualsiasi periodo (CSV per Excel), ruoli e audit.
- **Tempo reale.** Le pagine si aggiornano tramite websocket autenticati (solo id, mai dati personali); i dispositivi sul campo inviano un segnale di vita alla dashboard.

Le fasi successive (documenti, registro SIAN, sottoprodotti, imbottigliamento, cooperativa) sono in [docs/ROADMAP.md](docs/ROADMAP.md).

## Repository

```
apps/backend/        Django 5 + DRF + Channels + Celery
  oilmill/           l'applicazione (logica di business in oilmill/services/)
  oilmill_dev/       solo sviluppo ed E2E: endpoint di debug (reset, seed) e manage.py seed_e2e
apps/web-ui/         React 19 + Vite 8 + Mantine 9 (src/ui: design system; src/lib: client API, formattazione, undo)
services/ingestion/  import legacy (ACCDB, Excel, CSV) e daemon dei log del muletto
tests/e2e/           suite end-to-end Playwright
docs/                audit, roadmap, contratto di ingest, messa in produzione, linee guida

docker-compose.yml       stack di SVILUPPO
docker-compose.prod.yml  stack di PRODUZIONE
dev/                     tutto ciò che serve solo allo sviluppo e ai test (sotto)
infra/, scripts/         esercizio in produzione (sotto)
```

## Sviluppo

```bash
docker compose up --build        # Linux con VPN: aggiungi -f dev/compose.linux.yml
```

- Backend `http://localhost:8010`, UI `http://localhost:5176`. Debug acceso, sorgenti montati, chiavi dei dispositivi di sviluppo nel file compose.
- Primo avvio: la pagina di login propone di creare il primo superuser e chiede il codice di configurazione che il backend stampa all'avvio (`docker compose logs backend`). In alternativa `docker compose exec backend python manage.py createsuperuser`.
- La pagina **Debug** (solo superuser) azzera i dati operativi o carica uno storico di prova. Esiste solo dove `OILMILL_ENABLE_DEBUG_ENDPOINTS=true` installa l'app `oilmill_dev`, cioè negli stack di sviluppo ed E2E: con `OILMILL_DEBUG` spento il backend rifiuta di partire con quel flag, e l'immagine di produzione non contiene l'app.

Cosa c'è in `dev/` (niente di questo finisce in produzione):

| Percorso | Cosa |
|---|---|
| `dev/compose.linux.yml` | variante dello stack di sviluppo sulla rete dell'host (Linux con VPN) |
| `dev/simulators/` | attività di sottofondo (muletto, bilancia, clienti, ufficio) per vedere le pagine aggiornarsi: [README](dev/simulators/README.md) |
| `dev/sso/` | Dex, identity provider locale con un utente per ruolo: [README](dev/sso/README.md), che copre anche i provider veri in produzione |
| `dev/e2e/` | lo stack E2E isolato (`compose.yml`) e il suo runner (`run.sh`) |

### Test

Con un nome di progetto proprio, mai `oilmillsoft` (lo stack di sviluppo); le suite complete sotto `flock /tmp/oilmill-suite.lock`, gli E2E sotto `flock /tmp/oilmill-e2e.lock` (vedi CLAUDE.md).

```bash
docker compose -p oilmill-<nome>-test --profile test run --rm backend-test      # ruff + makemigrations --check + pytest (PostgreSQL)
docker compose -p oilmill-<nome>-test --profile test run --rm ingestion-test    # parser di ingestion e daemon
docker compose -p oilmill-<nome>-test -f docker-compose.yml -f dev/simulators/compose.yml --profile test run --rm simulators-test
npm ci && npm run -w apps/web-ui lint && npm run -w apps/web-ui test -- --run && npm run -w apps/web-ui build
E2E_PROJECT=oilmill-<nome>-e2e dev/e2e/run.sh   # stack isolato, dati di seed; E2E_FRESH=1: database vuoto
```

Le stesse verifiche girano in CI (`.github/workflows/ci.yml`; gli E2E di notte e su richiesta).

## Produzione

Tutto ciò che serve all'installazione del frantoio, descritto in [docs/go-live.md](docs/go-live.md) (installazione, HTTPS, backup cifrati e prove di restore, aggiornamenti, import dei clienti):

| Percorso | Cosa |
|---|---|
| `docker-compose.prod.yml` | lo stack: pubblica solo nginx, più la porta TCP della bilancia con `--profile scale` (limitata a `OILMILL_SCALE_ALLOWED_IPS`) e il daemon del muletto con `--profile forklift` |
| `.env.example` | modello del `.env` di produzione; le variabili sono in [ENV_CONFIG.md](ENV_CONFIG.md) |
| `apps/web-ui/nginx/default.conf`, `infra/reverse-proxy/` | nginx dell'immagine web; esempio di host che espone solo la coda pubblica |
| `scripts/backup.sh`, `scripts/restore.sh` | backup cifrato di database e caricamenti, e il suo ripristino |
| `scripts/migrate_customers.py` | una tantum, al passaggio: anagrafica clienti dal gestionale precedente |

Le immagini di produzione contengono solo il necessario: il backend senza dipendenze di sviluppo (`INSTALL_DEV` resta `false`), senza test e senza `oilmill_dev`; il web è il bundle compilato dietro nginx. Il contratto di ingest dei dispositivi è in [docs/ingest-contract.md](docs/ingest-contract.md).

## Contribuire

Vedi [docs/development-guidelines.md](docs/development-guidelines.md) e [CLAUDE.md](CLAUDE.md), con le invarianti: quantità Decimal, date locali, lock, audit, dati personali, migrazioni, i18n e test.

## Licenza

Il codice e la documentazione sono distribuiti con la [PolyForm Noncommercial License 1.0.0](LICENSE.md): si possono leggere, usare, modificare e ridistribuire **solo per scopi non commerciali** (uso personale, studio, ricerca, enti senza scopo di lucro, come descritto nella licenza). L'uso commerciale non è concesso da questa licenza: per un accordo diverso contatta il titolare del repository su GitHub. Le dipendenze di terze parti restano sotto le loro licenze.
