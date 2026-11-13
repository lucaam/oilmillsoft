# Fase 2 — Coda leggibile, liste uniformi, tablet e telefono, offline-first

| | |
|---|---|
| Stato | Proposta da approvare |
| Data | 2026-11-12 |
| Base | `fase-1/stabilizzazione` @ `6120a0c` più il working tree di chiusura della Fase 1 |
| Ambito | `apps/web-ui`, contratti API di coda, pesate e clienti, `tests/e2e` |
| Rapporto con la ROADMAP | È un binario "UX e affidabilità" parallelo alla Fase 2 di dominio (ROADMAP §4). Dei modelli tocca solo `version` e `IdempotencyKey`. |

I riferimenti `file:riga` vengono dal working tree del 2026-11-12 alle 08:30, mentre altri agenti chiudevano ancora la Fase 1. Le righe possono spostarsi di poco: il riferimento stabile è il simbolo citato (funzione o `data-test-subj`). I percorsi frontend sono relativi a `apps/web-ui/src/`, quelli backend ad `apps/backend/oilmill/`.

## Sintesi
- **Coda.** Oggi è un'unica pagina lunga con sette blocchi, sei stati e fino a sette controlli per card. Diventa una **bacheca a quattro corsie** (In coda → In molitura → Pronte → Ritirate), con conteggi, indicatore di capienza e **una sola azione primaria per card**. Suggerimenti e inserimento manuale passano in un flyout, l'archivio in una scheda a parte.
- **Liste.** Oggi ci sono cinque modi di filtrare. Ne resta uno: il `DataTable` con chip rapidi, ricerca, filtri a selezione, colonne, stato nell'URL e card su telefono.
- **Tablet e telefono.** Modalità touch automatica con bersagli da 48 px, niente informazioni solo nei tooltip, corsie a schede in verticale e un solo "Annulla" sempre visibile nell'header.
- **Offline-first.**
  - Lato client: app shell nel service worker, cache di lettura minimizzata in IndexedDB e outbox con `Idempotency-Key`.
  - Lato backend: decoratore `@idempotent`, precondizioni `expect_status` per la coda e `If-Match`/`version` per clienti, pesate e litri, codici di conflitto stabili.
- **E2E.** Catalogo di 74 casi. 23 coprono i 46 test esistenti, alcuni da rafforzare o adattare; 51 sono nuovi. Ci sono progetti Playwright per tablet, telefono, PWA e primo avvio reale.
- **Lavoro.** Dieci work package con proprietà esclusiva dei file, in tre ondate dopo una preparazione sequenziale (WP0).

### Decisioni del titolare (2026-11-12)
- **Niente HTTPS sulla LAN, quindi niente service worker.** Il §3 si applica senza l'app shell offline:
  - restano la cache di lettura in IndexedDB, l'outbox con `Idempotency-Key`, la riconciliazione e la gestione dei conflitti;
  - l'invio avviene a pagina aperta o al primo caricamento con rete.
- **Le altre voci qui sotto restano sulle raccomandazioni**, salvo indicazioni diverse.

### Decisioni da confermare con il titolare
1. **HTTPS sulla LAN.** Il service worker richiede un contesto sicuro: senza HTTPS l'outbox funziona solo a pagina aperta e il ricaricamento offline non è possibile (§3.9).
2. **Clienti offline.** Creare e modificare clienti offline lascia dati personali sul dispositivo per al massimo 24 ore, minimizzati (§3.8). Se non va bene, clienti solo online.
3. **Archivio.** Si toglie l'"Archivia" per dispositivo (localStorage) e resta l'archivio automatico del server dopo 2 giorni.
4. **Undo della cancellazione cliente.** Si toglie: ricreava un cliente diverso. Si toglie anche l'undo per card della coda. Resta un solo "Annulla ultima azione" più l'annullamento dalla pagina Movimenti.
5. **Niente drag & drop tra corsie in questa fase**: i pulsanti espliciti sono più sicuri sui tablet in molitura.

---

## 1. Diagnosi

### 1.1 Coda attiva (`pages/QueuePage.jsx`, 838 righe)
| Come la vive il titolare | Evidenza |
|---|---|
| **"È una pagina lunghissima, non so dove guardare."** | Un solo scroll con, nell'ordine: header con "Avanza molitura" e "Annulla ultima azione" (`QueuePage.jsx:672-682`) → "Inserimento rapido" (704-728) → griglia di 8 suggerimenti a 4 colonne (730-756) → avviso "Prossimo avvio" (759-763) → errori (765-770) → ricerca, filtro e interruttore "Pulsanti grandi" (773-805) → card a 3 colonne (810-814) → archivio a fisarmonica (817-831). Sul tablet le partite, cioè il lavoro, iniziano dopo circa due schermate. |
| **"Non vedo a che punto è ogni partita."** | Lo stato è solo il colore di un badge (`statusColors` 559-566, badge a 648). Le card sono in ordine di coda, con gli stati mescolati (`filteredQueue` 161-166). Mancano conteggi per stato e indicatore di capienza: la capienza compare solo nell'errore "Capacità di molitura raggiunta" (`services/queue.py:111-112`). Il filtro elenca sei stati (785-795), compresi `registered` e `accepted`, che i percorsi di accodamento attuali non producono: `enqueue_*` crea direttamente `queued` e `registered` è solo il default del modello. |
| **"Su ogni card ci sono troppi pulsanti."** | `renderTicketActions` (598-626) mette fino a 7 controlli in una griglia a 2 colonne: 1-2 transizioni, Archivia, email, SMS, Annulla, Rimuovi. Lo stesso pulsante cambia significato con lo stato: `queue-action-milling` vale "Avvia" o "Riapri" (581-584), `queue-action-completed` vale "Completa" o "Annulla ritiro" (587-590). Le icone hanno l'etichetta solo nel tooltip (546-553, 610-620), che sul touch non esiste. |
| **"Ci sono tre 'Annulla' diversi."** | (1) L'header annulla per `event_id` (`performUndo` 365-380, pulsante 678). (2) La card annulla per `ticket_id` (`undoTicket` 348-361, pulsante 611): annulla l'ultima operazione della partita fatta da chiunque, perché `latest_undoable_event` non filtra per attore (`services/queue.py:411-417`), ed è sempre abilitato anche quando non c'è niente da annullare. (3) Il pulsante della shell (`components/AppShell.jsx:139`, nel menu utente su schermi compatti: 128). |
| **"Ho archiviato una partita, ma sull'altro tablet c'è ancora."** | L'archivio manuale sta nel `localStorage` del dispositivo (96-102, 169-183). È mescolato con l'archivio del server (`scope=archived`, `views/queue.py:64-77`) in un `EuiBasicTable` senza ricerca né paginazione (817-831). |
| **"Ho toccato un suggerimento e mi sono ritrovato una partita."** | Tutta la card del suggerimento è cliccabile e accoda subito (739-751). Il testo d'aiuto dice invece che "precompila il form" (`queue.suggestions_hint`, mostrato a 734). Si vedono solo 8 dei 20 suggerimenti del server (667; `views/queue.py:288`). |
| **"Il prossimo avvio dice 0,0 minuti."** | L'avviso compare sempre, con `?? 0` (759-763), anche se gli insights falliscono (`.catch(() => null)` a 136) o se la coda è vuota. |
| **"Dopo 'Completa' si apre la tastiera e devo salvare due volte."** | Il completamento fa due richieste, `set-status` e poi il PATCH dei litri (`startCompletionEditing` 260-283, `saveBatchLiters` 285-330): due operazioni e due undo, con `autoFocus` sul campo (499). Il backend accetta già `oil_liters` in `set-status` (`views/queue.py:322-334`, `services/queue.py:134-139`). |
| **"Avanza molitura" e i pulsanti delle card fanno la stessa cosa.** | Ci sono due modi per la stessa mossa (`advanceQueue` 382-409), senza un'anteprima di cosa succederà. |
| **Gli errori compaiono lontano dalla card.** | Un solo callout `queue-error` sopra la ricerca vale per tutte le card (765-770). I `.catch(() => null)` su archivio, insights e suggerimenti nascondono i guasti (135-136, 143): vìola la regola dell'agente frontend. |
| **Il tablet in molitura** | L'interruttore manuale "Pulsanti grandi" è salvato per dispositivo (53-57, 798-803) e ingrandisce solo le transizioni (579). Le icone restano a 32 px (547, 552, 611, 618). |
| **Ruoli duplicati** | `canManageQueue` e `canNotify` sono array di ruoli scritti nella pagina (103-105) invece di `canAccess`. |

### 1.2 Tabelle e filtri
Oggi convivono **cinque meccanismi di filtro**:
- (a) filtri dell'`EuiSearchBar` dentro il `DataTable`;
- (b) `EuiButtonGroup` sopra la tabella;
- (c) `EuiSelect` esterni;
- (d) `EuiFieldSearch` esterni;
- (e) badge-contatore che sembrano filtri ma non lo sono.

| Pagina | Ricerca e filtri oggi | Problemi |
|---|---|---|
| **Pesate** (`pages/WeighingsPage.jsx`) | `DataTable tableId="weighings"` (570-571), ricerca locale più server (`fetchWeighings` 259-262, `onSearchChange` 593), stato con `field_value_selection` (581-591) | <ul><li>I badge-contatore nell'header (552-554) non sono cliccabili e contano solo le 50 pesate caricate (262).</li><li>Sei azioni per riga, di cui tre `isPrimary` (523-529).</li><li>L'editor del cliente (`CustomerCell` 138-172, colonna da 28rem a 511) e quello del prezzo (`PriceEditor` 75-136, 19rem a 519) stanno nella cella, quindi la tabella scorre in orizzontale.</li><li>Prezzo e anteprime sono calcolati in float con `toFixed` (79-113, 662, 698).</li></ul> |
| **Clienti** (`pages/CustomersPage.jsx`) | Filtri qualità come `EuiButtonGroup` sopra la tabella (`QUALITY_FILTERS` 247-253, 828-835), più tre `field_value_selection` nella barra di ricerca (852-854) | <ul><li>Due interfacce di filtro sulla stessa tabella.</li><li>Circa 19 colonne, 10 delle quali modificabili in cella (`inline` 538-560): sul touch un tocco per scorrere apre la modifica.</li><li>Il salvataggio in cella è un PATCH senza precondizione (`saveInlineField` 486-503): l'ultimo che salva vince, in silenzio.</li></ul> |
| **Vista tablet clienti** (`pages/TabletCustomersViewPage.jsx`) | `DataTable searchable={false}` (195-201) con un `EuiFieldSearch` proprio con ordinamento per pertinenza (169) e un `EuiSelect` per l'ordinamento (180) | Ricerca fuori dalla tabella. CF e contatti sono colonne di default (146-147). |
| **Movimenti** (`pages/AuditPage.jsx`) | `EuiSelect` esterno con i codici evento grezzi (145-149) | Le opzioni derivano dagli eventi caricati (`types` a 105): dopo aver scelto un tipo l'elenco si riduce a quel tipo ("filtro che collassa", audit §6). |
| **Ricavi** (`pages/RevenueTodayPage.jsx`) | Date come `EuiFieldText type="date"` (226, 231), `EuiButtonGroup type="multi"` usato come scelta singola (238), un interruttore e il `DataTable` | L'esportazione non ha `data-test-subj` (195). Il prezzo usa `toFixed` (90, 178). |
| **Botti** (`pages/TanksPage.jsx`) | `DataTable` con la sola ricerca (254) | Niente filtri per botte o tipo; `movementItems` non è memoizzato (155). |
| **Utenti** (`pages/UsersPage.jsx`) | `DataTable` con ricerca | Il ruolo è un `EuiSelect` in riga che salva al cambio (193) e l'attivazione è un badge cliccabile (199): un tocco sbagliato e la modifica è fatta. |
| **Archivio coda** | `EuiBasicTable` (`QueuePage.jsx:828`) | Niente ricerca né paginazione. |

**Il `DataTable` stesso** (`components/DataTable.jsx`):
- la selezione è attiva di default (`selectable = true`, 70), con checkbox anche senza azioni massive;
- `responsiveBreakpoint={false}` (166, 208): sul telefono non diventa mai a card;
- il box con l'header fisso (`stickyBox` 185-195: `maxHeight: calc(100vh - 220px)` più `width: max-content`) crea un doppio scroll, verticale nel box e nella pagina, orizzontale nel box;
- mancano chip rapidi, stato nell'URL (filtri persi al reload e al "indietro"), "Azzera filtri" e il conteggio dei risultati.

### 1.3 Tablet, telefono, viste a tutto schermo
- **Shell.**
  - `compactViewport` vale `xs/s/m`, cioè sotto i 992 px (`AppShell.jsx:41`). Lì l'undo finisce dentro il popover del menu utente (128): sul tablet in verticale è introvabile.
  - Sui tablet da 10" in orizzontale (1280 px, breakpoint `xl`) la sidebar è aperta di default (43, 136-140) e ruba larghezza alla bacheca.
  - Nessun componente usa `pointer: coarse`: la "modalità touch" non esiste.
- **Viste a tutto schermo** (`main.jsx:92-160`): tutti i pulsanti dell'header sono `size="s"` (123, 128, 134, 149), cioè 32 px per il mulettista.
- **Pesate per il mulettista:** colonne a larghezza fissa e combobox in ogni riga (vedi 1.2). La modale di creazione rapida ha `autoFocus` (742), che apre la tastiera.
- **TV pubblica** (`pages/PublicQueueViewPage.jsx`):
  - `overflow: hidden` con `maxHeight: 100vh` (269) e un `EuiFlexGroup` che sotto i 768 px va in colonna (296): sul telefono il pannello "Pronti al ritiro" resta tagliato e non scorre;
  - un aggiornamento fallito finisce solo in `console.error` (139): la TV mostra dati vecchi come fossero attuali;
  - polling a 30 s (144), senza websocket;
  - `toFixed(0)` (265).
- **Conferme distruttive:** `useDialog` mette il focus su "Conferma" anche per le azioni pericolose (`hooks/useDialog.jsx:49`), e lo stesso fa la cancellazione cliente (`CustomersPage.jsx:587`). È il contrario della regola: focus su "Annulla".

### 1.4 Rete e offline oggi
- **Service worker** (`public/service-worker.js`):
  - `skipWaiting` è immediato (2) e non c'è precache;
  - il fallback di navigazione `caches.match('/index.html')` (54-57) legge una cache mai popolata: un reload offline mostra la pagina d'errore del browser.
- **Registrazione** (`serviceWorkerRegistration.js:8-17`): in sviluppo deregistra il service worker. Lo stack E2E usa Vite dev (`docker-compose.yml`, `web-ui` con target `dev`), quindi un service worker non è mai esistito in E2E. In nginx manca `no-cache` per `service-worker.js` e `index.html` (`apps/web-ui/nginx/default.conf`).
- **Client API** (`lib/api.js`):
  - nessun timeout;
  - un errore di rete è un `TypeError` grezzo (64) e `describeError` restituisce il messaggio generico della pagina, senza stato (48-52): "server in errore" e "rete assente" si presentano allo stesso modo.
- **Nessuna scrittura sopravvive a un calo di rete.** Un timeout dopo il commit sul server porta l'operatore a riprovare, e il risultato è un duplicato: `enqueue-customer`, la pesata manuale (`source_ref=""`, `views/weighings.py:163-174`) e la creazione cliente non hanno deduplica naturale.
- **Nessuna rilevazione dei conflitti.**
  - `Customer`, `Weighing` e `MillingBatch` non hanno `version` né `updated_at` (`models.py:32-63`, 199-205, 384-414).
  - `set-status` non accetta `expect_status` dal client (`views/queue.py:322-334`), anche se il servizio lo supporta già per l'undo (`services/queue.py:99-112`).
- **Websocket:** si riconnette con backoff (`NotificationProvider.jsx:194-202`), ma non espone lo stato di connessione e non fa resync dopo la riconnessione.
- **Nessun indicatore "sei offline"** in tutta l'app.
- **Contesto non sicuro:** un'installazione raggiunta su `http://<IP LAN>` non ha service worker, `crypto.randomUUID`, Web Locks né `crypto.subtle`. `docs/go-live.md` §2 tratta l'HTTPS come opzionale.

### 1.5 Altre invarianti di CLAUDE.md violate (si chiudono nei WP)
- **Array di ruoli nelle pagine:**
  - `QueuePage.jsx:103-105`
  - `WeighingsPage.jsx:199-205`
  - `CustomersPage.jsx:262`
  - `RevenueTodayPage.jsx:56`
  - `UsersPage.jsx:55`
- **`toFixed` e float su euro e kg:**
  - `WeighingsPage.jsx:79-113, 662-698`
  - `RevenueTodayPage.jsx:90, 178`
  - `PublicQueueViewPage.jsx:265`
- **Testo senza `t()`:** `CustomersPage.jsx:613` ("Suggerimenti trovati").
- **`data-test-subj` mancanti:** esportazione CSV dei ricavi (195), salva e annulla del form cliente.
- **Undo della cancellazione cliente:** fa un POST dello snapshot e crea un cliente diverso, con un altro id e senza i campi persi (`CustomersPage.jsx:511-516`, audit H9).

---

## 2. Proposta di redesign

### 2.1 Principi
1. Una schermata, un compito. L'azione primaria è una sola ed è la più grande.
2. Lo stato è un **posto** (la corsia), non un colore.
3. Un solo pattern di lista per tutte le pagine elenco.
4. Nel piazzale e in molitura il touch viene prima: bersagli da 48 px, nessuna informazione solo al passaggio del mouse o nei tooltip, nessun `autoFocus` al caricamento.
5. Offline è uno stato visibile, mai un errore silenzioso.
6. Solo componenti EUI. Il prop `css` serve solo per le dimensioni dei bersagli e per lo scroll delle corsie.

### 2.2 Coda: bacheca a corsie

**Desktop e tablet in orizzontale (≥ 992 px)**
```
+-------------------------------------------------------------------------------------------+
| [=] Frantoio                    [● Online]  [↶ Annulla: ritiro #4]  [Notifiche]  [Utente]  |  ← header della shell
+-------------------------------------------------------------------------------------------+
| Coda attiva                                            [▶ Avanza…]  [+ Aggiungi partita (5)] |
| Capienza 1/2 · prossimo avvio ~10:40 · aggiornato 10:31 · ● in tempo reale                |
+-------------------------------------------------------------------------------------------+
| [Bacheca] [Archivio]      [Scadute 2] [In attesa di invio 1]   Cerca n., codice o nome…  |
+----------------------+----------------------+----------------------+-----------------------+
| In coda          3   | In molitura   1/2 ▓░ | Pronte           2   | Ritirate oggi   4  [v]|
| +------------------+ | +------------------+ | +------------------+ | #4 C0002 ritirata 10:12|
| | #12  [Scade oggi]| | | #11  da 42 min   | | | #9   41,25 L     | | #7 C0019 ritirata 09:50|
| | C0003 G. D'Angelo| | | C0004 Soc. Olivi | | | C0005 Zoë Ünal   | |                       |
| | 410 kg · ~10:40  | | | 520 kg · ~11:05  | | | resa 0,150 L/kg  | |                       |
| | [ Avvia molitura]| | | [  Completa…   ] | | | [ Segna ritirata ]| |                       |
| |              [⋯] | | |              [⋯] | | |              [⋯] | |                       |
| +------------------+ | +------------------+ | +------------------+ |                       |
+----------------------+----------------------+----------------------+-----------------------+
```

**Tablet in verticale e telefono (< 992 px)**: le corsie diventano `EuiTabs` con i conteggi, una corsia alla volta.
```
+--------------------------------------+
| [=] Frantoio  [● Offline · 2]  [↶]  |  ← indicatore di sincronizzazione e Annulla, sempre nell'header
| (!) Sei offline: 2 operazioni salvate|  ← SyncBanner
| Coda attiva          [+ Partita (5)] |
| [In coda 3][Molitura 1/2][Pronte 2][Ritirate 4]
| +----------------------------------+ |
| | #12              [Scade oggi]    | |
| | C0003 · Giuseppe D'Angelo        | |
| | 410 kg · avvio stimato 10:40     | |
| | [        AVVIA MOLITURA        ] | |  48 px
| |                            [ ⋯ ] | |  48 px
| +----------------------------------+ |
+--------------------------------------+
```

**Corsie e azioni.** Le voci di transizione compaiono solo se presenti in `allowed_transitions` (regola dell'agente frontend).

| Corsia | Stati server | Contenuto della card | Azione primaria (`queue-action-<stato>`) | Menu ⋯ (`queue-card-menu`) |
|---|---|---|---|---|
| **In coda** | `queued`; `registered`/`accepted` con badge "Da confermare" | n., codice e nome, kg, avvio stimato (`insights.predictions`), badge scadenza da `milling_due_date` | "Avvia molitura". A capienza piena resta disabilitata e il motivo è scritto sotto ("Capienza piena 2/2"), non in un tooltip. Per `registered`/`accepted`: "Metti in coda". | Rimuovi dalla coda (online, con conferma) · Pesate della partita |
| **In molitura** | `milling` | Minuti trascorsi da `batch.started_at`, `EuiProgress` sulla durata media, fine stimata | "Completa…", che apre il dialog dei litri | Rimetti in coda (solo senza olio) |
| **Pronte** | `completed` | Litri, resa, "pronta dalle" | "Segna ritirata" | Modifica litri · Riapri molitura · Avvisa via email/SMS (ufficio, online) |
| **Ritirate** | `collected`, nei 2 giorni dello scope `active` | Righe compatte, corsia chiusa di default | — | Annulla ritiro |

**Testata della corsia "In molitura":** "In molitura 1/2" più un `EuiProgress` su `milling_capacity`, da `/app-settings/`, e `queue_snapshot.free_milling_slots`.

**Dialog "Completa"** (`EuiModal`, `queue-complete-dialog`). Fa **una sola richiesta**: `set-status` con `status: "completed"` e `oil_liters` come stringa decimale. Quindi un'operazione, un undo, un elemento nell'outbox. Il focus va sul campo litri perché il dialog l'ha aperto l'operatore per scriverlo.
```
+---- Completa la partita #11 -------------+
| C0004 · 520 kg di olive                  |
| Litri di olio  [ 52,4          ] L       |  inputMode="decimal", queue-complete-liters
| Resa calcolata: 0,101 L/kg               |
| [Completa senza litri]  [Completa e salva]|  queue-complete-skip / queue-complete-submit
+------------------------------------------+
```
"Modifica litri" sulle Pronte riusa lo stesso dialog con PATCH e `If-Match`, mantenendo i subj esistenti `queue-batch-liters`, `queue-batch-save` e `queue-batch-cancel`. Il valore salvato resta in `queue-batch-oil`.

**Flyout "Aggiungi partita"** (`EuiFlyout` a destra, a tutto schermo sul telefono: `queue-add-flyout`, apertura con `queue-add-open`). Ha due schede:
- **Suggerimenti (n)** (`queue-add-tab-suggestions`): tutti i 20 del server, in ordine FIFO. Ogni riga `queue-suggestion-card` ha codice, nome, numero di pesate, kg e scadenza, più un pulsante esplicito "Accoda" (`queue-suggestion-enqueue`): la card intera non è più cliccabile. Il testo d'aiuto dice la verità: "Accoda crea una partita con tutte le pesate validate del cliente".
- **Inserimento manuale** (`queue-add-tab-manual`): `CustomerComboBox` e kg, con i subj esistenti `queue-quick-enqueue-*`.

**Testata della pagina.**
- La descrizione sostituisce l'avviso "Prossimo avvio": la capienza, il prossimo avvio solo se è noto e c'è coda, e l'aggiornamento con lo stato del tempo reale.
- "Avanza…" (`queue-advance`) apre una conferma con l'anteprima ("Completa #11 (C0004) e avvia #12 (C0003)") e un campo litri facoltativo. Invia `expected_completed_id`. Funziona solo online.
- L'**undo** è quello unico dell'header della shell (`undo-button`, §2.4). Si tolgono `performUndo`, `undoTicket`, `queue-undo-last` e `queue-ticket-undo`.

**Archivio** (`queue-tab-archive`): `DataTable tableId="queue-archive"` su `scope=archived`, con chip "Completate · Ritirate". Si toglie `oilmill.archivedQueueTickets` dal localStorage.

**Errori:** compaiono sulla card che li ha causati (`EuiCallOut size="s"` sulla card con "Riprova"). Il callout globale resta solo per il caricamento fallito.

**Elementi stabili per gli E2E:**
- si conservano `queue-ticket-card`, `queue-action-<stato>`, `queue-batch-*`, `queue-suggestion-card`, `queue-quick-enqueue-*` e `queue-advance`;
- si aggiungono `queue-board`, `queue-lane-<queued|milling|completed|collected>`, `queue-lane-count-<lane>`, `queue-capacity`, `queue-card-pending`, `queue-card-conflict` e `queue-tab-board`.

**Struttura del codice** (WP5):
- `QueuePage.jsx` diventa un contenitore;
- in `pages/queue/`: `QueueBoard.jsx`, `QueueLane.jsx`, `TicketCard.jsx`, `CompleteDialog.jsx`, `AdvanceDialog.jsx`, `AddToQueueFlyout.jsx`, `QueueArchive.jsx`;
- `useQueueData.js` gestisce dati, realtime, cache di lettura e unione con le operazioni in sospeso;
- `queueModel.js` è puro (mappa stato→corsia, capienza, azione primaria) e testato con vitest.

### 2.3 Un solo pattern per le liste

**Anatomia della pagina elenco**
```
+--------------------------------------------------------------------------------+
| Titolo                                          [Aggiorna] [+ Azione principale] |
| descrizione: n elementi · aggiornato hh:mm · (Dati del hh:mm, offline)          |
+--------------------------------------------------------------------------------+
| [toolbar: filtri server — periodo, ambito]                                      |
| [Chip 1 n][Chip 2 n][Chip 3 n]  Cerca…                Filtro ▾  Filtro ▾  Colonne |
| 12 di 50 · Da validare ×   [Azzera filtri]                                     |
+--------------------------------------------------------------------------------+
| ☐ | Colonna | Colonna | Colonna | Stato  |            [Azione primaria]  [⋯]   |
+--------------------------------------------------------------------------------+
Telefono / touch verticale: ogni riga diventa una card (EUI responsive table)
+------------------------------+
| C0002 · Anna Maria De Luca   |
| 12/11 06:40 · 240,000 kg     |
| (Da validare)                |
| [ Valida ]             [ ⋯ ] |
+------------------------------+
```

**API del `DataTable`** (WP2). È retrocompatibile: `filters`, `toolbar`, `searchQuery`, `onSearchChange` e `tableId` restano come sono.

| Prop | Significato |
|---|---|
| `tableId` | Obbligatorio. Conserva le preferenze delle colonne e della dimensione di pagina, e fa da chiave per lo stato nell'URL. |
| `quickFilters` | `[{ id, label, clause: 'status_key:unvalidated' \| 'is:missing_email', count? }]`. Si rende come `EuiFilterGroup` più `EuiFilterButton` (`isToggle`, `numFilters`) a sinistra della ricerca. I chip sono mutuamente esclusivi; con `multi: true` si combinano. Ogni chip è una clausola della query dell'`EuiSearchBar`, quindi testo, URL e filtro in memoria condividono un solo stato. I predicati non banali diventano campi booleani precalcolati negli `items`, come `missing_fiscal`. `data-test-subj` = `data-table-chip-<id>`. |
| `filters` | Filtri dell'`EuiSearchBar` (`field_value_selection`), al massimo 3, a destra della ricerca. |
| `searchMode` | `'local'` (default) \| `'server'` \| `'external'`. Con `server` o `external` la tabella non rifiltra il testo libero (`executeQueryOptions.enabled: false` per il testo) e la pagina riceve `onQueryChange({ text, clauses })` con debounce di 300 ms. |
| `urlState` | Sincronizza `q`, chip, filtri, ordinamento e pagina in `?<tableId>.q=…`, con `replace` e senza voci nella cronologia. Il reload e il "indietro" mantengono i filtri. |
| `primaryAction(row)` | Una sola azione visibile per riga, con etichetta e icona (nella card diventa un pulsante a tutta larghezza). Le altre azioni vanno in `actions`, collassate in ⋯ da EUI. **Regola:** al massimo un'azione `isPrimary` per riga. |
| `bulkActions` | La selezione appare solo se ci sono azioni massive: il default di `selectable` diventa `bulkActions.length > 0`. |
| `searchProps` | `placeholder`, `data-test-subj` (default `data-table-search`) e `aria-label`. |
| Colonne | `id`, `hideable`, `defaultHidden` (esistono) più `mobileOptions` di EUI (`header`, `enlarge`, `only`, `show`) per la card. |
| Card mode | Automatica da `useLayoutMode().cards`: `responsiveBreakpoint={true}` di EUI. Si toglie lo `stickyBox` e si usa lo `stickyHeader` nativo di `EuiBasicTable` (EUI 120), senza scroll annidato. |
| Stati | `loading` (scheletro), `error` (`EuiCallOut` con "Riprova": mai "nessun dato"), vuoto (`EuiEmptyPrompt` distinto per "nessun elemento" e "nessun risultato con questi filtri", con "Azzera filtri"), `stale` (badge "Dati del hh:mm"). |
| Riepilogo | "n di m" più le clausole attive rimovibili e "Azzera filtri" (`data-table-reset`). |

**Ordine fisso da sinistra a destra:** chip → ricerca → filtri a selezione → Colonne. I filtri server (periodo, ambito) stanno nella `toolbar` sopra.

**Adozione pagina per pagina**

| Pagina (WP) | `tableId` | Chip rapidi | Filtri a selezione | Toolbar / ricerca | Azione primaria | ⋯ e massive | Cosa cambia |
|---|---|---|---|---|---|---|---|
| Pesate (WP6) | `weighings` | Da validare · Senza cliente · Validate · In coda, con conteggi. Sostituiscono i badge dell'header. | Origine, Movimento | Periodo Oggi / 7 giorni / Tutte (nuovo filtro `occurred_after`, §3.4) · `searchMode: 'server'` | Secondo lo stato: Assegna cliente → Valida → Metti in coda | ⋯: Togli dalla coda, Annulla validazione, Rigenera QR, Elimina · massive: Valida, Elimina | <ul><li>L'assegnazione del cliente esce dalla cella e va in una modale (`AssignCustomerModal`).</li><li>Il prezzo in cella resta solo su desktop e per chi prezza (`can(user,'weighings.price')`).</li><li>Su touch e telefono si usa il flyout di dettaglio.</li></ul> |
| Clienti (WP7) | `customers` | Tutti · Senza CF/P.IVA · Senza cellulare · Senza email · Da correggere | Socio, Conferitore, Provincia | — | Modifica (flyout) | ⋯: Elimina (online) · massive: Elimina | <ul><li>Si toglie l'`EuiButtonGroup`.</li><li>La modifica in cella resta solo con mouse e su desktop.</li><li>CF, P.IVA e indirizzo diventano `defaultHidden`.</li></ul> |
| Vista tablet clienti (WP8) | `tablet-customers` | — | Provincia | `searchMode: 'external'` (la pertinenza resta nella pagina), `searchProps` con `tablet-customers-search` | Per il muletto: "Nuova pesata", che apre `/weighings?new=1&customer_id=<id>` (contratto con WP6) | — | <ul><li>Si toglie l'`EuiSelect` dell'ordinamento: si ordina dalle colonne.</li><li>Contatti e CF diventano `defaultHidden`.</li></ul> |
| Archivio coda (WP5) | `queue-archive` | Completate · Ritirate | — | Ambito server `scope=archived` | — | — | Sostituisce l'`EuiBasicTable` |
| Movimenti botti (WP8) | `tank-movements` | Carichi · Scarichi · Rettifiche | Botte | — | — | ⋯ e massive: Elimina (online) | Si aggiungono i filtri. Gli `items` vanno in `useMemo`. |
| Utenti (WP8) | `users` | Attivi · Disattivati | Ruolo | — | Cambia ruolo (modale con conferma) | ⋯: Reimposta password, Attiva/Disattiva, Elimina · massive: Elimina | Niente `EuiSelect` né badge cliccabili in riga |
| Movimenti (audit) (WP8) | `audit` | Annullabili | Tipo evento (elenco fisso tradotto), Operatore | Tipo evento anche lato server | Annulla (se annullabile) | massive: Annulla | Le opzioni non derivano più dai dati caricati |
| Ricavi (WP8) | `revenue` | Senza prezzo · Con pesate | — | `EuiDatePickerRange` più chip Oggi / Ieri / Settimana, interruttore "Raggruppa pesate" | Dettagli (espande) | ⋯: Modifica prezzo (admin, online) · massive: Esporta CSV | "Top 10" diventa l'ordinamento predefinito. Esportazione con `revenue-export`. |
| Operazioni in sospeso (WP3) | `outbox` | In attesa · Conflitti · Rifiutate · Inviate | Tipo | — | Risolvi / Riprova | ⋯ e massive: Scarta | Nuova (§3.7) |

Dashboard e Statistiche restano riepiloghi (`EuiBasicTable` brevi): sono fuori pattern per scelta.

### 2.4 Layout responsive

**`useLayoutMode()`** (`hooks/useLayoutMode.js`, creato in WP0) restituisce `{ layout, touch, cards, lanes }`:
- `layout`:
  - `phone` sotto i 768 px (EUI `xs/s`);
  - `tablet` tra 768 e 1199, oppure in `touch` sopra i 768;
  - `desktop` altrimenti.
- `touch` = `matchMedia('(pointer: coarse)')` oppure la preferenza "Modalità touch", con valori `auto|on|off`. È una preferenza di dispositivo nel localStorage `oilmill-touch-mode`, non un dato personale.
- `cards` = `phone`, oppure `touch` con larghezza sotto i 992.
- `lanes` = `columns` da 992 px in su, `tabs` sotto.

| Contesto | Dispositivo | Layout |
|---|---|---|
| Ufficio | PC 1366–1920, mouse | Sidebar, tabelle, flyout `m`. Modifica in cella permessa. |
| Molitura (ruolo `tablet`) | Tablet 10" in orizzontale (1280×800) o iPad (1024×768), dita sporche | <ul><li>Bacheca a 4 colonne.</li><li>Sidebar chiusa di default per il ruolo.</li><li>Card da 48 px.</li><li>Undo e indicatore nell'header.</li></ul> |
| Molitura in verticale | 800×1280 | Corsie come schede con conteggi |
| Muletto (ruolo `forklift`, a tutto schermo) | Tablet 8–10" in cabina | <ul><li>Pesate a card.</li><li>"Nuova pesata" fissa in testa.</li><li>Form a campi grandi.</li><li>Menu della vista a tutto schermo come `EuiKeyPadMenu` (riquadri grandi).</li></ul> |
| Telefono (ufficio in giro) | 390×844 | Liste a card, flyout a tutto schermo, corsie a schede |
| TV | 1920×1080 in modalità kiosk | Invariata, più l'indicatore "Dati non aggiornati" |
| Cliente (QR) | Telefono | Le pagine pubbliche restano come sono. La TV, se aperta su telefono, deve scorrere. |

**Regole touch:**
- bersagli ≥ 48×48 px (`EuiButton size="m"` più `css={{ minHeight: 48 }}`; `EuiButtonIcon size="m"` con `display="base"`), con almeno 8 px di spazio tra l'uno e l'altro;
- etichetta sempre visibile: niente icone solo con tooltip;
- nessun `autoFocus` al caricamento;
- campi numerici con `inputMode="decimal"`;
- conferma con focus su "Annulla" per le azioni distruttive.

**Muletto, nuova pesata su touch.** Usa un `EuiFlyout` a tutta larghezza:
1. cliente (`CustomerComboBox` grande);
2. lordo (`EuiFieldNumber` grande);
3. cassette con − e + (`EuiButtonIcon size="m"` in `prepend`/`append`);
4. tara calcolata in sola lettura;
5. netto come `EuiStat`;
6. "Salva pesata" a tutta larghezza.

**Shell** (WP9):
- **Header.**
  - "Annulla ultima azione" unico, nell'header su tutte le pagine e in tutti i layout. È un `EuiHeaderSectionItemButton` (`undo-button`) con la descrizione in un popover. Sparisce dalla sidebar e dal menu utente.
  - Nell'header c'è anche lo slot `SyncIndicator` (WP0/WP3).
- **Menu utente:** nuovo selettore "Modalità touch".
- **Viste a tutto schermo:** pulsanti da 48 px in touch e menu a riquadri.

**TV:**
- su `xs/s` niente `overflow: hidden`, con le colonne una sotto l'altra;
- badge `public-stale` "Dati non aggiornati da n min" quando l'ultimo aggiornamento riuscito è più vecchio di 2 intervalli;
- l'ultimo payload pubblico (già mascherato) resta in IndexedDB per ripartire senza rete.

---

## 3. Offline-first con risoluzione dei conflitti

### 3.1 Cosa funziona offline e cosa no
| Operazione | Ruoli | Offline | Meccanismo | Conflitti possibili |
|---|---|---|---|---|
| Avvia, completa, segna ritirata, rimetti in coda, riapri (`set-status`), anche "completa con litri" | staff, tablet | **Sì** | `Idempotency-Key` + `expect_status` + `occurred_at` | Stato cambiato; capienza piena; olio già registrato |
| Modifica litri (molitura esistente) | staff, tablet | **Sì** | `Idempotency-Key` + `If-Match` | Versione |
| Accoda da suggerimento (`enqueue-weighings`) | staff, tablet | **Sì** | `Idempotency-Key` | Pesate già in una partita (risolto in automatico) |
| Inserimento manuale in coda (`enqueue-customer`) | staff, tablet | **Sì** | `Idempotency-Key` | — |
| Pesata manuale (`weighings/manual`) | staff, forklift | **Sì** | `Idempotency-Key`, `occurred_at` del client | Dati non validi |
| Assegna cliente / creazione rapida dal muletto | staff, forklift | **Sì** | `Idempotency-Key` + `If-Match` | Pesata validata, in partita o modificata |
| Valida pesata | staff, forklift | **Sì** | `Idempotency-Key` + `If-Match` | Pesata modificata (già validata: risolto in automatico) |
| Nuovo cliente | staff | **Sì** (dati personali minimizzati, TTL 24 h) | `Idempotency-Key` | Numero cliente già usato (400) |
| Modifica cliente (form o singolo campo) | staff | **Sì** (solo i campi cambiati, TTL 24 h) | `Idempotency-Key` + `If-Match` + impronte dei valori di partenza | Versione (fusione per campo) |
| Annulla ultima azione | tutti | No: offline si "scarta" l'operazione ancora in sospeso | — | — |
| **Pagamenti e incassi** (Fase 3), **prezzi**, riprezzatura dei ricavi | — | **No** | Il denaro deve riflettere lo stato autorevole nel momento in cui si decide | — |
| **Cancellazioni:** pesate, clienti, utenti, botti, movimenti, rimozione di una partita | — | **No** | Distruttive e non riparabili con un reinvio; le cancellazioni degli admin richiedono il dato attuale | — |
| Annulla validazione | — | No | Finestra di 15 minuti (`services/weighings.py:28`): un reinvio tardivo cambierebbe chi può farlo | — |
| Avanza coda (più partite) | — | No | Dipende dall'ordine globale e dalla capienza. Offline restano disponibili le singole transizioni. | — |
| Avvisi email/SMS, rigenera link QR | — | No | Effetti esterni non annullabili | — |
| Impostazioni, amministrazione, utenti, login/logout | — | No | Sicurezza. Il logout offline è disabilitato con spiegazione. | — |

Un'operazione "No" offline:
- ha il pulsante disabilitato, con il motivo visibile (`OnlineOnly`, `data-test-subj` invariato);
- se la si tenta comunque, `apiFetch` la rifiuta localmente con `OfflineError`, senza partire.

### 3.2 Architettura client
```
 pagina ──submit(op)──► offline/operations.js ──► outbox (IndexedDB) ──flush──► api.js ──► backend
   ▲                          │ online: invio subito          ▲ Web Locks (una scheda invia)   │
   │ dati + pending merge     │ rete giù: resta in coda       │                                │
 useXxxData ◄── readCache (IndexedDB, proiezioni minimizzate) ◄┘ ◄── risposte, websocket, resync┘
 service worker: solo app shell (HTML, JS, CSS, font, icone, logo) — mai /api/
```
- **Service worker.**
  - Sorgente: `src/sw/service-worker.js`.
  - Un piccolo plugin Vite in `vite.config.js` lo emette in `dist/` con la lista di precache e l'hash della build inline. Così i byte del service worker cambiano a ogni build e il browser rileva l'aggiornamento: il file statico attuale in `public/` non cambierebbe mai.
  - Precache di `index.html` e di tutto `dist/assets/` (hash immutabili, comprese le icone EUI caricate a chunk), con un budget che fa fallire la build sopra i 15 MB.
  - Navigazioni: network-first con timeout di 3 s, poi `index.html` dalla cache. `/assets/`: cache-first.
  - `/media/branding/`: stale-while-revalidate.
  - `/api/`, `/ws/` e `/admin/` non vengono mai intercettati.
  - Restano i gestori `push` e `notificationclick`.
  - Si toglie `skipWaiting` immediato: la nuova versione aspetta. L'app mostra "Aggiornamento disponibile: ricarica" e fa `postMessage('SKIP_WAITING')` solo su conferma e con l'outbox ferma.
  - nginx: `Cache-Control: no-cache` per `/service-worker.js`, `/index.html` e `/manifest.json`.
  - Il manifest riceve le icone 192/512.
- **Cache di lettura** (`offline/readCache.js`, `offline/projections.js`).
  - Archivio `snapshots` con chiave `<userId>:<nome>`, valore `{ savedAt, data }`.
  - La scrivono gli hook dei dati dopo ogni GET riuscito; viene letta solo se la GET fallisce per rete o all'avvio offline.
  - Scade dopo 24 h, si cancella al logout e al cambio utente.
  - Contenuto: §3.8.
- **Cache di sessione** (`offline/sessionCache.js`): solo in memoria. Contiene i clienti, le partite e le pesate complete viste nella sessione, per cercare e mostrare i nomi senza rete. Si perde al reload, per scelta.
- **Connettività** (`offline/ConnectivityProvider.jsx`, `useConnectivity()`).
  - Stati: `online` · `offline` (`navigator.onLine === false`) · `unreachable` (rete presente ma le richieste falliscono: `TypeError`, timeout, 502/503/504 da nginx, oppure una sonda `/healthz` che fallisce) · `syncing`.
  - Sotto-stato `realtime: live|polling`, dal websocket del `NotificationProvider`.
  - Sonda ogni 10 s quando non si è `online`, e subito su `online` o `visibilitychange`.
  - Alla riconnessione invia l'evento `oilmill:resync`: le pagine rileggono e l'outbox parte.
- **Client API** (`lib/api.js`):
  - nuove opzioni `idempotencyKey`, `ifMatch` (`If-Match: "<version>"`), `queuedAt` (`X-Client-Queued-At`), `timeoutMs` (default 15 s) e `offlineCapable`;
  - errori distinti: `ApiError` (HTTP), `NetworkError` (rete o timeout, `status 0`), `OfflineError`;
  - l'offset dell'orologio del server viene dall'header `Date`.
- **Avvio offline** (`hooks/useCurrentUser.js`): se `/auth/state/` fallisce per rete e c'è uno snapshot di sessione (`{id, username, role, flag}`, al massimo 24 h), l'app parte in "offline, sessione da verificare". Al ritorno della rete rilegge lo stato: se la sessione non è valida, l'outbox va in pausa e compare il login.

### 3.3 Outbox
- **Formato** (archivio `outbox` del database `oilmill-offline`, indici `[userId, createdAt]` e `[userId, resource, createdAt]`):
```js
{ id: '<uuid v4>',                // è anche la Idempotency-Key
  userId: 12, type: 'queue.set_status', resource: 'ticket:345', dependsOn: [],
  request: { method: 'POST', path: '/queue-tickets/345/set-status/',
             body: { status: 'milling', expect_status: 'queued', occurred_at: '2026-11-12T10:03:12+01:00' },
             ifMatch: null },
  label: { key: 'offline.ops.set_status', params: { number: 12, status: 'milling' } }, // mai nomi
  personal: false, baseFingerprints: null,
  createdAt, queuedAt /* corretto con l'offset del server */, expiresAt,
  state: 'pending', attempts: 0, nextAttemptAt: null,
  result: null /* { status, code, eventId, alreadyApplied } — mai il corpo */ }
```
- **Catalogo** (`offline/operations.js`): un'unica tabella con tipo, endpoint, risorsa, precondizione, dati personali, TTL e coalescenza. Le pagine chiamano solo `submit(op)`.
  - Tipi: `queue.set_status`, `queue.enqueue_weighings`, `queue.enqueue_manual`, `batch.record_oil` (coalescente), `weighing.create_manual`, `weighing.assign_customer`, `weighing.validate`, `customer.create`, `customer.update` (coalescente: unisce le differenze).
  - **Online e offline usano lo stesso percorso.** Le operazioni senza dati personali vengono scritte prima nell'outbox e poi inviate subito. Quelle con dati personali vengono scritte nell'outbox solo se l'invio immediato fallisce per rete.
  - `submit` risolve con la risposta del server (la pagina registra l'undo, solo dopo `ok`) oppure con `{ queued: true, opId }`: in quel caso non si registra nessun undo e l'elemento offre "Scarta".
- **Invio.**
  - Un invio alla volta, in ordine di creazione, con la stessa chiave a ogni tentativo.
  - Un elemento è pronto quando le operazioni precedenti sulla stessa `resource` e le sue `dependsOn` sono `done`.
  - Un conflitto blocca solo le successive sulla stessa risorsa (stato `blocked`).
  - Le schede si coordinano con Web Locks (`navigator.locks.request('oilmill-outbox')`) e, dove manca, con un fallback a lease in IndexedDB e `BroadcastChannel`.
- **Nuovi tentativi.** Con la stessa chiave per rete, timeout, 408, 429 e 5xx, con backoff 2-4-8-…-60 s. Il contatore si azzera su `online`/`resync`. Dopo 20 tentativi l'elemento è `failed` ("rete").
- **Esito sconosciuto** (richiesta partita, risposta persa): si ritenta con la stessa chiave. Il server ripete l'esito memorizzato oppure esegue se la prima richiesta non era mai arrivata. È il motivo per cui la chiave è obbligatoria.
- **Dipendenze.** Supportate su un solo livello per gli elementi provvisori:
  - "Valida" su una pesata creata offline usa `dependsOn` e il path `/weighings/{ref:<opId>.id}/validate/`, risolto all'invio;
  - "Metti in coda" dopo "Valida" usa `dependsOn`.
  - Le altre azioni su elementi provvisori non vengono offerte.
- **Coalescenza.** Modificare un'operazione ancora `pending` e mai inviata aggiorna quell'operazione, con la stessa chiave. Se c'è già stato un tentativo, si crea una nuova operazione.
- **Scadenza.** 48 h, 24 h per quelle con dati personali. Poi l'elemento diventa `expired`: i corpi personali vengono cancellati (resta solo l'etichetta, si possono solo scartare), quelli non personali si possono "Reinviare" con una nuova chiave dopo una revisione.
- **Ordine temporale.** `occurred_at` (transizioni) e l'ora della pesata sono l'ora del fatto, corretta con l'offset del server. Il server li accetta in una finestra (§3.5).

### 3.4 Contratto backend per endpoint
Le modifiche sono tutte **additive**: senza i nuovi header o campi il comportamento non cambia, quindi il frontend attuale e gli E2E esistenti restano verdi.

| Endpoint | `Idempotency-Key` | Precondizione | Nuovo nella richiesta e nella risposta | Conflitti (`code`) |
|---|---|---|---|---|
| `POST /queue-tickets/{id}/set-status/` | sì | `expect_status` (corpo) | `occurred_at`; risposta `already_applied` | 409 `stale_status` (+`current_status`, `updated_at`), `transition_not_allowed`, `capacity_full`, `has_oil` · 200 `already_applied: true` |
| `POST /queue-tickets/enqueue-weighings/` | sì | — | — | 409 `already_enqueued` (+`queue_ticket_id`, `queue_number`). Oggi è un 400 (`views/queue.py:149-150`). |
| `POST /queue-tickets/enqueue-customer/` | sì | — | — | — |
| `PATCH /milling-batches/{id}/` | sì | `If-Match` | `version`, `ETag` | 412 `version_mismatch` (+`current_version`) · 409 `not_editable` |
| `POST /weighings/manual/` | sì | — | `version` | 400 validazione |
| `POST /weighings/{id}/assign-customer/` | sì | `If-Match` | `version` | 412 · 409 `weighing_validated`, `weighing_in_partita` |
| `POST /weighings/{id}/validate/` | sì | `If-Match` | `already_applied` se era già validata | 412 |
| `PATCH /weighings/{id}/` (prezzo, solo online) | facoltativa | `If-Match` | `version` | 412 |
| `POST /customers/` | sì | — | `version` | 400 validazione |
| `PATCH /customers/{id}/` | sì | `If-Match` | `version`, `ETag` | 412 `version_mismatch` |
| `GET /queue-tickets/transitions/` (nuovo) | — | — | `{ transitions, removable }` da `TRANSITIONS` e `REMOVABLE` | — |
| `GET /weighings/?occurred_after=&occurred_before=` (nuovo filtro) | — | — | Periodo per la lista delle pesate | — |

`GET /queue-tickets/transitions/` serve al client per calcolare, solo per l'interfaccia ottimistica offline, le azioni dopo una transizione ancora in sospeso. La fonte resta `services.queue.TRANSITIONS`: niente mappa duplicata nel client.

**Errori.** Hanno sempre la forma `{"detail": "<messaggio it>", "code": "<snake_case>", ...extra}`. Il client traduce `code` (`offline.codes.<code>`) e usa `detail` solo come dettaglio.

### 3.5 Modifiche backend esatte (WP1)
**Modelli e migrazione** (`models.py`). Una sola migrazione di schema, `00NN_versions_and_idempotency`, reversibile e senza migrazione dati: `db_default` copre le righe esistenti.
```python
class VersionedModel(models.Model):
    """`version` cresce a ogni salvataggio: precondizione If-Match per modifiche concorrenti e
    offline. Il confronto avviene sempre sotto select_for_update(), nei servizi."""
    version = models.PositiveIntegerField(default=1, db_default=1)

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if not self._state.adding:
            self.version += 1
            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = {*kwargs["update_fields"], "version"}
        super().save(*args, **kwargs)

class Customer(VersionedModel): ...      # oggi solo created_at
class Weighing(VersionedModel): ...      # oggi solo created_at
class MillingBatch(VersionedModel): ...  # oggi nessun timestamp

class IdempotencyKey(models.Model):
    """Esito di una scrittura inviata con Idempotency-Key: la stessa chiave dello stesso utente
    produce una sola mutazione. response_body è una proiezione senza dati personali."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="idempotency_keys")
    key = models.UUIDField()
    method = models.CharField(max_length=8)
    path = models.CharField(max_length=255)
    fingerprint = models.CharField(max_length=64)  # sha256(metodo, path, corpo JSON canonico)
    response_status = models.PositiveSmallIntegerField(null=True, blank=True)
    response_body = models.JSONField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "key"], name="uq_idempotency_user_key")]
        indexes = [models.Index(fields=["created_at"], name="idempotency_created")]
```
Si usa `version` e non `updated_at` per tre motivi:
- i tre modelli non hanno `updated_at`;
- il confronto di timestamp serializzati in JSON (microsecondi, fuso) è fragile;
- un intero è esatto, costa poco e fa da `ETag`.

Oggi nel codice di dominio non ci sono `.update()` su questi modelli: la riprezzatura passa da `services.weighings.edit`. La regola per il futuro è `version=F("version") + 1` in ogni `.update()`.

**Idempotenza: decoratore e non middleware globale** (`idempotency.py`). È un decoratore sulle azioni DRF elencate in §3.4, e non un middleware Django, per tre motivi:
- gira **dopo** l'autenticazione e i permessi di DRF, quindi 401 e 403 non vengono mai memorizzati;
- la lista degli endpoint è esplicita nel codice;
- chiave e mutazione stanno nella **stessa transazione** e nello stesso thread della vista, anche sotto ASGI/daphne.
```python
STORED = {200, 201, 204, 400, 404, 409, 410, 412, 422}   # 401/403/408/429/5xx: rollback, si può ritentare

def idempotent(projection=None):
    def decorator(method):
        @wraps(method)
        def wrapper(view, request, *args, **kwargs):
            key = parse_key(request.headers.get("Idempotency-Key"))   # None, UUID v4, oppure 400 idempotency_key_invalid
            if key is None:
                return method(view, request, *args, **kwargs)
            fingerprint = request_fingerprint(request)                 # sha256 di metodo, path, json.dumps(request.data, sort_keys=True)
            with transaction.atomic():
                try:
                    with transaction.atomic():                         # un concorrente con la stessa chiave aspetta qui il nostro commit
                        record = IdempotencyKey.objects.create(user=request.user, key=key, method=request.method,
                                                               path=request.path, fingerprint=fingerprint)
                except IntegrityError:
                    record = IdempotencyKey.objects.get(user=request.user, key=key)
                    if record.fingerprint != fingerprint:
                        return Response({"detail": "Chiave già usata per un'altra richiesta.",
                                         "code": "idempotency_key_reused"}, status=422)
                    return Response(record.response_body, status=record.response_status,
                                    headers={"Idempotent-Replayed": "true"})
                response = method(view, request, *args, **kwargs)
                if response.status_code not in STORED:
                    transaction.set_rollback(True)
                    return response
                record.response_status = response.status_code
                record.response_body = project(response.data, projection)
                record.save(update_fields=["response_status", "response_body"])
                return response
        return wrapper
    return decorator
```
- **Dove si applica:** `set_status`, `enqueue_customer`, `enqueue_weighings` (`views/queue.py`); `MillingBatchViewSet.partial_update`; `manual_create`, `assign_customer`, `validate_weighing`, `update` (`views/weighings.py`); `create` e `partial_update` dei clienti (`views/customers.py`).
- **Un solo livello per catena.** `partial_update` chiama `update` sia nelle pesate (`views/weighings.py:113-114`) sia nel `ModelViewSet` dei clienti. Il decoratore va su un solo anello, come nell'elenco qui sopra, e ha una guardia di rientro (`request._idempotency_active`): applicato due volte, la seconda `create` vedrebbe la riga ancora senza esito della stessa transazione.
- **Proiezioni memorizzate:**
  - clienti: `{id, customer_number, version}`;
  - pesate: `{id, version, customer_id, is_validated, gross_kg, tare_kg, net_kg, box_count, occurred_at, queue_ticket_id}`;
  - litri: `{id, version, oil_liters, oil_yield_l_per_kg}`;
  - coda: il corpo intero, che contiene solo id, numeri, kg ed `event_id`.

  La risposta ripetuta è la proiezione. Il client rilegge comunque dopo ogni scrittura.
- I `transaction.on_commit` esistenti (broadcast e push) partono dopo il commit esterno. Con il rollback vengono scartati.

**Precondizioni** (`preconditions.py`):
- `expected_version(request)` accetta `If-Match` nelle forme `"7"`, `W/"7"` e `7`. Un valore non valido dà 400 `invalid_precondition`.
- `check_version(instance, expected)` solleva `PreconditionFailed(current_version)`, che diventa 412 `{"detail", "code": "version_mismatch", "current_version"}`.
- Il confronto avviene sempre sulla riga bloccata.
- Le risposte di dettaglio e scrittura portano `ETag: "<version>"`.

**Servizi.** Tutte le firme sono retrocompatibili.
- `services/queue.py`:
  - `QueueError(message, status=409, code="conflict", **extra)` con codici stabili: `not_found`, `stale_status`, `transition_not_allowed`, `capacity_full`, `has_oil`, `not_removable`, `already_undone`, `not_undoable`, `already_advanced`.
  - `transition(..., expect_status=None, occurred_at=None, allow_already_applied=False)`. Se `expect_status` non corrisponde: quando lo stato attuale è già quello voluto e `allow_already_applied` è vero, restituisce `(ticket, None)`; altrimenti solleva `stale_status` con `current_status`. L'undo resta con `allow_already_applied=False` e il suo messaggio attuale.
  - `occurred_at` diventa `started_at`/`completed_at` della molitura (sempre con `completed_at ≥ started_at`, altrimenti 400 `occurred_at_before_start`) ed entra nel payload di audit.
  - `record_oil(..., expected_version=None)`.
- `services/weighings.py`:
  - `edit`, `assign_customer` e `validate` ricevono `expected_version=None`;
  - `validate` su una pesata già validata restituisce `already_applied` prima del controllo di versione.
- `services/customers.py` (nuovo): `update(pk, data, *, actor, expected_version=None)` blocca la riga, controlla la versione, valida con `CustomerSerializer` e salva. Esce dal `ModelViewSet` generico, coerente con l'obiettivo "logica in `services/`" della Fase 1.
- `services/audit.py`: se la richiesta corrente (via `config.current_user.get_current_request`) ha `X-Client-Queued-At` o `Idempotency-Key`, `record()` aggiunge `payload["client"] = {"queued_at": ..., "op": ...}`, senza dati personali. Così l'audit distingue le operazioni rinviate dall'outbox.

**Viste.**
- `set_status`:
  - legge `expect_status` (uno degli `STATUS_CHOICES`, altrimenti 400) e `occurred_at` (ISO 8601 con fuso, accettato tra `now − 12 h` e `now + 2 min`, altrimenti 400 `occurred_at_out_of_range`);
  - risponde `{"status", "ticket_id", "event_id", "already_applied"}`.
- `_queue_call`: `PartitaError` per pesate già in partita diventa 409 `already_enqueued` con la partita che le contiene; i `QueueError` diventano `{"detail", "code", ...extra}`.
- `enqueue_weighings`: oggi, se il cliente non ha pesate libere, risponde 400 (`views/queue.py:192-194`). È proprio il caso di un secondo dispositivo che arriva dopo, quindi diventa 409 `already_enqueued` quando le pesate validate del cliente sono in una partita non ancora molita. Il 400 resta solo per un cliente davvero senza pesate validate.
- Nuova azione `transitions` (`GET`, `QUEUE_OPERATORS`).
- `WeighingViewSet` riceve un `filterset_class` con `occurred_after` e `occurred_before` (`IsoDateTimeFilter` su `occurred_at`).

**Serializer:** `version` in sola lettura in `CustomerSerializer`, `WeighingSerializer` e `MillingBatchSerializer`.

**Settings e task** (`config/settings.py`, `tasks.py`):
```python
CORS_ALLOW_HEADERS = (*default_headers, "idempotency-key", "if-match", "x-client-queued-at")
CORS_EXPOSE_HEADERS = ["ETag", "Idempotent-Replayed", "Date"]
IDEMPOTENCY_TTL_HOURS = int(os.getenv("OILMILL_IDEMPOTENCY_TTL_HOURS", "72"))   # > TTL dell'outbox (48 h)
CELERY_BEAT_SCHEDULE["purge-idempotency-keys"] = {"task": "oilmill.tasks.purge_idempotency_keys",
                                                  "schedule": crontab(hour=4, minute=0)}
```

**Test pytest** (Postgres, factory_boy):
- `test_idempotency.py`:
  - stessa chiave due volte: una sola mutazione e la seconda risposta con `Idempotent-Replayed`;
  - due thread concorrenti (`transaction=True`): una sola mutazione;
  - stessa chiave con corpo diverso: 422;
  - stessa chiave con un altro utente: indipendente;
  - 403, 429 e 5xx non memorizzati;
  - proiezione senza chiavi personali;
  - purge.
- `test_preconditions.py`:
  - 412 senza scrittura né evento di audit;
  - con la versione giusta: `version + 1`;
  - senza header: comportamento invariato;
  - `version` cresce in `edit`, `assign_customer`, `validate`, `invalidate`, `record_oil` e nella riprezzatura.
- `test_queue_conflicts.py`: `stale_status`, `already_applied`, `occurred_at` (impostato e fuori finestra), `already_enqueued`, codici dei `QueueError`, `transitions`, filtro per periodo.

### 3.6 Classificazione delle risposte e risoluzione
| Risposta | Stato dell'elemento | Risoluzione |
|---|---|---|
| 2xx, `Idempotent-Replayed` | `done` | — |
| 200 `already_applied` | `done` ("già applicata") | Automatica: due tablet che avviano la stessa partita non vedono conflitti |
| 409 `already_enqueued` | `done` ("già in coda come #N") | Automatica |
| 409 `stale_status`, `has_oil`, `transition_not_allowed` | `conflict` | Dialog: **Tieni la versione del server** (scarta, ha il focus) · **Applica comunque**: nuovo invio con nuova chiave ed `expect_status` = stato attuale, solo se la transizione è consentita, con la conseguenza scritta ("riapre la molitura completata da tablet-2") |
| 409 `capacity_full` | `failed` (riprovabile) | Riprova (nuova chiave) · Scarta |
| 412 `version_mismatch` | `conflict` | Il client legge con GET la versione attuale. Se ogni campo locale ha l'impronta di partenza uguale al valore del server (il server ha cambiato altri campi), reinvia **in automatico** con la nuova versione. Altrimenti apre il dialog per campo con le colonne Mio / Server. |
| 400, 404, 422 | `failed` | Modifica (riapre il form precompilato) · Scarta |
| 401, 403 senza sessione (verificato con `/auth/state/`) | `paused` | Banner "Accedi di nuovo per inviare n operazioni". Gli elementi restano dell'utente che li ha creati. |
| 403 di ruolo | `failed` | Scarta |
| Rete, timeout, 408, 429, 5xx | `pending` (nuovo tentativo) | Automatica con backoff |

Il dialog di conflitto non salva mai i valori del server nell'outbox: li legge con una GET quando si apre.

### 3.7 Interfaccia: banner, stato per elemento, dialog
- **`SyncIndicator`** nell'header (`sync-indicator`), un `EuiHeaderSectionItemButton` con `EuiHealth`:
  - "Online" (solo il punto sugli schermi compatti);
  - "Offline · 3 in attesa";
  - "Server non raggiungibile";
  - "Invio 2/5" (con `EuiLoadingSpinner`);
  - "2 da risolvere" (badge `danger`).

  Il popover mostra anche "Aggiornamenti in tempo reale non disponibili" (websocket chiuso: polling).
- **`SyncBanner`** sotto l'header (`sync-banner`, un `EuiCallOut`):
  - offline: *"Connessione assente. Le operazioni consentite vengono salvate su questo dispositivo e inviate appena torna la rete. Cancellazioni, prezzi, impostazioni e avvisi ai clienti non sono disponibili."* [Operazioni in attesa (3)] (`sync-banner-open-outbox`);
  - conflitti (`danger`): *"2 operazioni non applicate: i dati sono cambiati nel frattempo."* [Risolvi];
  - dati vecchi: *"Dati del 10:42, non aggiornati."*
- **Per elemento:** sulle card e sulle righe un `EuiBadge` (`iconType="clock"`, `warning`) "In attesa di invio" (`queue-card-pending`, `row-sync-pending`). Il pannello passa a `color="subdued"` con lo stato ottimistico applicato. In conflitto il badge è `danger` (`queue-card-conflict`, `row-sync-conflict`) e l'azione primaria diventa "Risolvi". Gli elementi provvisori mostrano "#— (numero alla sincronizzazione)".
- **`OutboxFlyout`** (`outbox-flyout`), un `EuiFlyout` a tutto schermo sul telefono. È il `DataTable` standard (`tableId="outbox"`) con le colonne Operazione · Oggetto (#12 / pesata P-182 / cliente C0012, mai nomi) · Creata · Stato · Azioni (`outbox-retry`, `outbox-resolve`, `outbox-discard`). Le "Inviate" restano 10 minuti. Quelle annullabili hanno "Annulla" con l'`event_id` della risposta: l'undo esiste solo dopo `ok`.
- **`ConflictModal`** (`conflict-modal`, un `EuiModal`):
```
+---- Conflitto: partita #11 --------------------------------------+
| La tua operazione (offline, 10:05): Completa con 52,4 L           |
| Ora sul server: Pronta, 50,0 L (tablet-2 alle 10:06)              |
|  (•) Tieni la versione del server            conflict-keep-server |
|  ( ) Applica la mia: 52,4 L sovrascrive 50,0  conflict-apply-mine |
|                                 [Annulla]   [Conferma la scelta]   |
+-------------------------------------------------------------------+
```
  Per i clienti la modale mostra un `EuiBasicTable` Campo | Tuo valore | Server | Scelta, con un `EuiRadioGroup` per riga (`conflict-field-<campo>-mine|server`) e i campi fusi in automatico elencati a parte.
- **`OnlineOnly`:** avvolge le azioni "No" di §3.1. Le disabilita con il motivo scritto ("Non disponibile offline") e conserva il `data-test-subj`.
- **Undo offline:** il pulsante unico dell'header è disabilitato con la spiegazione "Scarta l'operazione in attesa dal pannello". "Scarta" su un elemento `pending` è locale e immediato.
- **Logout:** se ci sono operazioni in sospeso appare un avviso ("Hai 3 operazioni non inviate: se esci vengono eliminate"). Un altro utente sullo stesso dispositivo vede solo "n operazioni di un altro utente", senza dettagli. L'utente che le ha create le invia quando rientra. Nessuno invia operazioni altrui: l'attore dell'audit resta corretto.

### 3.8 Dati personali: come si minimizzano
- **Il service worker non memorizza mai risposte `/api/`.** Cache Storage contiene solo l'app shell e il logo.
- **La cache di lettura salva solo proiezioni con elenco chiuso** (`offline/projections.js`, coperte da test che verificano le chiavi):
  - `queue`: `{id, queue_number, status, allowed_transitions, position, olives_kg, milling_due_date, updated_at, customer: {id, customer_number, masked}, batch: {id, version, started_at, completed_at, oil_liters, oil_yield_l_per_kg}}`. `masked` usa lo stesso algoritmo di `public_payloads.mask_customer_name` ("G*** D***"); il nome completo passa solo in memoria.
  - `insights`: `queue_snapshot` e `predictions {ticket_id, estimated_start_at, estimated_end_at}`, senza `customer_name`.
  - `suggestions`: `{customer_id, customer_number, masked, total_kg, weighings_count, due_date, is_overdue}`.
  - `weighings` (ultime 50): pesi, stato, `version` e partita, con `customer: {id, customer_number, masked}`; senza prezzo.
  - `customer_index`: `[{id, customer_number}]`. Offline il selettore cerca per numero e tra i clienti in memoria della sessione; i nomi non toccano mai il disco.
  - `settings`: tara e limite per cassetta, `milling_capacity`, `mill_name`, `transitions`. `session`: `{id, username, role, flag}`.
  - `public:queue`: il payload pubblico, già mascherato dal server.
- **L'outbox salva solo quello che il server deve ricevere:**
  - id, stati, kg, litri e orari per coda, pesate e litri;
  - per `customer.update`, i soli campi cambiati;
  - per `customer.create`, il form senza i campi vuoti;
  - per l'assegnazione con creazione rapida, solo nome e cognome.

  Le etichette usano numeri e codici, mai nomi. Le impronte dei valori di partenza (SHA-256 troncato a 8 byte, salato con l'`id` dell'operazione, che è salvato accanto) servono solo alla fusione a tre vie. Non sono una protezione: un valore a bassa entropia (una provincia, una data, un CAP) si ritrova provando i candidati con il sale salvato. Per questo si calcolano solo sul valore di partenza dei campi modificati, mai sugli altri, e restano soggette al TTL di 24 h delle operazioni con dati personali. Se `crypto.subtle` manca (contesto non sicuro, cioè HTTP semplice come in produzione), `offline/fingerprint.js` calcola lo stesso SHA-256 in JavaScript: le impronte ci sono anche lì e la fusione automatica funziona allo stesso modo.
- **Ciclo di vita.**
  - Il corpo viene cancellato appena arriva l'esito.
  - TTL di 24 h per le operazioni con dati personali, poi il corpo viene cancellato.
  - Logout (dopo l'avviso): cancellazione di snapshot e outbox dell'utente.
  - All'avvio si eliminano snapshot e operazioni oltre il TTL.
  - Si chiede `navigator.storage.persist()`, per evitare che il browser elimini le operazioni, solo alla prima scrittura offline.
- **Sul server:** `IdempotencyKey.response_body` contiene solo le proiezioni di §3.5 e viene cancellato dopo 72 h. L'audit registra `client.queued_at` e `client.op` (un UUID), nessun dato personale.

### 3.9 Prerequisiti e limiti
- **HTTPS sulla LAN**, cioè un nome DNS interno con un certificato riconosciuto dai tablet, da aggiungere a `docs/go-live.md` §2. Senza HTTPS:
  - niente service worker (reload offline impossibile);
  - niente `crypto.randomUUID` (fallback: UUID v4 da `crypto.getRandomValues`);
  - niente Web Locks (fallback a lease);
  - niente `crypto.subtle` (fallback: SHA-256 in JavaScript in `offline/fingerprint.js`, così le impronte e la fusione automatica funzionano anche in HTTP, §3.8).
- Browser dei tablet: Chrome/Android aggiornato, oppure iPadOS 16.4 o successivo. La Background Sync non si usa, perché manca su Safari: l'invio avviene a pagina aperta, come accade per tablet e kiosk.
- Limite di 500 operazioni in attesa per dispositivo. Oltre, le nuove operazioni offline vengono rifiutate con un messaggio.

---

## 4. Catalogo E2E (Playwright)

### 4.1 Infrastruttura (WP4)
- **Progetti** in `playwright.config.js`:

  | Progetto | Cosa esegue | Configurazione |
  |---|---|---|
  | `setup` | Login per ruolo | Scrive `.auth/<ruolo>.json` per admin, office, tablet, forklift e viewer |
  | `chromium` | La suite principale | Desktop 1440×900 |
  | `tablet` | `@tablet` | 1280×800, `hasTouch` |
  | `phone` | `@phone` | Pixel 7 |
  | `pwa` | `pwa-*.spec.js` | `baseURL: http://web-ui-prod` |
  | `fresh` | `first-run-real.spec.js` | Solo con `E2E_FRESH=1` |

  `chromium`, `tablet` e `phone` passano `--unsafely-treat-insecure-origin-as-secure=http://web-ui:5176`, `pwa` lo stesso flag per `http://web-ui-prod`. Le origini interne del docker non sono contesti sicuri, e così le API disponibili sono quelle della produzione in HTTPS. I fallback si coprono con vitest.
- **`dev/e2e/compose.yml`**: nuovo servizio `web-ui-prod` (target `prod`, nginx, nessuna porta), avviato solo con `E2E_PWA=1`. Il service worker esiste solo con la build di produzione: Vite dev lo deregistra.
- **`dev/e2e/run.sh`**:
  - `E2E_FRESH=1` salta `ensure_superuser` e `seed_e2e`, legge il codice con `manage.py first_run_setup` e lo passa come `OILMILL_E2E_SETUP_CODE`;
  - `E2E_PROJECTS` seleziona i progetti;
  - ogni worktree usa `E2E_PROJECT=oilmill-wpN-e2e` (suffisso `-e2e` già imposto), così stack paralleli non si toccano.
- **Seed** (`seeding.py`):
  - `E2E_FILLER_CUSTOMERS = 55` (C0006–C0060), con intervalli riservati: WP5 C0036–C0040, WP6 C0041–C0045, WP7 C0046–C0050, WP8 C0051–C0055, WP3 C0056–C0060;
  - quattro pesate senza cliente riservate a WP6 (`e2e-W9`…`e2e-W12`): via API le pesate manuali richiedono un cliente;
  - una partita ritirata 3 giorni fa (per l'archivio);
  - un cliente creato rapidamente (`quick_create`, "Da correggere").
- **Helper:**
  - `authHelper.js`: `apiAs(role)` (contesto API indipendente, cioè un altro dispositivo, non soggetto a `setOffline`), `customerByNumber`, `withSetting`, `withCapacity`;
  - `helpers/offline.js` (WP3): `goOffline(context)` e `goOnline(context)` aspettano `sync-indicator`, `dumpIndexedDb(page)` per le verifiche sulla privacy;
  - `helpers/<area>.js` per ogni WP.
- **Regole:** quelle di `.claude/agents/e2e-playwright.md`. In più:
  - ogni flusso CRUD verifica la persistenza via API o reload;
  - ogni flusso offline verifica il numero esatto di mutazioni sul server (niente duplicati) e l'assenza di dati personali in IndexedDB;
  - la suite gira in serie su un solo DB: un test che cambia dati condivisi del seed (partite #1–#4, capienza, impostazioni) li ripristina nel `finally`, come fa oggi `queues.spec.js`. Altrimenti usa i clienti e le pesate riservati al suo WP.

### 4.2 Catalogo
Stato: **Esiste** (in `tests/e2e`, eventualmente da adattare alla nuova UI), **Parziale** (esiste ma l'asserzione è debole o copre metà del flusso), **Nuovo**. Tra parentesi il WP che possiede la spec.

**A. Primo avvio, utenti e ruoli**
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| A1 | Esiste · `first-run.spec.js` (WP4) | Stato "senza utenti" simulato, compilazione con codice | Il codice e i dati inviati a `bootstrap-first-user`; con utenti esistenti l'API risponde 403 |
| A2 | Nuovo · `first-run-real.spec.js` (WP4, `fresh`) | DB vuoto, apri `/`, prima un codice errato poi `OILMILL_E2E_SETUP_CODE` | Errore col codice sbagliato; poi login come superuser, `/auth/state/` con `has_users: true`, secondo bootstrap via API → 403 |
| A3 | Parziale · `users.spec.js` (WP8, estratto da `shell-admin.spec.js` in WP0) | Crea utente, cambia ruolo, disattiva, reimposta password, elimina | Oggi il reset verifica solo che la modale si chiuda. Aggiungere il **login con la nuova password** e il rifiuto della vecchia. |
| A4 | Esiste · `users.spec.js` (WP8) | Eliminazione multipla con una già cancellata | Toast "1 non riuscita", l'altra eliminata via API |
| A5 | Esiste · `roles-and-shell.spec.js` (WP9) | Matrice dei ruoli e utente disattivato | Navigazione per ruolo, pagine negate, login rifiutato |
| A6 | Nuovo · `users.spec.js` (WP8) | Cambio ruolo dalla modale con conferma; admin; utente corrente | L'admin non vede "Superuser" tra i ruoli; "Elimina" disabilitato per sé stessi; undo di creazione, ruolo e attivazione verificato via API |
| A7 | Esiste · `roles-and-shell.spec.js` (WP9) | Mulettista a tutto schermo: menu → pesate → esci | URL `/weighings`, poi login |

**B. Pesata manuale con tara**
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| B1 | Esiste · `weighings-manual.spec.js` (WP6) | 400 kg lordi, tara automatica | Anteprima 16,500; risposta 201; `gross_kg` come stringa; netto 383,5 |
| B2 | Nuovo · `weighings-flow.spec.js` (WP6) | Tara manuale 20 non confermata, poi confermata | Prima 400 con `tare_confirmed` e nessuna pesata (conteggio API invariato); poi 201 con netto 380; la riga c'è dopo il reload |
| B3 | Nuovo (WP6) | 100 kg con 3 cassette forzate | Tara 16,500, netto 83,500 |
| B4 | Nuovo `@tablet` (WP6, forklift) | Il mulettista crea una pesata dal flyout touch | Nessun campo prezzo; "Elimina" assente; bersagli ≥ 48 px |
| B5 | Nuovo (WP6) | Undo della creazione | Riga sparita; `GET /weighings/{id}/` → 404 |

**C. Assegna cliente e valida**
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| C1 | Nuovo · `weighings-flow.spec.js` (WP6) | Pesata riservata senza cliente `e2e-W9` → "Assegna cliente" C0041 → "Valida" | Riga C0041 "Da validare", poi "Validata da e2e.admin"; reload; suggerimento C0041 in `/queue-tickets/suggestions/` |
| C2 | Nuovo (WP6) | Creazione rapida dal mulettista (solo nome e cognome) | Cliente creato con `data_quality.needs_correction` (API); la pesata è assegnata |
| C3 | Nuovo (WP6) | Validazione e undo entro 15 minuti (ufficio); poi come mulettista | Torna "Da validare"; il mulettista non ha undo (pulsante disabilitato) |
| C4 | Esiste · `weighings-price.spec.js` (WP6) | Prezzo al kg e totale; rigenera link QR | Prezzo salvato come stringa e persistito; il token cambia |

**D. Coda: suggerimenti, transizioni, litri, ritiro**
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| D1 | Esiste · `suggestions.spec.js` (WP5, da adattare al flyout) | Accoda C0001 dal flyout | Una sola partita con 499,75 kg; il suggerimento sparisce, anche dopo il reload |
| D2 | Esiste · `queues.spec.js` (WP5, da adattare al dialog Completa) | Due pesate → doppio clic su "Accoda" → avvia → completa con 52,4 L → ritiro → undo | Una partita, 333,5 kg; resa 0,157; "Ritirata", poi "Pronta" con l'undo |
| D3 | Esiste · `queues.spec.js` (WP5) | Rimessa in coda | Stesso numero, in fondo; ordine giusto anche sulla TV |
| D4 | Esiste · `queues.spec.js` (WP5) | Aggiornamento in tempo reale e logout dello stesso account su un altro tablet | La card compare entro 10 s |
| D5 | Nuovo · `queue-board.spec.js` (WP5) | Bacheca sul seed, più una partita in coda per C0036 creata via API | Conteggi delle corsie uguali all'API (`scope=active`); `queue-capacity` "1/1" con la partita del seed in molitura; "Avvia" della partita di C0036 disabilitato con il motivo visibile |
| D6 | Nuovo (WP5) | `withCapacity(2)`: avvia C0036, poi completa C0036 dal dialog | `queue-capacity` "2/2" e le altre "Avvia" disabilitate; il completamento è **una sola** `set-status` con `oil_liters: "52.4"` e la card passa in Pronte con litri e resa; la capienza torna a 1 nel `finally` |
| D7 | Nuovo (WP5) | Inserimento manuale dal flyout, poi undo | Card "In coda" col numero successivo; dopo l'undo `GET` → 404 |
| D8 | Nuovo (WP5) | "Avanza…" con anteprima; secondo invio con lo stesso `expected_completed_id` | L'anteprima nomina le partite; il secondo invio dà il messaggio di 409 e non completa altre partite (API) |
| D9 | Nuovo (WP5) | Scheda Archivio | La partita del seed ritirata 3 giorni fa è in Archivio e non in bacheca; nessuna chiave `oilmill.archivedQueueTickets` |
| D10 | Nuovo (WP5) | Card di ogni corsia | Esattamente un'azione primaria; le voci del menu ⋯ corrispondono a `allowed_transitions` (API) |
| D11 | Nuovo (WP5) | `set-status` instradato a 500 | Errore sulla card; undo non registrato (`undo-button` disabilitato) |
| D12 | Nuovo `@tablet` (WP5, ruolo tablet) | 1280×800 e 800×1280 | Quattro colonne o schede con conteggi; bersagli ≥ 48 px (`boundingBox`); nessuno scroll orizzontale (`scrollWidth ≤ innerWidth`) |

**E. Undo di ogni operazione annullabile**
| ID | Stato · spec | Operazioni | Verifiche |
|---|---|---|---|
| E1 | Esiste · `undo.spec.js` (WP7), `shell.spec.js` (WP9) | Creazione cliente | Riga sparita, anche dopo il reload |
| E2 | Esiste · `queues.spec.js` (WP5) | Ritiro | Torna "Pronta" |
| E3 | Nuovo · `queue-undo.spec.js` (WP5) | Accoda da suggerimento; inserimento manuale; avvio (torna in coda nella **posizione precedente**); completamento; ritiro; rimozione (torna con lo **stesso numero**); litri (valore precedente) | Ogni caso verificato via API |
| E4 | Nuovo (WP5) | Undo dopo una modifica fatta da un altro dispositivo (`apiAs('office')` avvia la molitura) | Toast col motivo (409); `undo-button` si svuota; stato del server invariato |
| E5 | Nuovo (WP6) | Creazione e validazione della pesata | API |
| E6 | Nuovo (WP7) | Modifica cliente dal form e da un singolo campo | Valori precedenti via API |
| E7 | Nuovo (WP8) | Creazione botte, creazione movimento | API |
| E8 | Nuovo · `settings.spec.js` (WP4) | Impostazioni pesata e impostazioni operative | Valori ripristinati via API |
| E9 | Nuovo · `shell.spec.js` (WP9) | Logout e login come un altro utente; azione fallita | Undo disabilitato per il nuovo utente; nessun undo dopo un errore |

**F. Clienti**
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| F1 | Esiste · `customers.spec.js` (WP7) | Lista, creazione da UI, filtro "senza email", numero suggerito | Riga creata; C0001 visibile; De Luca nascosto; suggerimento "il prossimo è n" |
| F2 | Nuovo · `customers-edit.spec.js` (WP7) | Modifica dal flyout; modifica in cella (desktop) del cellulare; CF di 15 caratteri e telefono di 5 cifre | Persistenza dopo il reload; errori mostrati e **nessuna** PATCH partita |
| F3 | Nuovo (WP7) | Chip qualità con conteggi, più ricerca e Provincia | C0005 tra i "Senza CF/P.IVA", C0004 no; i conteggi corrispondono; filtri conservati dopo reload e "indietro" (URL) |
| F4 | Nuovo (WP7) | Conflitto online: form aperto, l'API cambia lo stesso campo; poi un campo diverso | 412 → dialog per campo → scelta salvata; con un campo diverso fusione automatica senza dialog |
| F5 | Nuovo `@phone` (WP7) | Lista sul telefono | Card con "Modifica" che apre il flyout a tutto schermo; nessuna modifica in cella |

**G. TV pubblica e sblocco QR**
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| G1 | Esiste · `public-access.spec.js` (WP9) | API e pagina pubblica | Nessun nome completo; "Z*** Ü***"; codice cliente; carosello; card leggibili con molti pronti; `?lang` |
| G2 | Esiste · `public-access.spec.js` (WP9) | Sblocco | Solo con token e data di nascita completa; data sbagliata; link senza token non valido |
| G3 | Esiste · `branding-qr.spec.js` (WP4) | Branding, QR, pagina pubblica | Nome e logo; QR locali; host della pagina e non `backend:8010` |
| G4 | Nuovo · `public-unlock.spec.js` (WP4) | Tentativi errati fino al blocco → l'ufficio rigenera il link | Bloccato; il vecchio token dà "Link non valido"; il nuovo sblocca |
| G5 | Nuovo · `public-access.spec.js` (WP9) | `/api/v1/public-queue/` instradato a 503, con `page.clock` | `public-stale` visibile entro 2 cicli; sparisce quando l'API risponde di nuovo |
| G6 | Nuovo `@phone` · `public-access.spec.js` (WP9) | `/public_queue` | Si scorre fino a "Pronti al ritiro" |

**H. Impostazioni**
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| H1 | Esiste · `settings.spec.js` (WP4) | Salvataggio operativo; campo vuoto | Decimali come stringhe; 400 e valore invariato |
| H2 | Esiste · `admin-page.spec.js` (WP4) | Bilancia, logo, SSO | Persistenza; SSO bloccato dall'interruttore |
| H3 | Nuovo (WP4) | Tara per cassetta a 6,000 | L'anteprima della pesata manuale usa 6,000 a cassetta; l'undo ripristina |
| H4 | Nuovo (WP4) | Pagina impostazioni come ufficio e come visualizzatore | Si vedono solo le preferenze personali: la sezione del frantoio non c'è (`SettingsPage.jsx:280`) e nessuna PATCH a `/app-settings/` parte dalla UI |
| H5 | Esiste · `shell.spec.js` (WP9) e `notifications.spec.js` (WP4) | Lingua; preferenze notifiche | Persistenza; nessuna PATCH all'apertura |

**I. Offline e conflitti** (`context.setOffline(true)`; l'"altro dispositivo" è `apiAs(...)`, che resta online)
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| I1 | Nuovo · `offline-core.spec.js` (WP3) | `setOffline(true)` → salva le impostazioni → `setOffline(false)` | `sync-banner` e `sync-indicator` "Offline"; salvataggio rifiutato localmente (`page.on('request')`: nessuna PATCH); tutto sparisce online |
| I2 | Nuovo (WP3) | `page.route('**/api/v1/**', abort)` con la rete attiva | "Server non raggiungibile"; tolta la route, torna "Online" |
| I3 | Nuovo · `offline-queue.spec.js` (WP5) | Offline: "Avvia" #T → online | Subito card in "In molitura" con `queue-card-pending`; poi badge sparito, stato `milling` via API, **un solo** `queue.status_changed` con `client.queued_at` |
| I4 | Nuovo (WP5) | Offline "Avvia" #T; intanto `apiAs('office')` avvia e completa #T; online | `queue-card-conflict` e banner "1 da risolvere"; la modale mostra "Pronta" sul server; "Tieni la versione del server" svuota l'outbox; API `completed`, nessun evento del tablet |
| I5 | Nuovo (WP5) | Due contesti tablet offline avviano la stessa partita → online | Il secondo riceve `already_applied`: nessun conflitto mostrato |
| I6 | Nuovo (WP5) | Offline: completa con litri, poi modifica i litri | Una sola richiesta (coalescenza) con i litri finali |
| I7 | Nuovo · `offline-weighings.spec.js` (WP6) | Pesata manuale con la prima risposta persa (`route.fetch()` poi `route.abort()`) | Il reinvio porta la stessa `Idempotency-Key` e ha `Idempotent-Replayed: true`; **esattamente una** pesata (API per cliente e lordo) |
| I8 | Nuovo (WP6) | Offline: crea una pesata e la valida dalla riga provvisoria → online | Pesata creata e validata (dipendenza risolta) |
| I9 | Nuovo (WP6) | Offline | Elimina, prezzo e Rigenera QR disabilitati con "Non disponibile offline" |
| I10 | Nuovo · `offline-customers.spec.js` (WP7) | Modifica cliente offline; il server cambia un altro campo, poi lo stesso campo | Prima fusione automatica; poi dialog per campo |
| I11 | Nuovo (WP7) | Nuovo cliente offline → online | Creato una volta; dopo l'invio `dumpIndexedDb` non contiene nome, CF né telefono |
| I12 | Nuovo · `pwa-shell.spec.js` (WP3, `pwa`) | Apri `/settings`, offline, reload | App shell dal service worker, con `sync-banner`; Cache Storage senza URL `/api/` |
| I12b | Nuovo · `pwa-queue.spec.js` (WP5, `pwa`) | Apri `/queue`, offline, reload | Bacheca dalla cache con nomi mascherati e "Dati del…"; IndexedDB senza nomi completi, CF né telefoni del seed |
| I13 | Nuovo · `offline-queue.spec.js` (WP5) | Logout con un'operazione di coda in sospeso; login come un altro utente; rientro del primo | Avviso; il secondo vede "n operazioni di un altro utente" senza dettagli; al rientro del primo l'invio parte |
| I14 | Nuovo (WP5) | Sessione rimossa (`clearCookies`) mentre si è offline → online | Outbox in pausa con "Accedi"; dopo il login invia |

**J. Responsive e liste**
| ID | Stato · spec | Passi | Verifiche |
|---|---|---|---|
| J1 | Esiste · `roles-and-shell.spec.js` (WP9) | Desktop e mobile | Sidebar contro burger |
| J2 | Nuovo · `responsive.spec.js` `@tablet` (WP9) | Ruolo tablet; vista a tutto schermo | `undo-button` raggiungibile senza aprire menu; sidebar chiusa; pulsanti ≥ 48 px; menu a riquadri |
| J3 | Nuovo `@phone` · `tablet-customers.spec.js`, `tanks.spec.js` (WP8) | Liste sul telefono | Righe come card con l'azione primaria; nessuno scroll orizzontale |
| J4 | Esiste · `tanks.spec.js` e `revenue-today.spec.js` (WP8, da adattare) | Botte, movimento, ricavi | Persistenza; ricavi con periodo |
| J5 | Nuovo · `audit.spec.js` (WP8) | Filtro per tipo, poi annulla da Movimenti | Le opzioni restano tutte dopo la scelta; l'annullamento è verificato via API |
| J6 | Esiste · `admin-panel.spec.js` (WP4), `shell.spec.js` (WP9) | Admin Django; sidebar su viewport bassi | Invariati |

---

## 5. Work package

### 5.1 Ordine e dipendenze
```
G0  l'utente chiude la Fase 1: il working tree attuale (DataTable con tableId/onSearchChange,
    clienti in cella, ricerca server delle pesate, primo avvio) committato → branch fase-2/base
 └─ WP0 Preparazione (sequenziale, piccolo)
     └─ Onda 1, in parallelo: WP1 backend · WP2 tabelle · WP3 offline core · WP4 infrastruttura E2E · WP9 shell
         └─ Onda 2, in parallelo: WP5 coda · WP6 pesate · WP7 clienti · WP8 altre liste
             └─ Onda 3: integrazione (suite completa su tutti i progetti, /verifica, revisore, release notes)
Merge in fase-2/integrazione:  WP4 → WP3 (progetto pwa) · WP1 + WP2 + WP3 + WP9 → WP5, WP6, WP7 · WP2 + WP3 → WP8
```
I WP dell'onda 2 possono iniziare subito contro i contratti di questo documento (§2.3, §3.3, §3.4): si fondono dopo le loro dipendenze.

### 5.2 Regole comuni
- **Worktree e branch.** `git worktree add ../oilmill-wpN -b fase-2/wpN-<slug> fase-2/base`. Commit con Conventional Commits e template PR di `docs/development-guidelines.md` §8. Push, merge e PR solo su conferma dell'utente.
- **Proprietà esclusiva.** Un WP modifica solo i file elencati come suoi (matrice in §5.4). Se serve altro, lo chiede al proprietario: non lo modifica.
- **Locale.**
  - `src/locales/it/translation.json` ed `en/translation.json` sono condivisi.
  - Ogni WP aggiunge chiavi **solo dentro i namespace che possiede**, con le stesse chiavi in `it` ed `en`.
  - Le chiavi si inseriscono **subito dopo la riga di apertura del blocco**, mai in coda al blocco né in coda al file: così le modifiche di WP diversi non sono mai adiacenti e git le unisce senza conflitti.
  - L'unico namespace nuovo è `offline` (WP3), inserito subito dopo il blocco `notifications_panel`.
  - `common` è congelato.
- **E2E.**
  - Si conservano i `data-test-subj` e i nomi accessibili usati dalle spec di altri WP.
  - Ogni WP gira sul proprio stack (`E2E_PROJECT=oilmill-wpN-e2e dev/e2e/run.sh`) e prima del merge esegue la suite completa, non solo le sue spec.
- **Dipendenze npm.** Solo WP3 può aggiungerne: `fake-indexeddb` come dipendenza di sviluppo per vitest. Nessuna dipendenza di runtime nuova.
- **Contratti API.** Solo WP1 cambia il backend, in modo additivo (§3.4): la regola delle "sezioni verticali" resta rispettata perché nessun contratto esistente si rompe. I WP dell'onda 2 consumano i nuovi campi insieme alle loro E2E.
- **Prima del merge.** `/verifica` verde, spec del WP verdi, suite completa verde e review dell'agente `revisore`. Per il dominio della coda, l'`esperto-frantoio` rivede §3.1 e le scadenze (`milling_due_date`) prima di WP5.

### 5.3 Pacchetti

**WP0 — Preparazione** · `frontend-eui` + `e2e-playwright` · `fase-2/wp0-preparazione` · sequenziale
- **Obiettivo:** separare i file condivisi perché i WP successivi abbiano proprietà disgiunte, senza cambiare il comportamento.
- **File:**
  - `main.jsx`:
    - estrae `FullscreenLayout` in `components/FullscreenLayout.jsx`;
    - avvolge l'app in `<ConnectivityProvider>`;
    - in `handleLogout` chiama `beforeLogout()` e `afterLogout()` di `offline/logoutGuard.js`.
  - `components/AppShell.jsx` e `FullscreenLayout.jsx`: slot `<SyncIndicator/>` e `<SyncBanner/>`.
  - `offline/ConnectivityProvider.jsx`, `SyncIndicator.jsx`, `SyncBanner.jsx`, `logoutGuard.js`, `readCache.js`: stub senza effetto. `useConnectivity()` restituisce `{ status: 'online', online: true, pending: 0, conflicts: 0 }`; `saveSnapshot` e `loadSnapshot` non fanno nulla e restituiscono `null`. Così WP9 (TV) li usa nell'onda 1 mentre WP3 li implementa.
  - `hooks/useLayoutMode.js`: completo, §2.4.
  - `routes.jsx`: aggiunge `CAPABILITIES` e `can(user, capability)`, specchio di `permissions.py`, con `queue.manage`, `queue.notify_customer`, `weighings.manage`, `weighings.price`, `weighings.edit_validated`, `weighings.invalidate`, `customers.manage`, `revenue.reprice`, `users.manage_superusers`, `settings.operational`, `offline.customer_ops`. Test in `__tests__/routes.test.jsx`.
  - E2E:
    - `shell-admin.spec.js` si divide in `shell.spec.js` e `users.spec.js`;
    - "la vista tablet dei clienti…" passa da `roles-and-shell.spec.js` a `tablet-customers.spec.js`;
    - "settings page can scroll vertically" passa da `public-access.spec.js` a `settings.spec.js`.
- **Accettazione:**
  - lint, test e build verdi;
  - suite E2E completa verde con lo stesso numero di test;
  - `git diff --stat` limitato a questi file;
  - nessuna stringa nuova visibile.

**WP1 — Backend: idempotenza, precondizioni, codici di conflitto** · `backend-django` · `fase-2/wp1-backend-offline`
- **File:**
  - `models.py`, nuova migrazione, `idempotency.py` (nuovo), `preconditions.py` (nuovo);
  - `services/queue.py`, `services/weighings.py`, `services/customers.py` (nuovo), `services/audit.py`;
  - `serializers.py`, `views/queue.py`, `views/weighings.py`, `views/customers.py`, `tasks.py`, `config/settings.py`;
  - test nuovi ed esistenti della coda, delle pesate e dei clienti;
  - `docs/architecture.md` (sezione "Contratto offline").
- **Accettazione:**
  - tutto §3.5, con i test elencati;
  - migrazione reversibile (`migrate oilmill <precedente>`);
  - `makemigrations --check`, ruff e pytest verdi;
  - **gli E2E esistenti verdi senza modifiche al frontend**;
  - nessun dato personale in `IdempotencyKey.response_body` (test sulle chiavi).

**WP2 — Pattern unico delle liste** · `frontend-eui` · `fase-2/wp2-datatable`
- **File:** `components/DataTable.jsx`, `components/__tests__/DataTable.test.jsx`, `lib/listState.js` (nuovo, URL) con il suo test, `hooks/useDialog.jsx` (focus su "Annulla" per `danger`); namespace `table`.
- **Accettazione:**
  - API di §2.3 retrocompatibile;
  - vitest su:
    - andata e ritorno dello stato nell'URL;
    - chip → stessi `items` del vecchio `EuiButtonGroup`;
    - conteggio e "Azzera filtri";
    - indice di pagina conservato quando cambia l'identità degli `items`;
    - selezione assente senza azioni massive;
    - card mode con `cards` vero;
    - `searchMode: 'server'` che non filtra in locale;
    - `useDialog` danger → focus su "Annulla";
  - nessuna pagina modificata; E2E esistenti verdi.

**WP3 — Offline core e PWA** · `frontend-eui` · `fase-2/wp3-offline-core`
- **File:**
  - `offline/**`: `db.js`, `outbox.js`, `operations.js`, `readCache.js`, `projections.js`, `sessionCache.js`, `ConnectivityProvider.jsx`, `SyncIndicator.jsx`, `SyncBanner.jsx`, `OutboxFlyout.jsx`, `ConflictModal.jsx`, `OnlineOnly.jsx`, `logoutGuard.js`, `useOfflineOperation.js`, `__tests__/*`;
  - `lib/api.js` con `lib/__tests__/api.test.js`, `hooks/useCurrentUser.js`, `notifications/NotificationProvider.jsx` (stato del websocket e `oilmill:resync`), `components/CustomerComboBox.jsx` (ricerca offline);
  - `serviceWorkerRegistration.js`, `sw/service-worker.js` (nuovo; si rimuove `public/service-worker.js`), `public/manifest.json`, `public/icons/*`;
  - `apps/web-ui/vite.config.js`, `apps/web-ui/nginx/default.conf`, `test/setup.js`, `apps/web-ui/package.json`, `package-lock.json`, `docs/go-live.md` (HTTPS come prerequisito dell'offline);
  - namespace `offline` e `customer_picker`;
  - E2E: `offline-core.spec.js`, `pwa-shell.spec.js`, `helpers/offline.js`.
- **Accettazione:**
  - vitest sull'outbox:
    - FIFO per risorsa;
    - dipendenze;
    - coalescenza;
    - stessa chiave a ogni tentativo;
    - backoff;
    - classificazione di §3.6;
    - TTL e cancellazione dei corpi;
    - partizione per utente;
    - pulizia al logout;
  - test delle proiezioni sulle chiavi (§3.8);
  - `apiFetch` che rifiuta localmente le scritture "solo online";
  - build con precache e budget;
  - aggiornamento del service worker solo su conferma;
  - E2E I1, I2, I12 verdi. I casi che richiedono operazioni di una pagina (I3-I14) sono dei WP dell'onda 2.

**WP4 — Infrastruttura E2E e flussi su UI invariata** · `e2e-playwright` (più `backend-django` per il seed) · `fase-2/wp4-e2e-infra`
- **File:**
  - `playwright.config.js`, `dev/e2e/compose.yml`, `dev/e2e/run.sh`, `.claude/skills/e2e/SKILL.md` (nuovi flag);
  - `tests/e2e/authHelper.js`, `global.setup.js`;
  - `first-run.spec.js`, `first-run-real.spec.js`, `settings.spec.js`, `admin-page.spec.js`, `admin-panel.spec.js`, `notifications.spec.js`, `branding-qr.spec.js`, `public-unlock.spec.js`;
  - `apps/backend/oilmill_dev/seeding.py`, `oilmill/tests/test_seeding.py`.
- **Accettazione:**
  - progetti di §4.1 funzionanti (`E2E_PWA=1`, `E2E_FRESH=1`);
  - `storageState` per ogni ruolo;
  - seed esteso con i test che lo verificano;
  - A1, A2, G3, G4, H1-H4 e E8 verdi;
  - due stack E2E paralleli con nomi diversi verdi in contemporanea.

**WP5 — Coda: bacheca a corsie** · `frontend-eui` + `e2e-playwright` · `fase-2/wp5-queue-board`
- **File:** `pages/QueuePage.jsx`, `pages/queue/**` (§2.2); namespace `queue`; E2E `queues.spec.js`, `suggestions.spec.js`, `queue-board.spec.js`, `queue-undo.spec.js`, `offline-queue.spec.js`, `pwa-queue.spec.js`, `helpers/queue.js`.
- **Accettazione:**
  - bacheca, flyout, dialog e archivio come §2.2;
  - un'azione primaria per card;
  - nessun localStorage d'archivio;
  - nessun undo per card;
  - ruoli via `can()`;
  - errori sulla card;
  - completamento in una sola richiesta;
  - operazioni di §3.1 tramite `submit()`;
  - `useQueueData` scrive la proiezione `queue` della cache di lettura;
  - D1-D12, E2-E4, I3-I6, I12b, I13 e I14 verdi;
  - `@tablet` con bersagli ≥ 48 px.

**WP6 — Pesate** · `frontend-eui` + `e2e-playwright` · `fase-2/wp6-weighings`
- **File:** `pages/WeighingsPage.jsx`, `pages/weighings/**` (`ManualWeighingFlyout`, `AssignCustomerModal`, `WeighingDetailFlyout`, `useWeighingsData`); namespace `weighings`, `weighings_lifecycle`, `weighings_reissue`; E2E `weighings-manual.spec.js`, `weighings-price.spec.js`, `weighings-flow.spec.js`, `offline-weighings.spec.js`, `helpers/weighings.js`.
- **Accettazione:**
  - adozione come in §2.3, con chip al posto dei badge e periodo server;
  - `/weighings?new=1&customer_id=<id>` apre il flyout con il cliente preimpostato (lo usa WP8);
  - nessun `toFixed` sui valori monetari: anteprime con `format.js` e stringhe decimali;
  - `If-Match` sul prezzo;
  - si conservano `manual-weighing-tare-preview` e gli altri subj usati da `settings.spec.js` (H3);
  - B1-B5, C1-C4, E5, I7-I9 verdi.

**WP7 — Clienti** · `frontend-eui` + `e2e-playwright` · `fase-2/wp7-customers`
- **File:** `pages/CustomersPage.jsx`, `pages/customers/**` (`CustomerForm.jsx`, `customerValidation.js`, `customerConflictFields.js`); namespace `customers`; E2E `customers.spec.js`, `undo.spec.js`, `customers-edit.spec.js`, `offline-customers.spec.js`.
- **Accettazione:**
  - chip al posto dell'`EuiButtonGroup`;
  - modifica in cella solo su desktop con mouse;
  - `If-Match` su form e cella;
  - fusione per campo con `ConflictModal`;
  - niente undo della cancellazione;
  - focus su "Annulla";
  - stringhe con `t()`;
  - F1-F5, E1, E6, I10-I11 verdi.

**WP8 — Altre liste** · `frontend-eui` + `e2e-playwright` · `fase-2/wp8-lists`
- **File:** `pages/TabletCustomersViewPage.jsx`, `TanksPage.jsx`, `UsersPage.jsx`, `AuditPage.jsx`, `RevenueTodayPage.jsx`; namespace `tablet_customers`, `tanks`, `users`, `audit`, `revenue_today`; E2E `tanks.spec.js`, `revenue-today.spec.js`, `users.spec.js`, `tablet-customers.spec.js`, `audit.spec.js`.
- **Accettazione:**
  - adozione come in §2.3;
  - ruolo cambiato da una modale con conferma;
  - elenco fisso dei tipi d'evento;
  - `EuiDatePickerRange` nei ricavi e nessun `toFixed`;
  - `OnlineOnly` sulle cancellazioni;
  - A3, A4, A6, E7, J3-J5 verdi.

**WP9 — Shell responsive, tablet, telefono, TV** · `frontend-eui` + `e2e-playwright` · `fase-2/wp9-shell-responsive`
- **File:** `components/AppShell.jsx`, `FullscreenLayout.jsx`, `Navigation.jsx`, `UndoButton.jsx` con `__tests__/UndoButton.test.jsx`, `pages/PublicQueueViewPage.jsx`, `hooks/useLayoutMode.js` (rifinitura, stessa API); namespace `shell`, `nav`, `navigation`, `undo`, `public_queue`; E2E `shell.spec.js`, `roles-and-shell.spec.js`, `public-access.spec.js`, `responsive.spec.js`.
- **Accettazione:**
  - undo unico nell'header, raggiungibile in tutti i layout, e disabilitato offline tramite `useConnectivity()`;
  - selettore "Modalità touch";
  - sidebar chiusa in touch per il ruolo tablet;
  - vista a tutto schermo con `EuiKeyPadMenu` e 48 px;
  - TV scorrevole su `xs/s`, con `public-stale` e payload pubblico in cache tramite `offline/readCache.js` (stub di WP0, implementato da WP3);
  - A5, A7, E9, G1, G2, G5, G6, J1, J2 verdi.

**Integrazione (onda 3)** · orchestratore
- Si fondono i WP in `fase-2/integrazione` nell'ordine di §5.1, su conferma dell'utente.
- Si esegue la suite su `chromium`, `tablet`, `phone` e `pwa`, più `fresh`.
- Si scrive `docs/release-notes/<data>-fase-2-ux-offline.md`.
- Si aggiorna la sezione "Frontend" di `docs/audit/2026-11-stato-progetto.md` §11.

### 5.4 Matrice di proprietà dei file
| File o area | Proprietario |
|---|---|
| `main.jsx`, `routes.jsx` | WP0, poi congelati |
| `components/AppShell.jsx`, `FullscreenLayout.jsx`, `Navigation.jsx`, `UndoButton.jsx`, `hooks/useLayoutMode.js`, `pages/PublicQueueViewPage.jsx` | WP9 (dopo WP0) |
| `components/DataTable.jsx`, `hooks/useDialog.jsx`, `lib/listState.js` | WP2 |
| `offline/**`, `lib/api.js`, `hooks/useCurrentUser.js`, `notifications/NotificationProvider.jsx`, `components/CustomerComboBox.jsx`, `sw/**`, `serviceWorkerRegistration.js`, `public/**`, `vite.config.js`, `nginx/default.conf`, `test/setup.js`, `package.json`, `package-lock.json`, `docs/go-live.md` | WP3 (dopo WP0 per gli stub) |
| `pages/QueuePage.jsx`, `pages/queue/**` | WP5 |
| `pages/WeighingsPage.jsx`, `pages/weighings/**` | WP6 |
| `pages/CustomersPage.jsx`, `pages/customers/**` | WP7 |
| `pages/TabletCustomersViewPage.jsx`, `TanksPage.jsx`, `UsersPage.jsx`, `AuditPage.jsx`, `RevenueTodayPage.jsx` | WP8 |
| `apps/backend/**`, tranne il seed; `config/settings.py`; `docs/architecture.md` | WP1 |
| `seeding.py`, `test_seeding.py`, `playwright.config.js`, `dev/e2e/compose.yml`, `dev/e2e/run.sh`, `authHelper.js`, `global.setup.js` | WP4 |
| Spec E2E | Il WP indicato nel catalogo di §4.2 |
| `lib/format.js`, `lib/undoStore.js`, `i18n.js`, Dashboard, Stats, Settings, Admin, Login, Debug, SSO, PublicUnlock, PublicWeighing, `NotificationPanel`, `ErrorBoundary`, `theme/` | Congelati in questa fase |
| Locale | Namespace come in §5.2 e nei singoli WP |
