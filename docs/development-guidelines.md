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
- Framework: preferibile `pytest` + `pytest-django`.
- Coverage minima per modifiche: le nuove funzionalità devono avere test unitari per i modelli, serializzatori e view/endpoint.
- Test DB: usare fixture o factory (`factory_boy`) per creare dati nel DB di test; ogni test deve isolare il DB (database transaction rollback o fixtures pulite).
- Test di migrazione: per cambiamenti complessi aggiungere test che applicano migrazioni in sequenza e verificano integrità dei dati.
- Comando locale consigliato:

```bash
source .venv/bin/activate
pytest -q
```

5) Seed e ambiente per test end-to-end
- Esiste il comando management `seed_demo` in `apps/backend/oilmill/management/commands/seed_demo.py` che popola un DB demo. Usare questo script per popolare DB nelle pipeline E2E e test locali.
- Per E2E locali: creare una DB pulita, eseguire `python manage.py migrate` e poi `python manage.py seed_demo`.
- In CI usare variabili d'ambiente per puntare a un DB isolato (es. `POSTGRES_DB=test_e2e`).

6) Frontend: Playwright e test end-to-end
- Framework: usare Playwright per gli E2E frontend. I test e2e devono risiedere in `tests/e2e/` o in `web-ui/tests/e2e/` a seconda del runner configurato.
- Obiettivo: avere test che coprano flussi critici: creazione/aggiornamento/cancellazione clienti, gestione code, gestione botti (tanks), CRUD per tutte le feature esposte, e le impostazioni globali.
- Struttura suggerita:
  - `tests/e2e/seed_and_start.spec.js` — orchestrazione: ricrea DB, esegue `seed_demo`, avvia backend e frontend (o assume servizi già up) e poi lancia i test Playwright.
  - `tests/e2e/customers.spec.js` — test per create/read/update/delete customer.
  - `tests/e2e/queues.spec.js` — test flussi code/queue.
  - `tests/e2e/tanks.spec.js` — test CRUD botte/tanks.
  - `tests/e2e/settings.spec.js` — test per impostazioni dell'app.
- Script NPM: aggiungere in `web-ui/package.json` uno script `e2e` che esegue `playwright test` (es. `"e2e": "playwright test"`).
- Playwright setup: usare `playwright.config.js` già presente; impostare `baseURL` per puntare all'istanza test e passare credenziali via env.
- Test isolation: ogni test E2E dovrebbe partire da uno stato noto; preferire usare `seed_demo` prima della suite o utilizzare endpoint API di reset del DB quando disponibile.

7) Esempio di flusso E2E locale (passi rapidi)
```bash
# 1) Avvia servizi (in un terminale)
docker compose up -d --build

# 2) Applicare migrazioni e seed (in backend container o venv locale)
docker compose exec backend python manage.py migrate --noinput
docker compose exec backend python manage.py seed_demo

# 3) Eseguire Playwright dalla cartella web-ui
cd web-ui
npx playwright install --with-deps
npm run e2e
```

8) CI e controllo qualità
- Pipeline consigliata (PR):
  - static analysis: `ruff`/`flake8`/`eslint` e `prettier` su JS
  - unit tests backend: `pytest` (con DB test)
  - build frontend: `npm ci` + `npm run build` (se applicabile)
  - e2e tests: avviare servizi (docker compose) + `seed_demo` + `playwright test`.
- Se un test E2E fallisce, raccogliere screenshot e video (Playwright lo gestisce) e allegarli al job CI.

9) Regole per modifiche e testing obbligatorio
- Ogni PR che tocca i modelli, migrazioni, API, o il comportamento UI deve includere unit test e/o E2E che dimostrino la correzione/feature funzionante.
- Modifiche al solo frontend che non cambiano il contratto API devono avere test Playwright che verificano che le pagine critiche non si rompano.
- Modifiche breaking richiedono approvazione esplicita e documentazione nel changelog.

10) Convenzioni di repository e posizioni file
- Modelli Django: `apps/backend/oilmill/models.py` o in app-specific modules.
- Migrazioni: `apps/backend/oilmill/migrations/`.
- Management commands utili: `apps/backend/oilmill/management/commands/seed_demo.py` (seed per E2E).
- Playwright tests: `tests/e2e/` (radice del repo) o `web-ui/tests/e2e/` se preferite separare frontend assets.
- Script utili: `scripts/seed_demo_local.sh` (opzionale) per orchestrarne l'uso in locale.

11) Checklist rapida per PR
- [ ] Generato e controllato le migrazioni se presenti.
- [ ] Aggiunti/aggiornati test unitari per backend.
- [ ] Aggiunti/aggiornati test E2E Playwright per i flussi rilevanti.
- [ ] Eseguiti flussi locali: `pytest` e `npm run e2e` (o Playwright).
- [ ] Aggiornata documentazione (questa pagina) se servono nuovi step.

12) Esempio minimale Playwright test (skeleton)
```javascript
// tests/e2e/customers.spec.js
const { test, expect } = require('@playwright/test');

test.beforeAll(async () => {
  // assumiamo seed_demo eseguito prima della suite
});

test('crea cliente', async ({ page }) => {
  await page.goto('/customers/new');
  await page.fill('#name', 'Demo Customer');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL(/\/customers\/\d+/);
  await expect(page.locator('h1')).toContainText('Demo Customer');
});
```

13) Note finali e contatti
- Se vuoi, posso: aggiungere esempi concreti di test Playwright nel repo, creare uno script `scripts/run_e2e.sh` che orchestri DB/migrations/seed e Playwright, e aggiornare `web-ui/package.json` con lo script `e2e`.

---
Queste linee guida sono un punto di partenza operativo. Vuoi che proceda creando gli skeleton di test Playwright e lo script di orchestrazione (`scripts/run_e2e.sh`)?

14) Istruzioni operative per Copilot (e altri assistenti)
Questa sezione definisce regole precise e azioni che Copilot deve eseguire automaticamente quando propone modifiche al codice, ai modelli o alle migrazioni. Queste istruzioni sono vincolanti per gli assistenti automatici e servono a mantenere coerenza e qualità.

- Quando modifichi un `Model` (aggiunta, rimozione o modifica di campi):
  1. Apri una branch nominata `feat/model/<descrizione-breve>` o `fix/model/<descrizione-breve>`.
  2. Aggiungi/aggiorna il docstring sul modello spiegando il cambiamento.
  3. Esegui localmente (o nel container) `python manage.py makemigrations --name <descrizione>`.
  4. Apri la migrazione generata e verifica che non contenga cambiamenti accidentali. Se contiene modifiche non intenzionali, correggi la definizione del modello e rigenera.
  5. Esegui `python manage.py migrate --plan` per verificare l'impatto.
  6. Aggiungi test unitari per il modello (validazione, vincoli unici, comportamenti personalizzati).
  7. Esegui `pytest tests/unit -q` e risolvi i fallimenti.
  8. Se l'API è interessata, aggiungi/aggiorna i test di integrazione per gli endpoint.

- Quando modifichi migrazioni esistenti:
  - Non alterare migrazioni già pubblicate su `main`. Se necessario, crea migrazioni additive che trasformano lo stato corrente.
  - Documenta qualsiasi operazione destruttiva e fornisci uno script di migrazione dei dati se serve.

- Quando cambi il contratto API (serializzatori, view):
  1. Aggiorna/aggiungi i test `tests/api/` che verificano il nuovo comportamento.
  2. Se il cambiamento è breaking, segnala nella PR e mantieni retrocompatibilità per almeno una release (se possibile) tramite feature flag o versionamento degli endpoint.

- Generazione automatica di test Playwright:
  - Se Copilot aggiunge o modifica pagine/route frontend, genera uno skeleton Playwright in `tests/e2e/` che copra i flussi: create, update, delete per le risorse modificate.
  - Il test skeleton deve usare selettori robusti: `data-test-id` o `data-testid`. Se non esistono, aggiungi gli attributi nella UI e aggiorna gli snapshot.

- Formato dei commit e PR (obbligatorio):
  - Commit: usare Conventional Commits: `feat(models): descrizione breve` / `fix(api): descrizione` / `test(e2e): add customers flow`.
  - PR description: includere sezione `Changes`, `Why`, `Migration plan` (se applicabile), `Testing done` (comandi eseguiti e output rilevante) e `Checklist`.

- Comandi da eseguire prima di creare la PR (automazione Copilot):
  ```bash
  # backend
  python -m venv .venv && source .venv/bin/activate
  pip install -r apps/backend/requirements.txt || pip install -r requirements.txt
  python manage.py makemigrations
  python manage.py migrate --noinput
  pytest -q

  # frontend (se coinvolto)
  cd apps/web-ui
  npm ci
  npx playwright install --with-deps
  npm run build
  # lancia solo i test E2E se hai un ambiente pronto
  cd ../..
  npm run test:e2e
  ```

- Output e artefatti da allegare alla PR:
  - Risultati dei test unitari (`pytest` output) e dei test E2E (screenshot/video Playwright se fallisce).
  - Migrazioni generate (file) e breve spiegazione del loro contenuto.

- Limiti su cosa Copilot può modificare automaticamente:
  - Copilot può proporre modifiche ai modelli e generare le migrazioni, ma non deve applicare modifiche distruttive al database in `main` senza una PR approvata.
  - Non eliminare colonne/field in produzione senza un piano di rollback e uno script di migrazione dati.

- Template di PR (da includere automaticamente):
  ```md
  ## Changes
  - Breve elenco delle modifiche

  ## Why
  - Motivazione

  ## Migration plan
  - `python manage.py migrate` (descrivere effetti sui dati)

  ## Testing done
  - `pytest -q` ✅
  - `npm run test:e2e` (se applicabile) ✅

  ## Checklist
  - [ ] Migrazioni generate e controllate
  - [ ] Test unitari aggiunti/aggiornati
  - [ ] Test E2E aggiunti/aggiornati (se frontend coinvolto)
  - [ ] Build frontend verificata
  ```

Queste regole sono vincolanti per Copilot: quando agisci come assistente automatizzato segui queste istruzioni passo-passo, genera i file necessari (migrazioni, test, skeleton E2E), esegui i comandi di verifica e includi gli output nella PR. Se qualcosa non può essere eseguito automaticamente (es. modifiche destructive in produzione), fermati e crea una PR con chiara istruzione manuale.
