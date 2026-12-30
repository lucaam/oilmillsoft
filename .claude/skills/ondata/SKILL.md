---
name: ondata
description: Orchestrazione di un'ondata di lavoro con più agenti in parallelo su OilMillSoft (riscrittura, refactoring, migrazioni di libreria, pacchetti di funzioni) e integrazione dei loro branch. Usala quando devi dividere un lavoro grande in pacchetti affidati ad agenti, scrivere i loro brief, o fondere e verificare i branch che consegnano.
argument-hint: "[nome-ondata]"
---

# Orchestrare un'ondata

Ondata: `$ARGUMENTS`. Tu sei l'orchestratore e l'integratore. Gli agenti scrivono codice nei loro worktree; tu non scrivi codice nei loro ambiti, integri e verifichi.

Prima leggi `CLAUDE.md` (invarianti) e `docs/piano-ripresa.md` §3 e §4 (regole di lavoro e decisioni del titolare).

## 0. Precondizioni
- [ ] Il branch e il commit di integrazione sono decisi (`<int-branch>` e `<int-sha>`). Il worktree di integrazione è pulito (`git status --short` vuoto).
- [ ] Le decisioni di prodotto o di dominio sono prese. Le funzioni normative (SIAN, fisco, sottoprodotti, etichette, cooperativa) hanno un parere di `esperto-frantoio` **prima** del codice, salvato in `docs/specs/`.
- [ ] Esiste la **mappa delle proprietà**: ogni percorso che verrà toccato ha un solo pacchetto proprietario. Senza mappa, due agenti riscrivono lo stesso file e il merge diventa una riscrittura.
- [ ] I file condivisi hanno una regola esplicita. Sono:
  - `apps/backend/oilmill/models.py`, `serializers.py`, `permissions.py`, `admin.py`, `config/urls.py`, `oilmill/tests/factories.py`, `oilmill_dev/seeding.py`;
  - `apps/web-ui/src/routes.jsx`, `src/capabilities.js`, `src/locales/{it,en}/*.json` (`translation.json`, o un file per namespace dopo il redesign);
  - `playwright.config.js`, `tests/e2e/authHelper.js`.

  La regola è una delle due: "lo tocca solo X", oppure "ognuno aggiunge in coda e non modifica le righe esistenti".
- [ ] Le migrazioni hanno un intervallo di numeri per pacchetto (la prossima libera è in `docs/piano-ripresa.md` §1). In un refactoring puro le migrazioni non ci sono, e `makemigrations --check` resta pulito.

## 1. Brief di un pacchetto
Il brief è l'unico contesto dell'agente. Copia questo modello e riempilo tutto: un campo vuoto è una decisione lasciata al caso.

```text
Pacchetto <id>: <obiettivo in una frase>.

Base: lavora nel worktree che ti è stato creato. Come primo comando esegui
  git checkout -b <branch> <int-sha> && git log -1 --oneline
e verifica che lo SHA sia <int-sha>. Il worktree può nascere da un commit vecchio: se lo SHA è diverso, fermati e scrivimelo.

Ambito (puoi modificare solo questi percorsi): <elenco>
Vietato toccare: <elenco>, più ogni file della mappa che non è tuo.
File condivisi: <regola per ciascuno>.

Contratto: <cosa non deve cambiare: URL, status, campi, code d'errore, data-test-subj, formati>.
Regole del lavoro: <skill da seguire, es. refactor-sicuro, caccia-slop>. Decisioni già prese: <elenco>.

Verifiche prima di consegnare:
  - backend: flock /tmp/oilmill-suite.lock docker compose -p oilmill-<id>-test --profile test run --rm backend-test   (suite completa: sotto il lock)
    mentre iteri, solo test mirati: docker compose -p oilmill-<id>-test --profile test run --rm backend-test pytest -q -p no:cacheprovider <file> -k <nome>
  - frontend: npm run -w apps/web-ui lint && flock /tmp/oilmill-suite.lock npm run -w apps/web-ui test -- --run --maxWorkers=2 && npm run -w apps/web-ui build
    (--maxWorkers=2: siete più agenti sulla stessa macchina; eslint solo con npm run -w apps/web-ui lint, dalla root la config non si trova)
  - E2E toccati: flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-<id>-e2e dev/e2e/run.sh <spec>
Mai il progetto compose "oilmillsoft". Mai push né PR (li fa la sessione principale, con il consenso del titolare), mai merge di altri branch nel tuo, mai rebase dei commit già consegnati.

Commit: Conventional Commits. Identità del repo (Luca). Commit di struttura separati da quelli di comportamento.

Consegna: un report con
  (1) commit SHA e messaggi;
  (2) file toccati per area;
  (3) esiti delle verifiche con i numeri;
  (4) contratti cambiati (dovrebbero essere zero, altrimenti elenco preciso);
  (5) cose trovate fuori ambito e non toccate;
  (6) dubbi e decisioni prese da solo.

Condizioni di stop (fermati e scrivimi invece di procedere):
  - devi toccare un file fuori ambito;
  - un test esistente fallisce e non è causato da te;
  - per andare avanti devi cambiare un contratto;
  - ti serve una dipendenza nuova o una migrazione.
```

## 2. Lancio
- Agente adatto al pacchetto:

  | Pacchetto | Agente |
  |---|---|
  | backend | `backend-django`, o `refactor-backend` per i refactoring |
  | frontend | `frontend-mantine`, o `refactor-frontend` per i refactoring (e, dove resta EUI, la migrazione a Mantine) |
  | E2E | `e2e-playwright` |
  | manuale | `redattore-manuale` |

- Lancia con `isolation: "worktree"` e i pacchetti indipendenti nello stesso messaggio.
- Al massimo **5 agenti** che scrivono codice alla volta (RAM e un solo stack E2E alla volta). I revisori in sola lettura non contano. Con 5 agenti frontend la macchina (8 core) è arrivata a load 40: vitest con `--maxWorkers=2` nei brief, e gli stack E2E possono non partire al primo colpo (rimedio in `/e2e`, "Problemi frequenti").
- Una sessione aperta non vede gli agenti aggiunti dopo il suo avvio. In quel caso usa `general-purpose` e scrivi nel brief: "Leggi `.claude/agents/<nome>.md` e le skill elencate nel suo campo `skills:`, e seguili".
- Mentre aspetti non interrogare gli agenti in un ciclo: la notifica arriva da sola. Nel frattempo prepara l'integrazione del pacchetto successivo.

## 3. Integrazione (dopo ogni pacchetto)
Nel worktree di integrazione:

```bash
git merge --no-ff <branch> -m "merge: <pacchetto>, <contenuto in una riga>"
```

Dopo **ogni** merge, prima del successivo:
1. **Migrazioni**: `docker compose -p oilmill-<ondata>-int --profile test run --rm backend-test python manage.py makemigrations --check --dry-run`.
   - Due pacchetti che modificano le stesse `choices` (tipo di DDT, `EInvoice.source`) producono due `AlterField` in conflitto. Correggi la migrazione del pacchetto arrivato dopo, perché quella di prima è già integrata.
   - Due migrazioni con lo stesso padre si risolvono ricollegando la seconda alla prima. Una migrazione di merge vuota non va bene.
2. **Traduzioni in conflitto**: non risolverle a mano. Usa lo script di merge per chiave:
   ```bash
   for f in $(git diff --name-only --diff-filter=U -- 'apps/web-ui/src/locales/'); do
     git show :1:$f > /tmp/base.json; git show :2:$f > /tmp/ours.json; git show :3:$f > /tmp/theirs.json
     node ${CLAUDE_SKILL_DIR}/scripts/merge_locale.mjs /tmp/base.json /tmp/ours.json /tmp/theirs.json > $f && git add $f
   done
   ```
   Uscita 1 vuol dire che due pacchetti hanno cambiato la stessa chiave in modo diverso. Lo script tiene "ours": decidi tu e annota la scelta nel messaggio del merge.
3. **Altri conflitti**: risolvili tenendo entrambe le intenzioni. Se non ci riesci senza riscrivere, chiedi all'agente proprietario un commit che si adatti all'altro.
4. **Controlli veloci**: `npm run -w apps/web-ui lint`, poi i test backend e vitest dei file toccati da entrambi i pacchetti.

Fai tu i merge del branch di integrazione e degli altri branch. Agli agenti questi merge vengono rifiutati dai permessi.

## 4. Verifica completa e revisione
1. Suite completa con la skill `/verifica`, con `VERIFICA_PROJECT=oilmill-<ondata>-int`.
2. E2E completi sotto lock, in background: `flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-<ondata>-int-e2e dev/e2e/run.sh`.
3. Revisione con la skill `/revisione` sul range `<int-sha>..HEAD`.
4. I rilievi confermati diventano **giri di correzione**: pacchetti nuovi (`<area>-fix`), con lo stesso modello di brief, partendo dal commit di integrazione attuale.
5. Ogni giro di correzione si integra e si ri-revisiona: la revisione dei fix trova sempre qualcosa.
6. **Tetto**: al massimo 3 giri di correzione per area. Se al terzo restano rilievi CRITICO o ALTO, non lanciare un quarto giro: il problema è nel disegno o nella spec. Fermati, scrivi cosa non converge e decidi con il titolare.

## 5. Chiusura
- [ ] Verifica completa verde sul commit di chiusura, con i numeri (backend, vitest, E2E).
- [ ] `docs/piano-ripresa.md` aggiornato: stato, tabella delle verifiche, migrazioni (ultima usata, prossima libera), decisioni prese "in attesa del titolare", domande aperte.
- [ ] Report al titolare: cosa è entrato, cosa no e perché, decisioni da confermare.
- [ ] **Su `main` si entra solo con una pull request** (dal 30/12/2026: ruleset con squash e storia lineare, controlli richiesti verdi). Il branch di integrazione parte da `origin/main`. Il risultato dell'ondata arriva su `main` con una PR il cui titolo, in Conventional Commits, decide la release. Regole e procedura nella skill `/flusso-pr`.
- [ ] Il push del branch e l'apertura della PR richiedono l'autorizzazione del titolare. La guardia degli agenti li blocca: li fa la sessione principale. Il merge lo fa chi integra, dopo la review, mai chi ha aperto la PR.
- [ ] Dopo il merge sul remoto: `git fetch origin`, e il `main` locale (e `dev`, se si usa ancora) si riallinea a `origin/main`, con un fast-forward se possibile. Mai il contrario: il `main` locale non si spinge sul remoto.

## Lezioni delle ondate passate
- Il worktree dell'agente può nascere da un commit vecchio: per questo c'è `git checkout -b <branch> <int-sha>` nel brief.
- Due lock serializzano il lavoro pesante: gli E2E con `flock /tmp/oilmill-e2e.lock`, le suite complete (pytest, vitest) con `flock /tmp/oilmill-suite.lock`. Un lock unico per tutto metteva in fila 11 lavori con la macchina scarica; nessun lock portava a cinque suite in parallelo e a un carico di 35-50. La guardia degli agenti blocca una suite completa senza lock e un E2E senza il suo. I nomi dei progetti compose devono essere unici: `oilmill-<pacchetto>-test` per il backend, `oilmill-<pacchetto>-e2e` per gli E2E.
- Lo stack E2E monta i sorgenti in bind: nessuno modifica il checkout mentre i suoi E2E girano.
- Il progetto compose `oilmillsoft` è lo stack di sviluppo del titolare. Durante il lavoro non si ferma e non si riavvia. A chiusura d'ondata si ricostruisce con `docker compose up -d --build` e si controllano migrazioni e dati (`docs/piano-ripresa.md` §3). Questo comando lo lancia solo l'orchestratore dalla sessione principale: negli agenti la guardia (`.claude/hooks/guardia_bash.py`) lo blocca. Se il sistema di permessi rifiuta il comando, non aggirarlo: chiedi al titolare di lanciarlo.
- `ruff --fix` toglie gli import che durante un refactoring restano inutilizzati per un momento: ricontrolla gli import prima del commit.
- `select_for_update()` con `select_related` su una FK nullable fallisce su Postgres: usa `of=("self",)`.
- I test con date fisse o con la data reale diventano bombe a orologeria. Congela l'orologio con `monkeypatch` (modello: `oilmill/tests/sian_helpers.py::setup_time`). Nelle factory scrivi `factory.LazyFunction(lambda: timezone.now())`, mai `LazyFunction(timezone.now)`, che cattura la funzione all'import e ignora la patch.
- vitest sotto carico dà timeout casuali nei `findBy`: la configurazione usa già `maxWorkers` al 50 %. Non alzarlo, e non "correggere" il test allungando il timeout.
