---
name: mutazioni
description: Dimostra con mutazioni manuali mirate (o con mutmut effimero su un modulo) se un test di OilMillSoft può davvero fallire. Usala quando un test sembra incapace di fallire, prima di cancellare o fondere test, nella revisione di test nuovi, o quando l'utente chiede un mutation test.
argument-hint: "<file di test>[::<test>] [<file di produzione>]"
allowed-tools: Bash(docker compose -p *), Bash(docker compose --progress quiet -p *), Bash(docker ps *), Bash(git diff *), Bash(git checkout -- *), Bash(git status *), Bash(git rev-parse *), Bash(git worktree *), Bash(git -C *), Bash(sed -i *), Bash(cp *), Bash(cmp *), Read, Grep, Edit
---

# Mutazioni mirate

Obiettivo: `$ARGUMENTS`. Un test che sopravvive alla mutazione del codice che dichiara di verificare non sta verificando quel codice.

## Regola di ferro
```
Mai lasciare una mutazione nel working tree.
Ogni mutazione finisce con git diff vuoto sul file mutato, verificato con un comando.
```

| Scusa | Realtà |
|---|---|
| "La ripristino dopo, prima provo anche l'altra" | Una mutazione alla volta. Due insieme non dicono quale test uccide quale |
| "È solo un `<` al posto di `<=`" | Se resta, va in un commit o in un E2E di un altro agente. Ripristina subito |
| "Il test è fallito, quindi è buono" | Deve fallire **per la mutazione**: leggi il messaggio. Un errore di import o di setup non conta |
| "Correggo il codice così il test fallisce" | Il codice di produzione non si cambia per far fallire un test. Si corregge il test |

## Prima di cominciare
- [ ] `git status --short` è vuoto: non muti un checkout con modifiche non committate, perché `git checkout --` le cancellerebbe. Se ci sono (per esempio una revisione del diff non ancora committato), lavora in un **worktree temporaneo con il diff applicato** e lì esegui tutta la procedura:
  ```bash
  git worktree add --detach /tmp/mut-<nome> HEAD
  git diff HEAD | git -C /tmp/mut-<nome> apply
  cd /tmp/mut-<nome>      # i comandi compose da qui: montano questa copia, non il checkout in revisione
  # ... procedura ...
  cd - && git worktree remove --force /tmp/mut-<nome> && git worktree prune
  ```
  È anche l'unico modo ammesso per il `revisore`, che non modifica il checkout che rivede.
- [ ] Nessuno stack E2E di **questo checkout** sta girando (`docker ps --format '{{.Names}}'`, progetto `oilmill-<worktree>-e2e`). Lo stack monta i sorgenti in bind: vedrebbe la mutazione.
- [ ] Nessun altro agente sta modificando o testando lo stesso checkout. Se non lo sai, lavora in un worktree temporaneo: `git worktree add --detach /tmp/mut-<nome> HEAD`.
- [ ] Il test è verde **senza** mutazioni. Lancialo una volta per saperlo.

## Procedura (una mutazione alla volta)
1. **Leggi il test** e scrivi in una riga quale comportamento dichiara di verificare ("rifiuta una quantità zero con `invalid_quantity`").
2. **Trova la riga di produzione** che realizza quel comportamento (`file:line`).
3. **Nomina la mutazione** prima di applicarla, presa da questo elenco:

   | Tipo | Esempio |
   |---|---|
   | Confine | `<=` → `<`, `>=` → `>`, `range(n)` → `range(n - 1)` |
   | Condizione | `if x:` → `if not x:`, `and` → `or` |
   | Chiamata tolta | `audit.record(...)` → niente; `publish_after_commit(...)` → niente; `select_for_update()` → tolto |
   | Valore | `quantize(Decimal("0.01"))` → `quantize(Decimal("0.1"))`; `status=409` → `status=400`; `"code_x"` → `"code_y"` |
   | Ritorno | `return totale` → `return Decimal("0")`; `return lista` → `return []` |
   | Permesso | `roles_required(*ADMINS)` → `roles_required(*STAFF)` |
   | Data | `timezone.localdate()` → `timezone.now().date()` (fallisce solo vicino alla mezzanotte: il test deve fissare l'orologio a 23:30 Europe/Rome) |

4. **Applica** la mutazione con una modifica minima (Edit o `sed -i '<riga>s/<da>/<a>/'`), poi `git diff <file>`: deve mostrare una sola riga cambiata.
5. **Lancia solo il test**, con un progetto compose tuo:
   ```bash
   docker compose --progress quiet -p oilmill-mutazioni-<nome> --profile test run --rm -T backend-test \
     pytest -q -p no:cacheprovider -x <file di test> -k "<nome del test>"
   ```
   La prima esecuzione costruisce l'immagine e crea il database di test: diversi minuti. Lanciala in background e aspetta la notifica.
6. **Ripristina subito**, anche se il comando è fallito o è andato in timeout:
   ```bash
   git checkout -- <file di produzione> && git diff --exit-code -- <file di produzione> && echo ripristinato
   ```
   Se il file aveva modifiche tue non committate (non dovrebbe: vedi sopra), ripristina dalla copia fatta prima (`cp <file> /tmp/<file>.orig` e poi `cp` indietro, verificando con `cmp`).
7. **Annota** l'esito: `UCCISA` (il test fallisce con un messaggio che nomina il comportamento) o `SOPRAVVISSUTA` (il test passa, o fallisce per un altro motivo).

## Esempio verificato (3d385a0)
- Test: `oilmill/tests/test_bottling.py` (75 test). Comportamento dichiarato da `services/bottling.py:254 _decimal`: "un decimale positivo".
- Mutazione: `services/bottling.py:267` `if number <= 0 or ...` → `if number < 0 or ...` (confine).
- Esito: **SOPRAVVISSUTA**, 75 passati su 75, in circa 4 minuti e mezzo per il file (database di test compreso).
- Lettura dei chiamanti, che va sempre fatta prima di concludere:
  - per `capacity_liters` (riga 409) la mutazione è **equivalente**, perché lo zero lo ferma comunque `MIN_CAPACITY` alla riga 410;
  - per i campi decimali della politica (`POLICY_DECIMALS`, righe 244 e 301-303: `packaged_max_liters`, `bottling_density_min`, ...) lo zero passa davvero.
- Asserzione mancante: un `update_policy` con `"packaged_max_liters": "0"` restituisce l'errore del campo e non salva.

Una mutazione sopravvissuta è un rilievo solo dopo aver escluso che sia equivalente, cioè che un altro controllo produca lo stesso effetto per ogni chiamante.

## Report
| # | `file:line` mutato | Mutazione | Test | Esito | Messaggio del fallimento (una riga) |
|---|---|---|---|---|---|

Per ogni `SOPRAVVISSUTA`, l'asserzione che manca, scritta come assert concreto (`assert response.json()["code"] == "invalid_quantity"`). Correggere il test è un lavoro a parte, con la skill `refactor-sicuro` o nel pacchetto che lo possiede.

Chiudi con `git status --short`: nessun file di produzione modificato.

## mutmut (opzionale, effimero, un solo modulo)
Si usa solo per un modulo sospetto e mai sull'intera suite (oltre 3000 test su Postgres). Non si aggiunge al `pyproject.toml`: si installa nel container usa e getta, che lavora su una **copia** dei sorgenti.

```bash
docker compose --progress quiet -p oilmill-mutmut-<nome> --profile test run --rm -T --entrypoint sh backend-test -c '
  cp -r /app /tmp/m && cd /tmp/m && pip install -q "mutmut>=3,<4" &&
  printf "[tool.mutmut]\nsource_paths = [\"oilmill/<modulo>.py\"]\npytest_add_cli_args_test_selection = [\"oilmill/tests/<test_file>.py\"]\nalso_copy = [\"config\", \"manage.py\", \"oilmill\", \"oilmill_dev\"]\n" >> pyproject.toml &&
  mutmut run > /dev/null 2>&1; mutmut results;
  for m in $(mutmut results | awk -F: "/survived/ {print \$1}"); do mutmut show $m; done'
```
- Verificato il 2026-12-28 con mutmut 3.10.0 su `oilmill/oil_categories.py` e `test_oil_categories.py`: 17 mutanti, 16 uccisi, 1 sopravvissuto in circa 7 s dopo l'installazione. Sopravvive `is_known`: i test verificano solo che i nomi sconosciuti siano rifiutati, mai che uno noto sia accettato. Una `is_known` che risponde sempre `False` passa.
- La chiave è `source_paths` (`paths_to_mutate` è deprecata). `also_copy` deve includere `oilmill_dev`: le impostazioni dei test installano l'app e senza la copia Django non parte, e tutti i mutanti restano "not checked".
- Lo stato di mutmut vive nel container usa e getta: `mutmut results` e `mutmut show` vanno nello stesso comando di `mutmut run`, come sopra.
- `/app` è il bind mount del checkout: lavorando su `/tmp/m` il working tree non si tocca.
- Le mutazioni sopravvissute si leggono come asserzioni mancanti. `# pragma: no mutate` non si aggiunge al codice del progetto.
- Poi `docker compose -p oilmill-mutmut-<nome> --profile test down -v --remove-orphans`.

## Condizioni di stop
- Il test è rosso già senza mutazioni: fermati e riportalo. Non è un lavoro di mutazione.
- Non trovi la riga di produzione che il test dichiara di verificare: il test verifica un'altra cosa, o niente. Riportalo così.
- Dopo il ripristino `git diff` non è vuoto: fermati e scrivilo subito al coordinatore, con l'output di `git diff`.
