---
name: screenshot-manuale
description: "Genera o aggiorna gli screenshot del manuale di OilMillSoft (docs/manuale) dai marcatori <!-- screenshot: ... --> delle pagine, e controlla marcatori, screenshot.json e PNG. Usala quando la UI è stabile e il manuale ha bisogno di screenshot nuovi o aggiornati, o per controllare i marcatori."
argument-hint: "[--mancanti | --id a,b] [--codice <checkout con la UI>]"
allowed-tools: Read, Bash(node *), Bash(flock *), Bash(git rev-parse *), Bash(git -C * log *), Bash(git -C * status *), Bash(mkdir -p *), Bash(cp *), Bash(rm tests/e2e/zz-cattura.spec.js), Bash(ls *)
---

# Screenshot del manuale

Argomenti: `$ARGUMENTS`.
- Senza argomenti si catturano tutti gli id.
- `--mancanti` cattura solo quelli senza PNG.
- `--id a,b` cattura solo quelli indicati.

## 0. Precondizione: la UI è stabile
Gli screenshot si fanno solo sulla UI che il manuale descrive, dopo il redesign (STILE §8). Prima di avviare lo stack:
- chiedi a chi coordina (la sessione della UI o l'integratore) quale checkout contiene la UI da fotografare e se è stabile;
- senza conferma fermati con stato `SERVE_CONTESTO`: catturare la UI vecchia produce immagini da rifare.

Se vuoi solo controllare i marcatori, salta allo step 1 e fermati lì: non serve lo stack.

## 1. Controlla i marcatori e costruisci l'elenco
Due checkout possono essere diversi:
- **MANUALE**: il checkout con `docs/manuale`, per esempio `.claude/worktrees/docs`;
- **CODICE**: il checkout con la UI da fotografare (stesso checkout o un altro, step 0).

```bash
node ${CLAUDE_SKILL_DIR}/scripts/elenco_screenshot.mjs --manuale <MANUALE>/docs/manuale \
  [--mancanti | --id a,b] --uscita tmp-manuale-screenshot --out /tmp/manuale-cattura.json
```
- Il report va su stderr: numero di marcatori e di PNG, id mancanti e orfani, errori. Exit 1 vuol dire marcatori o `screenshot.json` sbagliati: correggili prima di catturare.
- `--uscita tmp-manuale-screenshot` fa scrivere i PNG dentro CODICE: il container monta solo la sua root. Non usare `test-results/` né `playwright-report/`, che Playwright svuota e che `genera_spec.mjs` rifiuta. La cartella non è tracciata: la copi allo step 4 e poi la cancelli. Se MANUALE e CODICE sono lo stesso checkout puoi omettere `--uscita`: i PNG finiscono direttamente in `docs/manuale/src/assets/screenshot/`.
- `docs/manuale/screenshot.json` è facoltativo. Aggiunge, per id:
  - `viewport` (`desktop` 1440×900, `tablet` 1280×800 touch, `phone` 412×915);
  - `attendi` (un `data-test-subj` da aspettare prima dello scatto);
  - `nascondi` (`data-test-subj` da mascherare: orologi, date di oggi);
  - `azioni` (clic e digitazioni prima dello scatto, nel formato di `cattura-pagine`);
  - `pagina_intera`.

  Senza voce valgono desktop, nessuna attesa e solo la parte visibile.

## 2. Genera lo spec temporaneo
Segui la skill `cattura-pagine` per il formato e le opzioni. In breve, nella root di CODICE:
```bash
node ${CLAUDE_SKILL_DIR}/../cattura-pagine/scripts/genera_spec.mjs /tmp/manuale-cattura.json > tests/e2e/zz-cattura.spec.js
```
Se `cattura-pagine` non esiste nel checkout, fermati con stato `BLOCCATO`.

## 3. Esegui sotto lock
Nella root di CODICE, in background (lo stack si costruisce in diversi minuti):
```bash
flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-manuale-e2e E2E_PROJECTS=chromium E2E_SEED=manuale dev/e2e/run.sh tests/e2e/zz-cattura.spec.js
```
- Il seed è deterministico (`seed_e2e`, con `E2E_SEED=manuale` per i dati del manuale e gli username neutri come `amministratore` e `ufficio`): clienti, pesate e partite sono inventati. I ruoli entrano con gli `storageState` di `tests/e2e/.auth/<ruolo>.json`, `anonimo` senza sessione.
- Mai lo stack di sviluppo (progetto `oilmillsoft`). Mentre gira, nessuno modifica i sorgenti di CODICE: lo stack li monta in bind.
- Alla fine, **sempre**, anche se la cattura fallisce: `rm tests/e2e/zz-cattura.spec.js`. Lo spec non va mai committato.

## 4. Copia e controlla ogni PNG
```bash
mkdir -p <MANUALE>/docs/manuale/src/assets/screenshot
cp tmp-manuale-screenshot/*.png <MANUALE>/docs/manuale/src/assets/screenshot/ && rm -rf tmp-manuale-screenshot
```
Apri **ogni** PNG con Read e controlla:
- [ ] è la pagina della route indicata, con il ruolo indicato (menu e pulsanti visibili coerenti con il ruolo);
- [ ] i dati sono caricati: niente spinner, scheletri, errori, toast rimasti aperti, tabelle vuote dove la didascalia promette righe;
- [ ] la didascalia del marcatore descrive davvero l'immagine;
- [ ] nessun dato personale dall'aspetto reale (nomi, CF, telefoni, email, indirizzi). Il seed usa dati inventati, ma controlla lo stesso: un PNG con dati veri non si pubblica;
- [ ] nessun elemento di sviluppo (pagina **Debug**, banner di debug);
- [ ] il viewport è quello richiesto.

Se un PNG non va bene, correggi `attendi`, `nascondi` o `azioni` in `screenshot.json`, oppure il marcatore, e rifai solo quell'id (`--id`). Non ritoccare mai le immagini a mano (STILE §8).

## 5. Ricontrolla e riporta
```bash
node ${CLAUDE_SKILL_DIR}/scripts/elenco_screenshot.mjs --manuale <MANUALE>/docs/manuale > /dev/null
```
Per gli id catturati devono risultare zero mancanti, e zero orfani in tutto.

Riporta:
- CODICE usato (checkout e commit);
- gli id catturati, scartati e falliti, con il motivo;
- le modifiche proposte a `screenshot.json`;
- lo stato finale: `FATTO`, `FATTO_CON_DUBBI`, `BLOCCATO` o `SERVE_CONTESTO`.

I PNG restano nel worktree del manuale. Il commit lo fa chi possiede il manuale.
