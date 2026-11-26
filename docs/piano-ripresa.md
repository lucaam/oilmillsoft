# Piano di ripresa (25 novembre 2026, aggiornato il 26/11 a fine ondata G)

Questo documento serve a riprendere il lavoro su un altro PC, con o senza Claude Code. Raccoglie:
- lo stato del progetto;
- l'installazione da zero;
- le regole e le decisioni del titolare, che sul PC precedente stavano solo nella memoria locale di Claude;
- il lavoro che resta.

Gli altri documenti di riferimento restano:
- [CLAUDE.md](../CLAUDE.md): mappa del codice, comandi, invarianti;
- [ROADMAP.md](ROADMAP.md): fasi e normativa;
- [development-guidelines.md](development-guidelines.md): regole di sviluppo;
- [specs/](specs/): specifiche.

## 1. Stato al 26/11/2026 (fine ondata G)

### Branch
L'ondata G è chiusa sul branch di integrazione `fase-3/wave-g-int` e, in locale, su `fase-2/integrazione`, `dev` e `main`, che avanzano allo stesso commit. Il push su GitHub richiede l'autorizzazione del titolare per ogni push.

**Il remoto è fermo a `013ca35`**, il piano scritto prima del cambio di PC. In locale ci sono in più, ancora da pubblicare:
- la chiusura dell'ondata F;
- la correzione della pagina bianca all'avvio;
- l'orologio delle factory dei test;
- l'ondata G.

| Branch | Ruolo |
|---|---|
| `main` | tutto il lavoro, verificato (uguale a `dev`) |
| `dev` | uguale a `main` |
| `fase-2/integrazione` | branch di integrazione della Fase 2 (uguale a `main`) |
| `fase-3/wave-g-int` | integrazione dell'ondata G (uguale a `main`); i `fase-3/wg-*` e `fase-3/g-fix-*` sono i suoi pacchetti, già contenuti |
| `fase-1/stabilizzazione` | storico della Fase 1, già contenuto in `main` |
| `redesign/eui-migration`, `fix/csrf-lan-origin` | storici, già contenuti in `main` |

La storia è stata riscritta e pubblicata con un force push il 25/11:
- l'autore di tutti i commit è `Luca <luca.amoriello@hotmail.it>`;
- su nessun branch remoto resta l'indirizzo di lavoro precedente;
- un clone fatto prima del 25/11 va riallineato (`git fetch` e `git reset --hard origin/main`), oppure rifatto.

### Lavoro concluso

**Fase 1** (stabilizzazione, 24 passi): sicurezza, permessi per ruolo, privacy, partita con N pesate, campagna e contatori, servizio della coda, ricavi in Decimal, operazioni (compose di produzione, backup, runbook).

**Fase 2**, ondate da A a F (specifiche in [specs/fase-2-piano.md](specs/fase-2-piano.md)):

| Ondata | Contenuto |
|---|---|
| A, B | <ul><li>Fondamenta frontend e backend.</li><li>Offline senza HTTPS: coda di invio in IndexedDB e conflitti.</li><li>Tabelle uniformi.</li><li>Infrastruttura E2E.</li><li>Shell responsive.</li></ul> |
| — | <ul><li>SSO di sviluppo (Dex).</li><li>Simulatori (muletto K54, bilancia, clienti, ufficio).</li><li>Pulizia del codice: gli strumenti di sviluppo stanno in `dev/`.</li></ul> |
| C | <ul><li>Tabellone della coda.</li><li>Pesate.</li><li>Clienti.</li><li>Liste.</li><li>Dashboard.</li></ul> |
| D | <ul><li>Provenienza.</li><li>Listino e addebiti.</li><li>Ricevuta con QR e PIN.</li><li>Statistiche per campagna.</li><li>Modelli degli avvisi.</li></ul> |
| E | <ul><li>Autoconsumo e fascicolo per CUAA (ADM-1).</li><li>Consegna, molenda e giacenze (F6+ADM-2).</li><li>Crediti, incassi, documenti fiscali e riconciliazione (WP-PAG+ADM-5).</li><li>Portale cliente dal QR (F5).</li><li>Notifiche d'ufficio e solleciti (WP-NOT).</li><li>Revisione normativa e round di dominio: [specs/amministrazione-revisione-ondata-e.md](specs/amministrazione-revisione-ondata-e.md).</li></ul> |
| F | <ul><li>Confezionamento su richiesta con lotto unico (TL/TL1/TL2), DDT di restituzione con dati congelati, quadratura TL/T9 (ADM-3).</li><li>Registro SIAN: bozze dagli eventi, controlli, revisione e conferma (quattro occhi per politica), classificazione dell'olio (T10/O0/T11/O1), export `provisional_csv_v0`, esiti, rettifiche e annullamenti, scadenze (ADM-4).</li><li>Nocciolino: articoli, sacchi, vendita con documento fiscale e IVA per riga (ADM-6).</li><li>Parere di dominio prima del codice e revisione dopo: [specs/amministrazione-parere-ondata-f.md](specs/amministrazione-parere-ondata-f.md).</li></ul> |

**Fasi 3 e 4, ondata G** (parere in [specs/parere-ondata-g.md](specs/parere-ondata-g.md)):

| Pacchetto | Contenuto |
|---|---|
| G0 | <ul><li>Fondamenta: archivio protetto dei file (byte nel database, mai sotto `MEDIA_ROOT`), vocabolario delle categorie, sezioni delle Regole amministrative, pagine e capability.</li><li>Accetta solo PDF, PNG, JPEG, ZIP, P7M, XML, CSV e TXT, con i byte coerenti con l'estensione.</li></ul> |
| WG-Q | <ul><li>Qualità: laboratori e panel, campioni, analisi con rapporto di prova.</li><li>Classificazione con i limiti del Reg. 2022/2104 e del Reg. 2026/2358 (dal 24/10/2026); conferme per i parametri mancanti e la rappresentatività.</li><li>Lotti FIFO per proprietario, "estratto a freddo" con i punti di temperatura configurabili, linee di lavorazione, cartello della botte.</li></ul> |
| WG-S | <ul><li>Sansa: registro, proprietà nel conto terzi, uscite con DDT (anche verso la sede propria).</li><li>Acque di vegetazione: contenitori, giacenza controllata nel tempo, avviso di stoccaggio.</li><li>Spandimento: terreni, comunicazioni al sindaco per anno di spandimento, relazione tecnica, condizioni del giorno dichiarate, ordinanze del sindaco (sospensione o limiti ridotti).</li></ul> |
| WG-F | <ul><li>FatturaPA 1.2.3: bozze dai documenti, controlli, generazione, XML, invio manuale tramite l'adattatore `manual_xml_v1`, ricevute SdI (anche `.p7m`), copia di cortesia, note di credito, ZIP.</li><li>Serie A (TD01), D (TD24) e AF (autofattura); data di default all'effettuazione, mai prima dell'ultima fattura della serie; effettuazione indicata in Causale quando la data è diversa.</li><li>Documenti commerciali RT (vendita, annullo, reso) con l'astrazione dell'adattatore: modello e protocollo del RT sono una domanda al titolare.</li></ul> |
| WG-H | <ul><li>HACCP leggero: registri, voci con allegati, non conformità con storico delle versioni, documenti di conformità con sostituzione, conservazione.</li></ul> |
| Giri di correzione | <ul><li>Revisioni: `esperto-frantoio` sul dominio, `revisore` sul backend, su privacy/sicurezza/UI e due volte sui giri di correzione.</li><li>Ordine dei lock (§1.4 di [specs/amministrazione-sian-pacchetti.md](specs/amministrazione-sian-pacchetti.md)): il cliente per primo `FOR NO KEY UPDATE`, poi il registro della sansa, poi le botti prima di ordini e righe che le citano (le FK di Django sono verificate al COMMIT). Ogni deadlock trovato ha un test con `interleave()` che fallisce sul codice vecchio.</li><li>Ricevute SdI lette con expat senza DTD né entità, solo UTF-8.</li></ul> |

**Verifica finale** dell'ondata G (`fase-3/wave-g-int`, ultimo commit di codice `92ff067`):

| Controllo | Esito |
|---|---|
| Backend: ruff, `makemigrations --check`, pytest su Postgres | 2801 passati, 1 saltato (il test con l'XSD ufficiale, non incluso nel repository) |
| Frontend: lint | 0 errori |
| Frontend: vitest | 1221 passati |
| Frontend: build | OK |
| E2E, tutti i progetti (chromium, tablet, phone) | 280 passati nel giro completo su `de44933`; i 2 falliti (paginazione delle botti) corretti e rilanciati, 12/12 |
| E2E dei flussi toccati dalle ultime correzioni (fatture, sottoprodotti, sansa, crediti, giacenze, botti), sul commit di chiusura | 44/44 |

**Verifica finale** dell'ondata F (`fase-2/wave-f-int`):

| Controllo | Esito |
|---|---|
| Backend: ruff, `makemigrations --check`, pytest su Postgres | 2308 passati |
| Frontend: lint | 0 errori |
| Frontend: vitest | 1069 passati |
| Frontend: build | OK |
| E2E, tutti i progetti (chromium, tablet, phone) | 250 passati nel giro completo |
| Rilancio di `sian.spec` e `tanks.spec` dopo la correzione dei 2 test sulla paginazione | 21/21 |

**Migrazioni**:
- sono lineari da `0001` a `0109` (ondata G: `0088`-`0103` per fondamenta e pacchetti, `0104`-`0109` per i giri di correzione);
- la prossima è la `0110`.

## 2. Ripartire su un nuovo PC

### Prerequisiti
- **Docker** con compose v2. L'utente deve stare nel gruppo `docker` (`sudo usermod -aG docker $USER`, poi un nuovo login; fino ad allora i comandi funzionano con `sg docker -c "..."`).
- **Git** e una chiave SSH abilitata su GitHub.
- **Node**: Node 24 LTS, quello delle immagini (va bene anche una versione più recente) per i comandi locali (`npm ci`, lint, vitest).
- **Python**: non serve in locale, perché i test girano nei container.

### Clone e identità git
```bash
git clone git@github.com:lucaam/oilmillsoft.git && cd oilmillsoft
git config user.name "Luca"
git config user.email "luca.amoriello@hotmail.it"   # identità del progetto, solo nel repo, mai quella di lavoro
git checkout dev
npm ci
```

### Stack di sviluppo
```bash
docker compose up -d --build                              # backend :8010, UI :5176
# su Linux con VPN: docker compose -f docker-compose.yml -f dev/compose.linux.yml up -d --build
```
All'avvio il backend applica le migrazioni ed esegue `ensure_device_tokens`, `configure_sso` e `first_run_setup`.
- **SSO di sviluppo**: `-f dev/sso/compose.yml` (vedi `dev/sso/README.md`).
- **Simulatori**: `-f dev/simulators/compose.yml` (vedi `dev/simulators/README.md`).

### Dati di sviluppo (facoltativo)
Sul vecchio PC è stato preparato un pacchetto **fuori dal repository**, in `~/oilmillsoft-migrazione-2026-11-25/`. Va copiato a mano e mai committato, perché può contenere dati personali dei clienti importati.

| File | Contenuto |
|---|---|
| `dev-db.dump` | dump del database di sviluppo (`pg_dump -Fc`, 47 tabelle) |
| `media.tar.gz` | i file caricati (`apps/backend/media/`, il logo) |
| `claude-memory/` | la memoria di Claude Code del progetto: le regole e le decisioni del §3 e del §4 |

Ripristino del database su uno stack appena avviato:
```bash
docker compose exec -T postgres pg_restore -U oilmill -d oilmill --clean --if-exists < ~/oilmillsoft-migrazione-2026-11-25/dev-db.dump
tar xzf ~/oilmillsoft-migrazione-2026-11-25/media.tar.gz -C apps/backend
docker compose restart backend worker
```

Per ripartire senza i vecchi dati non serve nulla: il primo avvio crea l'ambiente. Per i dati di prova degli E2E c'è `manage.py seed_e2e`, che però cancella i dati operativi e va usato solo sullo stack E2E.

Per Claude Code:
- agenti e skill sono già nel repository, in `.claude/agents/` e `.claude/skills/`;
- la memoria si può copiare in `~/.claude/projects/<percorso-del-progetto>/memory/`; il nome della cartella dipende dal percorso del clone;
- in alternativa basta questo documento.

### Comandi di verifica (da CLAUDE.md)
- **Backend**: `docker compose -p oilmill-test --profile test run --rm backend-test` (ruff, `makemigrations --check`, pytest su Postgres).
- **Frontend**: `npm run -w apps/web-ui lint`, `npm run -w apps/web-ui test -- --run`, `npm run -w apps/web-ui build`.
- **E2E**: `dev/e2e/run.sh` su uno stack isolato con i propri volumi.
  - `E2E_FRESH=1` lo esegue su un database vuoto.
  - `E2E_PROJECT=oilmill-<nome>-e2e` sceglie un altro progetto compose.
- **Ingestion**: `docker compose --profile test run --rm ingestion-test`.

## 3. Regole di lavoro del titolare

| Tema | Regola |
|---|---|
| Identità | Si committa come `Luca <luca.amoriello@hotmail.it>`, configurata solo nel repository. L'indirizzo di lavoro precedente non va mai usato. |
| Remoto | Push, merge sul remoto e PR solo su autorizzazione esplicita, per quel push. I commit locali sono liberi. |
| Un solo `main` | A fine lavoro tutto deve essere fuso e funzionante in un unico branch `main`, eventualmente passando da `dev`. A ogni chiusura di ondata `main` e `dev` avanzano (fast-forward) al commit di integrazione verificato. |
| Avanzamento | "Ondata per ondata, implementa tutto": si procede senza attendere conferme tra un'ondata e l'altra, con un resoconto a ogni chiusura e senza fermarsi. |
| Stack di sviluppo | Lo stack del titolare (progetto compose predefinito `oilmillsoft`) non si ferma e non si riavvia mai durante il lavoro. Si ricostruisce (`docker compose up -d --build`) a ogni chiusura di ondata e si controlla che migrazioni e dati siano a posto. |
| Isolamento dei test | Test e E2E girano in progetti compose propri (`-p <nome>`). Le esecuzioni E2E sono serializzate con `flock /tmp/oilmill-e2e.lock` (memoria limitata). |
| Agenti in parallelo | <ul><li>Un branch per pacchetto in un worktree.</li><li>L'harness può creare il worktree da un commit vecchio: ogni brief inizia con `git checkout -b <branch> <commit di integrazione>`.</li><li>L'orchestratore fonde con `--no-ff`, esegue la suite completa e le revisioni (`revisore`, ed `esperto-frantoio` per il dominio), poi un giro di correzioni.</li></ul> |
| Permessi | Un rifiuto di permesso a un agente non si aggira: si riporta al titolare. |
| Test condivisi | I test segnaposto condivisi e la lista dei tipi di audit li aggiorna l'orchestratore all'integrazione, non i singoli pacchetti. |

## 4. Decisioni già prese

Non vanno richieste di nuovo.

### Prodotto e dominio
- **Produzione**: non esiste ancora un'installazione di produzione. Le migrazioni restano comunque reversibili e testate.
- **Attività del frantoio**: tutte, cioè conto terzi, conto proprio, cooperativa con soci, imbottigliamento e vendita, sottoprodotti (sansa, nocciolino, acque di vegetazione), servizi accessori.
- **Partita**: è un `QueueTicket` con N pesate di **un solo cliente**.
- **Numerazione**: per campagna. Un ticket rimesso in coda tiene il suo numero.
- **Muletto K54**: il campo che il parser chiama `netto` è il **lordo**.
- **SSO**: è spento di default. In sviluppo c'è Dex, opzionale.
- **Fase 2**:
  - il ritiro con saldo aperto è solo un avviso;
  - l'offline funziona senza HTTPS;
  - il listino è la fonte dei prezzi di molitura.

### Amministrazione e SIAN
Requisiti raccolti dal personale amministrativo il 12/11/2026, dettagli in [specs/amministrazione-sian.md](specs/amministrazione-sian.md).
- **Comunicazione col SIAN**: il gestionale parla con il SIAN, ma ogni registrazione è una **bozza** che un amministratore seleziona, rivede e conferma prima dell'invio, con controlli di integrità.
- **Correzioni dell'amministratore**: può correggere i valori da inviare, resa e olio compresi, con motivo, storico e doppia verifica (quattro occhi).
- **Riconciliazione**: i documenti fiscali e il SIAN si riconciliano, ma **nessuna regola lega il SIAN agli scontrini**.
  - Uno scontrino dimenticato si sistema con lo scontrino e poi con una sincronizzazione manuale.
  - Gli incassi senza documento fiscale non sono una categoria normale: restano punti aperti finché non vengono risolti.
- **Autoconsumo**: limite T0A/T0B per cliente e per CUAA nella campagna, con avviso, conferma o blocco configurabili.

### Default da confermare con il titolare
Scelti nell'ondata E e tutti configurabili dalle Regole amministrative:
1. Prezzi del listino **IVA inclusa**, così gli importi di oggi non cambiano. Aliquota di default 4 %, da confermare col commercialista.
2. Olio bloccato al **completamento** della molitura: dopo si passa solo dalla correzione formale.
3. Molenda sempre in una **botte** del frantoio.
4. Un fascicolo `to_reconfirm`, riportato dalla campagna precedente, vale come presente.
5. Gli ADMINS creano nuove versioni delle soglie di legge; il PATCH resta del superuser.

Scelti nell'ondata F:
6. Il formato del lotto contiene sempre l'anno e il progressivo (`L{yy}-{nnnn}`): altrimenti i lotti si ripeterebbero l'anno dopo.
7. L'ufficio etichetta le confezioni: il default è il TL; il TL1 (senza etichetta, con il cartello) resta configurabile ed è vietato per i lotti DOP/IGP.
8. Nessun DDT per le restituzioni T0A immediate in questa ondata.
9. Ogni voce di listino del nocciolino ha la propria aliquota IVA: nessuna aliquota di default, finché il commercialista non risponde.
10. Un TL di olio "in attesa di classificazione" chiede una conferma.
11. I campi DOP/IGP della guida (p. 105) sono un **avviso**, non un blocco, finché il titolare non dice se confeziona olio DOP.

Scelti nell'ondata G:
12. RT: solo l'astrazione e l'adattatore `manual` (si registra il documento commerciale emesso dal registratore); nessun protocollo finché il titolare non indica il modello.
13. Sansa, acque di vegetazione e spandimento sono schede della pagina Sottoprodotti; qualità, fatture elettroniche e HACCP hanno pagine proprie.
14. Un parametro chimico mancante chiede una **conferma** con motivo (politica `analysis_parameters_required`, default `confirm`); un valore fuori limite blocca sempre.
15. Un'analisi su una botte che conteneva altro olio chiede una conferma (politica `analysis_representativeness`, default `confirm`).
16. "Estratto a freddo" considera tutte le letture di temperatura (politica `cold_temperature_points`, default `[]` = tutte).
17. G o TG per la sansa di T0A/T0B: resta il default attuale, è una domanda all'ICQRF (Q6, la prioritaria).
18. Data di default della TD01 delle partite: la più tarda tra l'effettuazione e l'ultima fattura della serie A, con un avviso quando differisce; la Causale riporta i giorni dei pagamenti effettivi.
19. TD24 in una serie D propria; una riga libera di una TD24 richiede un DDT.
20. Ogni comunicazione di spandimento senza relazione tecnica chiede una conferma prima di segnarla inviata.

## 5. Prossimo lavoro

La Fase 2 è completa (ondate A-F); l'ondata G copre le Fasi 3 e 4 (documenti e incassi elettronici, registri della sansa e dello spandimento, qualità, HACCP). Le specifiche già scritte sono coperte. Restano tre gruppi di lavoro:
1. **Le risposte esterne** (§7): cambiano default e codici, non l'architettura.
   - I codici SIAN sono tutti `verified=False` finché l'ICQRF non conferma.
   - L'adattatore `provisional_csv_v0` va sostituito da quello ufficiale quando arrivano il tracciato S-AGE-ABAA-C3-11002 e le credenziali.
2. **L'ondata H, Fase 5 della [ROADMAP.md](ROADMAP.md)**:
   - conto proprio: acquisto olive, contratti, vendita dello sfuso;
   - cooperativa: soci, quote, conferimenti, liquidazioni e ristorni;
   - prenotazione online della molitura;
   - prodotto finito ed etichette;
   - vendita al banco con il protocollo del RT in uso (quando il titolare lo indica);
   - l'intermediario SdI al posto dell'adattatore manuale (quando il titolare lo sceglie);
   - integrazione con gli impianti (OPC-UA/Modbus).

   Ogni fase parte, come le ondate E ed F, da un parere di `esperto-frantoio` scritto **prima** del codice.
3. **I punti aperti non bloccanti** del §6.

Il metodo è quello delle ondate E ed F:
- **Fondamenta da sole**: schema, segnaposto, capability.
- **Pacchetti in parallelo**: worktree e branch propri, numeri di migrazione assegnati per pacchetto.
- **Integrazione** su un branch dedicato.
- **Revisioni**:
  - `revisore` sul backend;
  - `revisore` su privacy, sicurezza e frontend;
  - `esperto-frantoio` sul dominio.
- **Giro di correzione**.
- **Chiusura**:
  - suite completa (backend, vitest, E2E di tutti i progetti);
  - fast-forward di `fase-2/integrazione`, `dev` e `main`;
  - ricostruzione dello stack di sviluppo.

## 6. Punti aperti non bloccanti

- **Errori di lettura nascosti**: alcuni sono mostrati come stati vuoti (regola violata):
  - anteprima dei ticket in `NotificationTemplatesPage`;
  - riepilogo cassa e campagne in `CreditsPage`;
  - lettura del documento in `ReconciliationPage`.
- **Link `portal.locked`**: evidenzia la pesata solo se è tra le righe già caricate in `WeighingsPage`.
- **Annullamento della consegna**: se la partita era già ritirata, riapre anche gli addebiti chiusi prima della consegna; quel momento non è tracciato.
- **Modalità IVA**: cambiarla non ricalcola i crediti provvisori già aperti; vale dal successivo cambio degli addebiti.
- **Broker giù**: una push accodata in `on_commit` può attendere il timeout di connessione di kombu (circa 4 s). Valutare `broker_connection_timeout`.
- **Seed E2E**: alcune moliture iniziano prima della loro pesata (coerenza dei dati di prova).
- **Rinviati dalla Fase 1**: vedi [ROADMAP.md](ROADMAP.md) (undo come log di comandi, ETA sui kg/ora, PWA, parità i18n completa).
- **Branch locali**: i branch locali `worktree-agent-*` e le cartelle `.claude/worktrees/` del vecchio PC erano residui degli agenti; non servono e non sono sul remoto.
- **Ondata F, registro SIAN**:
  - un'uscita registrata nello stesso giorno di una classificazione prende la nuova categoria: l'ordine nel giorno non è considerato, quindi conviene confermare T0B e T10 prima del TL o del T6;
  - le righe esportate ma non ancora caricate possono mostrare il badge "in scadenza" mentre il filtro `due_state=soon` le esclude;
  - le conferme prese prima della `0084` passano `source_unchanged` anche senza i campi nuovi.
- **Ondata F, confezionamento**:
  - un `return_bulk` nato da una consegna si annulla con l'annullamento della consegna e non è coperto dalla guardia `movement_in_ddt`;
  - i DDT emessi prima del vocabolario unico conservano nello snapshot la categoria `extra_virgin`: sono un documento congelato;
  - la creazione di un lotto DOP non ha un E2E proprio (serve un helper dalle pesate alla botte).
- **Ondata F, TL2**: i litri dell'etichettatura sono quelli del lotto meno quelli già restituiti con DDT precedenti. Se il parere preferisce i litri interi, basta cambiare `labelling_liters`.
- **Permessi degli agenti**: in questa ondata il sistema di permessi ha rifiutato due volte il merge del branch di integrazione nel branch di un agente, e una volta un `git diff`. L'orchestratore ha fatto i merge di integrazione sul proprio branch.
- **Ondata G, fatturazione**:
  - la data di default di una bozza si calcola alla creazione: se dopo si numera una fattura della serie con una data più tarda, i controlli mostrano `date_before_previous` e la data va corretta a mano;
  - una ricevuta di un file firmato dall'ufficio (`.p7m`) è accettata anche con un hash diverso, con un avviso: lo SdI calcola l'hash della busta firmata, che il programma non ha (F-7);
  - un E2E delle fatture si salta da solo il 1° gennaio, quando le serie ricominciano.
- **Ondata G, lock**: non verificati i percorsi che scrivono righe che citano una partita tenendo crediti (`link_credit`, `create_document`, riconciliazione) contro coda o molenda che tengono la partita. Un rinforzo possibile: `stock.lock_tanks` con `FOR NO KEY UPDATE`.
- **Ondata G, spandimento**: un'ordinanza vale per tutto il comune, non per singoli terreni; la destinazione di un'uscita G5 va nelle note del DDT; manca un test a thread tra ordinanza e spandimento.
- **Ondata G, qualità**: il ricalcolo di "a freddo" riguarda solo la botte T0B della molitura; un cambio di linea o di dichiarazione richiede "Ricalcola"; il confezionamento non memorizza il flag.
- **Pagina bianca all'avvio** (25-26/11): causata da una modalità colore salvata non valida, corretta con la validazione e un error boundary di ultimo livello (con "Reimposta le preferenze"). Il 26/11 un browser pulito e sette casi di preferenze corrotte mostrano il login, e i log mostrano un'ora e mezza di uso dopo la correzione senza errori. Le pagine dopo il login sullo stack di sviluppo non sono state riprovate: il sistema di permessi ha rifiutato la creazione di un utente temporaneo nel database di sviluppo.

## 7. Prima del rilascio

- **Domande esterne**:
  - ondata E: [specs/amministrazione-revisione-ondata-e.md](specs/amministrazione-revisione-ondata-e.md), "Domande da inviare";
  - ondata F: [specs/amministrazione-parere-ondata-f.md](specs/amministrazione-parere-ondata-f.md) §4 e §5;
  - ondata G: [specs/parere-ondata-g.md](specs/parere-ondata-g.md) §5, più quelle nate dai giri di correzione (sotto).

  Si rivolgono a:
  - **ICQRF e AGEA**:
    - soglia mensile da 500 o 700 kg;
    - T0A ritirato giorni dopo;
    - miscele BIO e DOP (T11 e T12);
    - TL o TL1 per l'olio di terzi;
    - campi DOP;
    - nocciolino come movimento di sansa;
    - tracciato ufficiale e codici di categoria e di origine.
  - **Commercialista**:
    - aliquota IVA della molitura e del nocciolino;
    - molenda come permuta;
    - storni;
    - DDT: numerazione, copie, causale, indirizzo del destinatario;
    - TU IVA dal 2027;
    - ondata G: la serie D delle TD24 numerata a parte, e con date anteriori all'ultima TD01 della serie A;
    - una TD01 datata all'effettuazione può avere una data anteriore all'ultima fattura già numerata della serie (Circ. 14/E/2019)? Se sì, il default torna all'effettuazione;
    - partita pagata in parte in olio alla consegna e in parte in contanti dopo: una TD01 alla data dell'ultimo pagamento, o una fattura per effettuazione?
    - bollo sulla natura N3.5;
    - l'avviso "fattura tardiva" di un servizio non pagato conta dalla molitura: va bene come promemoria?
    - aliquota e DDT della sansa venduta; soglia del 5 % dell'art. 11 sulla sansa lasciata al frantoio.
  - **Consulente privacy**: base giuridica dei solleciti a chi non ha dato il consenso alle notifiche.
  - **Consulente ambientale**:
    - condizioni del 184-bis;
    - documenti del DM 264/2016;
    - voce dell'allegato X per il nocciolino;
    - ondata G: limite della sansa umida nello spandimento (la norma nazionale estende l'art. 2), documenti dello stoccaggio delle acque, regione dello spandimento.
  - **Consulente HACCP o ASL**: registri obbligatori e conservazione ([specs/parere-ondata-g.md](specs/parere-ondata-g.md) §4.3).
  - **ICQRF, ondata G**: G o TG per la sansa di T0A/T0B (Q6, prioritaria); quali punti di temperatura sotto i 27 °C valgono per "a freddo" e se il flag va anche su T12/M1 e sul TL; O0 o T10 per l'olio di terzi.
  - **Titolare**:
    - si confeziona olio DOP? Come si gestiscono i collarini?
    - chi classifica l'olio, e quando?
    - di chi sono sansa e nocciolino del conto terzi?
    - formato del lotto con l'anno;
    - DDT per le restituzioni T0A;
    - vendita del nocciolino ai privati;
    - ondata G: laboratorio e panel; sistema di estrazione della linea L1 e dichiarazione "a freddo" con le sonde; percentuale di sansa per il SIAN; destinazioni di sansa e acque; regione dello spandimento; intermediario SdI; modello e protocollo del RT; piano HACCP attuale.
- **Go-live**: [go-live.md](go-live.md) (compose di produzione, `.env.example`, backup e restore, nginx in `infra/`).
- **Tag**: non ce n'è ancora uno. Proposta: un tag di rilascio su `main` dopo le risposte alle domande esterne e l'adattatore SIAN ufficiale.
