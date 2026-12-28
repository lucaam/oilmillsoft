---
name: correggi-bug
description: "Metodo per correggere un bug o un test rosso in OilMillSoft (backend, web-ui, E2E): causa prima della correzione, test di regressione che fallisce prima e passa dopo, verifica fresca prima di dichiarare finito. Usala quando un test fallisce, quando l'utente o un revisore segnala un bug, o quando una correzione non ha funzionato al primo tentativo."
argument-hint: "<sintomo, test rosso o rilievo>"
allowed-tools: Read, Grep, Glob, Edit, Write, Bash(docker compose -p *), Bash(npm run -w apps/web-ui *), Bash(flock *), Bash(git log *), Bash(git diff *), Bash(git show *), Bash(git bisect *), Bash(git worktree *), Bash(git apply *), Bash(git rev-parse *), Bash(git status *)
---

# Correggere un bug

Sintomo: `$ARGUMENTS`.

## Regole di ferro
```
Nessuna correzione senza la causa.
Nessuna correzione senza un test che fallisce prima, per quella causa.
Nessun "fatto" senza l'output fresco del comando che lo prova.
```
Violare la lettera di queste regole è violarne lo spirito.

| Scusa | Realtà |
|---|---|
| "È ovvio, lo correggo e basta" | Se è ovvio, la causa la scrivi in una riga e il test in dieci minuti. Se non riesci, non era ovvio |
| "Il test lo scrivo dopo" | Un test scritto dopo passa al primo colpo e non dimostra niente. Rimetti il bug (vedi passo 5) e guardalo fallire |
| "Allungo il timeout, ogni tanto è lento" | Un timeout più lungo nasconde la causa: la condizione da attendere, il deadlock, il test che inquina lo stato. Sotto carico vitest usa già `maxWorkers` al 50 %; con altri agenti in parallelo lancialo con `--maxWorkers=2`. Unica eccezione: i 15 s globali di `src/test/setup.js` durante la convivenza EUI/Mantine, documentati lì |
| "Già che ci sono sistemo anche questo" | Una correzione per volta. Il resto va nel report, come rilievo separato |
| "Il test era sbagliato, lo adeguo" | Lo cambi solo dimostrando, con la regola o la specifica, che l'atteso era sbagliato. Altrimenti il bug è nel codice |
| "Dovrebbe funzionare" | "Dovrebbe", "probabilmente" e "sembra" non sono una verifica. Lancia il comando e leggi l'output |

## 1. Riproduci
- Leggi l'errore e lo stack trace **per intero**, non la prima riga.
- Riproducilo con il comando più piccolo che lo mostra, sempre in un progetto compose tuo:
  - backend: `docker compose -p oilmill-<nome>-test --profile test run --rm backend-test pytest -q -p no:cacheprovider -x <file>::<test>`;
  - web-ui: `npm run -w apps/web-ui test -- --run <file> -t "<nome del test>"`;
  - E2E: `flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-<nome>-e2e dev/e2e/run.sh tests/e2e/<spec>.js --grep "<titolo>"`.
- Se non si riproduce in modo affidabile, il primo lavoro è renderlo riproducibile. Le cause più comuni:
  - l'orologio: data reale, mezzanotte Europe/Rome, campagna al 1/7;
  - l'ordine dei test: un test che inquina lo stato. Bisezione: esegui la metà dei file prima di quello rosso, poi la metà della metà;
  - la concorrenza: due transazioni. Riproducila con `oilmill/tests/lock_helpers.interleave()`, non con uno `sleep`;
  - i dati del seed E2E.

## 2. Trova la causa, non il punto in cui esplode
- Risali la catena delle chiamate fino a dove **nasce** il valore sbagliato: il float che diventa importo, la data UTC che diventa "oggi", il lock preso nell'ordine sbagliato (`docs/specs/amministrazione-sian-pacchetti.md` §1.4), il campo che il serializer lascia scrivere. Correggi lì.
- Cerca codice simile che funziona e confrontalo riga per riga, comprese le differenze che "non possono contare".
- Una regressione con un commit buono noto si cerca con `git bisect`, **in un worktree temporaneo**. Nel checkout di lavoro bisect si porterebbe dietro le modifiche non committate a ogni passo, e sui commit vecchi sparirebbero anche i file di `.claude/`, guardia compresa.
  ```bash
  git worktree add --detach /tmp/bisect-<nome> <commit-rotto> && cd /tmp/bisect-<nome>
  git bisect start <commit-rotto> <commit-buono>
  # pytest: 0 = buono, 1 = cattivo; 2-5 (interrotto, errore, uso, nessun test) = salta (125)
  git bisect run sh -c 'docker compose -p oilmill-bisect-<nome> --profile test run --rm -T backend-test pytest -q -p no:cacheprovider -x <file>::<test>; s=$?; [ $s -le 1 ] && exit $s || exit 125'
  git bisect reset && cd - && git worktree remove --force /tmp/bisect-<nome>
  docker compose -p oilmill-bisect-<nome> --profile test down -v --remove-orphans
  ```
- Scrivi l'ipotesi in una riga: "X è la causa perché Y". Cambia una variabile alla volta. Se l'ipotesi cade, scrivine un'altra: non sovrapporre correzioni.

## 3. Scrivi il test che fallisce
- Prima del corpo del test, nomina la modifica di produzione che lo fa fallire: è la causa del passo 2.
- Un solo comportamento per test, con il nome che lo descrive ("rifiuta lo storno di un lotto con DDT emesso").
- Valori attesi **letterali**, ricavati a mano: `Decimal("12.345")`, `"1.234,50 €"`. Mai calcolati con il codice sotto test.
- Asserisci l'effetto osservabile (status, corpo, riga nel DB, evento, audit), mai il mock.
- Backend: pytest-django e factory_boy su Postgres. Per gli `on_commit` usa `django_capture_on_commit_callbacks(execute=True)`; per i lock, `transaction=True` e `interleave()`.
- Lancialo e **guardalo fallire per il motivo giusto**: un errore di import o di setup non conta.

## 4. Correggi
- Una sola modifica, nel punto della causa, la più piccola che fa passare il test.
- Rispetta le invarianti di `CLAUDE.md`: Decimal, `localdate`, lock e `on_commit`, audit, dati personali.
- Lancia il test: verde. Poi i test del modulo e dei chiamanti.

## 5. Dimostra il ciclo rosso → verde
Se il test l'hai scritto dopo la correzione, rimetti il bug e guarda il test fallire:
```bash
git diff -- <file di produzione> > /tmp/fix-<nome>.patch
git apply -R /tmp/fix-<nome>.patch     # il bug torna: il test deve fallire
# ... lancia il test ...
git apply /tmp/fix-<nome>.patch        # la correzione torna: il test deve passare
git diff --stat                        # controlla che sia tutto come prima
```
Non usare `git stash`: lo stack degli stash è condiviso con le altre sessioni.

## 6. Verifica fresca
- La suite dell'area con la skill `/verifica`, e gli E2E del flusso se il bug era visibile nella UI.
- Riporta i numeri dell'output, non un riassunto.

## Quando fermarsi
- **Tre correzioni fallite sullo stesso bug**: fermati. Il problema è nel disegno o nella specifica, non nella riga. Scrivi cosa hai provato, cosa hai escluso e perché, e chiedi a chi coordina.
- La correzione richiede di cambiare un contratto API, una migrazione o una dipendenza: fermati e chiedi.
- "Nessuna causa trovata" va scritto con l'elenco di cosa hai indagato. Quasi sempre l'indagine era incompleta.

## Report
In ordine:
1. causa in una riga, con `file:line`;
2. il test di regressione, con l'output rosso e poi verde;
3. la correzione (`file:line`);
4. la verifica, con i numeri;
5. rilievi separati trovati per strada, non corretti.

Chiudi con lo stato `FATTO`, `FATTO_CON_DUBBI`, `BLOCCATO` o `SERVE_CONTESTO`.
