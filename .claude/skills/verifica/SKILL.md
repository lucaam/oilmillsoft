---
name: verifica
description: "Controlli di qualità di OilMillSoft: ruff, makemigrations --check e pytest su Postgres in un progetto compose dedicato al worktree, più ingestion ed eslint, vitest e build della web-ui. Usala prima di ogni commit, a fine pacchetto, o quando l'utente chiede di verificare, lanciare i test o controllare che sia tutto verde."
argument-hint: "[backend|frontend|ingestion|all] [argomenti pytest]"
allowed-tools: Bash(docker compose -p *), Bash(flock *), Bash(npm *), Bash(npx *), Bash(git status *), Bash(git diff *), Bash(git rev-parse *), Bash(git worktree *)
---

## Contesto
- Checkout: !`git rev-parse --show-toplevel`
- Branch e commit: !`git rev-parse --abbrev-ref HEAD` @ !`git rev-parse --short HEAD`
- File modificati: !`git status --short`

**Progetto compose** (`<progetto>` nei comandi sotto): `oilmill-verifica-<cartella>`, dove `<cartella>` è l'ultimo pezzo del percorso del checkout qui sopra, in minuscolo, con i caratteri diversi da lettere, cifre, `-` e `_` sostituiti da `-`. Esempio: il worktree `.claude/worktrees/agenti-skill` dà `oilmill-verifica-agenti-skill`. Se la variabile `VERIFICA_PROJECT` è impostata, vale lei.

Esegui tutti i comandi dalla root del checkout indicato sopra. In un worktree si eseguono i suoi file, non quelli del checkout principale.

## Regole sul progetto compose
- Il backend gira **sempre** con `-p <progetto>`, il nome ricavato sopra. Quel nome dipende dal worktree, così più sessioni possono verificare in parallelo senza condividere il database. `VERIFICA_PROJECT=<nome>` lo sostituisce.
- **Mai** `-p oilmillsoft`, né un comando compose senza `-p`: quello è lo stack di sviluppo del titolare. Non fermare, riavviare o ricreare i suoi container.
- Se il nome ricavato vale `oilmillsoft`, fermati e chiedi un nome.

## Ambito
Argomento ricevuto: `$ARGUMENTS`.
- Vuoto o `all`: backend, ingestion e frontend.
- `backend`, `frontend` o `ingestion`: solo quell'ambito.
- Se l'argomento è vuoto ma `git status` tocca una sola area, puoi limitarti a quella. Dichiaralo nel riepilogo.
- `backend` seguito da altri argomenti (`backend -k credits`, `backend oilmill/tests/test_stock.py`): solo i test indicati, vedi sotto.

## Due lock per la macchina
La macchina ha 8 core e la usano più sessioni e agenti.
- Le **suite complete** (pytest del backend, vitest completo) girano una alla volta sotto `flock /tmp/oilmill-suite.lock`.
- Gli **E2E** girano uno alla volta sotto `flock /tmp/oilmill-e2e.lock` (skill `/e2e`).

Insieme girano al massimo un E2E e una suite. Il lock mette in coda la tua esecuzione finché l'altra non finisce. Mentre iteri, lancia solo test mirati, senza lock.

## Backend (suite completa)
```bash
flock /tmp/oilmill-suite.lock docker compose -p <progetto> --profile test run --rm backend-test
```
Il servizio `backend-test` usa il suo Postgres (`postgres-test`: dati in memoria, senza fsync), il channel layer in memoria e `config.settings_test`. Esegue in sequenza `ruff check .`, `python manage.py makemigrations --check --dry-run` e `pytest -q -n auto --dist worksteal -m "not migrations"`: la suite senza i test di migrazione, come il job "Backend tests" della CI. Supera i 4000 test e richiede diversi minuti: lanciala in background con un timeout ampio.

## Backend (test di migrazione)
I test marcati `migrations` tornano indietro e avanti nelle migrazioni, minuti ciascuno. La CI li lancia nel job "Backend migrations tests" sulle PR che toccano `apps/backend/oilmill/migrations/`, `models.py`, i test di migrazione, `pyproject.toml` o `uv.lock`, sul push su main e di notte. Lanciali anche tu, sotto lo stesso lock, quando tocchi quei file:
```bash
flock /tmp/oilmill-suite.lock docker compose -p <progetto> --profile test run --rm backend-test pytest -q -p no:cacheprovider -n auto --dist worksteal -m migrations
```
Uscita 5 con "no tests collected": nessun test porta ancora il marker, non è un errore.

## Backend (test mirati)
```bash
docker compose -p <progetto> --profile test run --rm backend-test pytest -q -p no:cacheprovider <argomenti>
```
Questo comando salta ruff e `makemigrations --check`; senza `-m`, nei file indicati girano anche i test di migrazione. Prima di un commit la suite completa va eseguita lo stesso, anche se i test mirati sono verdi.

## Ingestion
```bash
docker compose -p <progetto> --profile test run --rm ingestion-test
```

## Frontend
```bash
[ -d node_modules ] || npm ci
npm run -w apps/web-ui lint
flock /tmp/oilmill-suite.lock npm run -w apps/web-ui test -- --run --maxWorkers=2
npm run -w apps/web-ui build
```
Un worktree nuovo non ha `node_modules`: `npm ci` va eseguito una volta nella sua root.

## Pulizia
Alla fine rimuovi il Postgres di prova del progetto:
```bash
docker compose -p <progetto> --profile test down -v --remove-orphans
```

## Riepilogo
Riporta una tabella con controllo, esito (✅/❌), numeri (test passati/falliti/saltati) e dettaglio.
- Per ogni fallimento indica le prime righe d'errore significative e il `file:line` coinvolto.
- Distingui un fallimento causato dal diff da uno già presente sul commit di partenza. Per saperlo rilancia solo quel test sul commit di partenza, in un worktree temporaneo.
- Non dichiarare "verde" un controllo che non hai eseguito: scrivi "non eseguito" e il motivo.
- Un test saltato senza motivo noto va segnalato. Oggi l'unico salto atteso è il test con l'XSD ufficiale di FatturaPA, che non è nel repository.
