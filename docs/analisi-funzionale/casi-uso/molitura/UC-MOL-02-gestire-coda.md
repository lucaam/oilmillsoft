---
id: UC-MOL-02
titolo: Gestire la coda di molitura
area: Coda e molitura
attori: [Molitura, Ufficio]
revisori: [Molitura, Ufficio, Titolare]
stato: da revisionare
versione: 6
aggiornato: 2026-12-30
codice: e6775296
---

# UC-MOL-02 · Gestire la coda di molitura

## In breve
La pagina «Coda» è una bacheca a quattro corsie: «In coda», «In molitura», «Pronte», «Ritirate». Ogni partita passa da una corsia all'altra con un pulsante. Il gestionale controlla la capienza, l'ordine e lo stato, stima gli orari e permette di annullare l'ultima operazione.

## Chi lo fa e quando
- **Molitura** (tablet della coda): avvia e completa le moliture, scrive l'olio.
- **Ufficio** (anche amministratori e titolare): tutto quello che fa la molitura, più gli avvisi al cliente e le consegne.
- Tutto il giorno, durante la campagna.

## Prima di iniziare
- Ci sono partite in coda (vedi [UC-MOL-01](UC-MOL-01-formare-partita.md)).
- «Moliture contemporanee» e «Durata di una molitura» sono impostate.
- Per l'avvio, il fascicolo del cliente è in regola o si conosce il motivo per partire senza (vedi [UC-OLI-04](../olio/UC-OLI-04-autoconsumo-fascicolo.md)).

## Come si svolge
1. Sulla card in «In coda» si preme «Avvia molitura»: con più linee attive chi avvia, ufficio o tablet della molitura, sceglie prima la linea (R17). La partita passa in «In molitura».
2. La card in molitura mostra la linea, da quanti minuti è partita e la «fine stimata».
3. Finita la molitura si preme «Completa…», si scrive l'olio, si sceglie la destinazione e si preme «Completa e salva» (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md)).
4. La partita passa in «Pronte».
5. Quando il cliente prende l'olio si preme «Segna ritirata», oppure l'ufficio registra la consegna (vedi [UC-OLI-01](../olio/UC-OLI-01-consegnare-olio.md)). La partita passa in «Ritirate».

In alternativa, «Avanza…» completa la partita in molitura da più tempo e avvia le successive, in un colpo solo: una partita prenotata resta sulla linea della prenotazione, la prima delle altre prende la linea di quella completata e, con più linee attive, il dialogo chiede la linea quando serve (R35). Le mosse all'indietro («Rimetti in coda», «Riapri molitura», «Annulla ritiro») stanno nel menu ⋯ delle altre azioni della card.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Capienza piena | «Avvia molitura» è disattivato su ogni card; la corsia «In coda» lo dice una volta sola: «Capienza piena 1/1», «Le partite in coda possono partire quando finisce una molitura.» |
| V2 | Cliente senza fascicolo oltre la soglia di autoconsumo | All'avvio il sistema chiede un motivo, avvisa o blocca (R5). |
| V3 | Tablet senza rete | Avvio, completamento, ritiro, olio e accodamento restano sul tablet e partono dopo, con l'ora vera del fatto. «Avanza…», «Rimuovi dalla coda», gli avvisi e «Annulla» richiedono la rete (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). |
| V4 | Due tablet sulla stessa partita | Il secondo legge «Lo stato della partita è cambiato nel frattempo.»; se la mossa era la stessa, non succede nulla. |
| V5 | Partita ritirata da più di 2 giorni | Esce dalla bacheca e passa nell'«Archivio», dove si può solo consultare (R26). Una partita pronta resta sulla bacheca finché non è ritirata. |
| V6 | Partita del frantoio (conto proprio) | Stesse mosse; la card dice «Conto proprio» e non ha addebiti, consegna né avvisi (vedi [UC-PRP-02](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Le sole mosse possibili sono: In coda → In molitura; In molitura → In coda o Pronta; Pronta → In molitura o Ritirata; Ritirata → Pronta. La card mostra solo i pulsanti delle mosse possibili. | Blocco |
| R2 | «Avvia molitura» riesce solo se le partite in molitura sono meno delle «Moliture contemporanee». Altrimenti: «Capacità di molitura raggiunta.» | Blocco · configurabile |
| R3 | Si può avviare qualsiasi partita in coda, non solo la prima. | Permesso |
| R4 | All'avvio si registra l'ora di inizio della molitura. | Automatico |
| R5 | All'avvio, per un cliente senza fascicolo oltre la soglia, vale «Oltre la soglia, all'avvio della molitura»: avvisa, chiede un motivo, oppure blocca. Il motivo si sceglie tra «Fascicolo in costituzione presso il CAA» (con la data della richiesta, non futura e non più vecchia di un anno), «Fascicolo verificato sul SIAN» e «Altro motivo», che vuole un testo da 10 a 200 caratteri. | Conferma · configurabile |
| R6 | «Rimetti in coda» manda la partita in fondo alla coda, con lo stesso numero, e cancella l'ora di inizio. | Automatico |
| R7 | «Rimetti in coda» non riesce se la molitura ha già olio («La molitura ha già l'olio registrato.») o se gli addebiti della partita sono chiusi. | Blocco |
| R8 | «Completa…» registra l'ora di fine; l'olio si può scrivere subito o dopo («Completa senza olio»). | Automatico |
| R9 | L'ora di fine non può precedere l'inizio: un completamento arrivato da un tablet senza rete con un'ora precedente viene rifiutato. | Blocco |
| R10 | «Riapri molitura» riporta una partita pronta in molitura, con l'olio già scritto. Non riesce quando l'olio è bloccato (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) R22): «L'olio di questa molitura non si modifica più: serve la correzione dell'olio.» | Blocco · configurabile |
| R11 | «Segna ritirata» con un saldo aperto avvisa; dal tablet si può bloccare con «Ritiro con saldo aperto» (vedi [UC-OLI-01](../olio/UC-OLI-01-consegnare-olio.md)). | Avviso · configurabile |
| R12 | «Annulla ritiro» non compare se la consegna è registrata (si annulla la consegna) e non riesce se ci sono incassi sul credito del ritiro. | Blocco |
| R13 | «Avanza…» completa la partita in molitura da più tempo, con l'olio e la destinazione se scritti, poi avvia le partite in coda nell'ordine della coda, fino alla capienza. | Automatico |
| R14 | In «Avanza…» una partita fermata dalla regola del fascicolo resta in coda ed è elencata in «Partite non avviate»: lì non si può dare un motivo, la si avvia dalla sua card. | Automatico |
| R15 | «Avanza…» richiede la rete e si rifiuta se nel frattempo un altro ha cambiato la coda: «La coda è già stata avanzata: ricarica la pagina.» | Blocco |
| R16 | L'ordine della coda è l'ordine di ingresso: non c'è un comando per spostare una partita avanti o indietro. | Automatico |
| R17 | La capienza è un solo numero per tutto il frantoio, qualunque sia il numero delle linee. Con due o più linee attive «Avvia molitura» chiede «Su quale linea va la partita n. N?», all'ufficio e al tablet della molitura, e «Avanza…» chiede la «Linea» quando decide qualcosa (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) R21, R30 e R34). | Automatico · configurabile · cambiata il 30/12/2026 |
| R18 | L'avvio stimato di ogni partita in coda si calcola assegnando a ogni molitura la durata stimata (R19), qualunque sia il peso della partita. | Calcolo · configurabile · cambiata il 29/12/2026 |
| R19 | La durata stimata di una molitura è la media delle ultime 20 moliture concluse, appena ce ne sono almeno 3; prima vale «Durata di una molitura», che deve essere di almeno 1 minuto. Allo stesso modo si stimano «Pesata → coda» e «Coda → molitura». | Calcolo · configurabile · cambiata il 29/12/2026 |
| R20 | «Kg moliti all'ora» e «Kg moliti al giorno» si salvano ma non entrano in nessuna stima. | Calcolo |
| R21 | La card in molitura mostra i kg, la linea se registrata («linea L1»), i minuti trascorsi, la «fine stimata» (inizio + durata stimata, R19) e una barra di avanzamento. Quando l'ora stimata è passata dice «fine a momenti». | Calcolo · cambiata il 29/12/2026 |
| R22 | «Annulla», in alto nella pagina, annulla solo l'ultima operazione fatta da te in questa sessione: accodamento, rimozione, cambio di stato, olio scritto. | Automatico |
| R23 | L'annullamento riesce solo se la partita è ancora come l'ha lasciata l'operazione; altrimenti: «Il ticket è cambiato dopo questa operazione: annullamento non applicabile.» | Blocco |
| R24 | Con «Annulla» non si annullano «Avanza…», la consegna (ha un suo annullamento, vedi [UC-OLI-01](../olio/UC-OLI-01-consegnare-olio.md)) e un completamento con olio quando l'olio si blocca al completamento. | Blocco |
| R25 | Dalla pagina «Registro attività» l'ufficio può annullare anche operazioni della coda più vecchie, alle stesse condizioni (R23). | Permesso |
| R26 | Le partite ritirate restano sulla bacheca per 2 giorni dall'ultima modifica, poi passano nell'«Archivio», che è solo da consultare. Le partite pronte restano sulla bacheca finché non sono ritirate. | Automatico · cambiata il 29/12/2026 |
| R27 | L'«Archivio» mostra le partite degli ultimi N giorni oppure le ultime N partite, secondo «Archivio: criterio». | Automatico · configurabile |
| R28 | La bacheca si aggiorna da sola in tempo reale; se il collegamento in tempo reale manca, ogni 30 secondi («Aggiornamento ogni 30 s»). | Automatico |
| R29 | Gestiscono la coda ufficio, amministratori, titolare e tablet della molitura. Mulettista e sola lettura non vedono la pagina. | Permesso |
| R30 | Gli avvisi «olio pronto» li manda solo l'ufficio, da una partita pronta o ritirata («Avvisa il cliente via email», «Avvisa il cliente via SMS») o per tutte insieme («Avvisa i pronti»). Mai in automatico (vedi [UC-COM-02](../comunicazione/UC-COM-02-avvisi-cliente.md)). | Permesso |
| R31 | Un'operazione fatta senza rete si accetta fino a 48 ore dopo il fatto e con al massimo 2 minuti di anticipo sull'ora del server. | Blocco |
| R32 | Gli stati «Registrato» e «Accettato» esistono, con «Metti in coda» e «Segna come accettata», ma oggi nessuna partita nasce in quegli stati. | Automatico |
| R33 | Mentre un'operazione è in corso, «Annulla» non offre più l'operazione di prima: l'annullamento della nuova compare con la risposta. Vale per le mosse sulle card, «Completa…» con l'olio, «Modifica litri» e gli accodamenti, e nella pagina «Pesate» per le operazioni su una pesata, la pesata scritta a mano, la provenienza e il DDT del cliente. Se la nuova non riesce, o non si annulla, torna quello di prima. | Automatico · cambiata il 30/12/2026 |
| R34 | In testata «Prossimo avvio ~…» è l'avvio stimato più vicino tra le partite in coda; le partite in molitura non contano. | Calcolo · cambiata il 29/12/2026 |
| R35 | Con «Avanza…» una partita prenotata mole sulla linea della sua prenotazione, se è ancora attiva; la linea della partita appena completata va alla prima delle altre partite avviate; le successive prendono la linea scelta nel dialogo, oppure nessuna con «Non indicata: nessuna linea registrata» (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) R33-R35). | Automatico · scelta provvisoria · cambiata il 30/12/2026 |
| R36 | Con più operazioni in corso insieme, l'annullamento di prima torna solo quando è finita l'ultima. Non torna mai se nel frattempo è stato eseguito, né dopo un cambio di utente. | Automatico |

## Esempio
«Moliture contemporanee» = 1, «Durata di una molitura» = 50 minuti, meno di 3 moliture già concluse. Alle 10:00 la partita #11 è in molitura dalle 9:40; in coda ci sono #12, #13 e #14.

| Partita | Card | Avvio stimato |
|---|---|---|
| #11 | «da 20 min · fine stimata 10:30» | — |
| #12 | «avvio stimato 10:30» | 10:30 |
| #13 | «avvio stimato 11:20» | 11:20 |
| #14 | «avvio stimato 12:10» | 12:10 |

In testata: «Capienza 1/1» e «Prossimo avvio ~10:30», l'avvio stimato della #12 (R34). Alle 10:35, se la #11 è ancora in molitura, la sua card dice «fine a momenti» (R21). Con «Moliture contemporanee» = 2 la #12 potrebbe partire subito, la #13 alle 10:30 e la #14 alle 10:50. Le stime non cambiano se la #12 ha 300 kg e la #13 ne ha 3.000 (R18).

Dopo tre moliture concluse in 40, 45 e 50 minuti la durata stimata diventa (40 + 45 + 50) ÷ 3 = 45 minuti (R19): la #11 mostra «fine stimata 10:25», la #12 «avvio stimato 10:25», la #13 11:10 e la #14 11:55.

## Che cosa resta registrato
- Per ogni molitura: ora di inizio e di fine.
- Nel «Registro attività»: ogni cambio di stato con lo stato prima e dopo, la posizione, l'olio scritto e l'ora del fatto mandata dal tablet; ogni «Avanza…» con le partite completate e avviate; ogni annullamento; i motivi dati all'avvio senza fascicolo.
- Ogni voce della coda nomina la partita con il suo numero («Partita n. 57 riportata a In coda»). Le voci più vecchie di una partita poi rimossa prendono il numero da un'altra voce della stessa partita che lo conserva; se nessuna lo conserva dicono «partita rimossa» («Partita rimossa: riportata a In coda»), mai un numero interno.
- Le voci dei cambi di stato, di «Avanza…» e degli annullamenti si cancellano da sole dopo «Conservazione degli eventi tecnici» (400 giorni all'inizio; con 0 non si cancellano mai), tranne quelle che portano l'olio scritto con «Completa…» o «Avanza…» (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) R31). Queste, l'olio cambiato con «Modifica litri» e i motivi dell'avvio senza fascicolo non si cancellano da soli. Ora di inizio, ora di fine e olio restano comunque sulla molitura.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Moliture contemporanee» (Impostazioni › Molitura e tempi attesi) | 1 | Capienza (R2, R17) |
| «Durata di una molitura» (Impostazioni › Molitura e tempi attesi) | 50 min, almeno 1 | Stime finché le moliture concluse sono meno di 3 (R18, R19, R21) |
| «Archivio: criterio» e «Giorni di archivio da mostrare» (Impostazioni › Coda, archivio e storico) | «Ultimi N giorni», 30 | Archivio (R27) |
| «Oltre la soglia, all'avvio della molitura» (Regole amministrative › Conformità) | «Chiedi un motivo, che va nell'audit» | Avvio senza fascicolo (R5) |
| «Blocco della modifica libera» (Regole amministrative › Conformità) | «Al completamento della molitura» | Riapertura e annullamento (R10, R24) |
| «Ritiro con saldo aperto» (Regole amministrative › Crediti e incassi) | «Solo avviso» | Ritiro dal tablet (R11) |
| «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico) | 400 giorni | Dopo quanto si cancellano le voci della coda nel «Registro attività» e quanto indietro si annulla da lì (R25) |

## Casi d'uso collegati
- [UC-MOL-01 · Formare la partita e metterla in coda](UC-MOL-01-formare-partita.md): come una partita entra in coda.
- [UC-MOL-03 · Mostrare la coda ai clienti](UC-MOL-03-coda-pubblica.md): le stesse stime sulla TV.
- [UC-MOL-04 · Registrare la molitura e l'olio prodotto](UC-MOL-04-registrare-molitura.md): il dialogo «Completa…».
- [UC-OLI-01 · Consegnare l'olio al cliente](../olio/UC-OLI-01-consegnare-olio.md): consegna e ritiro.
- [UC-OLI-04 · Controllare l'autoconsumo e il fascicolo](../olio/UC-OLI-04-autoconsumo-fascicolo.md): la regola dell'avvio.
- [UC-CTR-03 · Il registro attività](../controllo/UC-CTR-03-registro-attivita.md): annullare dal «Registro attività».

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quante moliture fate nello stesso momento e su quante linee? Il programma ora fa così: con più linee la linea la sceglie chi avvia, ufficio o tablet, con «Avvia molitura» e con «Avanza…» (R17). Va bene? Per la partita prenotata con «Avanza…» (R35) rispondete a [UC-MOL-04](UC-MOL-04-registrare-molitura.md) D9. | Molitura, Titolare | Oggi c'è un solo numero di capienza. R35 è una scelta provvisoria: prima la prima partita avviata da «Avanza…» prendeva la linea appena liberata anche se era prenotata su un'altra linea, e «Avanza…» non chiedeva la linea. |
| D2 | Seguite sempre l'ordine della coda? Vi serve spostare una partita avanti o indietro (urgenze, biologico a inizio giornata)? | Molitura, Ufficio | Oggi l'ordine non si cambia (R16) ma si può avviare qualsiasi partita (R3). |
| D3 | Il programma ora fa così: dopo 3 moliture concluse stima con la media delle ultime 20, non più con «Durata di una molitura» (R19). Va bene? La durata dipende dai kg, e la stima deve usare i kg all'ora? | Molitura, Titolare | Prima ogni molitura valeva il tempo impostato, 50 minuti, anche con la media reale disponibile; i kg all'ora non si usano ancora (R20). |
| D4 | Il programma ora fa così: una partita pronta resta sulla bacheca finché non è ritirata, e nell'«Archivio» vanno solo le ritirate da più di 2 giorni (R26). Va bene? | Ufficio | Prima dopo 2 giorni usciva dalla bacheca anche una partita pronta, e dall'archivio non si poteva consegnare né avvisare. |
| D5 | Usate «Avanza…» o i pulsanti delle singole card? | Molitura | Ha regole proprie (R13-R15) e non si può annullare (R24). |
| D6 | Vi servono gli stati «Registrato» e «Accettato», per esempio per olive arrivate ma non ancora accettate? | Titolare | Oggi non si usano (R32). |
| D7 | Annullare solo l'ultima operazione vi basta? | Molitura, Ufficio | Dal tablet si annulla solo l'ultima (R22); dal «Registro attività» solo l'ufficio. |

<!-- tecnico -->
## Riferimenti tecnici
- Stati e mosse: `services.queue.TRANSITIONS`, `allowed_transitions`, `transition`, `transitions_map` (`apps/backend/oilmill/services/queue.py`); `POST /api/v1/queue-tickets/{id}/set-status/` (`expect_status`, `occurred_at`, `override_reason`, `destination`, `tank_id`, `line_id` da 7a07237), `GET /queue-tickets/transitions/`; `start-milling` risponde 404 da bff052e. Linea all'avvio (faffe590): `QueuePage.move` apre `pages/queue/LineDialog.jsx` (`queue.board.line_title`, `line_booking`, `line_none`) per una partita `queued` quando `useMillingLines` (`pages/queue/useQueueData.js`) trova più di una linea attiva; `useMillingLines` legge `/processing-lines/?active=true` da 43c5eedb con `queue.manage` (QUEUE_OPERATORS, tablet compreso; prima solo `quality.read`).
- Capienza: `lock_capacity` (riga `AppConfiguration`, `milling_capacity` default 1), codice `capacity_full`. Avvio senza fascicolo: `compliance.guard_milling_start` (`AdminPolicy.self_use_policy` default `confirm`).
- Avanza: `services.queue.advance`, `_start_queued`, `POST /queue-tickets/advance-queue/` (`expected_completed_id`, codici `already_advanced`, `stale_status`, `skipped`). Linea (13623d1c): `advance-queue` accetta `line_id` (`_line_id_from`, 400 `invalid_processing_line` prima di scrivere, da 350761b5), che va sulla molitura completata senza linea e sulle partite avviate; da b6798dd8 una partita prenotata prende la linea della prenotazione (`_line(ticket)`, da 402f2a1b solo se attiva), `freed` va alla prima senza (`given`), le altre `line`. Da eb99f2fb `AdvanceDialog.jsx` chiede la linea (`asksLine`, 8ebf3cd9, 1dc16017) e `QueuePage.confirmAdvance` manda `line_id`; una linea rifiutata resta spenta (`refusedLines`, b90fe83c). Dettagli in [UC-MOL-04](UC-MOL-04-registrare-molitura.md).
- Annullamento: `services.queue.undo` (`UNDOABLE_EVENTS`, da ab5a453 anche `queue.weighings_attached`; `queue.advance`, `queue.advanced`, `queue.delivered` esclusi), `POST /queue-tickets/undo/`; UI `lib/undoStore.js` (solo in memoria, un'azione; `suspend()` con il suo ripristino in `QueuePage.runOnCard`, `enqueueSuggestion` e nelle righe di `WeighingsPage`, efb88ad1 ed ec0b74c7; da 7e4753cf anche `QueuePage.submitOil` e `ManualWeighingFlyout.jsx`, da 5591d049 `ProvenanceFlyout.jsx`, `useCustomerDocumentActions.jsx` e le schede del cliente, tutti con `withUndo`; da 7db8baae le sospensioni sono contate in `suspension`, `consume` segna l'annullamento eseguito, un cambio di utente e `STALE_SUSPENSION_MS` di 5 minuti le chiudono), `components/UndoButton.jsx` (testo = descrizione, nome accessibile «Annulla: …» da af79bc16; senza descrizione `undo.generic` «Annulla l'ultima operazione», 01c71bd9), `pages/AuditPage.jsx` (`isUndoable`).
- Stime: `services/insights.build_operations_insights` con `_estimate` (d3b10a1): media delle ultime `MEASURED_RECENT` = 20 misure appena sono almeno `MEASURED_MIN` = 3, altrimenti `expected_milling_minutes` 50, `expected_weighing_to_queue_minutes` 15, `expected_queue_to_milling_minutes` 25; da ee895ff3 il default vale solo se il valore manca, le durate configurate sono almeno 1 minuto (`min_value` 1 in `AppConfigurationSerializer`, 400 sul campo) e media misurata e stima leggono la stessa finestra (`_recent`); da 3d1f73f3 `_estimate` tratta una durata configurata a 0 come mancante e la migrazione 0152 del rilascio rimette 15, 25 e 50 minuti dove era 0; da f8999afa `avg_*_minutes_actual` sono `null` senza misure, con `kpis.measured_counts` (per stima e `window` 20). `kpis.estimates_source` `measured`|`configured` lo leggono la Dashboard (`dashboard.prediction_desc_measured`, `_configured`, `_mixed`, 29be4b7b) e la pagina Statistiche, che con `configured` mostra la stima con `stats.milling_from_settings` (2f7fba00). Da 5ae6bcc anche le partite `milling` hanno una previsione (`estimated_start_at` = inizio reale, `estimated_end_at` = inizio + durata stimata, mai prima di adesso, `estimated_wait_minutes` 0) e ogni previsione ha `status`; `queue_snapshot.predicted_next_start_in_minutes` legge solo le `queued`. `GET /api/v1/operations/insights/`. Testata della coda: `QueuePage.jsx` (`nextStart` = il minimo `estimated_start_at` delle previsioni con `status: queued`, 66ef71a1; la copia locale delle previsioni tiene `status`, `offline/projections.js`, 2940d3d4); fine stimata della card: `TicketCard.jsx:89-92` (`prediction.estimated_end_at`, 66ef71a1; `queue.board.end_soon` quando è passata, 9c6e6e39), linea `queue.board.on_line` da `batch.line`.
- Archivio: `QueueTicketViewSet._scoped_queryset` (`views/queue.py:80-93`; `ARCHIVE_AFTER_DAYS = 2`, da a9aa12a solo per le `collected`; `archived_view_mode` `days`, `archived_view_limit` 30); UI `pages/queue/QueueArchive.jsx` (sola lettura, senza il filtro degli stati da a09a0016). Da 532bbbce `settings.queue_description` dice «Le partite ritirate da oltre 2 giorni finiscono nell'archivio della coda.»
- Offline: `OFFLINE_MAX_AGE_HOURS` 48, `OCCURRED_AT_MAX_AHEAD` 2 minuti; `apps/web-ui/src/offline/operations.js`.
- UI: `pages/QueuePage.jsx`, `pages/queue/TicketCard.jsx` (menu ⋯ `queue-card-menu`, `aria-label` `queue.board.more_for`; motivo della capienza piena come descrizione nascosta del pulsante, 9d9a5b8a), `QueueLane.jsx` (`queue-lane-capacity-full` con `queue.board.capacity_full_hint`, testo cambiato in 5141d598), `queueModel.js`, `AdvanceDialog.jsx`, `useQueueData.js` (`POLL_MS` 30 s); avvisi `features/notifications/NotifyActions.jsx`, `QueueNoticeToolbar.jsx` (STAFF).
- Tempo reale: segnale `broadcast_queue_event` (`signals.py`), gruppo `operations`; `services.queue.publish_ticket_updated`, `publish_ticket_removed`.
- Conservazione (ce8cc93b): `queue.created`, `queue.updated`, `queue.enqueued`, `queue.removed`, `queue.status_changed`, `queue.advance`, `queue.advanced`, `queue.undo.*` sono `TECHNICAL_EVENT_TYPES` (`oilmill/audit_retention.py`), cancellati da `purge_expired_audit_events` dopo `AppConfiguration.audit_history_days` (default 400, prima 30 per tutti gli eventi) e nascosti da `within_retention` in `QueueTicketViewSet` e `AuditEventsView`; `milling.oil_recorded` e `compliance.override` sono regolatori. Da 02382ace `audit_retention.retention_class(event_type, payload)` rende regolatorio un tipo tecnico con `oil_kg`, `oil_liters` o `oil_yield` non nulli nel payload (`OIL_KEYS`); la migrazione 0148 del rilascio (`0148_audit_queue_oil_regulatory`) riclassifica i `queue.status_changed`, `queue.advanced` e `queue.undo.status_changed` già scritti; da f67d99d0 la migrazione 0153 (`0153_audit_queue_advance_oil_regulatory`, reversibile) fa lo stesso per i `queue.advance` con olio. Da 4bfc2cdf `queue.advanced`, `queue.undo.weighings_attached`, `queue.undo.removed` e `queue.edited` portano `queue_number` e `campaign` (`partita.partita_ref`), `queue.advance` `completed_queue_number`; la migrazione 0156 li aggiunge a quelli già scritti la cui partita esiste ancora; da 702658f0 la migrazione di dati 0158 (`0158_audit_queue_removed_partita_number`, indietro non cambia nulla) li dà anche agli eventi di una partita rimossa, presi da un altro evento della stessa partita (la rimozione, uno spostamento, un `queue.advance` con `completed_queue_number` o `started_queue_numbers`). `describeAuditEvent` (`pages/AuditPage.jsx:134-178`) li legge da 5debce8b e, senza numero, dice «partita rimossa» da a863ee39 (`audit.events.*_removed`).
- Test: `apps/backend/oilmill/tests/test_queue_service.py`, `test_queue_conflicts.py`, `test_queue_events.py`, `test_milling_guard.py`, `test_audit_retention.py`; `apps/web-ui/src/pages/__tests__/QueuePage.test.jsx`, `pages/queue/__tests__/TicketCard.test.jsx`, `Dashboard.test.jsx`, `StatsPage.test.jsx`; E2E `tests/e2e/queue-board.spec.js`, `queue-undo.spec.js`, `queues.spec.js`, `offline-queue.spec.js`.
- Specifiche: `docs/specs/fase-2-ux-offline.md` §2.2 (bacheca a corsie) e §3.1 (offline); ROADMAP: «ETA sui kg/ora» e «undo come log di comandi» rinviati (`docs/piano-ripresa.md` §6).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R26 | Lo scope `active` (`views/queue.py:87-93`) toglie dalla bacheca anche le partite `completed` con `updated_at` più vecchio di 2 giorni; l'archivio (`QueueArchive.jsx`) non ha azioni e consegna, «Segna ritirata» e avviso singolo esistono solo sulla card (`TicketCard.jsx`). Una partita pronta non ritirata quindi non si consegna, non si segna ritirata e non si riavvisa più dalla UI; «Avvisa i pronti» la include ancora solo se non ha mai avuto un avviso (`services/notices.bulk_candidates`, `services/notices.py:578`). La TV la mostra ancora «Pronto» (`views/profile_public.py:102`). **Risolta in a9aa12a il 29/12/2026**: nell'archivio vanno solo le partite ritirate (R26), come la TV; da confermare con D4. Resta il testo delle impostazioni «Le partite chiuse da oltre 2 giorni…» (`settings.queue_description`), che non dice «ritirate». **Il testo è corretto in 532bbbce il 29/12/2026**: «Le partite ritirate da oltre 2 giorni…». | Archiviare solo le partite `collected`; da decidere con D4. |
| X2 | R17 | `milling_capacity` non è legata alle linee (`ProcessingLine`) e `MillingBatch.line` non viene mai scritta (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) X3). Dal 29/12/2026 (9d9a5b8a) la corsia con la capienza piena dice «Le partite partono quando si libera una linea.» (`queue.board.capacity_full_hint`), come se la capienza fosse per linea. **In parte risolta in 5141d598 il 29/12/2026**: l'avviso dice «Le partite in coda possono partire quando finisce una molitura.»; la molitura registra la linea indicata o quella dello slot (7a07237, dbfa16f; vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) X3). Resta la capienza unica, non per linea (non fatta in OPS-A), e la pagina non fa scegliere la linea all'avvio. **In parte risolta in faffe590 il 29/12/2026**: con più linee attive «Avvia molitura» fa scegliere la linea all'ufficio (R17). Restano la capienza unica e la linea non scelta dal tablet né da «Avanza…» (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) X9). **In parte risolta in 43c5eedb ed ebef8fd7 il 30/12/2026**: anche il tablet sceglie la linea all'avvio (R17), e «Avanza…» avvia la prima partita sulla linea della molitura completata (R35). Restano la capienza unica, non per linea, e le partite avviate da «Avanza…» senza una linea da prendere (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) X9). **In parte risolta in eb99f2fb, 8ebf3cd9 e 1dc16017 il 30/12/2026**: con più linee attive «Avanza…» chiede la linea quando serve (R17, R35). Resta la capienza unica, non per linea. | Scegliere la linea all'avvio e contare la capienza per linea; da decidere con D1. |
| X3 | R18-R20 | Le stime usano i minuti fissi configurati (`expected_*_minutes`, 15/25/50) e mai le medie reali, mentre la Dashboard dice «sulla base delle operazioni recenti»; `expected_kg_per_hour` e `expected_kg_per_day` non sono usati. **Risolta in d3b10a1 il 29/12/2026**: media delle ultime 20 moliture dopo le prime 3, con il valore configurato come ripiego (la seconda opzione della Proposta); i kg all'ora restano fuori, D3. Per i testi vedi X9. | Stima sui kg all'ora (ROADMAP), oppure media reale con il valore configurato solo come ripiego; da decidere con D3. |
| X4 | R10 | `allowed_transitions` offre «Riapri molitura» (e la card offre «Modifica litri») anche quando `compliance.oil_edit_allowed` rifiuta: l'operatore vede l'errore solo dopo aver premuto. | Togliere da `allowed_transitions` le mosse che `oil_edit_allowed` rifiuterebbe. |
| X5 | R22 | Dopo «Modifica litri» la pagina registra sempre l'annullamento (`batch_patch` in `QueuePage.submitOil`); con `oil_edit_lock=completion` la prima misura su una partita pronta blocca l'olio, quindi l'annullamento riceve sempre 409 `oil_locked`. | Registrare l'annullamento solo se l'olio resta modificabile. |
| X6 | R32 | `registered` e `accepted` sono in `TRANSITIONS` ma nessun percorso crea partite in quegli stati. | Toglierli o usarli; da decidere con D6. |
| X7 | Che cosa resta registrato | Problema nuovo del rilascio: «Conservazione degli eventi tecnici» («0 = conserva tutto.», `settings.audit_history_help`) da ce8cc93b vale solo per gli eventi tecnici (`audit_retention.TECHNICAL_EVENT_TYPES`), ma la pagina delle impostazioni non lo dice: chi legge «0 = conserva tutto.» crede che con un altro valore si cancelli tutto il registro. **Risolta in 78abb9f8 il 29/12/2026**: l'aiuto dice «Solo gli eventi tecnici: quelli da conservare per legge restano. 0 = conserva tutto.» | Dire nell'aiuto che riguarda le sole voci di coda, link pubblici, portale e prenotazioni, e che le altre restano sempre. |
| X8 | R34 | Problema nuovo del rilascio: da 5ae6bcc le previsioni comprendono le partite in molitura, con `estimated_start_at` = inizio reale; `QueuePage.jsx:560-561` prende il più piccolo `estimated_start_at` di tutte le previsioni, quindi con una partita in molitura la testata dice «Prossimo avvio ~» con l'ora in cui quella è partita. **Risolta in 66ef71a1 il 29/12/2026** (anche senza rete con 2940d3d4): la testata legge solo le previsioni delle partite in coda (R34). | Leggere solo le previsioni con `status: queued`, oppure `queue_snapshot.predicted_next_start_in_minutes`. |
| X9 | R19 | Problema nuovo del rilascio: da d3b10a1 le stime usano la media misurata dopo 3 moliture (`kpis.estimates_source`), ma la Dashboard dice «Stime calcolate dai tempi attesi delle Impostazioni.» (`dashboard.prediction_desc`, `locales/it/dashboard.json:30`) e le impostazioni presentano «Durata di una molitura» come base delle stime, senza dire che vale solo finché le moliture concluse sono meno di 3. **In parte risolta in 29be4b7b e 2f7fba00 il 29/12/2026**: la Dashboard sceglie il testo da `estimates_source` («Stime dalla media delle ultime operazioni registrate.» o «Stime dai tempi attesi delle Impostazioni, finché non ci sono almeno 3 operazioni registrate.»), e le Statistiche dicono «Dalle Impostazioni, fino a 3 moliture completate». Resta che «Durata di una molitura» nelle impostazioni non ha un aiuto. Dal 30/12/2026 (ed72b6a8) le Statistiche dicono «Le stime della coda usano 50 min dalle Impostazioni, fino a 3 moliture completate»; l'aiuto sotto «Durata di una molitura» manca ancora. | Testo scelto da `estimates_source` («dalle moliture registrate» o «dai tempi delle Impostazioni») e un aiuto sotto «Durata di una molitura». |
| X10 | Che cosa resta registrato | Problema nuovo del rilascio: da 4bfc2cdf gli annullamenti della coda portano numero e campagna della partita (`queue.undo.removed`, `queue.undo.weighings_attached`, con la migrazione 0156 anche quelli già scritti; `queue.undo.enqueued` e `queue.undo.status_changed` li avevano già nel payload), ma il «Registro attività» li descrive con l'id del database: «Annullato inserimento in coda ticket #812», «Ripristinato stato ticket #812 a In coda», «Ripristinato ticket #812» (`describeAuditEvent` legge `payload.ticket_id`, `pages/AuditPage.jsx:152-161`; testi `audit.events.queue_undo_*`, `locales/it/audit.json:366-372`). I cambi di stato e «Avanza…» invece dicono «Partita n. 57». **Risolta in 5debce8b il 30/12/2026**: ogni voce della coda dice «partita n. N» (per esempio «Partita n. 57 ripristinata»); per le voci di una partita rimossa il numero arriva da un'altra sua voce (702658f0, migrazione 0158) e, se manca, la voce dice «partita rimossa» (a863ee39). | Leggere `queue_number` in tutti gli annullamenti della coda e dire «partita n. N». |
