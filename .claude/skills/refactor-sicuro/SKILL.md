---
name: refactor-sicuro
description: "Metodo per rifattorizzare, pulire o migrare codice di OilMillSoft (backend Django o web-ui React) a comportamento invariato, con test di caratterizzazione e contratto congelato. Usala per ogni refactoring, pulizia dello slop, fusione di duplicati, spostamento di codice o migrazione di una pagina, anche quando il cambio sembra meccanico."
argument-hint: "[obiettivo o percorso del brief]"
---

# Refactoring sicuro

Obiettivo: `$ARGUMENTS`.

## Regola di ferro
```
Prima della modifica: un test verde che fallirebbe se il comportamento cambiasse.
Dopo la modifica: lo stesso test, verde, senza essere stato toccato.
Un commit è di struttura o di comportamento, mai entrambi.
```
Violare la lettera è violare lo spirito: "il test l'ho solo adattato" è un test cambiato.

| Scusa | Realtà |
|---|---|
| "È un refactoring meccanico, i test ci sono già" | Verifica quali test coprono le righe che tocchi (`git grep` del nome nei test). Se nessuno le copre, i test non ci sono |
| "Il test falliva per un dettaglio, l'ho aggiornato" | Il comportamento è cambiato. Torna indietro, oppure dichiaralo come cambio di comportamento in un commit a parte |
| "Già che c'ero ho corretto anche questo bug" | Il bug si corregge in un commit `fix` a parte, con il suo test rosso prima. Nel refactoring si annota e basta |
| "Tolgo questo test: è un duplicato" | Prima nomina la mutazione che lo fa fallire (skill `mutazioni`) e il test che resta e cade per la stessa mutazione. Senza, non è un duplicato |
| "Il `detail` è più chiaro così" | Il `detail` può cambiare solo se il brief lo dice (oggi sì per i messaggi prolissi). Il `code`, lo status e i campi mai |
| "Salto la suite completa, i mirati sono verdi" | La suite completa si esegue a fine pacchetto, sempre. I mirati servono a ogni passo |
| "Aggiungo una piccola dipendenza che lo rende più semplice" | Budget zero: nessuna dipendenza nuova, né di runtime né di sviluppo, senza l'approvazione del titolare |
| "Serve una migrazione, ma è innocua" | In un refactoring non ci sono migrazioni: `makemigrations --check` deve restare pulito. Se serve, è un altro lavoro: fermati |

## Procedura

### 1. Inventario (prima di scrivere una riga)
- Il brief: obiettivo, percorsi che puoi toccare, percorsi vietati, contratto congelato, cambi di comportamento **voluti**. Se uno manca, chiedilo (stato `SERVE_CONTESTO`).
- Per ogni simbolo che toccherai, cerca i chiamanti con `git grep -n "<nome>"` su tutto il repository. Cerca anche gli usi per stringa (`reverse("...")`, task per nome, `mock.patch("oilmill....")`, migrazioni che importano il percorso, `apps/web-ui/src`, `tests/e2e`).
- I test che coprono quelle righe: `git grep -ln "<nome>" -- apps/backend/oilmill/tests` (backend), `git grep -ln "<data-test-subj>" -- tests/e2e apps/web-ui/src` (frontend).
- Il numero di test raccolti, da confrontare alla fine:
  ```bash
  docker compose --progress quiet -p oilmill-<nome>-test --profile test run --rm -T backend-test pytest --collect-only -q -p no:cacheprovider | tail -1
  ```
- Il contratto (backend): fotografia con la skill `contratto-api` sul commit di partenza.
- La misura dello slop dell'area, se il lavoro è una pulizia: `bash .claude/skills/caccia-slop/scripts/misura_backend.sh <percorsi>` (o `misura_frontend.sh`).

### 2. Rete di sicurezza
- Lancia i test mirati esistenti: devono essere verdi **prima** di cominciare. Se non lo sono, fermati (vedi le condizioni di stop).
- Dove le righe che toccherai non sono coperte, scrivi i **test di caratterizzazione**: fissano cosa fa il codice oggi, giusto o sbagliato che sia.
  - backend: [caratterizzazione-backend.md](caratterizzazione-backend.md);
  - frontend: [caratterizzazione-frontend.md](caratterizzazione-frontend.md).
- Per ogni test di caratterizzazione, **nomina il cambio di produzione che lo farebbe fallire** prima di scriverne il corpo. Se non ne trovi uno, il test non verifica niente.
- Valori attesi **letterali**, scritti a mano o copiati dall'output reale dopo averli controllati: mai calcolati con il codice sotto test.
- I test di caratterizzazione vanno in un commit a parte (`test(<area>): caratterizzazione di ...`), verde sul codice vecchio.

### 3. Piano a passi piccoli
- Scrivi i passi prima di eseguirli. Ogni passo:
  - è una mossa sola (estrai funzione, sposta funzione, fondi duplicati, inline di un wrapper, togli codice morto, rinomina, sostituisci un alias con l'originale, guard clause);
  - ha il comando dei test mirati che lo verificano;
  - lascia il sistema verde.
- Per una modifica che si rompe in tanti punti usa il metodo Mikado:
  1. tenta la modifica nel modo più diretto;
  2. annota cosa si rompe;
  3. **annulla** il tentativo con `git checkout -- <file del tentativo>` (dopo aver committato i passi verdi precedenti: `checkout` butta tutto ciò che non è committato), senza mai tenere il codice rotto;
  4. fai prima i prerequisiti, partendo dalle foglie.
- Per cambiare un'interfaccia interna con molti chiamanti usa la parallel change:
  1. il nuovo accanto al vecchio;
  2. migra i chiamanti uno alla volta;
  3. togli il vecchio nello stesso pacchetto.

  Il vecchio non resta: uno shim dimenticato è peggio di prima. Fanno eccezione i simboli che le migrazioni già committate importano per percorso (`oilmill.models.validate_iban`, ...), che restano importabili per sempre, e il `__init__.py` di un package, che è la sua interfaccia. I contratti verso l'esterno (bilancia, muletto, portale, link pubblici) non si cambiano in un refactoring.
- Per dividere `models.py` o un servizio grande in un package: [spezzare-moduli.md](spezzare-moduli.md). Contiene i percorsi usati dalle migrazioni e i test dei lock e delle patch, che uno split può svuotare senza farli fallire.

### 4. Esecuzione
Per ogni passo:
1. applica la modifica;
2. lancia i test mirati (backend: `docker compose --progress quiet -p oilmill-<nome>-test --profile test run --rm -T backend-test pytest -q -p no:cacheprovider <file> -k <espressione>`; frontend: `npm run -w apps/web-ui test -- --run <file>`);
3. se sono verdi, commit `refactor(<area>): <mossa> (<cosa>)`;
4. se sono rossi, torna indietro (`git checkout -- <file>`) e rifai il passo più piccolo. **Dopo 3 tentativi falliti sullo stesso passo fermati**: il piano è sbagliato, non il passo. Riscrivi il piano o chiedi al coordinatore.

Un cambio di comportamento voluto dal brief va in un commit suo (`fix(...)` o `feat(...)`), con un test che prima fallisce.

### 5. Chiusura
- [ ] Suite completa con la skill `verifica`, che include ruff e `makemigrations --check`.
- [ ] Numero di test raccolti uguale a quello di partenza, più i test aggiunti. Ogni test tolto o fuso è elencato con il test che lo copre.
- [ ] Contratto (backend): confronto con la skill `contratto-api`. Zero differenze, oppure solo quelle elencate come volute nel brief.
- [ ] Nessuna dipendenza nuova: `git diff <base> -- apps/backend/pyproject.toml apps/backend/uv.lock package.json package-lock.json apps/web-ui/package.json` vuoto.
- [ ] Nessuna migrazione nuova: `git diff --stat <base> -- apps/backend/oilmill/migrations` vuoto.
- [ ] Frontend: nessun `data-test-subj` rimosso o rinominato (`node .claude/skills/caccia-slop/scripts/test_subj.mjs --base <base>`).
- [ ] Pulizia: la misura dello slop, rifatta, mostra il calo atteso.
- [ ] `git status --short` pulito: niente file temporanei, nessuna mutazione rimasta.

### 6. Report
Scrivi il report completo in `~/oilmillsoft-notes/refactor/<branch>-<AAAA-MM-GG>.md`:
- commit (SHA e messaggio), raggruppati in caratterizzazione, struttura e comportamento;
- tabella prima/dopo delle misure e del numero di test;
- esito del confronto del contratto;
- test tolti o fusi, ciascuno con il test che lo copre e la mutazione verificata;
- cose trovate fuori ambito e non toccate;
- dubbi e decisioni prese da solo, ciascuna come `Decisione: <cosa> — <perché> — <costo se è sbagliata>`.

La risposta al coordinatore è breve, al massimo 15 righe: stato, commit, riga dei test, contratto, dubbi, percorso del report.

Stati:
- `FATTO`: tutte le caselle della chiusura sono spuntate;
- `FATTO_CON_DUBBI`: tutto spuntato, ma con decisioni da confermare, elencate;
- `BLOCCATO`: una condizione di stop, quale e perché;
- `SERVE_CONTESTO`: manca un'informazione del brief, quale.

## Condizioni di stop (fermati e scrivi, non andare avanti)
- Un test esistente è rosso prima che tu cominci.
- Per andare avanti devi toccare un file fuori dal tuo ambito.
- Per andare avanti devi cambiare il contratto (URL, status, campi, `code`, formato degli errori, `data-test-subj`, eventi websocket) e il brief non lo prevede.
- Serve una migrazione o una dipendenza nuova.
- 3 tentativi falliti sullo stesso passo.
- Il confronto del contratto mostra differenze che non sai spiegare.
- Hai trovato un bug: annotalo, scrivi il test che lo mostra (marcato `xfail` con il motivo **solo** se il brief lo consente) e chiedi se correggerlo in questo pacchetto.

## Confini dell'architettura (proposta, non attiva)
[importlinter.ini](importlinter.ini) contiene quattro contratti di import:
1. `oilmill` non importa `oilmill_dev`, salvo i test;
2. i servizi non importano viste e serializer;
3. i modelli non importano servizi, viste e serializer;
4. gli strati viste → servizi → modelli.

Si prova in modo effimero, senza dipendenze nel progetto:
```bash
cd apps/backend && uvx --from import-linter lint-imports --config ../../.claude/skills/refactor-sicuro/importlinter.ini
```
Su `66da5a92` il primo contratto è rispettato e gli altri tre no, per due import:
- `permissions.py:40` importa `views.common._get_or_create_profile`: rompe il 2 e il 4, perché quasi tutti i servizi importano `permissions`;
- `models.py:364` importa `services.numbering`: rompe il 3 e il 4.

`services/customers.py:42` → `serializers` è un'eccezione dichiarata nel contratto (`ignored_imports`): il servizio dei clienti valida con `CustomerSerializer` per la vista, per la pesata che crea il cliente e per la prenotazione accettata.

Sono import locali per evitare un ciclo. Metterlo in CI è una **dipendenza di sviluppo da far approvare al titolare**. Fino ad allora un refactoring non deve aggiungere violazioni: lancia il comando prima e dopo e confronta l'elenco.
