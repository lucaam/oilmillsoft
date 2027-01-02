---
name: flusso-pr
description: "Regole del flusso di branch, commit e pull request di OilMillSoft su GitHub dal 30/12/2026: ruleset di main (solo PR squash, storia lineare), tag v* immutabili, titoli Conventional Commits che decidono la release, attribuzioni, controlli richiesti. Usala prima di creare un branch per una PR, scrivere il titolo di una PR, aprirla o seguirne i controlli."
argument-hint: "[titolo della PR]"
allowed-tools: Bash(git status *), Bash(git log *), Bash(git diff *), Bash(git rev-parse *), Bash(git fetch *), Bash(gh pr view *), Bash(gh pr checks *), Bash(gh pr list *), Bash(gh api repos/lucaam/oilmillsoft/rulesets*)
---

# Flusso delle pull request

Dal 30/12/2026 il repository `lucaam/oilmillsoft` è pubblico e `main` ha un ruleset. Verificalo con:
```bash
gh api repos/lucaam/oilmillsoft/rulesets --jq '.[] | "\(.name) \(.target) \(.enforcement)"'
```

## Regole del repository
- **main**:
  - niente push diretti: si entra solo con una pull request, unita con **squash**;
  - storia lineare;
  - controlli richiesti verdi (14 il 30/12/2026, elencati nell'agente `ci-github-actions`, comando per rileggerli lì). I loro nomi sono i nomi dei job di `ci.yml`, `pr-title.yml` e `release-dry-run.yml`: rinominare un job vuol dire cambiare il ruleset, e il ruleset lo cambia solo il titolare.
- **Tag `v*` immutabili**: non si cancella, non si sposta e non si ricrea il tag di una release pubblicata. Per correggere una release se ne fa una nuova.
- **Titolo della PR**: è in Conventional Commits, diventa il messaggio dello squash su `main` e decide la release:

  | Tipo | Effetto |
  |---|---|
  | `feat` | minor |
  | `fix`, `perf`, `revert`, `fix(deps)`, `build(deps)` | patch |
  | `!` o `BREAKING CHANGE:` nel corpo | major |
  | `ci`, `build`, `docs`, `chore`, `test`, `refactor`, `style` | nessuna release |

  Il tipo descrive l'effetto per chi usa il programma: un cambio della CI è `ci:` anche se tocca molti file. La regola esatta è in `RELEASE.md`, e la applica `scripts/release/version.py` (prima della 1.0.0 un cambiamento incompatibile vale minor). Per mettere più PR in un solo rilascio scrivi `[skip ci]` nella descrizione dello squash di tutte tranne l'ultima.
- **Commit**: Conventional Commits, in inglese, con l'identità del repository: `Luca <21973580+lucaam@users.noreply.github.com>`, l'indirizzo anonimo di GitHub (`git config user.email`). Mai un indirizzo email personale. L'ultima riga è `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Corpo della PR**: cosa cambia e perché, come è stato verificato, controlli richiesti toccati. L'ultima riga è `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- **Sezione `## Novità`** nel corpo, per le PR che cambiano qualcosa per chi usa il gestionale. Lo squash copia il corpo nel commit (`squash_merge_commit_message: PR_BODY`), e la release la legge dalla storia di git per annunciare la versione nell'app (`docs/specs/novita-versioni.md` §2). Le regole:
  ```markdown
  ## Novità
  - Nel menu utente si vede la versione del gestionale.
  - Le email degli avvisi dicono che serve il PIN della ricevuta.
  ```
  - in italiano e scritta per l'utente: cosa può fare o cosa vede di diverso;
  - da una a tre righe, al massimo 160 caratteri ciascuna, in testo semplice: niente `**`, backtick o link;
  - niente gergo delle PR, inglese, nomi di file, codici d'errore né dati personali;
  - facoltativa: si omette quando per l'utente non cambia niente (test, CI, refactoring, correzioni invisibili, come questi file di `.claude/`);
  - la scrive chi apre la PR. Per le PR delle altre sessioni la scrive l'integratore, che le apre.
- **Repository pubblico**: niente segreti, dati personali, dump, file dei clienti, URL interni né nomi di host della LAN, nel codice come nei messaggi.

## Procedura
1. **Branch dal remoto aggiornato**: `git fetch origin && git checkout -b <tipo>/<argomento> origin/main`. Il tipo del branch è come quello del commit: `ci/`, `fix/`, `feat/`, `docs/`, `build/`, `chore/`. Il `main` locale può non coincidere con `origin/main`, perché sul remoto si entra con squash.
2. **Commit piccoli**, ognuno verificato (skill `/verifica`, e in più i controlli del pacchetto: `actionlint`, `helm lint`...).
3. **Push del branch e apertura della PR**: solo con l'autorizzazione del titolare. La guardia degli agenti (`.claude/hooks/guardia_bash.py`) blocca `git push`, `gh pr create` e `gh pr merge`, quindi questi passi li fa la sessione principale, dopo il consenso:
   ```bash
   git push -u origin <branch>
   gh pr create --base main --head <branch> --title "<tipo>(<area>): <cosa>" --body-file <file>   # con ## Novità se cambia qualcosa per l'utente
   ```
4. **Controlli**: `gh pr checks <n> --watch`. Un controllo rosso si diagnostica con la skill `/diagnosi-ci`, non si rilancia alla cieca.
5. **Merge**: non lo fa chi ha aperto la PR. La unisce l'integratore (o il titolare) dopo la review, con squash.
6. **Dopo il merge**: `git fetch origin` e riparti da `origin/main` per il lavoro successivo. Non riusare il branch unito.

## Non fare
- Push, force-push o reset di `main`, `dev`, `release/*` o di branch altrui.
- Tag a mano, o modifiche a un tag `v*`.
- `--admin` o il bypass del ruleset per unire una PR rossa.
- Un titolo che finge un tipo per ottenere o evitare una release (`fix:` per una funzione nuova, `chore:` per una correzione).
