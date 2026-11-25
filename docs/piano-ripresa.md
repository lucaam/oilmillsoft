# Piano di ripresa (25 novembre 2026, aggiornato a fine ondata F)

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

## 1. Stato al 25/11/2026 (fine ondata F)

### Branch
L'ondata F è chiusa sul branch di integrazione `fase-2/wave-f-int` e, in locale, su `fase-2/integrazione`, `dev` e `main`, che avanzano allo stesso commit. Il push su GitHub richiede l'autorizzazione del titolare per ogni push.

| Branch | Ruolo |
|---|---|
| `main` | tutto il lavoro, verificato (uguale a `dev`) |
| `dev` | uguale a `main` |
| `fase-2/integrazione` | branch di integrazione della Fase 2 (uguale a `main`) |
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
- sono lineari da `0001` a `0087`;
- la prossima è la `0088`.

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

## 5. Prossimo lavoro

La Fase 2 è completa (ondate A-F). Le specifiche già scritte sono coperte. Restano tre gruppi di lavoro:
1. **Le risposte esterne** (§7): cambiano default e codici, non l'architettura.
   - I codici SIAN sono tutti `verified=False` finché l'ICQRF non conferma.
   - L'adattatore `provisional_csv_v0` va sostituito da quello ufficiale quando arrivano il tracciato S-AGE-ABAA-C3-11002 e le credenziali.
2. **Le fasi successive della [ROADMAP.md](ROADMAP.md)**:
   - documenti e incassi (FatturaPA verso lo SdI tramite intermediario);
   - registro dei sottoprodotti e spandimento delle acque di vegetazione;
   - HACCP;
   - vendita al banco con RT;
   - conto proprio e cooperativa;
   - integrazione con gli impianti.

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

## 7. Prima del rilascio

- **Domande esterne**:
  - ondata E: [specs/amministrazione-revisione-ondata-e.md](specs/amministrazione-revisione-ondata-e.md), "Domande da inviare";
  - ondata F: [specs/amministrazione-parere-ondata-f.md](specs/amministrazione-parere-ondata-f.md) §4 e §5.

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
    - TU IVA dal 2027.
  - **Consulente privacy**: base giuridica dei solleciti a chi non ha dato il consenso alle notifiche.
  - **Consulente ambientale**:
    - condizioni del 184-bis;
    - documenti del DM 264/2016;
    - voce dell'allegato X per il nocciolino.
  - **Titolare**:
    - si confeziona olio DOP? Come si gestiscono i collarini?
    - chi classifica l'olio, e quando?
    - di chi sono sansa e nocciolino del conto terzi?
    - formato del lotto con l'anno;
    - DDT per le restituzioni T0A;
    - vendita del nocciolino ai privati.
- **Go-live**: [go-live.md](go-live.md) (compose di produzione, `.env.example`, backup e restore, nginx in `infra/`).
- **Tag**: non ce n'è ancora uno. Proposta: un tag di rilascio su `main` dopo le risposte alle domande esterne e l'adattatore SIAN ufficiale.
