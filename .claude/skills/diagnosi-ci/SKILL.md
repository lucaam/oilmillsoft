---
name: diagnosi-ci
description: "Diagnosi dei run rossi di GitHub Actions di OilMillSoft (lucaam/oilmillsoft): job e step falliti, log dall'API, classificazione della causa, riproduzione in locale con le regole della macchina. Usala quando un job della CI, della release o una PR di Renovate è rosso, quando i job falliscono da giorni, o prima di correggere un workflow."
argument-hint: "[--branch <b> | --pr <n> | --run <id>]"
allowed-tools: Bash(bash .claude/skills/diagnosi-ci/scripts/diagnosi_ci.sh *), Bash(gh run list *), Bash(gh run view *), Bash(gh pr checks *), Bash(gh pr view *), Bash(gh api repos/lucaam/oilmillsoft/*), Bash(git log *), Bash(git show *), Read, Grep, Glob
---

# Diagnosi della CI

Obiettivo: `$ARGUMENTS` (senza argomenti: gli ultimi run di `main`).

Questa skill è in sola lettura: non rilancia, non cancella, non modifica workflow. Le correzioni le fa l'agente `ci-github-actions`, oppure, se il rosso è un test, l'agente dell'area con la skill `correggi-bug`.

## 1. Fotografa i run rossi
```bash
bash .claude/skills/diagnosi-ci/scripts/diagnosi_ci.sh [--branch <b> | --pr <n> | --run <id>] [--lines 60]
```
Per ogni run fallito lo script stampa i job e gli step falliti, e le righe del log prima del primo `##[error]`. Il log viene dall'API (`actions/jobs/<id>/logs`), perché `gh run view --log-failed` a volte non stampa niente. Un run fallito senza job falliti è un errore del workflow prima dei job: lo script ne mostra le annotazioni.

## 2. Classifica la causa
| Classe | Segni | Chi corregge |
|---|---|---|
| **Workflow** | errore di sintassi, `startup_failure`, permesso mancante (`Resource not accessible by integration`), action o versione inesistente, output o `needs` sbagliati | `ci-github-actions` |
| **Ambiente del runner** | strumento assente o di versione diversa, privilegi di Docker o buildx (`--allow=network.host`), disco pieno, servizio (Postgres, Redis) non pronto, rete | `ci-github-actions` |
| **Test** | un test che fallisce con un messaggio di asserzione o un'eccezione dell'app | l'agente dell'area con `correggi-bug` |
| **Instabile** | passa al rilancio senza modifiche, timeout, ordine dei test | `correggi-bug`: trova la causa, non aggiungere retry |
| **Dipendenza** | rosso solo nella PR di Renovate, cambio di major, API rimossa | `renovate-deps` |
| **Release** | job di `release.yml` (versione, immagini, firma, chart) | `release-helm` |

Prima di classificare un test come instabile cerca lo stesso test negli ultimi run (`gh run list --workflow ci.yml --limit 20`). Lo stesso rosso su commit diversi è un bug, non instabilità.

## 3. Riproduci in locale, con le regole della macchina
- Lo stesso comando del job, letto da `.github/workflows/<file>.yml`, con le versioni che il workflow fissa.
- Backend con un progetto compose tuo (`-p oilmill-<nome>-test`), mai `oilmillsoft`. Suite complete sotto `flock /tmp/oilmill-suite.lock`, E2E sotto `flock /tmp/oilmill-e2e.lock`.
- Se in locale passa e in CI no, cerca la differenza dell'ambiente prima di toccare il codice: versioni di Python, Node, Docker e compose; variabili; servizi; `CI=true`; locale e fuso; utente; percorsi.

## 4. Riporta
Per ogni run:
- workflow, job, step, commit e URL;
- classe e causa in una riga, con la riga del log che la prova;
- se l'hai riprodotto in locale, e come;
- chi deve correggere e con quale modifica;
- da quanti run il rosso si ripete.

Chiudi con lo stato `FATTO`, `FATTO_CON_DUBBI`, `BLOCCATO` o `SERVE_CONTESTO`.

## Esempio vero (2026-12-30)
Il job notturno "E2E (Playwright on the isolated compose stack)" fallisce nello step che avvia lo stack, con `additional privileges requested: pass "--allow=network.host" to grant requested privileges`: la build compose usa `network: host` (`backend-test` in `docker-compose.yml`), e il buildx bake recente dei runner lo rifiuta senza il permesso esplicito. Classe: ambiente del runner. Correzione nel workflow o nella build, non nei test.
