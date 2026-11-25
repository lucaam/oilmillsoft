# Piano di ripresa (25 novembre 2026)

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

## 1. Stato al 25/11/2026

### Branch su GitHub (`lucaam/oilmillsoft`)

| Branch | Commit | Ruolo |
|---|---|---|
| `main` | `e21c731` | tutto il lavoro, verificato |
| `dev` | `e21c731` | uguale a `main` |
| `fase-2/integrazione` | `e21c731` | branch di integrazione della Fase 2 (uguale a `main`) |
| `fase-1/stabilizzazione` | `3aa872d` | storico della Fase 1, già contenuto in `main` |
| `redesign/eui-migration`, `fix/csrf-lan-origin` | — | storici, già contenuti in `main` |

La storia è stata riscritta e poi pubblicata con un force push il 25/11:
- l'autore di tutti i commit è `Luca <luca.amoriello@hotmail.it>`;
- su nessun branch remoto resta l'indirizzo di lavoro precedente;
- un clone fatto prima del 25/11 va riallineato (`git fetch` e `git reset --hard origin/main`), oppure rifatto.

### Lavoro concluso

**Fase 1** (stabilizzazione, 24 passi): sicurezza, permessi per ruolo, privacy, partita con N pesate, campagna e contatori, servizio della coda, ricavi in Decimal, operazioni (compose di produzione, backup, runbook).

**Fase 2**, ondate da A a E (specifiche in [specs/fase-2-piano.md](specs/fase-2-piano.md)):

| Ondata | Contenuto |
|---|---|
| A, B | <ul><li>Fondamenta frontend e backend.</li><li>Offline senza HTTPS: coda di invio in IndexedDB e conflitti.</li><li>Tabelle uniformi.</li><li>Infrastruttura E2E.</li><li>Shell responsive.</li></ul> |
| — | <ul><li>SSO di sviluppo (Dex).</li><li>Simulatori (muletto K54, bilancia, clienti, ufficio).</li><li>Pulizia del codice: gli strumenti di sviluppo stanno in `dev/`.</li></ul> |
| C | <ul><li>Tabellone della coda.</li><li>Pesate.</li><li>Clienti.</li><li>Liste.</li><li>Dashboard.</li></ul> |
| D | <ul><li>Provenienza.</li><li>Listino e addebiti.</li><li>Ricevuta con QR e PIN.</li><li>Statistiche per campagna.</li><li>Modelli degli avvisi.</li></ul> |
| E | <ul><li>Autoconsumo e fascicolo per CUAA (ADM-1).</li><li>Consegna, molenda e giacenze (F6+ADM-2).</li><li>Crediti, incassi, documenti fiscali e riconciliazione (WP-PAG+ADM-5).</li><li>Portale cliente dal QR (F5).</li><li>Notifiche d'ufficio e solleciti (WP-NOT).</li><li>Revisione normativa e round di dominio: [specs/amministrazione-revisione-ondata-e.md](specs/amministrazione-revisione-ondata-e.md).</li></ul> |

**Verifica finale** su `e21c731`:

| Controllo | Esito |
|---|---|
| Backend: ruff, `makemigrations --check`, pytest su Postgres | 1814 passati |
| Frontend: lint | 0 errori |
| Frontend: vitest | 900 passati |
| Frontend: build | OK |
| E2E, tutti i progetti (chromium, tablet, phone) | 213 passati |
| Rilancio dei test E2E corretti o non eseguiti nel giro completo | 40/40 |

**Migrazioni**:
- sono lineari da `0001` a `0078`;
- l'ondata F parte dalla `0079` (le tabelle in [specs/amministrazione-sian-pacchetti.md](specs/amministrazione-sian-pacchetti.md) sono già rinumerate).

## 2. Ripartire su un nuovo PC

### Prerequisiti
- **Docker** con compose v2.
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

## 5. Prossimo lavoro: ondata F

Specifiche in [specs/amministrazione-sian-pacchetti.md](specs/amministrazione-sian-pacchetti.md): §8 ADM-3, §9 ADM-4, §10 ADM-6, §11 matrice delle proprietà dei file.

1. **F0, fondamenta**, prima e da sola. Migrazioni:

   | Migrazione | Contenuto |
   |---|---|
   | `0079_adm3_bottling` | schema dell'imbottigliamento |
   | `0080_adm3_seed_formats` | dati: formati iniziali |
   | `0081_adm4_sian_registry` | schema del registro SIAN |
   | `0082_adm4_seed_operation_codes` | dati: codici della guida v6, con `verified=False` |
   | `0083_adm6_byproducts` | schema dei sottoprodotti |

   In più: `services/pdf.py`, i segnaposto di servizi, viste e pagine, le rotte (`sian_registry`) e le capability.
2. **Tre pacchetti in parallelo**, poi integrazione, revisioni e correzioni come per l'ondata E:
   - **ADM-3**: formati, richiesta di confezionamento, TL con lotto unico, DDT, quadratura TL/T9.
   - **ADM-4**: registro SIAN con bozze, controlli, revisione e conferma, export con adattatore (`provisional_csv_v0`), esiti, rettifiche, scadenzario. Il tracciato ufficiale S-AGE-ABAA-C3-11002 e le credenziali non ci sono ancora.
   - **ADM-6**: nocciolino (articolo, giacenza dei sacchi, vendita con documento fiscale).

Cose dell'ondata E che servono all'ondata F (dettagli nella revisione di dominio):
- **Codici di perdita**: per l'olio del frantoio SP/SS (guida v6 §8.11.8), per l'olio di terzi TP1.
- **Molenda dentro un T0B**: T6 e poi C4 (§8.13.13). `services/molenda.py` lo fa già.
- **Miscele confermate**: dopo una miscela BIO o DOP/IGP confermata generare le bozze T11, T16/M2 e O1/N, usando la qualifica salvata sui movimenti (`qualification_after`).
- **Annullamento della consegna**: oggi cancella l'`OilSettlement`. Per ADM-4 conviene conservarlo e marcarlo come annullato.
- **Termine SIAN**: va letto dalla soglia `SIAN_REG_DAYS` (7 giorni con la politica `sian_no_broadband`).
- **Rotte e scadenze**: i link delle notifiche verso il registro SIAN sono `null` finché non esiste la rotta `sian_registry`; `sian_hooks.due_counts` oggi restituisce 0.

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

## 7. Prima del rilascio

- **Domande esterne**, elenco completo in [specs/amministrazione-revisione-ondata-e.md](specs/amministrazione-revisione-ondata-e.md), sezione "Domande da inviare":
  - **ICQRF** (8 domande), tra cui la soglia mensile da 500 o 700 kg, il T0A ritirato giorni dopo, la miscela BIO o DOP;
  - **commercialista** (5), tra cui l'aliquota IVA della molitura, la molenda come permuta e la procedura di storno;
  - **consulente privacy** (4), tra cui la base giuridica dei solleciti a chi non ha dato il consenso alle notifiche.
- **Go-live**: [go-live.md](go-live.md) (compose di produzione, `.env.example`, backup e restore, nginx in `infra/`).
- **Tag**: non ce n'è ancora uno. Proposta: un tag di rilascio su `main` dopo l'ondata F e le risposte alle domande esterne.
