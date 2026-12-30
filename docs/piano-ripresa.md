# Piano di ripresa (aggiornato al 30/12/2026, v0.1.9 in UAT)

Questo documento serve a riprendere il lavoro su un altro PC, con o senza Claude Code. È scritto per il titolare e per le sessioni di Claude che riprendono il lavoro. Raccoglie:
- lo stato del progetto;
- l'installazione da zero;
- le regole e le decisioni del titolare, e le scelte provvisorie da fargli confermare;
- il lavoro che resta e le domande per il titolare.

La storia delle versioni precedenti di questo piano sta in git.

Parole usate spesso:
- **pacchetto**: una parte del lavoro affidata a un agente di Claude, su un branch suo;
- **integratore**: la sessione che apre e unisce le PR su `main` e lancia le verifiche (fino al 30/12 fondeva i branch in `release/produzione`);
- **PR**: una pull request su GitHub; **release**: una versione pubblicata (`vX.Y.Z`), con immagini e chart;
- **UAT**: l'installazione di prova nel cluster del titolare, prima della produzione vera;
- **ondata**: un blocco di lavoro diviso in pacchetti, svolti in parallelo da più agenti;
- **checkpoint**: una consegna intermedia verificata della sessione che riscrive l'interfaccia;
- **seguiti**: le correzioni del backend rimaste dopo i pacchetti;
- **slop**: codice, commenti e test che costano lettura senza dare informazione;
- **E2E**: test che usano l'app dal browser, come un utente;
- **suite**: tutti i test di una parte (backend o interfaccia);
- **parere di dominio**: l'analisi normativa e di dominio, con le fonti, scritta dall'agente `esperto-frantoio` prima del codice o prima di un rilascio;
- **ADMINS**: superuser e amministratori; **STAFF**: superuser, amministratori e ufficio.

Gli altri documenti di riferimento:
- [CLAUDE.md](../CLAUDE.md): mappa del codice, comandi, invarianti;
- [ROADMAP.md](ROADMAP.md): fasi e normativa;
- [development-guidelines.md](development-guidelines.md): regole di sviluppo;
- [go-live.md](go-live.md): messa in produzione, backup, aggiornamenti;
- [analisi-funzionale/README.md](analisi-funzionale/README.md): che cosa fa il gestionale, un lavoro del frantoio alla volta;
- [manuale/](manuale/): il manuale utente;
- [.claude/README.md](../.claude/README.md): agenti e skill di Claude Code;
- [specs/](specs/): specifiche e pareri di dominio.

## 1. Stato al 30/12/2026 sera

### Repository e versioni
- Il repository `lucaam/oilmillsoft` su GitHub è **pubblico** dal 30/12. `main` è a `e95aa83e`, cioè la release **v0.1.9**. Non ci sono più branch locali da pubblicare. Il branch di integrazione `release/produzione` si è fermato al primo push (`ef943bde`) e non si usa più.
- **Regole di `main`** (ruleset di GitHub):
  - si entra solo con una PR unita con squash, con storia lineare;
  - 21 controlli obbligatori, più la regola del code scanning: una PR non passa con errori di CodeQL, Semgrep, Trivy o Hadolint, né con avvisi di sicurezza high o superiori.
- I tag `v*` sono immutabili (ruleset «release tags»).
- **Release automatiche** ([RELEASE.md](../RELEASE.md)):
  - ogni PR fusa con un titolo `fix` o `feat` produce una versione: dalla v0.1.0 alla v0.1.9 il 30/12;
  - ogni versione pubblica tre immagini su GHCR (backend, web, ingestion; amd64 e arm64), firmate con cosign e attestate, e il chart Helm OCI con la stessa versione.
- **Documentazione online** (GitHub Pages): <https://lucaam.github.io/oilmillsoft/> e il manuale su <https://lucaam.github.io/oilmillsoft/manuale/>.
- **Licenza**: PolyForm Noncommercial 1.0.0 ([LICENSE.md](../LICENSE.md)).
- **Renovate** è installato. I major del runtime e React 19 con Mantine 9 sono upgrade pianificati: Renovate non li propone come aggiornamenti.
- **Analisi statica** su ogni PR: CodeQL, Semgrep CE, Trivy, Hadolint, Dependency review; OpenSSF Scorecard su `main`. Le segnalazioni di sicurezza seguono [SECURITY.md](../SECURITY.md).
- **UAT** nel cluster Kubernetes del titolare, gestito con Flux da un'altra sessione («Upgrade versioni app e Immich»):
  - indirizzo `https://oilmillsoft.${DOMAIN}`: il dominio vero non si scrive nel repository pubblico;
  - versione v0.1.9, migrazioni fino alla `0159`;
  - accesso con Authentik (OIDC): il primo accesso, con il primo utente, è fatto;
  - database CNPG con Postgres 16, HSTS;
  - guida all'installazione: [docs/deploy/kubernetes.md](deploy/kubernetes.md).

| Branch | Contenuto | Stato |
|---|---|---|
| `main` su GitHub | tutto il lavoro, v0.1.9 | `e95aa83e` |
| `docs/piano-ripresa-uat` | questo aggiornamento | PR da aprire |
| i branch delle PR già unite | uno per PR, sul remoto | contenuti in `main` |
| i branch locali storici (`fase-*`, `refactor/*`, `feat/*`, `fix/*`, `docs/*`, `release/produzione`, `dev`…) | storici dei pacchetti | il loro lavoro è in `main` |

La storia è stata riscritta e pubblicata con un force push il 25/11, con un solo autore e senza l'indirizzo di lavoro precedente. Un clone fatto prima del 25/11 va rifatto. Dal 30/12 i commit usano l'indirizzo anonimo di GitHub (§3). Quelli già pubblicati conservano l'indirizzo di prima: la storia di `main` non si riscrive.

### Stack di sviluppo del titolare
- È lo stack locale (`docker compose` senza `-p`), non la UAT. Il backend gira ancora con il codice del 29/12 (`1ac3c400`), senza le migrazioni `0147`-`0159`.
- Il 29/12 la sessione dell'interfaccia l'ha ricostruito su richiesta del titolare (`22deafea`), poi l'ha riavviato su `1ac3c400` senza un nuovo OK. Da allora nessuno lo tocca.
- Non è più il riferimento: lo è la UAT. Si riallinea alla chiusura dell'ondata in corso (§3, decisione sulla domanda 63), dalla radice del checkout principale su `main` aggiornato: `docker compose up -d --build`.

### Lavoro concluso

**Novembre 2026**: le fasi 1-5 della [ROADMAP.md](ROADMAP.md). Il piano della fase 2 è in [specs/fase-2-piano.md](specs/fase-2-piano.md). I pareri di dominio, scritti prima del codice, sono in [specs/](specs/).

| Periodo | Contenuto |
|---|---|
| Fase 1 (11-12/11) | Stabilizzazione in 24 passi: sicurezza, permessi per ruolo, privacy, partita con N pesate, campagna e contatori, coda, ricavi in decimali esatti, stack di produzione, backup, runbook. |
| Fase 2 (12-25/11) | Tabellone della coda, pesate, clienti, tabelle uniformi, lavoro senza rete con una coda di invio, accesso SSO di sviluppo, simulatori. Provenienza, listino e addebiti, ricevuta con QR e PIN, statistiche, modelli degli avvisi. Autoconsumo e fascicolo, consegna, molenda e giacenze, crediti e incassi, riconciliazione, portale del cliente, solleciti. Confezionamento con lotto e DDT, registro SIAN con bozze, revisione e conferma a quattro occhi, nocciolino. |
| Fasi 3 e 4 (25-26/11) | Archivio protetto dei file, qualità (analisi, classificazione, «estratto a freddo»), sansa, acque di vegetazione e spandimento, fattura elettronica con invio manuale e ricevute SdI, documenti del registratore telematico (inseriti a mano), HACCP leggero. |
| Fase 5 (26-27/11) | Conto proprio (acquisti di olive e di olio, vendita di sfuso, autofatture), prenotazione della molitura, prodotto finito ed etichette, vendita al banco, cooperativa. |

**Dicembre 2026** (28-30/12, rilascio di produzione):
- **Interfaccia nuova** su Mantine 8, con il design system in `apps/web-ui/src/ui/`. Elastic UI è stata tolta. Undici checkpoint sono nella release:
  - fino al 4: la riscrittura di tutte le pagine;
  - 5: rifiniture (niente codici grezzi, date leggibili, tabelle comuni, annulla uniforme, virgola nei decimali) e l'interfaccia dei 64 seguiti (P18-P21);
  - 6: i difetti trovati scrivendo il manuale (P23);
  - 7: la palette nuova;
  - 8: l'interfaccia delle correzioni dell'analisi e dei seguiti delle acque (P22, P24);
  - 9-11: la linea della partita prenotata, le ultime rifiniture, le letture con la linea, la bacheca della coda.
- **Palette rivista** il 29-30/12 su richiesta del titolare: superfici neutre e colori del frantoio come accenti, con il contrasto controllato da test per ogni palette configurabile. Le catture prima e dopo sono in `~/oilmillsoft-notes/ux/2026-12-29-palette/`, fuori dal repository.
- **App installabile (PWA)** con notifiche push e HTTPS sulla LAN tramite Caddy, in due modalità: un dominio con certificato Let's Encrypt, oppure una CA locale. Dal 29/12 ha anche un interruttore generale delle notifiche push e «Ripara l'app». Specifica: [specs/pwa-notifiche.md](specs/pwa-notifiche.md).
- **Backend pronto per la produzione**:
  - esercizio: healthcheck, nessun errore con Redis giù, CSP e header di nginx, backup e restore verificati, dispositivi, interruttori della privacy;
  - un nucleo comune per errori e parametri;
  - otto pacchetti per area, ognuno con pulizia e correzioni: pesate, coda, partita, olio e dashboard; clienti, utenti e impostazioni; listino, crediti, incassi, portale, molenda e avvisi; registro SIAN e giacenze; confezionamento, etichette, banco, DDT, acquisti e sfuso; cooperativa e prenotazione; sottoprodotti, qualità, HACCP, fatture elettroniche e numerazione; piattaforma (permessi, audit, accesso, import);
  - 64 seguiti: difetti trovati dall'analisi funzionale e dai manuali, le correzioni della revisione di sicurezza, i campi chiesti dall'interfaccia;
  - le note delle soglie e dei riferimenti normativi riscritte in linguaggio da utente (migrazione `0151`);
  - 17 difetti dell'analisi, dei manuali e dell'interfaccia (migrazioni `0152`-`0156`), con i seguiti della loro revisione;
  - 11 seguiti su acque di vegetazione, dati di prova del manuale e linee di molitura (migrazione `0158`);
  - l'ultima pulizia: errori di dominio gestiti in un solo modo, helper comuni nelle view, codice morto, test nominati per area (27 file e helper rinominati), contratto API invariato;
  - pulizia misurata: commenti e docstring dal 17,2 % all'11,5 % delle righe; riferimenti alla storia da 1.155 a nessuno (restano la parola di dominio «slot» e quattro nomi di file); gruppi di codice duplicato da 24 a 6; file di test nominati per storia da 30 a 0.
- **Revisioni prima del rilascio**:
  - parere di dominio su 11 punti (agente `esperto-frantoio`, 28/12);
  - revisione di sicurezza e privacy: 10 rilievi, nessuno bloccante, tutti corretti nei seguiti 57-64;
  - revisione delle correzioni dell'analisi: nessun rilievo critico o alto, i medi e i bassi corretti;
  - revisione UX della palette: 7 rilievi maggiori e 11 minori, corretti.
- **Manuale utente** in `docs/manuale/` (Astro Starlight, solo italiano), allineato al checkpoint 11 e pubblicato anche sulle Pages. nginx lo serve su `/manuale/` e l'interfaccia lo apre dal link «Guida». Gli screenshot usano dati di prova propri, con nomi inventati (`seed_e2e --manuale`).
- **Analisi funzionale** in `docs/analisi-funzionale/`: 72 casi d'uso con regole, domande e scelte provvisorie, e fascicoli HTML per ruolo da far rivedere al personale. La [sintesi delle differenze](analisi-funzionale/sintesi-differenze.md) ordina i 39 problemi principali per gravità. I casi d'uso sono allineati al checkpoint 11 (`main` `7181a8d7`).
- **Agenti e skill di Claude Code** in `.claude/`: 17 agenti e 16 skill, compresi quelli per CI, release e Renovate e la skill `flusso-pr`, più una guardia dei comandi.
- **Pubblicazione e UAT** (30/12, su richiesta del titolare):
  - scansione dei segreti su tutta la storia prima del primo push;
  - repository pubblico, pipeline CI per area con i test del backend divisi in parti, release firmate, Pages, licenza;
  - aggiornamenti di sicurezza delle dipendenze;
  - analisi statica, con le correzioni vere: nginx inoltra solo l'upgrade del websocket, container non root, la discovery dell'SSO limitata all'issuer;
  - il deploy della UAT con Flux;
  - le ultime correzioni (PR #3, #9, #31, #35, #37, #43).

### Verifica
- **Ogni PR** passa i 21 controlli obbligatori di GitHub prima del merge: backend (ruff, migrazioni, pytest su Postgres, in parti parallele), ingestion, simulatori, interfaccia (lint, vitest, build), manuale, sito della documentazione, chart Helm, stack di produzione, smoke E2E, lint dei workflow, scansione dei segreti, titolo della PR, prova della release, analisi statica.
- **Release**: verdi da v0.1.0 a v0.1.9. Ogni release ripete gli stessi controlli prima di pubblicare.
- **E2E completo**: gira ogni notte su GitHub (`e2e.yml`, alle 01:41 UTC) e su richiesta. Il primo giro completo su GitHub è partito a mano il 30/12 sera; prima girava solo in locale (337/337).
- **Ultimi conteggi completi** in locale, prima del push del 30/12:

| Controllo | Esito | Commit |
|---|---|---|
| Backend | 4050 passati, 2 saltati (i test con gli XSD ufficiali di FatturaPA 1.2.3 e 1.2.4, che non sono nel repository) | `5879a10e` |
| Interfaccia: vitest | 2450 passati | aggiornamenti di sicurezza delle dipendenze (PR #8) |
| E2E chromium, tablet, phone | 337 su 337 | checkpoint 10 (PR #2) |
| E2E della PWA (build di produzione dietro Caddy) | 33 su 33 | `5879a10e` |
| Audit della PWA sulla UAT | 22 su 23 alla prima installazione; i punti aperti sono passati alla sessione Flux (HSTS poi aggiunto, Cloudflare nella domanda 76) | v0.1.0 |

### Migrazioni
- Sono lineari da `0001` a `0159`. La prossima è la `0160`.
- Dicembre:
  - `0134` colori del frantoio;
  - `0135`-`0150` pacchetti e seguiti, con `0146`, le preferenze push degli account esistenti;
  - `0151` note seminate;
  - `0152`-`0156` correzioni dell'analisi;
  - `0157` interruttore generale delle notifiche push;
  - `0158` seguiti delle acque e dei dati di prova;
  - `0159` l'unica linea attiva sulle moliture senza linea (PR #31).
- Novembre: `0001`-`0133`. I numeri `0113`, `0115`-`0117` e `0127`-`0128` non sono stati usati.

## 2. Ripartire su un nuovo PC

### Il codice
Il repository è pubblico su GitHub e contiene tutto il lavoro: basta un clone. Per contribuire si segue il flusso a PR del §3 (skill `flusso-pr`).

Le note di lavoro e la memoria di Claude invece sono fuori dal repository (sotto, «Claude Code»).

### Prerequisiti
- **Docker** con compose v2 (in produzione il 2.24 o successivo). L'utente deve stare nel gruppo `docker` (`sudo usermod -aG docker $USER`, poi un nuovo login). Fino ad allora i comandi funzionano con `sg docker -c "..."`.
- **Git**. Per il clone basta HTTPS; per fare push serve una chiave SSH abilitata su GitHub.
- **GitHub CLI** (`gh`), per PR, controlli e release.
- **Node 24 LTS**, quello delle immagini (va bene anche una versione più recente), per `npm ci`, lint e vitest in locale.
- **Python**: non serve in locale, perché i test girano nei container.

### Clone e identità git
```bash
git clone git@github.com:lucaam/oilmillsoft.git && cd oilmillsoft
git config user.name "Luca"
git config user.email "21973580+lucaam@users.noreply.github.com"   # l'indirizzo anonimo di GitHub, solo nel repo; mai un indirizzo personale
git checkout main
npm ci
```

### Stack di sviluppo
```bash
docker compose up -d --build        # backend :8010, interfaccia :5176
# su Linux con VPN: docker compose -f docker-compose.yml -f dev/compose.linux.yml up -d --build
```
- All'avvio il backend applica le migrazioni ed esegue `ensure_device_tokens`, `configure_sso` e `first_run_setup`.
- Primo accesso: la pagina di login propone di creare il primo superuser e chiede il codice che il backend stampa all'avvio (`docker compose logs backend`). In alternativa: `docker compose exec backend python manage.py createsuperuser`.
- Aggiunte facoltative:
  - SSO di sviluppo: `-f dev/sso/compose.yml` ([dev/sso/README.md](../dev/sso/README.md));
  - simulatori di bilancia, muletto, clienti e ufficio: `-f dev/simulators/compose.yml` ([dev/simulators/README.md](../dev/simulators/README.md));
  - HTTPS per provare la PWA su un telefono o un tablet della LAN: `-f dev/https/compose.yml` ([dev/https/README.md](../dev/https/README.md)).

### Dati di sviluppo (facoltativo)
- Sul PC attuale, in `~/oilmillsoft-migrazione-2026-11-25/`, c'è il pacchetto del 25/11, **fuori dal repository**: `dev-db.dump` (il database di sviluppo di allora), `media.tar.gz` (il logo) e `claude-memory/` (la memoria di Claude di allora, superata).
- Il dump contiene i dati personali dei clienti importati: si copia a mano e non si committa mai.
- Per i dati di oggi serve un dump nuovo dello stack del titolare. Lo fa il titolare, o una sessione con il suo OK: `docker compose exec -T postgres pg_dump -U oilmill -Fc oilmill > dev-db.dump`.

Ripristino su uno stack appena avviato. Le migrazioni mancanti si applicano al riavvio:
```bash
docker compose exec -T postgres pg_restore -U oilmill -d oilmill --clean --if-exists < dev-db.dump
tar xzf media.tar.gz -C apps/backend
docker compose restart backend worker
```

Senza i vecchi dati non serve nulla: il primo avvio crea l'ambiente. `manage.py seed_e2e` crea i dati di prova degli E2E. Cancella i dati operativi, quindi va usato solo sullo stack E2E.

### Claude Code
- Agenti, skill e la guardia dei comandi sono nel repository, in `.claude/`. L'indice è [.claude/README.md](../.claude/README.md).
- La memoria di Claude del progetto sta in `~/.claude/projects/<percorso-del-progetto>/memory/`. Il nome della cartella dipende dal percorso del clone: si copia quella di oggi, non quella del 25/11.
- Le note di lavoro delle sessioni sono **fuori dal repository**, in `~/oilmillsoft-notes/`. Lì ci sono il registro dell'integratore (`release/todo.md`), i report dei pacchetti e le domande del manuale. Si copiano a mano.
- In alternativa basta questo documento.

### Comandi di verifica (da CLAUDE.md)
**Regole**:
- `<nome>` è un nome proprio della sessione o del worktree. La skill `/verifica` lo ricava da sola: `oilmill-verifica-<cartella del worktree>`.
- **Mai** il progetto `oilmillsoft`, cioè `docker compose` senza `-p`: è lo stack di sviluppo del titolare.
- Due lock per la macchina: le suite complete (pytest, vitest completo) girano una alla volta sotto `/tmp/oilmill-suite.lock`, gli E2E uno alla volta sotto `/tmp/oilmill-e2e.lock`. Insieme girano al massimo una suite e un E2E. Mentre si lavora si lanciano solo test mirati, senza lock.

**Comandi**:
- **Backend, suite completa** (ruff, `makemigrations --check`, pytest su Postgres):
  `flock /tmp/oilmill-suite.lock docker compose -p oilmill-<nome>-test --profile test run --rm backend-test`
- **Backend, test mirati**: `docker compose -p oilmill-<nome>-test --profile test run --rm backend-test pytest -q -p no:cacheprovider <file o -k>`. Alla fine: `docker compose -p oilmill-<nome>-test --profile test down -v`.
- **Nuove migrazioni** (file dell'utente host): `docker compose -p oilmill-<nome>-test --profile test run --rm --user "$(id -u):$(id -g)" backend-test python manage.py makemigrations oilmill --name <descrizione>`.
- **Ingestion**: `docker compose -p oilmill-<nome>-test --profile test run --rm ingestion-test`.
- **Interfaccia**: `npm run -w apps/web-ui lint`, `flock /tmp/oilmill-suite.lock npm run -w apps/web-ui test -- --run --maxWorkers=2`, `npm run -w apps/web-ui build`.
- **E2E** su uno stack isolato, con volumi propri: `flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-<nome>-e2e dev/e2e/run.sh`.
  - Il nome del progetto deve finire in `-e2e`, altrimenti il runner si rifiuta.
  - `E2E_FRESH=1`: database vuoto.
  - `E2E_PROJECTS=chromium,tablet`: solo alcuni progetti.
  - `E2E_PROJECTS=pwa`: la PWA sulla build di produzione dietro Caddy. Gira da sola.
  - `E2E_SEED=manuale`: i dati degli screenshot del manuale.
  - `KEEP_STACK=1`: lo stack resta acceso per il debug.

## 3. Regole di lavoro del titolare

| Tema | Regola |
|---|---|
| Identità | Si committa con l'identità del repository, `Luca <21973580+lucaam@users.noreply.github.com>`: l'indirizzo anonimo di GitHub, configurato solo nel repository (`git config user.email`). Mai un indirizzo email personale, né quello di lavoro. Perché anche gli squash fatti da GitHub usino l'indirizzo anonimo, serve un'impostazione del titolare (§7). |
| Remoto (dal 30/12) | <ul><li>Il titolare autorizza push, merge e CI in autonomia, quanto serve per arrivare al prodotto finito.</li><li>Si lavora a PR: un branch da `origin/main`, il titolo in Conventional Commits (decide la release), l'auto-merge con squash quando i controlli sono verdi (skill `flusso-pr`).</li><li>Una sessione non usa un'autorizzazione riferita da un'altra sessione. Senza un OK del titolare nella propria sessione, il push dei suoi branch e la PR li fa l'integratore.</li><li>La guardia dei comandi degli agenti blocca `git push`, `gh pr create` e `gh pr merge`: questi passi li fa la sessione principale.</li></ul> |
| Un solo `main` | Tutto il lavoro finisce, funzionante, in `main` su GitHub. Il ruleset lo impone: solo PR squash, storia lineare, i controlli obbligatori verdi. Niente `--admin` né bypass per unire una PR rossa. |
| Release | Le release le fa il workflow dai titoli delle PR. I tag `v*` sono immutabili: mai un tag a mano, mai spostarne uno. Un errore si corregge con una release nuova ([RELEASE.md](../RELEASE.md)). |
| Repository pubblico | Niente segreti, dati personali, dump, file dei clienti, URL interni né nomi di host della LAN, nel codice come nei messaggi. Il dominio della UAT si scrive `oilmillsoft.${DOMAIN}`. |
| Cluster | La sessione Flux si avvisa solo per le release che toccano il cluster: chiavi del Secret, values nuovi o rinominati, PVC, servizi esterni, migrazioni lunghe o non retrocompatibili. Le altre release le propone Renovate nel repository del cluster. |
| Avanzamento (direttiva del 29/12) | <ul><li>Si lavora senza attendere il consenso del titolare finché il prodotto non è giusto.</li><li>I punti aperti si decidono con la migliore pratica, come **scelte provvisorie** (§4.2).</li><li>Le domande restano per la fine (§8). Il titolare risponde, poi si cambia quello che serve.</li><li>Mai lavori lasciati a metà.</li><li>Già dal 13/11 si procedeva senza attendere conferme tra un blocco di lavoro e l'altro, con un resoconto a ogni chiusura.</li><li>Restano le regole su remoto e stack di sviluppo di questa tabella.</li></ul> |
| Stack di sviluppo | Lo stack locale del titolare (progetto compose `oilmillsoft`, cioè `docker compose` senza `-p`) non è più il riferimento: lo è la UAT. Si riallinea alla chiusura di un'ondata, con `docker compose up -d --build` sul `main` aggiornato. Fuori da quel momento non si ferma e non si riavvia senza un OK del titolare. |
| Isolamento dei test | Test ed E2E girano in progetti compose propri: `-p oilmill-<nome>-test`, `E2E_PROJECT=oilmill-<nome>-e2e`. Valgono i due lock del §2. |
| Agenti in parallelo | <ul><li>Un branch per pacchetto, in un worktree.</li><li>L'harness può creare il worktree da un commit vecchio: ogni brief inizia con `git fetch origin` e `git checkout -b <branch> origin/main`.</li><li>Ogni pacchetto diventa una PR. Prima: le revisioni (`revisore`; `esperto-frantoio` per il dominio) e un giro di correzioni.</li><li>Ogni sessione ha i suoi file: l'interfaccia `apps/web-ui/`, il manuale `docs/manuale/`, l'analisi `docs/analisi-funzionale/`, agenti e skill `.claude/`. L'integratore ha il backend e la numerazione delle migrazioni.</li><li>Un cambio del contratto API che toglie o vieta qualcosa lo approva la sessione dell'interfaccia prima del merge.</li></ul> |
| Permessi | Un rifiuto del sistema di permessi non si aggira: si riporta al titolare. |
| Test condivisi | I test segnaposto condivisi e la lista dei tipi di audit li aggiorna l'integratore, non i singoli pacchetti. |
| Scelte provvisorie | Non si attribuiscono mai al titolare. Si registrano nel §4.2, nei casi d'uso (dicitura «scelta provvisoria») e nelle domande del §8. |

## 4. Decisioni e scelte provvisorie

### 4.1 Decisioni del titolare
Le ha prese il titolare. Non vanno richieste di nuovo.

#### Prodotto e dominio (novembre)
- **Produzione**: non esiste ancora un'installazione di produzione. Le migrazioni restano comunque reversibili e testate.
- **Attività del frantoio**: tutte, cioè conto terzi, conto proprio, cooperativa con soci, imbottigliamento e vendita, sottoprodotti (sansa, nocciolino, acque di vegetazione), servizi accessori.
- **Partita**: è un `QueueTicket` con N pesate di **un solo cliente**.
- **Numerazione**: per campagna. Un ticket rimesso in coda tiene il suo numero.
- **Muletto K54**: il campo che il parser chiama `netto` è il **lordo**.
- **SSO**: è spento di default. In sviluppo c'è Dex, facoltativo.
- **Fase 2**:
  - il ritiro con saldo aperto è solo un avviso;
  - il listino è la fonte dei prezzi di molitura;
  - l'offline senza HTTPS (12/11) è superato dalla decisione del 28/12 sull'HTTPS (sotto). Un'installazione in HTTP semplice funziona ancora, ma senza installazione dell'app, senza push e senza ricaricare la pagina offline.

#### Amministrazione e SIAN (12/11)
Requisiti raccolti dal personale amministrativo, dettagli in [specs/amministrazione-sian.md](specs/amministrazione-sian.md).
- **Comunicazione col SIAN**: il gestionale parla con il SIAN, ma ogni registrazione è una **bozza**. Un amministratore la seleziona, la rivede e la conferma prima dell'invio, con controlli di integrità.
- **Correzioni dell'amministratore**: può correggere i valori da inviare, resa e olio compresi, con motivo, storico e doppia verifica (quattro occhi).
- **Riconciliazione**: i documenti fiscali e il SIAN si riconciliano, ma **nessuna regola lega il SIAN agli scontrini**.
  - Uno scontrino dimenticato si sistema con lo scontrino e poi con una sincronizzazione manuale.
  - Gli incassi senza documento fiscale non sono una categoria normale: restano punti aperti finché non vengono risolti.
- **Autoconsumo**: limite T0A/T0B per cliente e per CUAA nella campagna, con avviso, conferma o blocco configurabili.

#### Dicembre
- **28/12, rilascio**: togliere lo slop dal backend e dall'interfaccia, completare i pezzi mancanti e chiudere tutto su un unico branch pronto per la produzione.
- **28/12, interfaccia**:
  - Mantine al posto di Elastic UI, dopo una valutazione (scartati Ant Design e shadcn). Elastic UI è uscita del tutto con il checkpoint 3; il passo successivo è React 19 con Mantine 9 (§5).
  - Palette di default del frantoio, configurabile dagli amministratori: beige `#f8edd8`, pesca `#e0b873`, terracotta `#a95a18` (primario), verde oliva `#9e9c5c` (secondario), marrone `#362518` (testo). Un motivo a foglie d'olivo, usato con misura. Dal 29/12 questi colori sono solo accenti (sotto).
  - Nessun riferimento all'azienda del titolare: solo colori e stile.
- **28/12, PWA e HTTPS** ([specs/pwa-notifiche.md](specs/pwa-notifiche.md) §1):
  - app installabile con notifiche push;
  - HTTPS sulla LAN con Caddy davanti a nginx, in due modalità scelte all'installazione: un dominio con Let's Encrypt via DNS, oppure una CA locale con il certificato radice installato su ogni dispositivo;
  - i push vanno a superuser, admin e ufficio (eventi dell'ufficio) e a tablet e mulettista (eventi operativi), mai alla sola lettura;
  - nessun push ai clienti (rifiutato).
- **28/12, manuale**: sito Astro Starlight in `docs/manuale/`, solo in italiano, servito su `/manuale/` con il link «Guida». Screenshot solo quando l'interfaccia è stabile. Regole di scrittura in [manuale/STILE.md](manuale/STILE.md).
- **28/12, analisi funzionale**: un documento per caso d'uso, che il personale del frantoio possa rivedere e confermare. È il punto di partenza delle modifiche.
- **29/12, palette**: i colori erano troppo intensi e non rispettavano le buone norme. Il titolare ha chiesto usabilità e le regole di una buona palette, con i colori del frantoio al più come accenti. Il principio è suo; i valori esatti del tema sono scelte provvisorie (n. 66).
- **29/12, PWA**: il titolare ha chiesto alla sessione PWA di decidere da sola le tre scelte rimaste, seguendo le migliori PWA open source. Decise per sua delega, non vanno richieste:
  1. un interruttore generale «Notifiche push» nelle Regole amministrative › Notifiche (`AdminPolicy.push_enabled`, acceso per default, migrazione `0157`);
  2. installazione invariata: dal menu utente e dal tastierino delle viste a schermo intero, senza banner automatico;
  3. ripristino dopo un aggiornamento fallito: un ricaricamento automatico quando un pezzo dell'app non si carica, e «Ripara l'app» nella pagina d'errore, che interroga il front web (`/sw.js`) e non il backend.
- **29/12**: la direttiva sull'avanzamento senza attendere il consenso (§3).
- **30/12, GitHub**:
  - repository pubblico, con le Pages;
  - push, merge e CI in autonomia, quanto serve per avere il prodotto finito, sul modello dei suoi altri repository (§3);
  - Renovate installato, pacchetti GHCR pubblici.
- **30/12, licenza**: il codice non deve poter essere usato per scopi commerciali. La licenza che lo applica, PolyForm Noncommercial 1.0.0, l'ha scelta l'integratore.
- **30/12, analisi statica**: strumenti gratuiti e open source su ogni PR.
- **30/12, UAT**: il deploy nel suo cluster su `oilmillsoft.${DOMAIN}`, con l'accesso da Authentik. Le PR del repository del cluster le ha approvate lui, nella sessione Flux.
- **30/12 sera, risposte alle domande**:
  - le domande aperte di sua competenza si risolvono nel modo migliore: le decide l'integratore con la migliore pratica, e lui può sempre cambiarle (§4.3);
  - il suo indirizzo email non deve comparire nel repository: i commit nuovi usano l'indirizzo anonimo di GitHub (§3);
  - i dati reali si vedranno più avanti; le risposte del commercialista anche;
  - SIAN ufficiale, intermediario SdI e registratore telematico sono **in pausa**;
  - si continua a risolvere i limiti noti e gli altri punti tecnici aperti (§5).

### 4.2 Scelte dell'integratore e delle sessioni
**Non sono decisioni del titolare.** Le hanno prese le sessioni di sviluppo con la migliore pratica, perché il lavoro non si fermasse. Ognuna ha una domanda nei casi d'uso ([analisi-funzionale/scelte-provvisorie.md](analisi-funzionale/scelte-provvisorie.md)); le principali sono nel §4.3 e nel §8.

Il 30/12 il titolare ha chiesto di risolvere le domande aperte nel modo migliore. Da allora queste scelte sono **decise dall'integratore**, e il titolare può sempre cambiarle. Restano provvisorie solo quelle che aspettano una domanda «in pausa» o un «dato del frantoio» del §8. Quasi tutte si cambiano dalle Regole amministrative o dalle Impostazioni, senza toccare il programma.

I numeri da 1 a 28 non cambiano: li citano l'analisi funzionale e [go-live.md](go-live.md).

#### Scelte di novembre (1-28)
1. Prezzi del listino **IVA inclusa**, così gli importi di oggi non cambiano. Aliquota di default 4 %, da confermare col commercialista.
2. Olio bloccato al **completamento** della molitura: dopo si passa solo dalla correzione formale.
3. Molenda sempre in una **botte** del frantoio.
4. Un fascicolo `to_reconfirm`, riportato dalla campagna precedente, vale come presente.
5. Gli ADMINS creano nuove versioni delle soglie di legge; la modifica di una versione resta del superuser.
6. Il formato del lotto contiene sempre l'anno e il progressivo (`L{yy}-{nnnn}`): altrimenti i lotti si ripeterebbero l'anno dopo.
7. L'ufficio etichetta le confezioni: il default è il TL. Il TL1 (senza etichetta, con il cartello) resta configurabile ed è vietato per i lotti DOP/IGP.
8. Nessun DDT per le restituzioni T0A immediate, per ora.
9. Ogni voce di listino del nocciolino ha la propria aliquota IVA: nessuna aliquota di default, finché il commercialista non risponde.
10. Un TL di olio «in attesa di classificazione» chiede una conferma.
11. I campi DOP/IGP della guida SIAN (p. 105) sono un **avviso**, non un blocco, finché il titolare non dice se confeziona olio DOP.
12. Registratore telematico: solo l'astrazione e l'adattatore `manual` (si registra il documento commerciale emesso dal registratore). Nessun protocollo finché il titolare non indica il modello.
13. Sansa, acque di vegetazione e spandimento sono schede della pagina Sottoprodotti; qualità, fatture elettroniche e HACCP hanno pagine proprie.
14. Un parametro chimico mancante chiede una **conferma** con motivo (politica `analysis_parameters_required`, default `confirm`); un valore fuori limite blocca sempre.
15. Un'analisi su una botte che conteneva altro olio chiede una conferma (politica `analysis_representativeness`, default `confirm`).
16. «Estratto a freddo» considera tutte le letture di temperatura (politica `cold_temperature_points`, default `[]` = tutte).
17. G o TG per la sansa di T0A/T0B: resta il default attuale. È una domanda all'ICQRF, la prioritaria.
18. Data di default della fattura immediata (TD01) delle partite: la più tarda tra l'effettuazione e l'ultima fattura della serie A, con un avviso quando differisce. La causale riporta i giorni dei pagamenti effettivi.
19. Fatture differite (TD24) in una serie D propria; una riga libera di una TD24 richiede un DDT.
20. Ogni comunicazione di spandimento senza relazione tecnica chiede una conferma prima di segnarla inviata.
21. Partita del conto proprio di **un solo fornitore**; molitura con **B3**; un A1 per pesata; senza contratto scritto una conferma, mai un blocco.
22. L'olio «in attesa di classificazione» non si vende mai, né sfuso né al banco.
23. Lo sfuso non si vende al consumatore finale.
24. Cooperativa **spenta**. Accesa: la cooperativa emette la fattura per conto del socio, prezzo di liquidazione **netto** con l'IVA aggiunta e pagata al socio (`member_price_vat_mode=net`), regime IVA della cooperativa **sconosciuto** finché il titolare non risponde (`cooperative_vat_regime=unknown`), esercizio sociale dal 1/7.
25. Prenotazione **spenta**. Accesa, si conferma con il codice al contatto (senza canale, conferma l'ufficio). In modalità automatica un contatto con assenze riceve la stessa risposta degli altri e la prenotazione resta «trattenuta» per l'ufficio. Al massimo 300 codici al giorno e 6 per contatto.
26. Etichette: nessuna dicitura di legge seminata; TMC proposta a 18 mesi come prassi; biologico solo con il logo UE caricato; acidità solo con i massimi alla TMC.
27. Banco con l'adattatore del registratore `manual` e S0 settimanale.
28. I prezzi di sottoprodotti e prodotto finito si aggiungono e si cambiano anche su un listino usato da addebiti chiusi (mai addebiti di una partita); le altre voci restano congelate.

#### Scelte del 28-29/12 (29-64)
Vengono dal parere di dominio prima del rilascio (punti che chiedevano una decisione del titolare), dai pacchetti del backend, dai seguiti, dalla PWA, dall'interfaccia e dal manuale.

**Coda, pesate e molitura**
29. Le pesate dello stesso cliente, dello stesso giorno e della stessa provenienza entrano nella sua partita ancora in coda (`partita_join_mode=same_day`); le altre fanno una partita nuova. Con `ask` la pagina chiede, con `never` ogni accodamento crea una partita. Nelle impostazioni è «Pesate successive dello stesso cliente», «Nella partita dello stesso giorno, da sole». Una partita inserita a mano, senza pesate, non riceve pesate.
30. Una resa fuori dall'intervallo 8-30 % dà solo un avviso. Le soglie sono «Resa minima prevista» e «Resa massima prevista» nelle impostazioni.
31. Una partita si ritira anche senza olio, e la prima misura dell'olio si scrive anche dopo il ritiro.
32. Le stime della coda usano la media delle ultime 20 moliture misurate, quando sono almeno 3; prima, i minuti delle impostazioni.
33. Un prezzo scritto a mano su una pesata resta, con un avviso se il listino del nuovo cliente è diverso. Un prezzo svuotato torna subito al listino del giorno.
34. Senza rete, l'accodamento propone «Secondo le Impostazioni» (l'alternativa è «Crea una partita nuova»).

**Clienti e registro attività**
35. Il tablet non vede il telefono del cliente. Tablet e mulettista vedono solo numero, nome, comune e provincia.
36. Unione di due clienti doppi: la fanno solo gli ADMINS. Resta il cliente aperto nella pagina e il doppione si elimina. Tutti i crediti passano al cliente tenuto, i prezzi non si ricalcolano, valgono i consensi del cliente tenuto e il rifiuto dei messaggi se l'ha dato uno dei due. QR e PIN delle ricevute del doppione continuano a funzionare.
37. Nei dati dei clienti, email e cellulare mancanti sono solo avvisi, non «Da correggere».
38. Registro attività:
    - gli eventi tecnici (coda, link pubblici, prenotazioni, invio degli avvisi) si cancellano dopo 400 giorni;
    - tutti gli altri non si cancellano mai da soli, solo a mano oltre 10 anni solari interi;
    - un utente con eventi normativi non si elimina: si disattiva;
    - l'olio scritto con «Completa…» o «Avanza…» è un evento normativo, anche per le moliture di prima del 29/12;
    - ogni ruolo vede solo le famiglie di eventi che gli spettano; gli eventi della cooperativa solo gli ADMINS, tranne quelli dei conferimenti, che vede chi legge i conferimenti (65).

**Listino, crediti e incassi**
39. Gli incassi senza documento non si chiudono a mano; quelli chiusi prima si riaprono.
40. «Annulla consegna» riapre solo gli addebiti chiusi da quella consegna.
41. Con la molenda a percentuale o a quintale le righe pagate in olio sono fisse e i servizi si pagano in denaro.
42. Gli acconti si imputano da soli al credito della consegna, dal più vecchio, mai al credito provvisorio del ritiro. Il riepilogo al cliente è al netto degli acconti.
43. Il QR della TV apre la pagina della partita senza PIN ed è diverso da quello della ricevuta. Cambiando il cliente di una pesata, il link della ricevuta si riemette.

**Fatture e numerazione**
44. Le fatture a clienti esteri sono bloccate: si emettono fuori dal gestionale e si registrano in Documenti fiscali, collegate alla vendita.
45. Numero di partenza per serie e anno: lo dichiarano gli ADMINS, con un motivo, prima del primo documento. Vale anche per DDT, autofatture (AF) e fatture per conto dei soci (AS). Il progressivo dei file SdI va solo in aumento. Il parere di dominio consiglia una serie nuova se il programma precedente resta in uso.
46. Le fatture per conto dei soci (serie AS) le vede solo chi gestisce le liquidazioni (ADMINS), con ZIP, ricevute ed eventi. La serie AS è riservata a queste fatture. Senza la serie AS attiva, il pagamento al socio si registra con un avviso e senza fattura. L'ufficio non vede nemmeno i pagamenti del conto proprio che pagano liquidazioni dei soci.
47. Percentuali di compensazione di olio e olive: nessun valore seminato. Le inserisce un amministratore, con titolo e indirizzo della fonte.
48. Una fattura annullata si sostituisce solo dopo uno scarto dello SdI, con lo stesso tipo di documento.
49. Scontrini del banco: dai «Documenti fiscali» si stornano solo per un errore di registrazione, e la vendita torna «documento da registrare». L'annullo fiscale si fa solo dal banco. **È una scelta provvisoria dell'integratore, non del titolare.**

**Olio, confezionamento e vendite**
50. I lotti «in attesa» confezionati dopo l'ultimo carico della botte prendono la categoria della classificazione, e lo storno della classificazione li riporta «in attesa». Quelli confezionati prima dell'ultimo carico restano «in attesa», con un avviso (vedi anche la 69).
51. Un lotto classificato lampante non si vende, non si regala e non va al banco.
52. Un'origine predefinita DOP/IGP su una botte non certificata è rifiutata.
53. Sfuso: vietato a privati e a chi non ha partita IVA. Chi ha la partita IVA ma non risulta operatore dell'olio chiede una conferma con motivo. Nessun controllo verso un'altra sede del frantoio (S4) o un deposito presso terzi (S5).
54. La TMC di un lotto si cambia fino alla prima stampa dell'etichetta.

**Registro SIAN**
55. La tolleranza del badge «misurato ≠ registrato» è 0,00: il badge compare a ogni correzione.
56. Bozze SIAN su T0A, T0B e C4: con «Extra vergine e vergine senza analisi» a «Blocca», come all'inizio, extra vergine e vergine solo se un'analisi valida li dimostra. Il lampante si sceglie con il solo motivo, perché «Lampante senza analisi» parte da «Chiedi una conferma». Gli altri casi sono la scelta 70.
57. Il committente nel file per il SIAN è il codice soggetto SIAN o, se manca, il CUAA.

**Cooperativa e sottoprodotti**
58. Ritenuta sui ristorni:
    - si toglie dalla parte a capitale;
    - il debito verso l'Erario si mostra ma non si registra, e non c'è uno stato «ritenuta versata»;
    - la partecipazione qualificata è una quota oltre il 25 % del capitale (non i voti), e all'approvazione chiede una conferma con motivo;
    - la data di attribuzione è quella della delibera.
59. Sulla pesata di un socio, «Conto terzi» vale come servizio per quella pesata. Azzerando un conferimento, il conto torna terzi. Cambiando il cliente di una pesata, la consegna del socio scelta per il cliente di prima si cancella: alla validazione vale quella del nuovo cliente.
60. La giacenza iniziale di sansa e acque la registra solo chi può rettificare (ADMINS). Il «Calo» delle acque lo registra anche l'ufficio. La sansa mancante si recupera solo nella campagna corrente.
61. Le nuove versioni delle regole di spandimento le creano gli ADMINS, non solo il superuser. Uno spandimento annullato libera l'uscita di sansa collegata.

**PWA, interfaccia e installazione**
62. Superata il 29/12: le tre scelte della PWA le ha decise la sessione PWA su delega del titolare (§4.1).
63. Nei campi decimali si scrive con la virgola in italiano e con il punto in inglese; si accettano tutti e due.
64. Requisiti del server nel manuale (minimo 2 core, 4 GB, 64 GB SSD; consigliato 4 core, 8 GB, 128 GB SSD), coda pubblica dietro un proxy con certificato (certbot), log del K54 da una cartella condivisa SMB: sono valori e strade da provare.

#### Scelte del 29-30/12 (65-74)
Vengono dall'ultima pulizia del backend, dalle correzioni dell'analisi, dai seguiti delle acque, dall'interfaccia e dall'integratore. Tra parentesi chi le ha prese.

65. L'ufficio vede id e numero del socio negli eventi dei conferimenti, come già nella pagina dei conferimenti. Liquidazioni, saldi, ristorni, ritenute e fatture del socio restano agli ADMINS. (agente della pulizia finale)
66. Valori della palette (il principio è del titolare, §4.1):
    - superfici neutre fisse, mai i colori del frantoio;
    - primario: il colore del frantoio scurito finché si legge a 6,5:1 sul bianco, qualunque colore scelga un amministratore (il terracotta diventa `#8e4c14`);
    - bordo dei controlli `#8c847b` (3,68:1), più chiaro sui bottoni normali (`#cdc7bf`);
    - avviso in ambra `#8a6400`, distinto dal terracotta;
    - un solo bottone pieno per vista, e il verde mai come colore d'azione;
    - la barra di avanzamento in modo scuro a 2,65:1, accettata perché il valore è scritto anche nel testo.

    (sessione dell'interfaccia e revisione UX)
67. Acque di vegetazione: l'ufficio storna la propria misura, con motivo e registro, finché la molitura non ha un'operazione SIAN confermata o inviata. Contano come confermate anche quelle in attesa della seconda conferma e quelle rifiutate. Dopo, lo storno resta agli ADMINS. (integratore e agente dei seguiti delle acque)
68. «Avanza…» e le linee:
    - una partita prenotata tiene la linea della sua prenotazione finché quella linea è attiva; se la linea è stata disattivata, vale come una partita senza prenotazione;
    - la linea liberata va alla prima partita avviata senza prenotazione, poi vale quella del tablet;
    - una linea già indicata non si sovrascrive;
    - quando una linea liberata incontra una partita prenotata, la pagina chiede la linea.

    (integratore, agente delle correzioni dell'analisi, interfaccia)
69. Storno di una classificazione: i lotti che la migrazione del 29/12 non ha potuto ricollegare alla classificazione non cambiano, e il programma lo dice con un avviso. (integratore)
70. Bozze SIAN e analisi, oltre alla scelta 56:
    - con «Lampante senza analisi» a «Blocca» basta un'analisi qualsiasi, senza leggerne i valori;
    - con «Extra vergine e vergine senza analisi» a «Chiedi una conferma» la bozza non guarda le analisi, anche se una le smentisce;
    - un'analisi senza un parametro chimico non dimostra extra vergine o vergine nella bozza, mentre la classificazione lo lascia confermare con un motivo.

    (agente delle correzioni dell'analisi e integratore)
71. Serie dei soci (AS): è l'unica serie che un amministratore attiva o disattiva, con un motivo. Il modale avverte che una serie unica per tutti i soci va verificata con il commercialista. (agente delle correzioni dell'analisi e interfaccia)
72. Prenotazione trattenuta per le assenze: l'ufficio ha «Conferma», «Registra arrivo» e «Annulla prenotazione», il tablet «Registra arrivo». L'arrivo si registra anche prima della conferma dell'ufficio. Annullando l'unione di due partite, la prenotazione resta agganciata. (seguiti e agente dei seguiti delle acque)
73. Import dal vecchio gestionale con la cooperativa accesa: un cliente segnato socio (SOCIO=1) entra come non socio, con un avviso; socio lo diventa con l'ammissione nel libro soci. (seguiti)
74. Fattura del socio collegata a un pagamento: il totale si confronta con quanto il pagamento ha versato per quella liquidazione, e un documento già collegato a un altro pagamento è rifiutato. Gli id dei pagamenti ai soci li vede solo chi gestisce le liquidazioni. (seguiti e agente dei seguiti delle acque)
75. Conferimento del socio con l'approvazione revocata: torna «da valorizzare», senza la valorizzazione, così lo prende il piano di liquidazione; un acquisto torna «valorizzato» come prima. Il payload dell'assunzione dice se è già fatturata (`invoiced`), e la pagina nasconde la revoca. (integratore, `f831e61f`)

#### Scelte del 30/12, dopo la pubblicazione (76-82)
76. Con una sola linea attiva, la molitura salva quella linea. La migrazione `0159` la scrive anche sulle moliture vecchie senza linea. (integratore, PR #31)
77. Una linea disattivata nel frattempo non diventa la linea della molitura da una lettura. (integratore, PR #35)
78. Anche le olive proprie con l'approvazione revocata tornano «da valorizzare», come i conferimenti della scelta 75. (integratore, PR #3)
79. [SECURITY.md](../SECURITY.md): le vulnerabilità si segnalano in privato su GitHub. Si leggono e si correggono appena possibile, senza tempi garantiti; la correzione esce nella release patch successiva, con un advisory. (agente di sicurezza, PR #41; senza tempi dal 30/12, domanda 79)
80. Si resta su Django 5.2 LTS, Python 3.12, Postgres 16 e Node 24 fino a un upgrade pianificato. Renovate non propone i major del runtime né React 19 con Mantine 9. (integratore, PR #25 e #42)
81. Discovery dell'SSO: si legge solo dall'issuer configurato, scritto senza query né frammento, solo in https e senza seguire redirect. La configura solo il superuser. Una risposta che non è JSON è un errore del provider. (agente di sicurezza, PR #41 e #43)
82. Una molitura senza linea prende la linea della sua prima lettura di temperatura scritta a mano; le letture dei dispositivi non la impostano. (integratore, PR #9)

### 4.3 Domande decise o risolte il 30/12
Il titolare ha chiesto di risolvere le domande aperte nel modo migliore. Queste le ha decise l'integratore, con la migliore pratica; il titolare può sempre cambiarle. I numeri sono quelli del §8 dei giorni prima, citati anche altrove. Le domande ancora aperte sono nel §8.

| N. | Domanda | Decisione | Scelta |
|---|---|---|---|
| 1 | Pesate dello stesso cliente nella stessa partita | Decisa: quelle dello stesso giorno e della stessa provenienza entrano da sole; le altre fanno una partita nuova; le impostazioni offrono anche «chiedi» e «mai» | 29 |
| 2 | Partita inserita a mano che riceve pesate | Decisa: no, i suoi kg sono scritti a mano | 29 |
| 4 | Soglie della resa | Decisa: 8-30 %, solo un avviso | 30 |
| 5 | Ritiro senza olio | Decisa: permesso; l'olio si scrive anche dopo | 31 |
| 6 | Stime della coda sui kg all'ora | Decisa: la media delle ultime moliture misurate; i kg all'ora restano un miglioramento possibile | 32 |
| 7 | Olio bloccato al completamento, molenda in una botte del frantoio | Decisa: sì | 2, 3 |
| 8 | «Uscita» della pesata manuale | Decisa: resta com'è, senza effetto sui calcoli | — |
| 9 | Lotti confezionati prima dell'ultimo carico della botte | Decisa: restano «in attesa», con un avviso, finché non si classificano | 50 |
| 11 | Olio «in attesa» e lampante | Decisa: non si vendono e non si regalano; confezionare l'«in attesa» chiede una conferma | 10, 22, 51 |
| 13 | Lotto, etichette, TMC, acidità | Decisa: lotto con l'anno, confezioni etichettate di default, TMC a 18 mesi, nessuna dicitura di legge scritta nel programma, acidità solo con i massimi | 6, 7, 26, 54 |
| 14 | DDT della restituzione immediata | Decisa: nessun DDT | 8 |
| 15 | Sfuso a chi non è operatore dell'olio | Decisa: vietato ai privati, conferma con motivo per chi ha la partita IVA. La parte per l'ICQRF (ristoranti e mense) è in pausa con la 35 | 23, 53 |
| 16 | Confezionato con DDT, vendite all'estero | Decisa: i DDT di vendita ci sono; le fatture estere restano fuori dal gestionale finché non servono | 44 |
| 17 | Regole del conto proprio | Decisa: un fornitore per partita, B3, un A1 per pesata, conferma senza contratto scritto | 21 |
| 18 | Nocciolino a privati senza nome | Decisa: sì, con il documento commerciale | — |
| 21 | Giacenza iniziale di sansa e acque, sansa mancante | Decisa: le registra chi può rettificare; solo la campagna corrente; il calo delle acque anche l'ufficio | 60 |
| 24 | Pesate dei soci | Decisa: consegna di default, «Conto terzi» come servizio, la scelta si cancella cambiando il cliente | 59 |
| 25 | Cosa vede l'ufficio della cooperativa | Decisa: né le fatture dei soci né i loro pagamenti; gli eventi dei conferimenti sì | 38, 46, 65 |
| 26 | Prenotazione online | Decisa: spenta finché il titolare non la accende; accesa, con il codice al contatto, i limiti, la regola delle assenze e l'arrivo anche dal tablet | 25, 72 |
| 27 | Telefono del cliente al tablet | Decisa: no | 35 |
| 28 | Unione di due clienti doppi | Decisa: passano tutti i crediti, il doppione si elimina | 36 |
| 29 | Import dal vecchio gestionale | Decisa: nomi «Cognome Nome», che la prova a vuoto mostra prima dell'import; il cliente con il codice fiscale sbagliato si scarta; con la cooperativa accesa il socio entra come non socio | 73 |
| 30 | Fascicolo da riconfermare | Decisa: vale per una campagna | 4 |
| 31 | Soglie di legge create dall'amministrazione | Decisa: sì | 5 |
| 32 | Eliminare un listino; prezzi su un listino in uso | Decisa: le partite aperte passano al precedente; i prezzi di sottoprodotti e prodotto finito si cambiano | 28 |
| 33 | Crediti, acconti e molenda | Decisa: come oggi | 39-42 |
| 34 | Invito al QR della ricevuta sulla TV | Decisa: no | 43 |
| 55 | Storno degli scontrini del banco | Decisa: dai Documenti fiscali solo per un errore di registrazione; l'annullo fiscale dal banco | 49 |
| 56 | Virgola nei campi decimali | Decisa: virgola in italiano, punto in inglese | 63 |
| 57 | Accodamento senza rete | Decisa: «Secondo le Impostazioni» | 34 |
| 58 | Sostituzione di una fattura annullata | Decisa: con lo stesso tipo di documento, dopo lo scarto | 48 |
| 59 | Bozze SIAN e analisi | Decisa: come oggi | 55-57, 70 |
| 63 | Stack di sviluppo locale | Decisa: non è più il riferimento, lo è la UAT; si riallinea alla chiusura dell'ondata (§3) | — |
| 65 | Requisiti del server | Decisa: quelli del manuale, da rivedere in campagna | 64 |
| 66 | Linee in «Avanza…» | Decisa: come oggi | 68 |
| 67 | Storno delle acque da parte dell'ufficio | Decisa: come oggi | 67 |
| 68 | Serie dei soci e totale della fattura del socio | Decisa: la serie la attiva un amministratore, con un motivo; il totale si confronta con il versato | 71, 74 |
| 69 | Lotti non ricollegati allo storno di una classificazione | Decisa: restano come sono, con un avviso | 69 |
| 70 | Palette | Decisa: la palette nuova resta | 66 |
| 71 | Revoca dell'approvazione di un conferimento | Decisa: torna «da valorizzare» | 75 |
| 72 | Linea dalla prima lettura manuale | Decisa: sì; le letture dei dispositivi no | 82 |
| 73 | L'unica linea attiva salvata sulla molitura | Decisa: sì, anche sulle moliture vecchie | 76, 77 |
| 78 | Commenti `<!-- DA VERIFICARE -->` del manuale su GitHub | Decisa: restano; non hanno dati personali e servono a chi mantiene il manuale | — |
| 79 | Tempi di SECURITY.md | Decisa: nessun tempo garantito, «appena possibile» | 79 |
| 60 | Scelte della PWA | Risolta il 29/12: le ha decise la sessione PWA su delega del titolare (§4.1) | — |
| 62 | Push e tag | Risolta il 30/12: repository pubblico, release automatiche | — |
| 74 | Indirizzo `mailto` del VAPID | Risolta senza email: il soggetto VAPID diventa l'origine https del sito, che RFC 8292 ammette (lavoro della sessione PWA, in corso) | — |
| 75 | Gruppi di Authentik | Risolta: il primo accesso, con il primo utente, è fatto; gli altri utenti entrano nei gruppi quando servono | — |
| 77 | Email del titolare nel piano | Risolta: tolta | — |

## 5. Prossimo lavoro

Il rilascio è chiuso: v0.1.9 è in UAT. Resta il lavoro qui sotto.

### In corso
- **Ondata «limiti noti»**, chiesta dal titolare il 30/12 per risolvere i limiti noti e gli altri punti tecnici aperti. Cinque pacchetti: dipendenze; bug e test del backend; pulizie del backend; coerenza dei `code` d'errore; interfaccia.
- **Revisione di sicurezza** delle aree non ancora riviste (§6).
- **Sessione PWA**: il soggetto VAPID senza email e il nonce della CSP per Cloudflare.

### Dopo il rilascio
- **Risposte in sospeso** (§8): i consulenti e il commercialista (in pausa) e i dati del frantoio. Le risposte ai fascicoli vanno in `docs/analisi-funzionale/revisioni/`. Ogni regola da cambiare si riscrive e si corregge nel codice nello stesso commit, citando il suo ID (per esempio `UC-CON-01/R11`).
- **Revisione dei fascicoli** con il personale del frantoio: due giri, prima le domande poi le regole ([analisi-funzionale/README.md](analisi-funzionale/README.md)).
- **Upgrade pianificati**:
  - React 19 con Mantine 9;
  - il runtime: Django, Python, Postgres, Node e Redis, oggi fermi alle versioni della scelta 80.
- **Analisi funzionale**:
  - riportare nei casi d'uso le PR dopo `7181a8d7` (#31, #35, #37, #41, #43);
  - la D5 di UC-SIA-04: dalla pagina SIAN, segnare come registrata a mano un'operazione chiede la chiave interna del fatto; serve un elenco dei fatti senza riga SIAN.
- **Manuale**:
  - i 2 screenshot mancanti;
  - gli username `e2e.*` dei dati di prova, che si vedono in qualche screenshot.
- **Test**: pytest-xdist e pytest-split nei dev extra di `uv.lock`, oggi fissati solo nel workflow.
- **Interfaccia**:
  - la barra di avanzamento in modo scuro, a 2,65:1 (accettata nella revisione UX perché il valore è scritto anche nel testo): da portare a 3:1;
  - le etichette tagliate sulle card della coda sul tablet: la sessione dell'interfaccia le dà corrette in `ac8bde54`, da ricontrollare.
- **PWA**: il «fuori ambito» del §10 di [specs/pwa-notifiche.md](specs/pwa-notifiche.md), cioè matrice evento × canale, sincronizzazione ad app chiusa, manifest con nome e colori del frantoio, elenco dei dispositivi.
- **Ciò che resta della [ROADMAP.md](ROADMAP.md)**, ciascuno con un parere di `esperto-frantoio` prima del codice:
  - integrazione con gli impianti (OPC-UA/Modbus, sola lettura), facoltativa;
  - le fatture a clienti esteri (VIES, INTRASTAT, prova dell'uscita, bollo): un pacchetto a sé;
  - multi-sede.

### Limiti noti
- **Pillow**: un avviso medium senza una versione corretta.
- **minimatch**: due avvisi medium, arriva da `workbox-build`.
- **OpenSSF Scorecard**: 6 voci aperte che dipendono da impostazioni e storia del repository (protezione dei branch, review del codice, fuzzing, badge CII, SAST sulla storia, vulnerabilità note).
- **Migrazione `0158`**: ricava il numero di una partita rimossa dagli altri eventi della stessa partita. Se non ce ne sono, l'evento resta senza numero.

### Verso la produzione vera
Vedi il §7: dati reali, prova della PWA sui dispositivi, registratore telematico, intermediario SdI, tracciato SIAN ufficiale con le credenziali, risposte dei consulenti.

### Metodo
- Una funzione normativa parte da un parere di `esperto-frantoio` scritto **prima** del codice.
- Il lavoro grande si divide in pacchetti affidati ad agenti in parallelo, con worktree e branch propri da `origin/main` e numeri di migrazione assegnati: skill `/ondata`.
- Ogni pacchetto passa le revisioni (skill `/revisione`, `revisore-sicurezza` prima di un rilascio) e un giro di correzioni, poi diventa una PR con il flusso del §3.
- La CI di GitHub ripete i controlli; in locale `/verifica` e `/e2e` sotto i lock della macchina.
- I flussi completi sono in [.claude/README.md](../.claude/README.md).

## 6. Punti aperti non bloccanti

L'ondata «limiti noti» e la revisione di sicurezza (§5) stanno affrontando molti di questi punti.

**Dal rilascio di dicembre**
- **Coerenza del contratto API**, da decidere con l'interfaccia:
  - la data futura ha tre `code` (`invalid_date`, `date_in_future`, `future_date`);
  - alcuni `code` hanno due status (per esempio `code_taken` 400 e 409);
  - i campi doppi `daily_weights` della dashboard ed `estimated_price` dei ricavi.
- **Residuo dopo la pulizia finale** (report fuori dal repository, `~/oilmillsoft-notes/refactor/refactor-slop-finale-2026-12-29.md`):
  - i rifiuti senza `code` di `views/profile_public.py`: aggiungerli è un cambio di contratto;
  - `PushError` e `views/push.py` non usano ancora il nucleo comune degli errori;
  - le tre copie di `get_current` (il passo successivo è un mixin, senza migrazione);
  - tre funzioni usate solo dai test (`quality_cold.run_cold`, `countries.AREAS`, una parte di `einvoicing.tables`): togliere o tenere come API;
  - i file di test rinominati per area ma non fusi, perché mescolano aree;
  - gli stessi tre contratti di import-linter rotti della base.
- **Sicurezza, da completare**:
  - Caddy non fissa `trusted_proxies none` (consigliato, a costo zero);
  - con Caddy (installazione compose) va provato che i limiti per IP vedano l'IP vero (`OILMILL_NUM_PROXIES`), e che non ci sia un NAT davanti al server. In UAT l'IP reale arriva già, attraverso Cloudflare e Traefik;
  - non sono stati rivisti: `services/ingestion`, il SIAN oltre il download del file, i permessi tra ruoli dello STAFF su botti, confezionamento, HACCP, etichette e banco, l'interfaccia oltre storage, menu delle serie e CSP.
- **TV**: il token della pagina della partita non scade nel tempo. Finisce con il ritiro e torna valido se il ritiro si annulla (sensibilità bassa).
- **Prenotazioni**: la rinumerazione delle posizioni a pari merito non è fatta.
- **Test**: `PriceListFactory` data ogni listino un giorno dopo il precedente; in una suite lunga può superare oggi (corretto solo nei test del prezzo).

**Dai blocchi di lavoro di novembre** (limiti noti, non ricontrollati tutti il 30/12)
- **Interfaccia**:
  - la pagina Crediti nasconde l'errore di lettura del riepilogo di cassa e delle campagne, mostrandoli vuoti (verificato il 30/12);
  - l'anteprima dei modelli degli avvisi, se non legge le partite, usa i valori d'esempio senza dirlo: è voluto, dice il codice;
  - il link di una notifica evidenzia la pesata solo se è tra le righe già caricate della pagina Pesate.
- **IVA**: cambiare la modalità IVA non ricalcola i crediti provvisori già aperti; vale dal successivo cambio degli addebiti.
- **Registro SIAN**:
  - un'uscita registrata nello stesso giorno di una classificazione prende la nuova categoria, perché l'ordine nel giorno non conta: conviene confermare T0B e T10 prima del TL o del T6;
  - le righe esportate ma non ancora caricate possono mostrare «in scadenza» mentre il filtro `due_state=soon` le esclude.
- **Confezionamento**:
  - i litri dell'etichettatura TL2 sono quelli del lotto meno quelli già restituiti con DDT precedenti (`labelling_liters`);
  - la creazione di un lotto DOP non ha un E2E proprio.
- **Fatture**:
  - la data di default di una bozza si calcola alla creazione: se dopo si numera una fattura più tarda della serie, compare `date_before_previous` e la data va corretta a mano;
  - una ricevuta di un file firmato dall'ufficio (`.p7m`) è accettata anche con un hash diverso, con un avviso;
  - **un E2E delle fatture si salta da solo il 1° gennaio**, quando le serie ricominciano.
- **Lock**: non sono verificati i percorsi che scrivono righe che citano una partita tenendo i crediti (`link_credit`, `create_document`, riconciliazione) contro coda o molenda che tengono la partita.
- **Spandimento**:
  - un'ordinanza vale per tutto il comune, non per singoli terreni;
  - la destinazione di un'uscita G5 va nelle note del DDT;
  - manca un test a thread tra ordinanza e spandimento.
- **Qualità**: il ricalcolo di «a freddo» riguarda solo la botte T0B della molitura; un cambio di linea o di dichiarazione richiede «Ricalcola»; il confezionamento non memorizza il flag.
- **Cooperativa**:
  - un conferimento entrato in un piano approvato non si corregge più;
  - un versamento al socio con la fattura per conto già generata non si storna (manca la nota di credito dell'autofattura);
  - più versamenti parziali scorporano l'IVA ciascuno, con un possibile centesimo di differenza;
  - l'aliquota del socio si fissa al primo versamento;
  - nessuna IVA sui saldi negativi e sui ristorni dei soci del servizio (TD04 a mano).
- **Etichette e SIAN**:
  - l'olio certificato travasato in un'altra botte perde la certificazione;
  - l'olio DOP dei clienti (T24) non è gestito;
  - C7 resta solo in kg;
  - la soglia delle cifre della quantità è unica per tutti i formati;
  - il logo biologico è alto 9 mm;
  - le origini 11 e 14 sono rifiutate sull'etichetta biologica.
- **Seed E2E**: alcune moliture iniziano prima della loro pesata.
- **Rinviati dalla Fase 1**: l'annulla come registro di comandi; la parità completa delle traduzioni inglesi è da ricontrollare dopo la riscrittura dell'interfaccia.

## 7. Prima della produzione vera

La procedura di installazione, HTTPS, backup e aggiornamenti è in [go-live.md](go-live.md) per compose e in [docs/deploy/kubernetes.md](deploy/kubernetes.md) per il cluster. Qui c'è solo quello che manca davvero prima di usare il gestionale con il frantoio vero:
1. **Azioni del titolare** (§8.3):
   - GitHub → Settings → Emails → «Keep my email addresses private», così anche gli squash fatti da GitHub usano l'indirizzo anonimo;
   - la Cache Rule di Cloudflare per l'host della UAT (in corso con la sessione PWA);
   - la prova della PWA su un dispositivo vero, sulla UAT.
2. **Accessi**: il primo accesso con Authentik è fatto. Gli altri utenti entrano nei gruppi `oilmill-*` quando servono; resta un superuser locale per le emergenze.
3. **Notifiche push**: il soggetto VAPID diventa l'origine https del sito, senza email (sessione PWA, in corso).
4. **Dati del frantoio** (§8.2): linee, laboratorio e sonde, DOP e biologico, sansa, spandimento, esercizio della cooperativa.
5. **Dati reali**, più avanti («poi si vede», titolare, 30/12):
   - la configurazione iniziale di [go-live.md](go-live.md) §1.1, con il numero di partenza delle fatture prima della prima fattura;
   - l'import dei clienti dal vecchio gestionale;
   - chi accede al namespace e ai backup, che conterranno i dati personali dei clienti;
   - i messaggi in uscita: con i contatti veri, `outboundMessages` va deciso prima (email, SMS e push).
6. **Collegamenti esterni, in pausa** (titolare, 30/12): il registratore telematico e l'intermediario SdI (domanda 61); il tracciato SIAN ufficiale S-AGE-ABAA-C3-11002 con le credenziali. Finché mancano, i codici SIAN restano `verified=False` e il file è nel formato provvisorio.
7. **Conferme normative, in pausa** (titolare, 30/12): le risposte del commercialista e dei consulenti (domande 35-54). Toccano il primo uso:
   - aliquote IVA della molitura, del nocciolino e dei sottoprodotti (domande 44 e 45);
   - percentuali di compensazione, senza le quali autofatture e fatture dei soci esonerati restano bloccate (domanda 50);
   - riferimenti normativi dal 1/1/2027 (TU IVA e TU imposte sui redditi), da controllare nella tabella dei riferimenti (domanda 54);
   - informative privacy (domanda 42).
8. **Prove con i dati veri**: la prova di accettazione di [go-live.md](go-live.md) §1 sull'installazione scelta, poi un backup con una prova di restore.

## 8. Domande per il titolare

Il 30/12 il titolare ha chiesto di risolvere le domande aperte nel modo migliore. Le domande decise dall'integratore e quelle risolte sono nel §4.3, con il loro numero. Qui restano solo:
- (a) le domande **in pausa**, con chi le sblocca;
- (b) i **dati del frantoio**, che solo il titolare conosce;
- (c) le **azioni del titolare**.

I numeri non cambiano; la 80 è nuova. Su 80: 44 decise, 5 risolte, 21 in pausa, 7 dati del frantoio, 3 azioni del titolare.

Le domande regola per regola (oltre 300 per il titolare) sono nei fascicoli dell'analisi funzionale: [domande-aperte.md](analisi-funzionale/domande-aperte.md).

### 8.1 In pausa (titolare, 30/12)
Le risposte del commercialista e dei consulenti arriveranno più avanti; SIAN ufficiale, intermediario SdI e registratore telematico sono in pausa. Fino ad allora vale la colonna «Oggi».

#### Consulenti
| N. | Domanda | Chi la sblocca | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 35 | Conferma dei codici SIAN, di categoria e di origine, e tracciato ufficiale. Soglia mensile da 500 o 700 kg; T0A ritirato giorni dopo; miscele BIO e DOP (T11 e T12); TL o TL1 per l'olio di terzi; campi DOP; nocciolino come movimento di sansa | il titolare, con l'ICQRF e l'AGEA | codici di default, tutti non verificati | codici SIAN, adattatore ufficiale |
| 36 | G o TG per la sansa di T0A e T0B (la domanda prioritaria) | il titolare, con l'ICQRF | default attuale; la bozza della sansa del cliente nasce senza codice e lo sceglie l'amministratore (17) | codici della sansa |
| 37 | «Estratto a freddo»: quali punti di misura sotto i 27 °C valgono? Il flag va anche su T12, M1 e sul TL? O0 o T10 per l'olio di terzi? | il titolare, con l'ICQRF | contano tutte le letture (16) | qualità, SIAN |
| 38 | Come si corregge un conferimento di un socio convalidato per errore come A1 invece di T0A? Come si registra l'A1 di un conferimento con il prezzo da determinare? | il titolare, con l'ICQRF | nessuna funzione dedicata | registro SIAN della cooperativa |
| 39 | Confezionato e banco: S1-S3 del confezionato, C9 per botte o per kg, X in una botte biologica o DOP, C8 con il documento commerciale, S0 a cavallo del 30/6, origine specifica, area nella triangolazione, identificativo dell'impianto di condizionamento | il titolare, con l'ICQRF | S0 settimanale per lotto (27) | SIAN del confezionato e del banco |
| 40 | Il divieto di confezionare lampante per la vendita al dettaglio va citato come Reg. UE 1308/2013, all. VII parte VIII? | il titolare, con un consulente normativo o l'ICQRF | il programma blocca; il manuale non cita la norma | testo del manuale |
| 41 | Condizioni dell'art. 184-bis e documenti del DM 264/2016; voce dell'allegato X per il nocciolino; limite della sansa umida nello spandimento; documenti dello stoccaggio delle acque | il titolare, con il consulente ambientale | default attuali; il nocciolino si vende con una conferma dell'ufficio | sottoprodotti, spandimento |
| 42 | Privacy: base giuridica dei solleciti a chi non ha dato il consenso e dei messaggi di servizio della prenotazione; la regola delle assenze nell'informativa (artt. 13 e 22 GDPR); conservazione dell'impronta del contatto per la campagna; come riemettere il link di gestione; informativa ai dipendenti sul registro attività (art. 4 L. 300/1970); 400 giorni per gli eventi tecnici, tra cui la rimozione dalla coda e il blocco dei link pubblici | il titolare, con il consulente privacy | eventi tecnici per 400 giorni (38); i riepiloghi di pagamento partono anche senza consenso finché «Richiedi il consenso del cliente per i riepiloghi di pagamento» resta spento; la prenotazione si accende solo con un'informativa pubblicata, che il titolare scrive con il consulente | informative, consensi, conservazione del registro |
| 43 | Registri HACCP obbligatori e loro conservazione; qual è il piano HACCP attuale? | il titolare, con il consulente HACCP o l'ASL | registri leggeri, senza obblighi fissati | HACCP |

#### Commercialista
| N. | Domanda | Chi la sblocca | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 44 | Prezzi del listino IVA inclusa e aliquota della molitura | il titolare, con il commercialista | IVA inclusa, aliquota di default 4 % (1) | listino, crediti, portale |
| 45 | Aliquote del nocciolino e dei sottoprodotti; aliquota e DDT della sansa venduta; soglia del 5 % sulla sansa lasciata al frantoio | il titolare, con il commercialista | ogni voce ha la sua aliquota, senza default (9); avviso oltre il 5 % se c'è il valore della sansa | listino, sansa |
| 46 | Molenda come permuta; trattamento degli storni | il titolare, con il commercialista | la consegna dell'olio della molenda conta come incasso per la data della fattura | fatture delle partite con molenda |
| 47 | Data della fattura immediata: può essere anteriore all'ultima fattura già numerata della serie (Circ. 14/E/2019)? Partita pagata in parte in olio alla consegna e in parte in contanti dopo: una TD01 alla data dell'ultimo pagamento, o una fattura per effettuazione? | il titolare, con il commercialista | la più tarda tra effettuazione e ultima fattura della serie, con avviso (18) | data predefinita delle fatture |
| 48 | Fatture differite in una serie D propria, anche con date anteriori all'ultima TD01 della serie A? | il titolare, con il commercialista | così (19) | serie |
| 49 | Al cambio di programma, serie nuova o numero di partenza, anche per i DDT? Avete già fatturato nell'anno con un altro programma (per esempio Fatture in Cloud)? | il titolare, con il commercialista | numero di partenza dichiarato prima del primo documento (45) | numerazione |
| 50 | Percentuali di compensazione di olio e olive con il DM in vigore | il titolare, con il commercialista | nessun valore: le inserisce un amministratore con la fonte (47) | soglie di legge |
| 51 | Autofattura con il prezzo fissato dopo la consegna (data, 12 giorni, variazione ex art. 26); fattura chiesta dopo il documento commerciale (doppio conteggio nei corrispettivi) | il titolare, con il commercialista | l'autofattura è una TD01 per consegna, con l'avviso «Autofattura in ritardo» oltre 12 giorni dalla consegna o dal pagamento; la fattura chiesta al banco rimanda al documento commerciale | conto proprio, banco |
| 52 | Cooperativa: regime IVA e aliquota dei soci in regime speciale; serie AS unica o per socio; effettuazione per il socio ordinario; IVA e TD04 dei ristorni; ritenuta per gli olivicoltori persone fisiche (esclusi dall'art. 65 TUIR?); soci forfettari e senza partita IVA; prevalenza; partecipazione qualificata; storno di un versamento dopo l'F24 della ritenuta; norma dal 2027 (art. 266 D.Lgs. 117/2026, da riscontrare) | il titolare, con il commercialista | (24, 46, 58); una sola serie AS per tutti i soci, con l'avviso di verificarla (71) | cooperativa |
| 53 | Bollo sulla natura N3.5; quali operazioni vanno con il sottotipo «Operazione esonerata», oltre al nocciolino; l'avviso «fattura tardiva» di un servizio non pagato contato dalla molitura; DDT: numerazione, copie, causale, indirizzo del destinatario; condizioni delle fatture estere | il titolare, con il commercialista | nota «bollo dovuto, da riscontrare»; avviso dalla molitura; DDT numerati per anno; fatture estere bloccate (44) | fatture, DDT |
| 54 | Dal 1/1/2027 valgono il TU IVA (D.Lgs. 10/2026) e il TU imposte sui redditi (D.Lgs. 117/2026): i riferimenti della tabella sono giusti? | il titolare, con il commercialista | i testi d'aiuto leggono la norma dalla tabella dei riferimenti, con la data di validità | tabella dei riferimenti normativi |

#### Collegamenti esterni
| N. | Domanda | Chi la sblocca | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 61 | Quale registratore telematico usate (modello e protocollo)? Quale intermediario SdI volete usare? | il titolare: il modello del registratore e la scelta dell'intermediario | i documenti del registratore si inseriscono a mano (12, 27); l'XML si invia allo SdI a mano | adattatori del registratore e dello SdI |

### 8.2 Dati del frantoio
Solo il titolare li conosce. Fino alla risposta vale la colonna «Oggi».

| N. | Dato | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 3 | Quante linee avete, con quale sistema di estrazione e con quale capienza ciascuna? | Titolare, Molitura | una sola capienza; la linea viene dalla prenotazione, dalla prima lettura manuale o, con una sola linea attiva, da sola (76, 82) | linee, «estratto a freddo», stima delle acque di vegetazione |
| 10 | Con quale laboratorio e quale panel fate le analisi? Le temperature per «a freddo» arrivano da sonde? | Titolare | laboratori e panel si inseriscono nella pagina Qualità; contano tutte le letture (16); un parametro mancante o un campione di una botte con altri carichi chiedono una conferma (14, 15) | qualità, lettore delle sonde |
| 12 | Confezionate olio DOP, IGP o biologico (logo UE, organismo di controllo, certificati C9)? Usate i collarini? | Titolare | campi DOP solo avviso (11); senza etichetta vietato per DOP (7); origine DOP su botte non certificata rifiutata (52); l'olio DOP «atto a divenire» si confeziona con l'origine 13, ma la denominazione in etichetta si stampa solo per l'olio certificato | confezionamento, etichette, controlli SIAN |
| 19 | Di chi è di solito la sansa del conto terzi, quali clienti la tengono, e dove va (sansificio, biogas, terreni)? | Titolare | resta al frantoio, si cambia per partita; la ricevuta non lo dice | sansa, codici proposti, ricevuta |
| 20 | La percentuale di sansa dichiarata al SIAN per lo stabilimento | Amministrazione | senza, la sansa non si registra | Regole della sansa |
| 22 | Spandete acque o sanse, su terreni vostri o di terzi, e in quale regione? | Titolare, Amministrazione | senza regione lo spandimento è spento; senza relazione tecnica una conferma (20); regole di spandimento dagli ADMINS (61) | spandimento |
| 23 | Cooperativa: da quale mese parte l'esercizio sociale? Il regime IVA e i prezzi di liquidazione netti o lordi sono in pausa con il commercialista (52). | Titolare | spenta; esercizio dal 1/7; prezzo netto con IVA aggiunta; regime «Non indicato» (24) | Regole della cooperativa |

### 8.3 Azioni del titolare
| N. | Azione | Dove | Stato |
|---|---|---|---|
| 64 | Provare la PWA su un dispositivo vero: Android, iPhone o iPad (app aggiunta alla schermata Home), Edge, con una notifica di prova | sulla UAT, che ha HTTPS pubblico, quando ha un dispositivo sotto mano | da fare: finora l'hanno provata solo gli E2E e l'audit |
| 76 | Creare la Cache Rule di Cloudflare per l'host della UAT, che rispetti le intestazioni di cache dell'origine | dashboard di Cloudflare | in corso con la sessione PWA. Il rilevamento dei bot resta acceso: la sessione PWA aggiunge un nonce alla CSP, che lascia passare lo script di Cloudflare |
| 80 | Attivare «Keep my email addresses private», così anche gli squash fatti da GitHub usano l'indirizzo anonimo | GitHub → Settings → Emails | da fare |
