# Agenti e skill di OilMillSoft

Indice degli agenti (`.claude/agents/`) e delle skill (`.claude/skills/`) del progetto, con i flussi di lavoro in cui si usano. Le regole del codice restano in [CLAUDE.md](../CLAUDE.md).

- **Skill**: il sapere (metodo, cataloghi, checklist, script). Si invoca con `/nome`, oppure Claude la carica da sola quando la richiesta corrisponde alla sua descrizione.
- **Agente**: un ruolo con i propri strumenti e un contesto separato. Precarica le skill del suo campo `skills:`, così la regola sta in un solo posto e gli agenti la condividono.

## Agenti

| Agente | Scrive | Skill precaricate | Quando |
|---|---|---|---|
| `esperto-frantoio` | no | — | prima del codice normativo o di dominio (parere con fonti); rivede il dominio di un'implementazione |
| `backend-django` | sì | — | funzioni nuove nel backend, sezioni verticali |
| `refactor-backend` | sì | `refactor-sicuro`, `contratto-api`, `caccia-slop` | pulizie e refactoring del backend a comportamento invariato |
| `cacciatore-slop-backend` | no | `caccia-slop` | misura e report dello slop del backend, prima di una pulizia |
| `frontend-mantine` | sì | — | funzioni nuove nella web-ui (Mantine, `src/ui/`) |
| `refactor-frontend` | sì | `refactor-sicuro`, `caccia-slop` | refactoring della web-ui a comportamento invariato: duplicati, slop, componenti troppo grandi, aggiornamenti di libreria |
| `cacciatore-slop-frontend` | no | `caccia-slop` | misura e report dello slop della web-ui |
| `revisore-ux` | no | `revisione-ux`, `cattura-pagine` | UX e accessibilità su desktop, tablet e telefono |
| `e2e-playwright` | sì (`tests/e2e` e il seed E2E: `oilmill_dev/seeding.py`, `test_seeding.py`) | — | scrivere, correggere ed eseguire gli E2E |
| `revisore` | no | `contratto-api`, `mutazioni` | review di ogni diff (modalità funzione o refactor) |
| `revisore-sicurezza` | no | `contratto-api` | sicurezza e privacy del backend (OWASP API Top 10 sulle superfici del progetto), prima di un rilascio o su diff che toccano endpoint pubblici, auth, permessi o file |
| `verificatore-manuale` | no | `verifica-manuale` | il manuale corrisponde al codice e a `STILE.md` |
| `pwa-notifiche` | sì | `pwa` | PWA installabile, service worker, Web Push, HTTPS sulla LAN (specifica su `feat/pwa`) |
| `ci-github-actions` | sì (`.github/workflows`, tranne `release.yml`) | `diagnosi-ci`, `flusso-pr` | CI rossa, workflow mancanti o da rivedere: SHA fissati, permessi minimi, cache, servizi, sharding di pytest, E2E notturni, actionlint e zizmor |
| `release-helm` | sì (`release.yml`, `release-dry-run.yml`, `scripts/release`, `charts/oilmillsoft`) | `diagnosi-ci`, `flusso-pr` | versione dai titoli (`version.py`), immagini GHCR multi-arch firmate e attestate, chart OCI, dry run, formato Flux del cluster, rollback |
| `renovate-deps` | sì (`renovate.json`) | `diagnosi-ci`, `flusso-pr` | configurazione di Renovate, automerge, triage delle PR di Renovate rosse e degli alert di sicurezza |
| `redattore-manuale` | sì (solo `docs/manuale`) | `verifica-manuale` | scrivere pagine del manuale utente |

## Skill

| Skill | Cosa fa | Script |
|---|---|---|
| `/verifica` | ruff, migrazioni e pytest su Postgres in un progetto compose del worktree, ingestion, lint, vitest e build | — |
| `/e2e` | Playwright sullo stack isolato, sotto `flock /tmp/oilmill-e2e.lock` | `dev/e2e/run.sh` |
| `/caccia-slop` | misura e report dello slop, cataloghi B1-B8 (backend) e F1-F11 (frontend) | `duplicati_ast.py`, `vulture_whitelist.py`, `misura_backend.sh`, `misura_frontend.sh`, `test_subj.mjs` |
| `/refactor-sicuro` | metodo del refactoring: caratterizzazione, contratto congelato, passi piccoli, commit di struttura separati | — |
| `/contratto-api` | fotografia del contratto API (URL, metodi, permessi, serializer, `code` d'errore) e confronto tra base e testa | `contratto_api.py` |
| `/mutazioni` | dimostra che un test sospetto può fallire, con mutazioni manuali mirate | — |
| `/cattura-pagine` | screenshot di route per ruolo e viewport dallo stack E2E | `genera_spec.mjs` |
| `/revisione-ux` | checklist UX e accessibilità per pagina, con catture | — |
| `/verifica-manuale` | etichette, route, variabili, comandi e stile del manuale contro il codice | `verifica_manuale.mjs` |
| `/screenshot-manuale` | screenshot del manuale dai commenti `<!-- screenshot: ... -->` | `elenco_screenshot.mjs` |
| `/ondata` | orchestrazione di più agenti in parallelo e integrazione dei loro branch | `merge_locale.mjs` |
| `/revisione` | revisione con più revisori e verifica avversa dei rilievi | — |
| `/diagnosi-ci` | job rossi di GitHub Actions: job e step falliti, log dall'API, classe della causa, riproduzione in locale | `diagnosi_ci.sh` |
| `/flusso-pr` | ruleset di `main`, tag `v*` immutabili, titoli Conventional Commits che decidono la release, attribuzioni, controlli | — |
| `/pwa` | audit di installabilità della PWA su uno stack HTTPS (cache, manifest e icone, denylist del service worker, chiave VAPID) e controlli sul sorgente | `pwa-audit.sh` |
| `/correggi-bug` | bug o test rosso: causa, test che fallisce prima, correzione, ciclo rosso → verde dimostrato, verifica | — |

## Flussi

**Funzione nuova**
1. `esperto-frantoio`, se la funzione è normativa.
2. `backend-django` e `frontend-mantine`, nella stessa sezione verticale.
3. `e2e-playwright`.
4. `/verifica`, poi `revisore` in modalità funzione.
5. Commit.

**Pulizia o refactoring del backend**
1. `cacciatore-slop-backend` produce il report con le misure.
2. `refactor-backend` lavora per gruppi del report, con `contratto-api` prima e dopo.
3. `/verifica`, poi `revisore` in modalità refactor.

**Refactoring di un'area del frontend** (anche un aggiornamento di libreria)
1. `cacciatore-slop-frontend` e `revisore-ux` danno la fotografia di partenza.
2. `refactor-frontend`.
3. `/e2e` della pagina.
4. `revisore-ux` sulla pagina rifattorizzata, poi `revisore` in modalità refactor.

**Manuale**
1. `redattore-manuale`, un agente per cartella.
2. `verificatore-manuale`.
3. `/screenshot-manuale`, solo quando il redesign è stabile.

**Bug o test rosso**: `/correggi-bug` (causa, test che fallisce prima, una correzione, ciclo rosso → verde dimostrato).

**Prima di un rilascio** (`release/produzione`)
1. `/revisione` sull'intervallo dall'ultimo rilascio, più `revisore-sicurezza` sull'intero backend.
2. `/verifica` completa ed E2E completi sul commit di rilascio.
3. `verificatore-manuale` con `--codice` puntato al commit di rilascio, per allineare il manuale.

**Ondata con più agenti**: `/ondata` per i brief, i worktree e l'integrazione; `/revisione` a fine pacchetto e a fine ondata.

## Usarli in una sessione già aperta o in un worktree
- Il 2026-12-28, dopo il fast-forward di `main`, le sessioni già aperte sul checkout principale hanno visto subito sia gli agenti nuovi sia le skill nuove.
- Se in una sessione un agente non compare tra i tipi disponibili, usa `general-purpose` con il brief "Leggi `.claude/agents/<nome>.md` e le skill elencate nel suo campo `skills:`, e seguili". Per una skill che manca, chiedi di leggere `.claude/skills/<nome>/SKILL.md` e seguirlo.
- Una sessione che lavora in un worktree (`.claude/worktrees/<nome>`) carica la copia di `.claude/` del suo branch. Per avere questi agenti, il branch deve contenere il commit che li introduce (merge da `main`).
- I subagenti lanciati con `isolation: "worktree"` usano agenti e skill del checkout principale.

## Regole comuni a tutti gli agenti
- **Guardia**: gli agenti con Bash hanno un hook (`.claude/hooks/guardia_bash.py`) che blocca `docker compose` senza `-p` o con `-p oilmillsoft`, i comandi sui container e sui volumi `oilmillsoft`, `git push` e `gh pr create/merge`, gli E2E senza `flock` o senza un `E2E_PROJECT` proprio, e le suite complete senza il lock. Autoverifica: `python3 .claude/hooks/guardia_bash.py --prova`. Gli hook di un agente di progetto girano solo se la cartella è fidata (dialogo di fiducia del workspace). La guardia non vale per la sessione principale.
- **Due lock per la macchina** (8 core). Gli E2E girano uno alla volta sotto `flock /tmp/oilmill-e2e.lock`. Le suite complete (pytest del backend, vitest completo con `--maxWorkers=2`) girano una alla volta sotto `flock /tmp/oilmill-suite.lock`. Insieme girano al massimo un E2E e una suite. Mentre si itera, solo test mirati, senza lock.
- **Mai** il progetto compose `oilmillsoft`, cioè `docker compose` senza `-p`: è lo stack di sviluppo del titolare. I test girano con `-p oilmill-<nome>-test`, gli E2E con `E2E_PROJECT=oilmill-<nome>-e2e` sotto `flock /tmp/oilmill-e2e.lock`.
- Gli agenti che scrivono lavorano nel proprio ambito. Si fermano, invece di procedere, se devono toccare un file fuori ambito, cambiare un contratto, aggiungere una dipendenza o una migrazione non prevista.
- Ogni agente chiude il report con uno stato: `FATTO`, `FATTO_CON_DUBBI`, `BLOCCATO` o `SERVE_CONTESTO`.
- Commit con l'identità del repository; nessun push né PR senza l'autorizzazione esplicita del titolare.
- **GitHub** (dal 30/12/2026, repository pubblico): su `main` si entra solo con una PR squash, a storia lineare e con i controlli richiesti verdi; i tag `v*` sono immutabili; il titolo della PR, in Conventional Commits, decide la release; una sezione `## Novità` nel corpo (1-3 righe in italiano per l'utente, facoltativa) diventa l'annuncio della versione nell'app. Dettagli nella skill `/flusso-pr`. Niente segreti, dati personali o dump nel repository.

## Misure di partenza (`3d385a0`)
Prese con gli script di `caccia-slop` e `contratto-api` al commit di partenza della riscrittura, per confrontare prima e dopo.

| Area | Misura | Valore |
|---|---|---|
| backend | righe di commento e docstring | 11.194 su 64.968 non vuote (17,2 %), 1.146 che citano ondate o pacchetti |
| backend | `except Exception`, classi `*Error`, `_error` | 34, 32, 20 |
| backend | duplicati (`--normalizza --stringhe --classi`) | 31 gruppi di funzioni (217 righe), 16 gruppi di classi (uno con 15 classi d'errore) |
| backend | codice morto (pipeline vulture) | 29 senza usi, 16 usati solo dai test |
| backend | contratto API | 557 URL, 711 coppie URL-metodo, 3 rotte websocket, 716 `code` d'errore |
| frontend | callout fatti a mano | 279 `danger`, 43 `success` |
| frontend | stili per componente | 256 `TOUCH_TARGET`, 28 `touchCss`, 454 prop `css=`, 126 `style={{` |
| frontend | commenti con la storia | 716 righe nei sorgenti, 190 nei test; 56 chiavi `_owner` |
| frontend | migrazione | 239 file con import `@elastic/eui`, 0 con `@mantine/*` |
| frontend | `data-test-subj` | 2.764 definizioni statiche, 538 prefissi dinamici, 11.159 usi in 164 file |

## Fonti
Gli agenti e le skill adattano, senza copiarli, metodi e regole di progetti open source e di guide pubbliche:

| Fonte | Licenza | Cosa ne viene |
|---|---|---|
| [obra/superpowers](https://github.com/obra/superpowers) | MIT | regole di ferro con le tabelle delle scuse, test che devono fallire prima, verifica prima di dichiarare finito, debug dalla causa |
| [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 | scrittura delle skill (descrizioni, file di riferimento), anti-slop dell'interfaccia (frontend-design) |
| [anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official) | Apache-2.0 | review con verifica separata di ogni rilievo, elenco di ciò che non va segnalato |
| [MrZoyo/deslop-GPT](https://github.com/MrZoyo/deslop-GPT) | MIT | catalogo dello slop con evidenza necessaria, falsi positivi e confidenza |
| [microsoft/playwright](https://github.com/microsoft/playwright), agenti planner/generator/healer | Apache-2.0 | regole dei locator e delle attese; il divieto di riscrivere gli attesi per avere il verde |
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 | UI dei gestionali: tutti gli stati di ogni componente, niente "card soup" |
| [wshobson/agents](https://github.com/wshobson/agents), [VoltAgent/awesome-claude-code-subagents](https://github.com/VoltAgent/awesome-claude-code-subagents) | MIT | struttura degli agenti di review; anche esempi di riempitivo da evitare |
| Google Engineering Practices | CC BY 3.0 | standard della review |
| Diátaxis, Google developer documentation style guide | licenza da verificare / CC BY 4.0 | tipi di pagina e stile del manuale |
| HackSoft Django Styleguide, documentazione di Django, DRF e React, OWASP API Security Top 10 2023 | MIT / BSD / CC BY-SA | servizi e view sottili, transazioni e lock, permessi per oggetto, effetti React |
| WCAG 2.2, euristiche di Nielsen | W3C / pubblico | checklist UX e accessibilità |
| Fowler (*Refactoring*), Feathers (*Working Effectively with Legacy Code*), Beck (*Tidy First?*) | libri | passi del refactoring, test di caratterizzazione, struttura separata dal comportamento |

Le ricerche complete, con le regole sorgente per sorgente, stanno fuori dal repository in `~/oilmillsoft-notes/agenti-skill/`.
