# Piano di ripresa (aggiornato al 2/1/2027, v0.8.1)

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

## 1. Stato al 2/1/2027

### Repository e versioni
- Il repository `lucaam/oilmillsoft` su GitHub è **pubblico** dal 30/12. `main` è a `5e2da14f`, cioè la release **v0.8.1**. Il branch di integrazione `release/produzione` si è fermato al primo push (`ef943bde`) e non si usa più.
- **Regole di `main`** (ruleset di GitHub):
  - si entra solo con una PR unita con squash, con storia lineare;
  - 21 controlli obbligatori, più la regola del code scanning: una PR non passa con errori di CodeQL, Semgrep, Trivy o Hadolint, né con avvisi di sicurezza high o superiori.
- I tag `v*` sono immutabili (ruleset «release tags»).
- **Release automatiche** ([RELEASE.md](../RELEASE.md)):
  - ogni PR fusa con un titolo `fix` o `feat` produce una versione: dalla v0.1.0 alla v0.1.9 il 30/12, poi 34 versioni dalla v0.1.10 alla v0.5.4, tra il 30/12 sera e l'1/1, e altre 5 il 2/1, dalla v0.5.5 alla v0.8.1;
  - le minori vengono dai `feat`: v0.2.0 le email HTML (#105), v0.3.0 lo svuotamento di un lotto lampante (#112), v0.4.0 la versione nelle immagini (#127), v0.5.0 la versione nel menu utente (#135), v0.6.0 le novità di ogni versione (#161, #163), v0.7.0 il banner «Novità» (#174), v0.8.0 i «Fatti senza riga» del SIAN e i quattro occhi sulle registrazioni a mano (#167);
  - ogni versione pubblica tre immagini su GHCR (backend, web, ingestion; amd64 e arm64), firmate con cosign e attestate, e il chart Helm OCI con la stessa versione. Dalla v0.4.0 le immagini conoscono la propria versione e il commit;
  - dalla v0.6.0 le note della release si aprono con le «Novità», l'immagine web serve `/novita.json` e ogni release ripubblica la documentazione online (#161).
- **Documentazione online** (GitHub Pages): <https://lucaam.github.io/oilmillsoft/> e il manuale su <https://lucaam.github.io/oilmillsoft/manuale/>, con la pagina «Novità» rigenerata a ogni release (#159, #161).
- **Licenza**: PolyForm Noncommercial 1.0.0 ([LICENSE.md](../LICENSE.md)).
- **Renovate** è installato. React 19, Mantine 9, Vite 8 ed ESLint 10 sono arrivati il 31/12 (#69); dal 2/1 la regola che tiene fuori i major di React e Mantine nomina i prossimi, React 20 e Mantine 10 (#150). I major del runtime (Django, Python, Postgres, Node, Redis) restano upgrade pianificati: Renovate non li propone.
- **Analisi statica** su ogni PR: CodeQL, Semgrep CE, Trivy, Hadolint, Dependency review; OpenSSF Scorecard su `main`. Le segnalazioni di sicurezza seguono [SECURITY.md](../SECURITY.md).
- **UAT** nel cluster Kubernetes del titolare, gestito con Flux da un'altra sessione («Upgrade versioni app e Immich»):
  - indirizzo `https://oilmillsoft.${DOMAIN}`: il dominio vero non si scrive nel repository pubblico;
  - versione v0.5.4, verificata l'1/1 in tarda serata (lo schema si ferma alla `0159`). Alla sessione Flux è stata mandata la v0.8.1, con la migrazione `0160`: il suo resoconto è in attesa;
  - accesso con Authentik (OIDC): il primo accesso, con il primo utente, è fatto;
  - database CNPG con Postgres 16, HSTS;
  - nessun server SMTP: le email degli avvisi non partono (§8.3, n. 81);
  - guida all'installazione: [docs/deploy/kubernetes.md](deploy/kubernetes.md).

| Branch | Contenuto | Stato |
|---|---|---|
| `main` su GitHub | tutto il lavoro, v0.8.1 | `5e2da14f` |
| `docs/piano-ripresa-2027-01-02` | questo aggiornamento | PR da aprire (sessione principale) |
| i branch delle PR già unite | uno per PR, sul remoto | contenuti in `main`; nessuna PR aperta al 2/1 |
| i branch locali storici (`fase-*`, `refactor/*`, `feat/*`, `fix/*`, `docs/*`, `release/produzione`, `dev`…) | storici dei pacchetti | il loro lavoro è in `main` |

La storia è stata riscritta e pubblicata con un force push il 25/11, con un solo autore e senza l'indirizzo di lavoro precedente. Un clone fatto prima del 25/11 va rifatto.

Indirizzo email nei commit:
- i commit fatti in locale usano l'indirizzo anonimo di GitHub (§3);
- gli squash con cui GitHub unisce le PR hanno invece come autore l'indirizzo personale del titolare, come la storia precedente. Oggi lo hanno tutti i commit di `main` tranne uno (#12, di Renovate), compresi i 33 squash dopo la v0.5.4;
- finché il titolare non attiva «Keep my email addresses private», l'API di GitHub rifiuta l'indirizzo anonimo come autore del merge (§8.3, n. 80);
- toglierlo dai commit già pubblicati vuol dire riscrivere la storia con un force push: si fa solo con un suo OK esplicito.

### Stack di sviluppo del titolare
- È lo stack locale (`docker compose` senza `-p`), non la UAT. Il backend gira ancora con il codice del 29/12 (`1ac3c400`, container creati il 29/12), senza le migrazioni `0147`-`0160`.
- Il 29/12 la sessione dell'interfaccia l'ha ricostruito su richiesta del titolare (`22deafea`), poi l'ha riavviato su `1ac3c400` senza un nuovo OK. Da allora nessuno lo tocca.
- Non è più il riferimento: lo è la UAT. Lo riallinea l'integratore alla fine del lavoro in corso (§3, decisione sulla domanda 63), con cura per i suoi dati:
  - prima un dump del database (§2);
  - poi, dalla radice del checkout principale su `main` aggiornato, `docker compose up -d --build`;
  - per aprire l'interfaccia da un tablet della LAN servono, nel `.env` della radice, `OILMILL_EXTRA_CSRF_ORIGINS` e `VITE_ALLOWED_HOSTS`: l'IP della LAN non è più nel repository (#86).

### Lavoro concluso

**Novembre 2026**: le fasi 1-5 della [ROADMAP.md](ROADMAP.md). Il piano della fase 2 è in [specs/fase-2-piano.md](specs/fase-2-piano.md). I pareri di dominio, scritti prima del codice, sono in [specs/](specs/).

| Periodo | Contenuto |
|---|---|
| Fase 1 (11-12/11) | Stabilizzazione in 24 passi: sicurezza, permessi per ruolo, privacy, partita con N pesate, campagna e contatori, coda, ricavi in decimali esatti, stack di produzione, backup, runbook. |
| Fase 2 (12-25/11) | Tabellone della coda, pesate, clienti, tabelle uniformi, lavoro senza rete con una coda di invio, accesso SSO di sviluppo, simulatori. Provenienza, listino e addebiti, ricevuta con QR e PIN, statistiche, modelli degli avvisi. Autoconsumo e fascicolo, consegna, molenda e giacenze, crediti e incassi, riconciliazione, portale del cliente, solleciti. Confezionamento con lotto e DDT, registro SIAN con bozze, revisione e conferma a quattro occhi, nocciolino. |
| Fasi 3 e 4 (25-26/11) | Archivio protetto dei file, qualità (analisi, classificazione, «estratto a freddo»), sansa, acque di vegetazione e spandimento, fattura elettronica con invio manuale e ricevute SdI, documenti del registratore telematico (inseriti a mano), HACCP leggero. |
| Fase 5 (26-27/11) | Conto proprio (acquisti di olive e di olio, vendita di sfuso, autofatture), prenotazione della molitura, prodotto finito ed etichette, vendita al banco, cooperativa. |

**Dicembre 2026** (28-30/12, rilascio di produzione):
- **Interfaccia nuova** su Mantine 8 (Mantine 9 dal 31/12), con il design system in `apps/web-ui/src/ui/`. Elastic UI è stata tolta. Undici checkpoint sono nella release:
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
- **Manuale utente** in `docs/manuale/` (Astro Starlight, solo italiano), allineato al checkpoint 11 (poi alle PR dell'1/1 e del 2/1, sotto) e pubblicato anche sulle Pages. nginx lo serve su `/manuale/` e l'interfaccia lo apre dal link «Guida». Gli screenshot usano dati di prova propri, con nomi inventati (`seed_e2e --manuale`).
- **Analisi funzionale** in `docs/analisi-funzionale/`: 72 casi d'uso con regole, domande e scelte provvisorie, e fascicoli HTML per ruolo da far rivedere al personale. La [sintesi delle differenze](analisi-funzionale/sintesi-differenze.md) ordina i 39 problemi principali per gravità. Il 30/12 i casi d'uso erano allineati al checkpoint 11 (`main` `7181a8d7`); dall'1/1 lo sono a `30246f49` (sotto).
- **Agenti e skill di Claude Code** in `.claude/`: 17 agenti e 16 skill, compresi quelli per CI, release e Renovate e la skill `flusso-pr`, più una guardia dei comandi.
- **Pubblicazione e UAT** (30/12, su richiesta del titolare):
  - scansione dei segreti su tutta la storia prima del primo push;
  - repository pubblico, pipeline CI per area con i test del backend divisi in parti, release firmate, Pages, licenza;
  - aggiornamenti di sicurezza delle dipendenze;
  - analisi statica, con le correzioni vere: nginx inoltra solo l'upgrade del websocket, container non root, la discovery dell'SSO limitata all'issuer;
  - il deploy della UAT con Flux;
  - le ultime correzioni (PR #3, #9, #31, #35, #37, #43).

**Dal 30/12 sera all'1/1** (da v0.1.10 a v0.5.4): l'ondata «limiti noti», chiesta dal titolare il 30/12, e i suoi seguiti. Circa 100 PR, per tema:
- **Ordine dei lock e deadlock**:
  - ogni percorso di crediti, incassi e documenti blocca prima le partite che cita, nello stesso ordine di coda e molenda (#59, #66, #82, #106, #114, #141); le ricevute NS si bloccano in ordine (#93);
  - i test in `oilmill/tests/test_lock_order_payments.py` forzano le corse tra due thread: prima delle correzioni finivano in deadlock;
  - un deadlock che il database ha annullato risponde 503 `database_conflict` con `Retry-After: 1`, non più 500, e la coda offline riprova (#143).
- **Codici d'errore**: un `code` ha un solo status; il conflitto con una riga salvata è 409; la data futura è solo `date_in_future`; tolti i campi doppi della dashboard e dei ricavi; un `code` anche sui link pubblici e su `PATCH /me/` (#67, #85, #107, #114, #129, #137).
- **Backend**:
  - una sola regola per le scadenze SIAN (#59);
  - un lotto lampante o «in attesa» non va nemmeno al punto vendita aziendale (#62), e svuotare un lotto lampante in olio di un'altra categoria chiede una conferma (#112);
  - la partita prenotata prende un posto libero in coda, senza pari merito (#66);
  - il numero del cliente non si svuota in modifica (#139);
  - scritture concorrenti di modelli e listini danno 409 (#93); la creazione degli utenti è atomica (#85).
- **Pulizie del backend**, a contratto invariato: codice morto (#60); un solo `get_current` per le configurazioni, e i contratti di import-linter tutti rispettati (#71); docstring più corte e un solo invio realtime (#90); un solo `parse_day` (#94); la politica SIAN letta in un punto e gli audit da `services.audit` (#95); un solo `NoStoreMixin` (#96).
- **Infrastruttura dei test**:
  - i test di migrazione in una cartella propria e in un job a parte (#119, #121, #140); il Postgres dei test senza fsync (#119);
  - i seed sopravvivono al flush, ogni worker clona un database template, un `conftest.py` comune (#122);
  - test ed E2E validi anche il 1° gennaio (#59, #126); nel seed E2E le moliture vengono dopo le pesate (#59, #73);
  - E2E nominati per area, senza skip che nascondono una regressione, con assert che possono fallire e tre corse corrette (#132);
  - il test della privacy non scambia più un orario o una sequenza per un importo (#144); il timer dei toast non sopravvive al file di test (#146).
- **CI e release**:
  - il controllo delle docs su ogni file che le tocca, l'E2E completo in parallelo, la prova di backup e restore, gli shard bilanciati sulle durate salvate (#81);
  - un solo script di guardia, un giro notturno di sicurezza della release, i chart fissati per digest, i push delle immagini ripetuti (#80);
  - lo SHA-256 dei binari scaricati da GitHub (#113);
  - dipendenze: minimatch, e pytest-xdist con pytest-split nel `uv.lock` (#58); glob e js-yaml (#65); nginx 1.31 e il modulo DNS di Caddy (#78).
- **Container**: i servizi di produzione senza capability, con `no-new-privileges` e limiti di memoria; il backup con la prova di restore (`OILMILL_BACKUP_VERIFY_RESTORE=1`); nessun IP della LAN nel repository (#86). I dispositivi si fermano su SIGTERM (#93).
- **Bilancia e muletto**: il lettore della bilancia limita la riga, le connessioni e l'attesa di un dispositivo muto (#115); il daemon del K54 legge al massimo 64 KiB per riga (#63), e una riga senza un peso valido va tra gli scarti senza fermarlo (#79).
- **Sicurezza**, i seguiti della revisione del 30/12: report dell'import mascherati e fuori da git, permessi dell'ingest in `permissions.py`, loghi oltre 4096 pixel per lato rifiutati (#63); un logo salvato troppo grande non si decodifica (#92); il manuale esegue solo i propri script (#51).
- **Email**: le email ai clienti in HTML con il marchio del frantoio, e l'anteprima dei modelli dall'elenco (#105); senza l'indirizzo dello stabilimento, il piè di pagina mostra la sede legale (#109).
- **Interfaccia**: React 19, Mantine 9, Vite 8 ed ESLint 10 (#69). Poi due giri di correzioni:
  - limiti noti e caccia allo slop del 31/12 (#57, #64, #68, #76, #83, #84, #89, #97-#102, #108, #110, #111): errori di lettura con «Riprova» invece di pagine vuote, niente salvataggi senza la lettura, altre pagine sul design system, testi senza citazioni di legge;
  - revisione UX dell'1/1 (#125, #128, #130, #131, #134, #142): testi leggibili in modo scuro, il focus che torna dopo un drawer, bersagli da 48 px, il link «Vai al contenuto», la TV su una colonna sul telefono, la prenotazione pubblica che dice cosa manca.
- **PWA**: il soggetto VAPID senza email (#48); nessuna CDN inietta script nelle pagine, e il nonce della #46 è tolto (#53); una release trovata sul server si cerca di nuovo, e la ricarica si propone solo per un bundle diverso (#138); le sonde non cambiano lo stato della rete (#145).
- **Versione nell'interfaccia**, chiesta dal titolare: le immagini conoscono versione e commit, e l'API li dà solo agli utenti autenticati (#127); il menu utente mostra la versione, e una pagina più vecchia del server propone l'aggiornamento (#135).
- **Revisioni**, ognuna con i suoi seguiti:
  - infrastruttura, 31/12 (#80, #81, #86, #113);
  - caccia allo slop del backend e dell'interfaccia, 31/12 (#60, #71, #83, #89-#98);
  - suite di test del backend, 1/1 (#119, #121, #122);
  - il range `efdface0..0e5beb48` (#114);
  - backend su più PR, 1/1: ha trovato un deadlock vero (#141, #143);
  - UX, 1/1 (sopra).
- **Manuale**: tutti gli screenshot rifatti, con username neutri e i due che mancavano (#54, #70); i seguiti dell'interfaccia, delle email e gli screenshot del nuovo anno (#44, #50, #56, #72, #74, #88, #91, #116).
- **Analisi funzionale**: i casi d'uso allineati a `main` fino a `30246f49` (#49, #103, #118, #133); gli obblighi di legge separati dalle scelte, e le decisioni dell'integratore del 30-31/12 (#55, #104).
- **Agenti e skill**: la skill delle catture (#75, #87, #117, #123, #124) e la guardia dei comandi (#120).
- **Punti del piano del 30/12 chiusi** e verificati su `main`:
  - il contratto degli errori e i campi doppi (#67, #85); i `code` di `views/profile_public.py` (#67);
  - le tre copie di `get_current`, ora il mixin `SingleRowConfiguration` (#71); le tre funzioni usate solo dai test (#60); i contratti di import-linter (#60, #71);
  - l'avviso di minimatch (#58); pytest-xdist e pytest-split nel `uv.lock` (#58); React 19 con Mantine 9 (#69);
  - l'ordine dei lock tra `link_credit`, `create_document`, riconciliazione e coda o molenda (#59, #66, #114, #141);
  - la pagina Crediti mostra gli errori di lettura (#57); il link di una notifica trova la pesata anche se non è caricata (#57, #99); la barra di avanzamento scura a 3:1 (#57, #100); la parità delle traduzioni inglesi (#57);
  - il filtro `due_state=soon` del SIAN (#59); l'E2E delle fatture che si saltava il 1° gennaio (#59, #132); `PriceListFactory` data nel passato (#59); il test a thread tra ordinanza e spandimento (#59); il seed E2E (#59, #73);
  - le posizioni a pari merito delle prenotazioni (#66);
  - il soggetto VAPID senza email (#48) e il nonce della CSP (#53);
  - i 2 screenshot mancanti del manuale e gli username `e2e.*` (#54, #70);
  - i casi d'uso dopo `7181a8d7` (#49, #103, #118, #133);
  - le etichette tagliate sulle card della coda: la revisione UX dell'1/1 trova a posto la coda al tablet.

**Il 2/1** (da v0.5.5 a v0.8.1, PR #148-#178): le richieste del titolare del 2/1 e l'ondata che ne è seguita, con le sue revisioni. Per tema:
- **Richieste del titolare**:
  - «aggiorna»: la riga dello stack in CLAUDE.md e nel README dice React 19, Vite 8 e Mantine 9 (#149); la tabella degli agenti descrive `refactor-frontend` senza la migrazione da Elastic UI (#153); agenti e skill seguono lo stack nuovo (#152);
  - «continua a migliorare con nuove ondate di agenti»: l'ondata del 2/1, nei punti sotto;
  - il pulsante «Apri l'area cliente» delle email, spiegato e migliorato senza un accesso del cliente (#156, manuale #159; scelta 88):
    - apre la pagina pubblica della partita, la stessa del QR della ricevuta. Senza PIN mostra lo stato in coda, i pesi, l'ora prevista e il nome mascherato; con il PIN a 6 cifre della ricevuta anche olio, addebiti e ricevuta;
    - ora si chiama «Vedi la tua partita», con una riga sul PIN sotto;
    - nell'anteprima con i dati d'esempio non porta più a «Link non trovato»;
  - le novità di ogni versione in un banner, oltre al registro delle modifiche nella documentazione:
    - la specifica, [specs/novita-versioni.md](specs/novita-versioni.md) (#154);
    - la sezione `## Novità` del corpo delle PR diventa le note della release, `/novita.json` e la pagina «Novità» del manuale (#161, #159). La regola della sezione è nel flusso delle PR (#155);
    - ogni utente registra l'ultima versione di cui ha visto le novità (`seen_version`, migrazione `0160`, #163);
    - la shell mostra il banner «Novità della versione X», e «Novità» nel menu utente le riapre (#174);
    - le righe delle novità non si tagliano più a 72 caratteri (#178). Le note della v0.6.0-v0.8.0 su GitHub restano tagliate; `/novita.json` e il manuale si rigenerano giusti.
- **Registro SIAN** (#167, v0.8.0), dopo tre giri di correzioni (una revisione del codice, una di dominio e due nuove revisioni), con la sua interfaccia:
  - «Fatti senza riga» (D5 di UC-SIA-04), solo il backend: `GET /api/v1/sian/facts-without-line/` per lo STAFF, con filtri e i quattro motivi, e la ricostruzione della riga di un fatto (ADMINS). La vista dell'interfaccia manca ancora (§5);
  - un lotto «in attesa» riclassificato insieme alla sua botte ha la sua riga O0 (T10 per il lotto di un cliente) in litri: i due test `xfail` ora passano;
  - tre rilievi della revisione di sicurezza del 2/1:
    - la registrazione a mano passa dai quattro occhi e dai controlli bloccanti (medio);
    - la conferma tiene un'impronta sha256 di CUAA, codici soggetto e codici delle botti, non i valori in chiaro, e un cambio dopo i quattro occhi blocca il file (409 `export_check_failed`; basso);
    - solo il superuser spegne i quattro occhi (403 `superuser_required`; basso);
  - una registrazione a mano in ritardo chiede il motivo del ritardo; l'interfaccia mostra la registrazione in attesa del secondo utente e il badge «A mano: n. X».
- **Prodotto confezionato**: rotture e omaggi seguono «Possono rettificare», come le perdite degli altri magazzini. Di default li registra l'amministrazione, non più l'ufficio (#168, rilievo medio della revisione di sicurezza; manuale #169).
- **HTTPS con Caddy** (#162): il Caddyfile ha `trusted_proxies static {$OILMILL_TRUSTED_PROXIES}`, vuoto per default, cioè nessun proxy fidato. Il `trusted_proxies none` consigliato dal piano dell'1/1 non esiste in Caddy 2.11 e avrebbe rotto la configurazione. Un E2E prova che, con `OILMILL_NUM_PROXIES=2`, il backend vede l'IP vero del dispositivo anche con un header falsificato. [go-live.md](go-live.md) §2 spiega i casi di un NAT e di un proxy davanti a Caddy.
- **Interfaccia**:
  - R5-A, i seguiti del design system dopo la revisione UX dell'1/1: il selettore dei clienti non copre più il suo errore, un'azione disattivata dice perché, le card del SIAN al telefono sono bottoni, bersagli da 48 px anche per il selettore L/kg (#148);
  - la guardia contro il doppio clic su ogni avviso da confermare, non più solo sui lotti (un doppio clic su «Travasa» poteva togliere il BIO o il DOP a una botte), e un solo helper che porta il focus sul primo campo non valido (#165);
  - l'editor dei modelli degli avvisi dice quando non legge le partite, con «Riprova» (#158).
- **Pulizie del backend**, a contratto invariato:
  - `PushError` sul nucleo comune degli errori; le fixture comuni al posto delle copie locali in 39 file di test; quattro harness a thread su `run_concurrently`. La corsa nell'helper `interleave` rendeva instabile il test a thread del conto proprio (#170);
  - un solo lock dei clienti per crediti, banco, registratore e cooperativa, e helper dei lock pubblici (#171).
- **Test**:
  - le bombe di data e di fuso orario di vitest, che dal 2/1 facevano rosso il job dell'interfaccia: i giorni si contano dall'«oggi» del frantoio, e vitest gira nel fuso di Kiritimati (UTC+14), così un helper sbagliato fallisce nella PR che lo porta (#157, #166);
  - un test senza rete resta senza rete: la causa vera dell'errore intermittente della tara (#172, #175);
  - la corsa D8b dell'E2E del tabellone della coda, e il suo controllo della coda di invio, che non poteva fallire (#176);
  - un E2E del lotto DOP, da una botte certificata (#164);
  - il seed E2E rimette i quattro occhi del SIAN ai default (#173);
  - i test della privacy non leggono più un orario, un token o un id come un dato trapelato (#177, come la #144).
- **Parere di dominio** sui limiti di novembre del §6 (#160, [specs/limiti-novembre-pareri.md](specs/limiti-novembre-pareri.md)): per ogni limite un verdetto con le fonti, una priorità e una specifica con criteri di accettazione. L'ordine di lavoro è nel §5.
- **CI e strumenti**: la regola di Renovate sui major di React e Mantine (#150); gli avvisi high di CodeQL dello strumento dei fascicoli, chiusi con l'escape di ogni valore nelle regex (#151).
- **Punti del piano dell'1/1 chiusi** e verificati su `main`:
  - la vista «Fatti senza riga» lato backend e la riga propria del lotto riclassificato (#167);
  - la guardia delle conferme, l'helper del focus, i commenti con la storia e `percentText` (#165); R5-A (#148); la corsa D8b (#176); la PR #136, fusa l'1/1 sera;
  - l'anteprima dei modelli che non diceva della lettura fallita (#158);
  - `PushError`, le copie locali delle fixture e il test a thread instabile di `test_races_own_account_booking.py` (#170);
  - `trusted_proxies` di Caddy e l'IP vero dietro Caddy (#162);
  - la regola di Renovate (#150); gli avvisi di CodeQL di `fascicolo.mjs` (#151); l'E2E del lotto DOP (#164);
  - la riga dello stack in CLAUDE.md (domanda 83; #149);
  - l'errore dei toast della #146 non è ricomparso nei gate delle release fino alla v0.8.1;
  - dal parere (#160): il confezionamento memorizza già il flag «a freddo» (`BottlingRun.cold_extraction`, 7c), e la C7 in kg è giusta (5c). Tutti e due escono dal §6.

### Verifica
- **Ogni PR** passa i 21 controlli obbligatori di GitHub prima del merge: backend (ruff, migrazioni, pytest su Postgres in 2 parti parallele, più i test di migrazione in un job a parte quando servono), ingestion, simulatori, interfaccia (lint, vitest, build), manuale, sito della documentazione, chart Helm, stack di produzione, smoke E2E, lint dei workflow, scansione dei segreti, titolo della PR, prova della release, analisi statica.
- **Release**: verdi da v0.1.0 a v0.8.1. Ogni release ripete gli stessi controlli prima di pubblicare.
  - Un run in coda sostituito dal successivo risulta «annullato» e non perde commit: il run dopo pubblica tutto quello che è entrato dall'ultimo tag.
  - Dal 30/12 sera 12 run sono falliti: test instabili, un push su GHCR rifiutato e, nella notte tra l'1 e il 2/1, tre volte la bomba di data di vitest corretta dalla #157. Ogni volta il run successivo ha pubblicato.
  - Ogni notte, alle 03:29 UTC, un giro di sicurezza pubblica i fix rimasti indietro (#80).
- **E2E completo**: gira ogni notte su GitHub (`e2e.yml`, alle 01:41 UTC, ma GitHub può partire più tardi), in cinque job paralleli (#81), e su richiesta. Il notturno del 2/1, il primo dopo la #132, non era ancora partito quando è stato scritto questo piano: i due precedenti sono partiti tra le 9:30 e le 10, ora di Roma.
- **Ultimi conteggi**, letti dai log dei run di GitHub:

| Controllo | Esito | Da dove |
|---|---|---|
| Backend, senza i test di migrazione | 4527 passati (2263 e 2264 nei due shard); 2 saltati, i test con gli XSD ufficiali di FatturaPA 1.2.3 e 1.2.4, che non sono nel repository; nessun «xfail»: i due dei lotti riclassificati passano dalla #167 | gate della release v0.8.1, `5e2da14f` |
| Backend, test di migrazione | 32 passati (17 e 15 nei due shard) | stesso run |
| Interfaccia: vitest | 2963 passati, in 177 file | stesso run |
| Ingestion; simulatori | 106 passati; 462 passati | stesso run |
| Smoke E2E | 37 passati | stesso run |
| E2E completo su GitHub | chromium 327, tablet 20, phone 14, database vuoto 1, PWA 33: tutti passati | notturno dell'1/1 su `e527f9fc` (#113) |
| E2E completo in locale | 347 su 347 | PR #132 (`30246f49`) |
| Audit ed E2E della PWA | audit 23 su 23 sullo stack HTTPS locale; sulla UAT 22 su 23 alla prima installazione (v0.1.0), con i punti girati alla sessione Flux. E2E della PWA 34 su 34 in locale, compreso l'IP vero dietro Caddy | PR #135; v0.1.0; PR #162 |

### Migrazioni
- Sono lineari da `0001` a `0160`. La prossima è la `0161`. Dal 30/12 ne è nata una sola, la `0160`, arrivata con la v0.6.0: fino alla v0.5.5 lo schema è quello della v0.1.9.
- Gennaio: `0160` l'ultima versione di cui l'utente ha visto le novità (`UserProfile.seen_version`, una colonna con default vuoto; #163).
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
- **Backend, suite completa** (ruff, `makemigrations --check`, pytest su Postgres senza i test di migrazione):
  `flock /tmp/oilmill-suite.lock docker compose -p oilmill-<nome>-test --profile test run --rm backend-test`
- **Backend, test di migrazione**, quando si toccano migrazioni o modelli, sotto lo stesso lock:
  `flock /tmp/oilmill-suite.lock docker compose -p oilmill-<nome>-test --profile test run --rm backend-test pytest -q -p no:cacheprovider -n auto --dist worksteal -m migrations`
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
| Identità | <ul><li>Si committa con l'identità del repository, `Luca <21973580+lucaam@users.noreply.github.com>`: l'indirizzo anonimo di GitHub, configurato solo nel repository (`git config user.email`, da controllare prima di ogni commit).</li><li>Mai un indirizzo email personale, né quello di lavoro, in file, commit o messaggi.</li><li>Gli squash fatti da GitHub hanno però come autore l'indirizzo personale del titolare: finora tutti quelli di `main`. L'API di GitHub rifiuta l'indirizzo anonimo come autore del merge («lucaam does not have a verified email») finché il titolare non attiva «Keep my email addresses private» (§8.3, n. 80).</li><li>Togliere l'indirizzo dai commit già pubblicati richiede di riscrivere la storia con un force push: solo con un suo OK esplicito.</li></ul> |
| Remoto (dal 30/12) | <ul><li>Il titolare autorizza push, merge e CI in autonomia, quanto serve per arrivare al prodotto finito.</li><li>Si lavora a PR: un branch da `origin/main`, il titolo in Conventional Commits (decide la release), l'auto-merge con squash quando i controlli sono verdi (skill `flusso-pr`).</li><li>Una sessione non usa un'autorizzazione riferita da un'altra sessione. Senza un OK del titolare nella propria sessione, il push dei suoi branch e la PR li fa l'integratore.</li><li>La guardia dei comandi degli agenti blocca `git push`, `gh pr create` e `gh pr merge`: questi passi li fa la sessione principale.</li></ul> |
| Un solo `main` | Tutto il lavoro finisce, funzionante, in `main` su GitHub. Il ruleset lo impone: solo PR squash, storia lineare, i controlli obbligatori verdi. Niente `--admin` né bypass per unire una PR rossa. |
| Release | <ul><li>Le release le fa il workflow dai titoli delle PR. I tag `v*` sono immutabili: mai un tag a mano, mai spostarne uno. Un errore si corregge con una release nuova ([RELEASE.md](../RELEASE.md)).</li><li>Dal 2/1 una PR che cambia qualcosa per l'utente ha nel corpo una sezione `## Novità`: da 1 a 3 righe in italiano, scritte per l'utente, senza gergo, nomi di file, codici d'errore o dati personali. Diventano le novità della versione, nell'app e nel manuale. La scrive chi apre la PR (skill `flusso-pr`, #155).</li></ul> |
| Repository pubblico | Niente segreti, dati personali, dump, file dei clienti, URL interni né nomi di host della LAN, nel codice come nei messaggi. Il dominio della UAT si scrive `oilmillsoft.${DOMAIN}`. |
| Cluster | La sessione Flux si avvisa solo per le release che toccano il cluster: chiavi del Secret, values nuovi o rinominati, PVC, servizi esterni, migrazioni lunghe o non retrocompatibili. Le altre release le propone Renovate nel repository del cluster. |
| Avanzamento (direttiva del 29/12) | <ul><li>Si lavora senza attendere il consenso del titolare finché il prodotto non è giusto.</li><li>I punti aperti si decidono con la migliore pratica, come **scelte provvisorie** (§4.2).</li><li>Le domande restano per la fine (§8). Il titolare risponde, poi si cambia quello che serve.</li><li>Dal 30/12 sera le domande aperte di sua competenza si risolvono subito nel modo migliore: risposte «tra una settimana» non gli vanno bene (§4.1).</li><li>Mai lavori lasciati a metà.</li><li>Già dal 13/11 si procedeva senza attendere conferme tra un blocco di lavoro e l'altro, con un resoconto a ogni chiusura.</li><li>Restano le regole su remoto e stack di sviluppo di questa tabella.</li></ul> |
| Stack di sviluppo | Lo stack locale del titolare (progetto compose `oilmillsoft`, cioè `docker compose` senza `-p`) non è più il riferimento: lo è la UAT. Lo riallinea l'integratore alla chiusura di un'ondata, con cura per i suoi dati: prima un dump, poi `docker compose up -d --build` sul `main` aggiornato. Fuori da quel momento non si ferma e non si riavvia senza un OK del titolare. |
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

#### Dicembre e gennaio
- **28/12, rilascio**: togliere lo slop dal backend e dall'interfaccia, completare i pezzi mancanti e chiudere tutto su un unico branch pronto per la produzione.
- **28/12, interfaccia**:
  - Mantine al posto di Elastic UI, dopo una valutazione (scartati Ant Design e shadcn). Elastic UI è uscita del tutto con il checkpoint 3; React 19 con Mantine 9 è arrivato il 31/12 (#69).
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
  - le domande aperte di sua competenza si risolvono subito nel modo migliore, perché risposte «tra una settimana» non gli vanno bene. Le decide l'integratore con la migliore pratica, e lui può sempre cambiarle (§4.3);
  - il suo indirizzo email in chiaro va tolto. Dal piano è tolto e nei file del repository non compare; resta come autore degli squash di GitHub finché lui non cambia un'impostazione (§3, azione 80);
  - il primo accesso con Authentik è fatto;
  - le domande della PWA hanno avuto risposta nella sessione PWA;
  - il `mailto` del VAPID è in sospeso: intanto il soggetto è l'origine https del sito (#48);
  - dati reali, risposte del commercialista, SIAN ufficiale, intermediario SdI e registratore telematico sono **in pausa**;
  - si continua con i limiti noti e gli altri punti tecnici aperti (§5, §6).
- **31/12, email**: le email ai clienti con il marchio del frantoio, e l'anteprima dei modelli dall'elenco (#105). I dettagli sono la scelta 86.
- **1/1, versione**: vedere nell'interfaccia la versione in uso (#127, #135). I dettagli sono la scelta 87.
- **2/1, CLAUDE.md**: «aggiorna». La riga dello stack dice React 19, Vite 8 e Mantine 9 (domanda 83; #149, #153).
- **2/1, novità delle versioni**: annunciare ogni versione nuova nell'app con un banner, perché tutti sappiano cosa cambia, oltre al registro delle modifiche nella documentazione ([specs/novita-versioni.md](specs/novita-versioni.md), #154). I dettagli sono le scelte 89 e 90.
- **2/1, lavoro**: continuare a migliorare il prodotto con nuove ondate di agenti (§1, §5).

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
80. Si resta su Django 5.2 LTS, Python 3.12, Postgres 16, Node 24 e Redis 7 fino a un upgrade pianificato. Renovate non propone i major del runtime. React 19 con Mantine 9, pianificato allo stesso modo, è fatto (#69). (integratore, PR #25 e #42)
81. Discovery dell'SSO: si legge solo dall'issuer configurato, scritto senza query né frammento, solo in https e senza seguire redirect. La configura solo il superuser. Una risposta che non è JSON è un errore del provider. (agente di sicurezza, PR #41 e #43)
82. Una molitura senza linea prende la linea della sua prima lettura di temperatura scritta a mano; le letture dei dispositivi non la impostano. (integratore, PR #9)

#### Scelte del 31/12 e dell'1/1 (83-87)
Le altre decisioni dell'integratore di questi giorni stanno nei casi d'uso ([analisi-funzionale/scelte-provvisorie.md](analisi-funzionale/scelte-provvisorie.md)).

83. Svuotare un lotto lampante in una botte con olio di un'altra categoria chiede una conferma; dopo, un avviso dice che la botte va omogeneizzata con un O1. Con una botte vuota o di solo lampante non chiede nulla. (integratore, UC-PRO-04 D12, PR #112)
84. Una partita prenotata prende il posto della prima partita in attesa dopo la sua fascia oraria, e quella e le successive scalano di uno. Annullando l'accodamento tornano indietro solo quelle ancora spostate. (integratore, PR #66)
85. Errori dell'API:
    - un `code` ha un solo status;
    - il conflitto con una riga salvata è 409, un doppione dentro la stessa richiesta è 400;
    - una data futura è sempre `date_in_future`;
    - un deadlock o un conflitto di serializzazione, che il database ha già annullato, è 503 `database_conflict` con `Retry-After: 1`, e la coda offline riprova.

    (integratore su delega del titolare, PR #67, #85, #143)
86. Email ai clienti: un layout HTML intorno al testo del modello, con il logo, il pulsante «Apri l'area cliente» (dal 2/1 «Vedi la tua partita», scelta 88) e un piè di pagina con ragione sociale, indirizzo dello stabilimento (se manca, quello della sede legale) e P.IVA. Se il layout fallisce, l'email parte con il solo testo. (la richiesta è del titolare, i dettagli dell'integratore; PR #105, #109)
87. Versione dell'app: la vedono solo gli utenti autenticati, nel menu utente e in `/api/v1/auth/state/`; mai nella risposta anonima, in `/healthz` o negli header. Una pagina più vecchia del server propone l'aggiornamento e non ricarica mai senza un clic. (la richiesta è del titolare, i dettagli dell'integratore e della sessione dell'interfaccia; PR #127, #135)

#### Scelte del 2/1 (88-95)
Vengono dalle richieste del titolare del 2/1 e dai pacchetti dell'ondata. Entrano nei casi d'uso con il prossimo allineamento dell'analisi (§5).

88. Pulsante delle email ai clienti: si chiama «Vedi la tua partita», con sotto la riga «Con il PIN a 6 cifre della ricevuta vedi anche olio, addebiti e ricevuta.». Apre la pagina pubblica della partita, la stessa del QR della ricevuta, senza un accesso del cliente. Nell'anteprima con i dati d'esempio pulsante e link sono solo testo. La pagina del portale resta «Area cliente». (la domanda è del titolare, i dettagli dell'integratore; PR #156, #159)
89. Novità delle versioni: un banner nell'app e la pagina «Novità» del manuale, non una notifica push. Il banner mostra le versioni non ancora viste, fino a 5; a chi non ha ancora visto nessuna versione, le ultime che hanno novità, fino a 5 (#180: «solo quella in uso» avrebbe nascosto tutto al primo rilascio, perché la v0.8.1 non ha novità). «Chiudi» lo toglie per sempre, «Novità» nel menu utente le riapre. (la richiesta è del titolare, i dettagli dell'integratore e della sessione dell'interfaccia; PR #154, #174)
90. Il tastierino del mulettista non mostra il banner delle novità, come la TV e la coda pubblica: il mulettista le vede nelle pagine con il menu. (sessione dell'interfaccia, PR #174)
91. Rotture e omaggi del prodotto confezionato seguono «Possono rettificare» (`stock_adjustment_roles`), come le perdite degli altri magazzini: di default li registra l'amministrazione. Uscite al punto vendita, svuotamenti e resi restano all'ufficio. (agente della sicurezza, PR #168)
92. Con i quattro occhi accesi, una registrazione SIAN fatta a mano aspetta la conferma di un altro utente: chi l'ha scritta può riscriverla, mai chiuderla. (pacchetto del SIAN, PR #167)
93. La scadenza di una registrazione a mano è sempre un avviso, con il motivo del ritardo, anche quando la politica blocca le scadenze: l'operazione è già sul portale SIAN, e il gestionale deve poterla registrare. (pacchetto del SIAN, PR #167)
94. Solo il superuser spegne i quattro occhi del registro SIAN (`sian_four_eyes`, `sian_rettifica_four_eyes`); un amministratore può solo accenderli. (pacchetto del SIAN, dopo la revisione di sicurezza; PR #167)
95. Nessun motivo preselezionato per una registrazione in ritardo: chi registra lo sceglie ogni volta. (sessione dell'interfaccia, PR #167)

### 4.3 Domande decise o risolte dal 30/12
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
| 74 | Indirizzo `mailto` del VAPID | Risolta senza email: senza `OILMILL_VAPID_SUBJECT` il soggetto VAPID è l'origine https del sito, che RFC 8292 ammette (#48). Il `mailto` resta in sospeso per il titolare (30/12 sera) | — |
| 75 | Gruppi di Authentik | Risolta: il primo accesso, con il primo utente, è fatto; gli altri utenti entrano nei gruppi quando servono | — |
| 76 | Cache Rule di Cloudflare per l'host della UAT | Risolta nella sessione PWA (30/12 sera). Il nonce della CSP è tolto: con `no-transform` Cloudflare non inietta script, e il rilevamento dei bot resta acceso (#53). Lo stato sulla UAT si ricontrolla con l'audit della PWA (skill `/pwa`) | — |
| 77 | Email del titolare nel piano | Risolta: tolta. Resta come autore degli squash di GitHub (§3, azione 80) | — |
| 83 | Riga dello stack in CLAUDE.md | Risolta il 2/1: il titolare ha detto «aggiorna». CLAUDE.md, README, agenti e skill dicono React 19, Vite 8 e Mantine 9 (#149, #152, #153) | — |

## 5. Prossimo lavoro

L'ondata del 2/1 è chiusa (§1): la v0.8.1 è pubblicata, e la UAT passa dalla v0.5.4 alla v0.8.1. Resta il lavoro qui sotto.

### In corso (2/1)
- **Sessione Flux**: le è stata mandata la v0.8.1, con la migrazione `0160` (una colonna con un default, retrocompatibile). Il suo resoconto è in attesa. La v0.5.4 è verificata l'1/1 in tarda serata.
- **Sessione della documentazione**: il giro UX del manuale (all'1/1 i testi erano fatti, gli screenshot no). Il 2/1 il manuale ha seguito le #156, #161 e #168 (#159, #169).
- **Sessione dell'analisi**: i casi d'uso descrivono `main` a `30246f49`. Restano da allineare le PR fuse dopo, dalla #134 alla #178, e le scelte 88-95.
- **Stack di sviluppo del titolare**: gira ancora con il codice vecchio (§1). Lo riallinea l'integratore alla fine, con cura per i suoi dati.

### La prossima ondata
Il titolare ha chiesto il 2/1 di continuare con nuove ondate di agenti (§4.1). Il lavoro pronto:
- **Il parere di dominio sui limiti di novembre** ([specs/limiti-novembre-pareri.md](specs/limiti-novembre-pareri.md), #160), nel suo ordine:
  - prima il §2, il registro SIAN con un'uscita e una classificazione nello stesso giorno (priorità ALTA). Le righe seguono il momento del fatto, non l'ordine di conferma (DM 23/12/2013 art. 5 c. 4); la classificazione ha un'ora, e per un giorno passato con delle uscite la chiede;
  - poi 7a, il ricalcolo di «a freddo» anche sulle botti e sui lotti a valle della molitura, e 5a, l'olio certificato travasato che tiene la certificazione. Sono urgenti solo se il frantoio usa «a freddo» in etichetta o certifica DOP (domanda 12, §8.3);
  - poi 6b e 6c (cooperativa: l'aliquota a ogni versamento, lo storno con la nota di credito), 1 (la modalità IVA e i crediti provvisori aperti) e 4 (la data predefinita della bozza di fattura);
  - infine i punti a priorità bassa.

  Il parere ha letto `b8f49f6a`, non `main`: ogni pacchetto ricontrolla prima le righe citate e scrive i test di caratterizzazione che il parere chiede.
- **«Fatti senza riga», l'interfaccia** (sessione dell'interfaccia, da `main` dopo la #167): la vista della D5 di UC-SIA-04 sull'endpoint della #167, e in «Registra a mano» la scelta del fatto con una ricerca ([specs/sian-fatti-senza-riga.md](specs/sian-fatti-senza-riga.md), R-d). Fino ad allora, per segnare a mano un fatto senza riga si scrive la sua chiave interna.
- **Le pulizie del backend rimaste** dal report dello slop del 2/1 (nelle note di lavoro, fuori dal repository):
  - P-B, il parsing: i resti di `parse_day`, con cinque formulazioni e tre livelli di rigore per le date, e tre helper `acknowledged`. È un cambio del contratto (date più rigorose ovunque): lo approva prima la sessione dell'interfaccia (§3);
  - P-D, i permessi «dispositivo o ruolo», scritti in tre forme: prima serve una revisione di sicurezza (`revisore-sicurezza`);
  - il controllo del limite dei contanti, in quattro copie (crediti, banco, acquisti, sottoprodotti), che c'era già prima.

### Dopo il rilascio
- **Risposte in sospeso** (§8): i consulenti e il commercialista (in pausa) e i dati del frantoio. Le risposte ai fascicoli vanno in `docs/analisi-funzionale/revisioni/`. Ogni regola da cambiare si riscrive e si corregge nel codice nello stesso commit, citando il suo ID (per esempio `UC-CON-01/R11`).
- **Revisione dei fascicoli** con il personale del frantoio: due giri, prima le domande poi le regole ([analisi-funzionale/README.md](analisi-funzionale/README.md)).
- **Upgrade pianificato del runtime**: Django, Python, Postgres, Node e Redis, oggi fermi alle versioni della scelta 80.
- **Interfaccia**: i seguiti della revisione UX dell'1/1 rimasti dopo R5-A (#148) e R5-D (#165). Per esempio il raggruppamento delle migliaia con `useGrouping: 'always'`, il doppio avviso della pagina delle botti (`TanksPage`) e `aria-invalid` sugli altri Checkbox e Switch. L'elenco è fuori dal repository, in `~/oilmillsoft-notes/ux/round5-followups.md`.
- **PWA**: il «fuori ambito» del §10 di [specs/pwa-notifiche.md](specs/pwa-notifiche.md), cioè matrice evento × canale, sincronizzazione ad app chiusa, manifest con nome e colori del frantoio, elenco dei dispositivi.
- **Ciò che resta della [ROADMAP.md](ROADMAP.md)**, ciascuno con un parere di `esperto-frantoio` prima del codice:
  - integrazione con gli impianti (OPC-UA/Modbus, sola lettura), facoltativa;
  - le fatture a clienti esteri (VIES, INTRASTAT, prova dell'uscita, bollo): un pacchetto a sé;
  - multi-sede.

### Limiti noti
- **Pillow**: un avviso medium (GHSA-rr9w-vmjp-9cg9) senza una versione corretta. Su Dependabot è chiuso come «codice non usato» (30/12); Scorecard lo conta ancora tra le vulnerabilità note.
- **OpenSSF Scorecard**: 5 voci aperte che dipendono da impostazioni e storia del repository: protezione dei branch, review del codice, fuzzing, badge CII, vulnerabilità note (Pillow). Il SAST è chiuso dal 31/12.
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

Le ondate dell'1/1 e del 2/1 hanno chiuso molti dei punti dei piani precedenti: sono nel §1, con la loro PR. Qui restano quelli aperti, ricontrollati su `main` al 2/1 (`5e2da14f`).

**Dall'ondata del 2/1**
- **Registro SIAN**, i punti aperti delle revisioni della #167:
  - O0 e T10 accettano un lotto in litri? È una domanda per l'ICQRF: oggi la riga propria del lotto riclassificato è in litri;
  - il file deve seguire l'ordine cronologico dei fatti? È lo stesso dubbio sul tracciato ufficiale del §2 del parere di dominio: in attesa della risposta, il parere fa seguire al file il momento del fatto (R2.1, il primo pacchetto del §5);
  - `bodies.source_body` dà il tipo `unknown` alle righe delle chiavi `intake`, `sale`, `retail`, `fg_movement` e `dop_cert`: quelle righe non portano il collegamento al fatto da cui vengono.
- **Sicurezza**: con `sian_check_policies` un amministratore può ancora abbassare ad avviso i controlli bloccanti del SIAN che non sono fissi. È lo stesso schema «spegni, poi fai da solo» che la #167 ha chiuso per i quattro occhi: da decidere se anche questo spetti solo al superuser.
- **Test**: in `test_stock` le fixture `office` e `admin` usano lo stesso client, che resta collegato come amministratore. Un test che le chiede tutte e due lavora quindi da amministratore (trovato dalla #170, non cambiato).

**Dal rilascio di dicembre**
- **Residuo dopo la pulizia finale**: i file di test rinominati per area ma non fusi, perché mescolano aree. `PushError` e le copie locali delle fixture sono chiusi (#170); restano locali solo le fixture che si comportano in modo diverso.
- **Sicurezza, da completare**: la revisione del 30/12 sulle aree non ancora riviste ha dato i seguiti della #63 (import, daemon del K54, permessi dell'ingest e del mulettista, loghi, proxy). Quella del 2/1 ha dato quattro rilievi, sul registro SIAN (#167) e sui movimenti del prodotto confezionato (#168). Nel repository non c'è un report di nessuna delle due: resta da ricontrollare se hanno coperto anche i permessi tra ruoli dello STAFF su botti, confezionamento, HACCP, etichette e banco, e l'interfaccia oltre storage, menu delle serie e CSP.
- **TV**: il token della pagina della partita non scade nel tempo. Finisce con il ritiro e torna valido se il ritiro si annulla (sensibilità bassa).

**Dai blocchi di lavoro di novembre** (limiti noti). Il parere di dominio del 2/1 (#160) li ha esaminati uno per uno: tra parentesi il numero del punto e la sua priorità. L'ordine di lavoro è nel §5, i punti chiusi sono nel §1.
- **IVA**: cambiare la modalità IVA non ricalcola i crediti provvisori già aperti; vale dal successivo cambio degli addebiti (1, MEDIA).
- **Registro SIAN**: un'uscita registrata nello stesso giorno di una classificazione prende la nuova categoria, perché l'ordine nel giorno non conta. Confermare T0B e T10 prima del TL o del T6 evita il blocco dei controlli, ma il registro resta sbagliato: con una T6 prima della classificazione restano kg «in attesa» che il cliente non ha più (2, ALTA, il primo lavoro della prossima ondata).
- **Confezionamento**: i litri dell'etichettatura TL2 sono quelli del lotto meno quelli già restituiti con DDT precedenti (`labelling_liters`). Per il conto terzi è giusto, con un caso limite sui lotti del frantoio; l'etichettatura in più riprese manca (3, BASSA).
- **Fatture**:
  - la data di default di una bozza si calcola alla creazione: se dopo si numera una fattura più tarda della serie, compare `date_before_previous` e la data va corretta a mano (4, MEDIA);
  - una ricevuta di un file firmato dall'ufficio (`.p7m`) è accettata anche con un hash diverso, con un avviso.
- **Spandimento**:
  - un'ordinanza vale per tutto il comune, non per singoli terreni;
  - la destinazione di un'uscita G5 va nelle note del DDT.
- **Qualità**:
  - il ricalcolo di «a freddo» riguarda solo la botte T0B della molitura, e la molenda legge lo stato di adesso della botte di partenza, non quello del carico (7a, MEDIA; ALTA se la dicitura va in etichetta);
  - un cambio di linea o di dichiarazione richiede «Ricalcola» (7b, BASSA).
- **Cooperativa**:
  - un conferimento entrato in un piano approvato non si corregge più;
  - un versamento al socio con la fattura per conto già generata non si storna: manca la nota di credito dell'autofattura (6c, MEDIA);
  - più versamenti parziali scorporano l'IVA ciascuno, con un possibile centesimo di differenza (6a, BASSA);
  - l'aliquota del socio si fissa al primo versamento (6b, MEDIA);
  - nessuna IVA sui saldi negativi e sui ristorni dei soci del servizio (TD04 a mano).
- **Etichette e SIAN**:
  - l'olio certificato travasato in un'altra botte perde la certificazione (5a, MEDIA; ALTA se il frantoio certifica DOP);
  - l'olio DOP dei clienti (T24) non è gestito, e il codice T24 non è seminato (5b, BASSA; MEDIA con olio DOP dei clienti in deposito);
  - la soglia delle cifre della quantità è unica per tutti i formati;
  - il logo biologico è alto 9 mm;
  - le origini 11 e 14 sono rifiutate sull'etichetta biologica.
- **Rinviato dalla Fase 1**: l'annulla come registro di comandi.

## 7. Prima della produzione vera

La procedura di installazione, HTTPS, backup e aggiornamenti è in [go-live.md](go-live.md) per compose e in [docs/deploy/kubernetes.md](deploy/kubernetes.md) per il cluster. Qui c'è solo quello che manca davvero prima di usare il gestionale con il frantoio vero:
1. **Azioni del titolare** (§8.3):
   - GitHub → Settings → Emails → «Keep my email addresses private»: finché manca, ogni squash fatto da GitHub pubblica il suo indirizzo personale (§3);
   - la prova della PWA su un dispositivo vero, sulla UAT;
   - dopo il deploy della v0.8.1, la versione nel menu utente della UAT e le «Novità»;
   - se vuole vedere le email HTML degli avvisi, un SMTP di prova per la UAT.
2. **Accessi**: il primo accesso con Authentik è fatto. Gli altri utenti entrano nei gruppi `oilmill-*` quando servono; resta un superuser locale per le emergenze.
3. **Notifiche push**: senza `OILMILL_VAPID_SUBJECT` il soggetto VAPID è l'origine https del sito, senza email (#48). Il `mailto` resta in sospeso (titolare, 30/12 sera).
4. **Dati del frantoio** (§8.2): linee, laboratorio e sonde, DOP e biologico, sansa, spandimento, esercizio della cooperativa.
5. **Dati reali**, in pausa (titolare, 30/12 sera):
   - la configurazione iniziale di [go-live.md](go-live.md) §1.1, con il numero di partenza delle fatture prima della prima fattura;
   - l'import dei clienti dal vecchio gestionale;
   - chi accede al namespace e ai backup, che conterranno i dati personali dei clienti;
   - i messaggi in uscita: con i contatti veri, `outboundMessages` va deciso prima (email, SMS e push), e serve un server SMTP vero.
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

I numeri non cambiano; la 84 e la 85 sono nuove, e la 83 è risolta (§4.3). Su 85: 44 decise, 7 risolte, 21 in pausa, 7 dati del frantoio, 6 azioni del titolare. La 12, un dato del frantoio, compare anche tra le azioni, perché ora decide l'ordine del lavoro di dominio (§5).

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
| 12 | Confezionate olio DOP, IGP o biologico (logo UE, organismo di controllo, certificati C9)? Usate i collarini? Tenete in deposito olio DOP dei clienti? Scrivete «estratto a freddo» o «prima spremitura a freddo» in etichetta? | Titolare | campi DOP solo avviso (11); senza etichetta vietato per DOP (7); origine DOP su botte non certificata rifiutata (52); l'olio DOP «atto a divenire» si confeziona con l'origine 13, ma la denominazione in etichetta si stampa solo per l'olio certificato | confezionamento, etichette, controlli SIAN; l'ordine del lavoro di dominio: con un «sì» i punti 5a e 7a del parere diventano urgenti (§5, §8.3) |
| 19 | Di chi è di solito la sansa del conto terzi, quali clienti la tengono, e dove va (sansificio, biogas, terreni)? | Titolare | resta al frantoio, si cambia per partita; la ricevuta non lo dice | sansa, codici proposti, ricevuta |
| 20 | La percentuale di sansa dichiarata al SIAN per lo stabilimento | Amministrazione | senza, la sansa non si registra | Regole della sansa |
| 22 | Spandete acque o sanse, su terreni vostri o di terzi, e in quale regione? | Titolare, Amministrazione | senza regione lo spandimento è spento; senza relazione tecnica una conferma (20); regole di spandimento dagli ADMINS (61) | spandimento |
| 23 | Cooperativa: da quale mese parte l'esercizio sociale? Il regime IVA e i prezzi di liquidazione netti o lordi sono in pausa con il commercialista (52). | Titolare | spenta; esercizio dal 1/7; prezzo netto con IVA aggiunta; regime «Non indicato» (24) | Regole della cooperativa |

### 8.3 Azioni del titolare
| N. | Azione | Dove | Stato |
|---|---|---|---|
| 12 | Rispondere alla domanda 12 del §8.2: il frantoio certifica olio DOP o IGP, e scrive «a freddo» in etichetta? | risposta a una sessione | **da fare**: decide l'ordine del lavoro di dominio (§5). Con un «sì» i punti 5a (DOP) e 7a («a freddo») del parere diventano ALTA e vengono subito dopo il registro SIAN; con un «no» restano MEDIA, insieme alla cooperativa, all'IVA e alle fatture |
| 64 | Provare la PWA su un dispositivo vero: Android, iPhone o iPad (app aggiunta alla schermata Home), Edge, con una notifica di prova | sulla UAT, che ha HTTPS pubblico, quando ha un dispositivo sotto mano | da fare: finora l'hanno provata solo gli E2E e l'audit |
| 80 | Attivare «Keep my email addresses private», così anche gli squash fatti da GitHub usano l'indirizzo anonimo | GitHub → Settings → Emails | **da fare, urgente**, ancora aperta al 2/1. Finché manca, l'API di GitHub rifiuta l'indirizzo anonimo come autore del merge («lucaam does not have a verified email»), e ogni squash su `main` pubblica il suo indirizzo personale: lo hanno anche tutti gli squash del 2/1. Toglierlo dai commit già pubblicati richiede una riscrittura della storia con force push: solo con il suo OK esplicito |
| 81 | Un server SMTP di prova per la UAT, se vuole vedere le email HTML degli avvisi (#105) | Secret della UAT, con la sessione Flux | facoltativo: sulla UAT non c'è un SMTP, quindi le email non partono |
| 82 | Dopo l'accesso alla UAT, controllare la versione nel menu utente | menu utente della UAT | da fare, insieme alla 84, dopo il deploy della v0.8.1. La riga c'è dalla v0.5.0, solo per gli utenti autenticati |
| 84 | Dopo il deploy della v0.8.1, controllare il banner «Novità» e la voce «Novità» del menu utente | UAT, dopo l'accesso | da fare dopo il resoconto della sessione Flux. «Novità» nel menu utente deve elencare le novità dalla v0.5.5 alla v0.8.0. Il banner compare dalla versione con la correzione della regola (chi non ha ancora visto novità vede le ultime versioni che ne hanno): alla v0.8.1 non compare ancora, perché la regola di allora mostrava solo le novità della versione in uso, e la v0.8.1 non ne ha (scelta 89), che la v0.8.1 non ha. Comparirà alla prima versione con delle novità |
| 85 | Confermare o cambiare le scelte del 2/1 (§4.2, 88-95) | risposta a una sessione | da fare: valgono finché il titolare non le cambia |
