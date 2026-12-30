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
  - accesso con Authentik (OIDC), database CNPG con Postgres 16, HSTS;
  - guida all'installazione: [docs/deploy/kubernetes.md](deploy/kubernetes.md).

| Branch | Contenuto | Stato |
|---|---|---|
| `main` su GitHub | tutto il lavoro, v0.1.9 | `e95aa83e` |
| `docs/piano-ripresa-uat` | questo aggiornamento | PR da aprire |
| i branch delle PR già unite | uno per PR, sul remoto | contenuti in `main` |
| i branch locali storici (`fase-*`, `refactor/*`, `feat/*`, `fix/*`, `docs/*`, `release/produzione`, `dev`…) | storici dei pacchetti | il loro lavoro è in `main` |

La storia è stata riscritta e pubblicata con un force push il 25/11: l'autore di tutti i commit è `Luca <luca.amoriello@hotmail.it>` e l'indirizzo di lavoro precedente non c'è più. Un clone fatto prima del 25/11 va rifatto.

### Stack di sviluppo del titolare
- È lo stack locale (`docker compose` senza `-p`), non la UAT. Il backend gira ancora con il codice del 29/12 (`1ac3c400`), senza le migrazioni `0147`-`0159`.
- Il 29/12 la sessione dell'interfaccia l'ha ricostruito su richiesta del titolare (`22deafea`), poi l'ha riavviato su `1ac3c400` senza un nuovo OK. Da allora nessuno lo tocca.
- Il riavvio aspetta l'OK del titolare (domanda 63). Ora che c'è la UAT è meno importante. Il comando, dalla radice del checkout principale su `main` aggiornato, è `docker compose up -d --build`.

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
- **E2E completo**: gira ogni notte su GitHub (`e2e.yml`) e su richiesta. Il primo giro notturno sul repository pubblico al 30/12 sera non risulta ancora (da verificare).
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
git config user.email "luca.amoriello@hotmail.it"   # identità del progetto, solo nel repo, mai quella di lavoro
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
| Identità | Si committa come `Luca <luca.amoriello@hotmail.it>`, configurata solo nel repository. L'indirizzo di lavoro precedente non va mai usato. |
| Remoto (dal 30/12) | <ul><li>Il titolare autorizza push, merge e CI in autonomia, quanto serve per arrivare al prodotto finito.</li><li>Si lavora a PR: un branch da `origin/main`, il titolo in Conventional Commits (decide la release), l'auto-merge con squash quando i controlli sono verdi (skill `flusso-pr`).</li><li>Una sessione non usa un'autorizzazione riferita da un'altra sessione. Senza un OK del titolare nella propria sessione, il push dei suoi branch e la PR li fa l'integratore.</li><li>La guardia dei comandi degli agenti blocca `git push`, `gh pr create` e `gh pr merge`: questi passi li fa la sessione principale.</li></ul> |
| Un solo `main` | Tutto il lavoro finisce, funzionante, in `main` su GitHub. Il ruleset lo impone: solo PR squash, storia lineare, i controlli obbligatori verdi. Niente `--admin` né bypass per unire una PR rossa. |
| Release | Le release le fa il workflow dai titoli delle PR. I tag `v*` sono immutabili: mai un tag a mano, mai spostarne uno. Un errore si corregge con una release nuova ([RELEASE.md](../RELEASE.md)). |
| Repository pubblico | Niente segreti, dati personali, dump, file dei clienti, URL interni né nomi di host della LAN, nel codice come nei messaggi. Il dominio della UAT si scrive `oilmillsoft.${DOMAIN}`. |
| Cluster | La sessione Flux si avvisa solo per le release che toccano il cluster: chiavi del Secret, values nuovi o rinominati, PVC, servizi esterni, migrazioni lunghe o non retrocompatibili. Le altre release le propone Renovate nel repository del cluster. |
| Avanzamento (direttiva del 29/12) | <ul><li>Si lavora senza attendere il consenso del titolare finché il prodotto non è giusto.</li><li>I punti aperti si decidono con la migliore pratica, come **scelte provvisorie** (§4.2).</li><li>Le domande restano per la fine (§8). Il titolare risponde, poi si cambia quello che serve.</li><li>Mai lavori lasciati a metà.</li><li>Già dal 13/11 si procedeva senza attendere conferme tra un blocco di lavoro e l'altro, con un resoconto a ogni chiusura.</li><li>Restano le regole su remoto e stack di sviluppo di questa tabella.</li></ul> |
| Stack di sviluppo | Lo stack del titolare (progetto compose `oilmillsoft`, cioè `docker compose` senza `-p`) non si ferma, non si riavvia e non si ricostruisce senza il suo OK esplicito, dato per quella volta. Finora l'OK c'è stato una volta sola, il 29/12, per `22deafea`. Le sessioni mettono la richiesta tra le domande. |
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

### 4.2 Scelte provvisorie da confermare
**Non sono decisioni del titolare.** Le hanno prese le sessioni di sviluppo con la migliore pratica, perché il lavoro non si fermasse. Ognuna ha una domanda per il titolare: le principali sono nel §8, tutte le altre nei casi d'uso ([analisi-funzionale/scelte-provvisorie.md](analisi-funzionale/scelte-provvisorie.md)). Quasi tutte si cambiano dalle Regole amministrative o dalle Impostazioni, senza toccare il programma.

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
79. [SECURITY.md](../SECURITY.md): le vulnerabilità si segnalano in privato su GitHub; la prima risposta arriva di norma entro una settimana; la correzione esce nella release patch successiva, con un advisory. (agente di sicurezza, PR #41)
80. Si resta su Django 5.2 LTS, Python 3.12, Postgres 16 e Node 24 fino a un upgrade pianificato. Renovate non propone i major del runtime né React 19 con Mantine 9. (integratore, PR #25 e #42)
81. Discovery dell'SSO: si legge solo dall'issuer configurato, scritto senza query né frammento, solo in https e senza seguire redirect. La configura solo il superuser. Una risposta che non è JSON è un errore del provider. (agente di sicurezza, PR #41 e #43)
82. Una molitura senza linea prende la linea della sua prima lettura di temperatura scritta a mano; le letture dei dispositivi non la impostano. (integratore, PR #9)

## 5. Prossimo lavoro

Il rilascio è chiuso: v0.1.9 è in UAT. Resta il lavoro qui sotto.

### Dopo il rilascio
- **Risposte del titolare e dei consulenti** (§8). Le risposte ai fascicoli vanno in `docs/analisi-funzionale/revisioni/`. Ogni regola da cambiare si riscrive e si corregge nel codice nello stesso commit, citando il suo ID (per esempio `UC-CON-01/R11`).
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
1. **Accessi**: le persone nei gruppi `oilmill-*` di Authentik (domanda 75) e un superuser locale per le emergenze.
2. **Prova della PWA su dispositivi veri**: Android, iPhone o iPad (iOS 16.4 o successivo, app aggiunta alla schermata Home) ed Edge, con una notifica di prova. In UAT l'HTTPS c'è già; servono l'indirizzo VAPID (domanda 74) e le impostazioni di Cloudflare (domanda 76).
3. **Dati reali**:
   - la configurazione iniziale di [go-live.md](go-live.md) §1.1, con il numero di partenza delle fatture prima della prima fattura;
   - l'import dei clienti dal vecchio gestionale;
   - chi accede al namespace e ai backup, che conterranno i dati personali dei clienti;
   - i messaggi in uscita: con i contatti veri, `outboundMessages` va deciso prima (email, SMS e push).
4. **Collegamenti esterni**:
   - il registratore telematico (modello e protocollo, domanda 61);
   - l'intermediario SdI (domanda 61);
   - il tracciato SIAN ufficiale S-AGE-ABAA-C3-11002 con le credenziali: finché mancano, i codici SIAN restano `verified=False` e il file è nel formato provvisorio.
5. **Conferme normative** che toccano il primo uso:
   - aliquote IVA della molitura, del nocciolino e dei sottoprodotti (domande 44 e 45);
   - percentuali di compensazione, senza le quali autofatture e fatture dei soci esonerati restano bloccate (domanda 50);
   - riferimenti normativi dal 1/1/2027 (TU IVA e TU imposte sui redditi), da controllare nella tabella dei riferimenti (domanda 54);
   - informative privacy (domanda 42);
   - regione dello spandimento, senza la quale lo spandimento resta spento (domanda 22).
6. **Risposte del titolare** almeno alle scelte provvisorie che valgono dal primo giorno: listino IVA inclusa, numero di partenza, partite dello stesso giorno, cooperativa e prenotazione spente, palette (§8).
7. **Prove con i dati veri**: la prova di accettazione di [go-live.md](go-live.md) §1 sull'installazione scelta, poi un backup con una prova di restore.

## 8. Domande per il titolare

Qui ci sono le domande che decidono una scelta provvisoria o il rilascio, senza doppioni. Per ognuna:
- **Oggi**: che cosa fa il programma adesso, con il numero della scelta del §4.2;
- **Cosa cambierebbe**: la parte del programma da modificare se la risposta è diversa.

Le domande 66-79 sono del 30/12; le altre tengono il numero del 29/12. Quelle risolte restano, segnate «Risolta», così i numeri citati altrove non cambiano. Oggi sono aperte 77 domande su 79: sono risolte la 60 e la 62, e la 64 lo è in parte.

Le domande regola per regola (oltre 300 per il titolare) sono nei fascicoli dell'analisi funzionale: [domande-aperte.md](analisi-funzionale/domande-aperte.md). Alcune domande sono per un consulente: il titolare le inoltra.

### 8.1 Dominio e normativa

#### Coda e molitura
| N. | Domanda | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 1 | Le pesate dello stesso cliente e dello stesso giorno vanno nella stessa partita? Volete scegliere «Aggiungi alla partita» anche per pesate di un altro giorno? Usate l'accodamento automatico? | Titolare | entrano da sole nella partita in coda dello stesso giorno (29) | impostazione `partita_join_mode`, pagine Pesate e Coda |
| 2 | Una partita inserita a mano, senza pesate, deve poter ricevere pesate? | Titolare | no (29) | servizio della partita |
| 3 | Quante linee avete e con quale sistema di estrazione? Volete indicare la linea di ogni partita e una capienza per linea? | Titolare, Molitura | una sola capienza; la linea arriva solo dalla prenotazione | coda e molitura, «estratto a freddo», stima delle acque di vegetazione |
| 4 | Le soglie della resa (8-30 %) sono giuste? Basta un avviso o volete una conferma? | Titolare | solo avviso (30) | controllo della resa |
| 5 | Il ritiro di una partita senza olio va impedito? | Titolare | permesso, l'olio si scrive anche dopo (31) | ritiro della partita |
| 6 | Le stime della coda devono usare i kg all'ora? | Titolare | media dei minuti delle ultime moliture (32) | previsioni su TV, coda e dashboard |
| 7 | Olio bloccato al completamento della molitura e molenda sempre in una botte del frantoio: vanno bene? | Titolare, Ufficio | sì (2, 3) | Regole amministrative |
| 8 | Il tipo di movimento «Uscita» della pesata manuale non cambia nessun calcolo: lo togliamo o gli diamo un significato? (facoltativa) | Titolare | resta senza effetto | pesata manuale |
| 66 | «Avanza…»: va bene che una partita prenotata tenga la linea della sua prenotazione finché la linea è attiva, che la linea liberata vada alla prima partita senza prenotazione, e che la pagina chieda la linea quando le due regole si incontrano? | Molitura, Titolare | così (68) | avanzamento della coda |
| 72 | Una molitura senza linea prende la linea della sua prima lettura di temperatura scritta a mano; le letture dei dispositivi non la impostano. Va bene? | Titolare, Molitura | così (82) | letture di temperatura, molitura |
| 73 | Con una sola linea attiva, la molitura salva quella linea da sola, anche sulle moliture vecchie (migrazione `0159`). Va bene? | Titolare, Molitura | così (76); una linea disattivata nel frattempo non passa alla molitura (77) | salvataggio della linea |

#### Olio, qualità, confezionamento e vendite
| N. | Domanda | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 9 | Chi classifica l'olio, e quando? Come si classificano i lotti confezionati prima dell'ultimo carico della botte, o che hanno preso tutto l'olio: con un'analisi propria, con la categoria della botte di allora, o in un altro modo? | Titolare, Amministrazione | restano «in attesa», con un avviso (50) | classificazione e lotti |
| 69 | Stornando una classificazione, i lotti che la migrazione del 29/12 non ha potuto ricollegare restano con la loro categoria, con un avviso: vanno riportati «in attesa» anche loro? | Titolare, Amministrazione | restano come sono (69) | storno delle classificazioni |
| 10 | Con quale laboratorio e quale panel fate le analisi? Le temperature per «a freddo» arrivano da sonde? Un parametro chimico mancante, o un campione da una botte con altri carichi, devono chiedere una conferma o bloccare? | Titolare | laboratori e panel si inseriscono nella pagina Qualità; conferma con motivo (14, 15); contano tutte le letture (16) | qualità e classificazione |
| 11 | L'olio «in attesa» e il lampante non si vendono e non si regalano, e confezionare l'«in attesa» chiede una conferma: va bene? | Titolare | così (10, 22, 51) | vendite, banco, DDT, omaggi |
| 12 | Confezionate olio DOP o IGP? Come gestite i collarini? Avete lotti biologici o DOP (logo UE, organismo di controllo, certificati C9)? Confezionate olio DOP non ancora certificato? | Titolare | campi DOP solo avviso (11); senza etichetta vietato per DOP (7); origine DOP su botte non certificata rifiutata (52); l'olio DOP «atto a divenire» si confeziona con l'origine 13, ma la denominazione DOP in etichetta si stampa solo per l'olio certificato | confezionamento, etichette, controlli SIAN |
| 13 | Lotto con l'anno (L26-0001), confezioni etichettate di default, TMC a 18 mesi, nessuna dicitura di legge già scritta nel programma: vanno bene? Usate la dicitura sull'acidità, con quali massimi? | Titolare | così (6, 7, 26, 54) | Regole del confezionamento, etichette |
| 14 | Alla restituzione immediata dell'olio serve un DDT? | Titolare, Ufficio | nessun DDT; la causale proposta parla di «conto deposito» (8) | consegna, DDT |
| 15 | Vendete sfuso a ristoranti o mense? Ci sono altri acquirenti con partita IVA che non sono operatori dell'olio? | Titolare (ICQRF per ristoranti e mense) | vietato ai privati, conferma per chi non è operatore, nessun controllo su altra sede e deposito (23, 53) | vendita di sfuso |
| 16 | Vendete olio confezionato vostro con DDT a negozi o ristoranti? Vendete all'estero? | Titolare | fatture estere fuori dal gestionale (44) | pacchetto delle fatture estere |
| 17 | Conto proprio: un fornitore per partita, B3, un A1 per pesata, conferma senza contratto scritto. Va bene? | Titolare, Amministrazione | così (21) | Regole del conto proprio |
| 18 | Vendete il nocciolino anche a privati di passaggio, senza nome? Basta il documento commerciale? | Titolare, Ufficio | si vende anche senza cliente, sempre con il documento commerciale | vendita del nocciolino |

#### Sottoprodotti
| N. | Domanda | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 19 | Di chi è di solito la sansa del conto terzi, e quali clienti la tengono? Dove va: sansificio, biogas, terreni? La ricevuta deve dire a chi resta? | Titolare | resta al frantoio, si cambia per partita; la ricevuta non lo dice | sansa, codici proposti, ricevuta |
| 20 | Qual è la percentuale di sansa dichiarata al SIAN per lo stabilimento? | Amministrazione | senza, la sansa non si registra | Regole della sansa |
| 21 | Chi registra la giacenza iniziale di sansa e acque e la sansa mancante? Serve recuperare anche le campagne passate? | Titolare, Amministrazione | solo chi può rettificare; solo la campagna corrente; il calo delle acque anche l'ufficio (60) | permessi dei movimenti |
| 22 | Spandete acque o sanse? Su terreni vostri o di terzi, in quale regione? Allegate sempre la relazione tecnica? Le regole di spandimento le cambia l'amministrazione o solo il superuser? | Titolare, Amministrazione | senza regione lo spandimento è spento; senza relazione una conferma (20); versioni dagli ADMINS (61) | spandimento |
| 67 | Acque di vegetazione: l'ufficio può stornare la propria misura finché la molitura non ha un'operazione SIAN confermata o inviata; dopo, solo gli amministratori. Va bene? | Titolare, Ufficio | così (67) | permessi dei movimenti delle acque |

#### Cooperativa, prenotazione, clienti, listino e crediti
| N. | Domanda | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 23 | Siete una cooperativa? Se sì: regime IVA, prezzi di liquidazione netti o lordi, inizio dell'esercizio sociale | Titolare (con il commercialista) | spenta; netto con IVA aggiunta; regime «Non indicato»; esercizio dal 1/7 (24) | Regole della cooperativa |
| 24 | Con la cooperativa accesa, va bene che la pesata di un socio senza una scelta segua la «Consegna del socio di default», che «Conto terzi» valga come servizio per quella pesata, e che cambiando il cliente la scelta fatta per il cliente di prima si cancelli? | Titolare, Ufficio | così (59) | pesate dei soci |
| 25 | L'ufficio non vede le fatture per conto dei soci né i loro scarti, né i pagamenti del conto proprio che pagano liquidazioni dei soci. Vede gli eventi dei conferimenti, con id e numero del socio, se legge i conferimenti. Va bene? | Titolare | così (38, 46, 65) | permessi, Registro attività |
| 26 | Accendete la prenotazione online? Con quale canale, SMS o email? Vanno bene i limiti e la regola delle assenze? Una prenotazione trattenuta per le assenze può registrare l'arrivo anche dal tablet, senza la conferma dell'ufficio? | Titolare, Ufficio | spenta; codice al contatto; 300 codici al giorno, 6 per contatto; assenze trattenute (25); arrivo registrabile anche dal tablet (72) | Regole della prenotazione |
| 27 | Il tablet deve vedere il telefono del cliente? | Titolare | no (35) | elenco clienti del tablet |
| 28 | Unendo due clienti doppi, passano tutti i crediti o solo quelli aperti? Va bene che il doppione si elimini? | Titolare, Ufficio | tutti; il doppione si elimina (36) | unione dei clienti |
| 29 | Import dal vecchio gestionale: i nomi sono tutti «Cognome Nome»? Un codice fiscale con il controllo sbagliato va importato e corretto dopo, invece di scartare il cliente? Con la cooperativa accesa, va bene che un socio del vecchio gestionale entri come non socio e si ammetta poi dal libro soci? | Titolare, Ufficio | nomi «Cognome Nome»; email importate se valide; il cliente con il CF sbagliato si scarta; il socio entra come non socio, con un avviso (73) | import dei clienti |
| 30 | Un cliente con il fascicolo valido nella campagna precedente vale come «Da riconfermare» per una campagna: va bene? | Titolare, Amministrazione | così (4) | autoconsumo e fascicolo |
| 31 | Le nuove versioni delle soglie di legge le crea anche l'amministrazione, non solo il superuser: va bene? | Titolare | così (5) | permessi delle soglie |
| 32 | Eliminando un listino, le partite aperte devono passare al precedente o volete un avviso prima? Va bene che i prezzi di sottoprodotti e prodotto finito si cambino anche su un listino già in uso? | Titolare, Amministrazione | passano senza avviso; prezzi di sottoprodotti e prodotto finito modificabili (28) | listino |
| 33 | Crediti: gli incassi senza documento non si chiudono a mano; «Annulla consegna» riapre solo gli addebiti chiusi da quella consegna e chiede prima di togliere un acconto imputato; gli acconti vanno al credito della consegna. Va bene? Con la molenda a percentuale, i servizi si pagano sempre in denaro? | Titolare | così (39-42) | crediti, consegna, molenda |
| 34 | La pagina della partita sulla TV deve invitare a usare il QR della ricevuta per l'area cliente? | Titolare | non lo fa (43) | pagina della TV |
| 68 | Serie dei soci (AS): chi la attiva, e dopo quale verifica con il commercialista? Va bene che il totale di una fattura del socio collegata a un pagamento si confronti con quanto il pagamento ha versato per quella liquidazione? | Titolare, Amministrazione | attiva all'inizio; la attiva o disattiva un amministratore, con un motivo (71); confronto con il versato (74) | serie dei soci, liquidazioni |

#### Domande ai consulenti
| N. | Domanda | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 35 | Conferma dei codici SIAN, di categoria e di origine, e tracciato ufficiale. Soglia mensile da 500 o 700 kg; T0A ritirato giorni dopo; miscele BIO e DOP (T11 e T12); TL o TL1 per l'olio di terzi; campi DOP; nocciolino come movimento di sansa | ICQRF, AGEA | codici di default, tutti non verificati | codici SIAN, adattatore ufficiale |
| 36 | G o TG per la sansa di T0A e T0B (la domanda prioritaria) | ICQRF | default attuale; la bozza della sansa del cliente nasce senza codice e lo sceglie l'amministratore (17) | codici della sansa |
| 37 | «Estratto a freddo»: quali punti di misura sotto i 27 °C valgono? Il flag va anche su T12, M1 e sul TL? O0 o T10 per l'olio di terzi? | ICQRF | contano tutte le letture (16) | qualità, SIAN |
| 38 | Come si corregge un conferimento di un socio convalidato per errore come A1 invece di T0A? Come si registra l'A1 di un conferimento con il prezzo da determinare? | ICQRF | nessuna funzione dedicata | registro SIAN della cooperativa |
| 39 | Confezionato e banco: S1-S3 del confezionato, C9 per botte o per kg, X in una botte biologica o DOP, C8 con il documento commerciale, S0 a cavallo del 30/6, origine specifica, area nella triangolazione, identificativo dell'impianto di condizionamento | ICQRF | S0 settimanale per lotto (27) | SIAN del confezionato e del banco |
| 40 | Il divieto di confezionare lampante per la vendita al dettaglio va citato come Reg. UE 1308/2013, all. VII parte VIII? | consulente normativo o ICQRF | il programma blocca; il manuale non cita la norma | testo del manuale |
| 41 | Condizioni dell'art. 184-bis e documenti del DM 264/2016; voce dell'allegato X per il nocciolino; limite della sansa umida nello spandimento; documenti dello stoccaggio delle acque | consulente ambientale | default attuali; il nocciolino si vende con una conferma dell'ufficio | sottoprodotti, spandimento |
| 42 | Privacy: base giuridica dei solleciti a chi non ha dato il consenso e dei messaggi di servizio della prenotazione; la regola delle assenze nell'informativa (artt. 13 e 22 GDPR); conservazione dell'impronta del contatto per la campagna; come riemettere il link di gestione; informativa ai dipendenti sul registro attività (art. 4 L. 300/1970); 400 giorni per gli eventi tecnici, tra cui la rimozione dalla coda e il blocco dei link pubblici | consulente privacy | eventi tecnici per 400 giorni (38); i riepiloghi di pagamento partono anche senza consenso finché «Richiedi il consenso del cliente per i riepiloghi di pagamento» resta spento; la prenotazione si accende solo con un'informativa pubblicata, che il titolare scrive con il consulente | informative, consensi, conservazione del registro |
| 43 | Registri HACCP obbligatori e loro conservazione; qual è il piano HACCP attuale? | consulente HACCP o ASL, titolare | registri leggeri, senza obblighi fissati | HACCP |

### 8.2 Fisco (commercialista)
| N. | Domanda | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 44 | Prezzi del listino IVA inclusa e aliquota della molitura | commercialista, titolare | IVA inclusa, aliquota di default 4 % (1) | listino, crediti, portale |
| 45 | Aliquote del nocciolino e dei sottoprodotti; aliquota e DDT della sansa venduta; soglia del 5 % sulla sansa lasciata al frantoio | commercialista | ogni voce ha la sua aliquota, senza default (9); avviso oltre il 5 % se c'è il valore della sansa | listino, sansa |
| 46 | Molenda come permuta; trattamento degli storni | commercialista | la consegna dell'olio della molenda conta come incasso per la data della fattura | fatture delle partite con molenda |
| 47 | Data della fattura immediata: può essere anteriore all'ultima fattura già numerata della serie (Circ. 14/E/2019)? Partita pagata in parte in olio alla consegna e in parte in contanti dopo: una TD01 alla data dell'ultimo pagamento, o una fattura per effettuazione? | commercialista | la più tarda tra effettuazione e ultima fattura della serie, con avviso (18) | data predefinita delle fatture |
| 48 | Fatture differite in una serie D propria, anche con date anteriori all'ultima TD01 della serie A? | commercialista | così (19) | serie |
| 49 | Al cambio di programma, serie nuova o numero di partenza, anche per i DDT? Avete già fatturato nell'anno con un altro programma (per esempio Fatture in Cloud)? | commercialista, titolare | numero di partenza dichiarato prima del primo documento (45) | numerazione |
| 50 | Percentuali di compensazione di olio e olive con il DM in vigore | commercialista | nessun valore: le inserisce un amministratore con la fonte (47) | soglie di legge |
| 51 | Autofattura con il prezzo fissato dopo la consegna (data, 12 giorni, variazione ex art. 26); fattura chiesta dopo il documento commerciale (doppio conteggio nei corrispettivi) | commercialista | l'autofattura è una TD01 per consegna, con l'avviso «Autofattura in ritardo» oltre 12 giorni dalla consegna o dal pagamento; la fattura chiesta al banco rimanda al documento commerciale | conto proprio, banco |
| 52 | Cooperativa: regime IVA e aliquota dei soci in regime speciale; serie AS unica o per socio; effettuazione per il socio ordinario; IVA e TD04 dei ristorni; ritenuta per gli olivicoltori persone fisiche (esclusi dall'art. 65 TUIR?); soci forfettari e senza partita IVA; prevalenza; partecipazione qualificata; storno di un versamento dopo l'F24 della ritenuta; norma dal 2027 (art. 266 D.Lgs. 117/2026, da riscontrare) | commercialista | (24, 46, 58); una sola serie AS per tutti i soci, con l'avviso di verificarla (71) | cooperativa |
| 53 | Bollo sulla natura N3.5; quali operazioni vanno con il sottotipo «Operazione esonerata», oltre al nocciolino; l'avviso «fattura tardiva» di un servizio non pagato contato dalla molitura; DDT: numerazione, copie, causale, indirizzo del destinatario; condizioni delle fatture estere | commercialista | nota «bollo dovuto, da riscontrare»; avviso dalla molitura; DDT numerati per anno; fatture estere bloccate (44) | fatture, DDT |
| 54 | Dal 1/1/2027 valgono il TU IVA (D.Lgs. 10/2026) e il TU imposte sui redditi (D.Lgs. 117/2026): i riferimenti della tabella sono giusti? | commercialista | i testi d'aiuto leggono la norma dalla tabella dei riferimenti, con la data di validità | tabella dei riferimenti normativi |

### 8.3 Interfaccia
| N. | Domanda | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 55 | «Storna» sugli scontrini del banco dai Documenti fiscali solo per un errore di registrazione, e annullo fiscale solo dal banco: va bene, o anche l'errore di registrazione si corregge dal banco? | Titolare, Amministrazione | così (49, scelta provvisoria dell'integratore); la riga offre «Annulla dal banco» | Documenti fiscali, banco |
| 56 | Virgola nei campi decimali | Titolare | virgola in italiano, punto in inglese, accettati tutti e due (63) | campi di kg, litri ed euro |
| 57 | Accodamento senza rete: va bene la proposta «Secondo le Impostazioni»? | Titolare | così (34) | coda senza rete |
| 58 | Una fattura annullata si sostituisce solo con lo stesso tipo di documento, mai con una nota di credito: va bene? | Titolare, Amministrazione | così (48) | fatture elettroniche |
| 59 | Bozze SIAN: badge a ogni correzione (tolleranza 0,00); extra vergine e vergine solo con un'analisi, anche per C4 e T0A; lampante con il solo motivo; committente dal codice soggetto SIAN o dal CUAA. Con «Lampante senza analisi» a «Blocca», basta un'analisi qualsiasi? Con «Chiedi una conferma», la bozza deve rifiutare almeno la categoria che un'analisi smentisce? Un'analisi senza un parametro chimico deve lasciare l'olio «in attesa» nella bozza? | Amministrazione, Titolare | così (55-57, 70) | bozze e file SIAN |
| 60 | Risolta il 29/12: le tre scelte della PWA le ha decise la sessione PWA su delega del titolare (§4.1) | — | interruttore generale acceso, installazione senza banner, «Ripara l'app» | — |
| 70 | La palette nuova va bene? Le catture prima e dopo (22 schermate ciascuna) sono in `~/oilmillsoft-notes/ux/2026-12-29-palette/`, fuori dal repository. | Titolare | superfici neutre e colori del frantoio come accenti, con i valori della scelta 66 | tema dell'interfaccia (`apps/web-ui/src/ui/theme.js`) e palette nelle Impostazioni |
| 71 | Un conferimento del socio approvato con le regole vecchie, a cui si revoca l'approvazione, torna «da valorizzare» senza la valorizzazione e lo prende il piano: va bene, o va lasciato «valorizzato» e stornato a mano? | Titolare, Amministrazione | torna da valorizzare (75) | revoca dell'approvazione delle assunzioni, piano di liquidazione |

### 8.4 Infrastruttura e repository
| N. | Domanda | Per chi | Oggi | Cosa cambierebbe |
|---|---|---|---|---|
| 61 | Quale registratore telematico usate (modello e protocollo)? Quale intermediario SdI volete usare? | Titolare | i documenti del registratore si inseriscono a mano (12, 27); l'XML si invia allo SdI a mano | adattatori del registratore e dello SdI |
| 62 | Risolta il 30/12: repository pubblico, push e merge in autonomia, release automatiche con i tag `v*` immutabili (§4.1) | — | v0.1.0-v0.1.9 pubblicate | — |
| 63 | Riavviare lo stack di sviluppo locale (progetto compose `oilmillsoft`) per applicare le migrazioni `0147`-`0159` e vedere l'interfaccia di oggi? Meno urgente, ora che c'è la UAT. | Titolare | nessuno lo tocca senza OK; finché non si riavvia, il backend gira con il codice di `1ac3c400` | stack di sviluppo |
| 64 | In parte risolta: in UAT l'HTTPS viene dal cluster. Quando proviamo la PWA su dispositivi veri (Android, iPhone, Edge)? Per un'installazione compose resta da scegliere tra un dominio con Let's Encrypt e la CA locale. | Titolare | provata dagli E2E e dall'audit sulla UAT, mai su un dispositivo; `.env.example` parte dal dominio (`acme_dns`) | installazione e notifiche |
| 65 | Requisiti del server, proxy pubblico con certificato per la coda pubblica, log del K54 su cartella condivisa: si possono provare in campagna? | Titolare | valori e strade provvisori del manuale (64) | manuale di installazione |
| 74 | Quale indirizzo email va nel contatto delle notifiche push (`OILMILL_VAPID_SUBJECT`, `mailto:`)? Apple rifiuta `example.com`. | Titolare | da impostare nel Secret della UAT | Secret della UAT, nessun codice |
| 75 | Chi va in quale gruppo di Authentik: `oilmill-superuser`, `oilmill-admin`, `oilmill-office`, `oilmill-tablet`, `oilmill-forklift`, `oilmill-viewer`? | Titolare | gruppi creati e vuoti; chi non è in un gruppo è rifiutato; `oilmill-superuser` va tenuto ristretto | Authentik, nessun codice |
| 76 | Cloudflare per l'host della UAT: una Cache Rule che rispetti le intestazioni dell'origine e JS Detections spento? | Titolare | da impostare: oggi Cloudflare riscrive il `no-cache` di `sw.js` e inietta uno script che la CSP blocca | impostazioni di Cloudflare, nessun codice |
| 77 | Questo piano, pubblico, contiene l'email del titolare (l'identità dei commit, già in tutti i commit pubblici): la teniamo? | Titolare | c'è, nel §2 e nel §3 | questo file |
| 78 | I commenti `<!-- DA VERIFICARE -->` nelle pagine del manuale si leggono su GitHub (rimandi al codice, nessun dato personale): li teniamo o li spostiamo fuori dal repository? | Titolare | restano nelle pagine | pagine di `docs/manuale/` |
| 79 | Vanno bene i tempi di SECURITY.md: prima risposta di norma entro una settimana, correzione nella release patch successiva? | Titolare | così (79) | `SECURITY.md` |
