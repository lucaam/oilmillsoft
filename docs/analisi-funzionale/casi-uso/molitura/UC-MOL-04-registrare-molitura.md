---
id: UC-MOL-04
titolo: Registrare la molitura e l'olio prodotto
area: Coda e molitura
attori: [Molitura, Ufficio]
revisori: [Molitura, Ufficio, Titolare]
stato: da revisionare
versione: 3
aggiornato: 2026-12-29
codice: b5c45255
---

# UC-MOL-04 · Registrare la molitura e l'olio prodotto

## In breve
A fine molitura l'operatore scrive quanto olio è uscito, in litri o in kg. Il gestionale ricava l'altra unità con la densità e calcola la resa. L'operatore sceglie anche dove va l'olio: esce subito con il cliente oppure resta in una botte del frantoio.

L'olio registrato è la base di molenda, consegna, giacenze, autoconsumo e registro SIAN. Per questo, dopo il completamento, si blocca: da lì in poi cambia solo con la correzione formale (vedi [UC-MOL-05](UC-MOL-05-correggere-olio.md)).

## Chi lo fa e quando
- **Molitura** (tablet della coda), a fine molitura, con «Completa…» o «Avanza…».
- **Ufficio** (anche amministratori e titolare), se l'olio manca o va cambiato prima del blocco.

## Prima di iniziare
- La partita è «In molitura» (vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md)).
- Per l'olio in deposito: la botte esiste, non è ritirata e ha spazio (vedi [UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)).

## Come si svolge
1. Sulla card in molitura si preme «Completa…»: si apre «Completa la partita #N», con cliente e kg di olive.
2. Si sceglie l'unità («L» o «kg») e si scrive la quantità in «Litri di olio» o «Kg di olio».
3. Sotto il campo compaiono l'altra unità e la resa.
4. In «Destinazione dell'olio» si sceglie «Restituzione immediata» oppure «In deposito» con la «Botte».
5. Si preme «Completa e salva». La partita passa in «Pronte»; la card mostra litri, kg, resa e il badge della destinazione («T0A» oppure «T0B · S1»). Con una resa fuori dal normale compare un avviso (R29).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | L'olio non è ancora misurato | «Completa senza olio»: la card mostra «Olio non registrato»; l'olio si scrive dopo con «Modifica litri», anche dopo il ritiro (R11, R12). |
| V2 | Si usa «Avanza…» | Lo stesso campo dell'olio e la stessa destinazione valgono per la partita che si completa (vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md)). |
| V3 | La botte scelta contiene olio biologico o DOP/IGP e la partita no, o viceversa | Il completamento è rifiutato: si sceglie un'altra botte, oppure si completa con «Restituzione immediata» e si cambia poi la destinazione dal badge, dove si conferma (R18). |
| V4 | Si sbaglia la destinazione | La si cambia dal badge della card finché la partita è pronta (R20). |
| V5 | Partita del frantoio (conto proprio) | L'olio va sempre in una botte del frantoio (vedi [UC-PRP-02](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md)). |
| V6 | Tablet senza rete | Olio e destinazione partono con il completamento al ritorno della rete; la card mostra «Olio in attesa di invio: …». |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | L'ora di inizio si registra con «Avvia molitura», l'ora di fine con «Completa…» o «Avanza…». | Automatico |
| R2 | L'olio si scrive in una sola unità: litri oppure kg. Con entrambe il sistema rifiuta: «Indica l'olio in kg oppure in litri, non entrambi.» | Blocco |
| R3 | Ogni dispositivo ricorda l'ultima unità usata; all'inizio è litri. | Automatico |
| R4 | kg = litri × densità; litri = kg ÷ densità; entrambi arrotondati al centesimo. | Calcolo |
| R5 | La densità è la «Densità dell'olio» in vigore quando si scrive l'olio (iniziale 0,9160 kg/L, ammessa tra 0,8500 e 0,9500) e resta sulla molitura: cambiarla non cambia le moliture già registrate. | Calcolo · configurabile |
| R6 | Resa = kg di olio ÷ kg di olive × 100, con due decimali. Si mostrano anche i litri per kg di olive, con tre decimali. | Calcolo |
| R7 | Con una «Resa attesa», una partita con resa più bassa mostra «Resa sotto l'attesa». All'inizio è vuota: nessun avviso. | Avviso · configurabile |
| R8 | Una quantità 0 vuol dire "nessun olio". | Calcolo |
| R9 | Il sistema rifiuta l'olio solo oltre 999 litri per kg di olive («L'olio indicato è sproporzionato rispetto ai kg di olive della partita.»): una resa del 40 % o anche del 120 % si salva, con l'avviso di R29. | Blocco · cambiata il 29/12/2026 |
| R10 | Si può completare senza olio; senza olio non nasce la registrazione SIAN della molitura. | Automatico |
| R11 | L'olio mancante si scrive con «Modifica litri», dal menu ⋯ della card, quando la partita è «Pronta» e anche dopo il ritiro (R12). | Permesso · cambiata il 29/12/2026 |
| R12 | Una partita pronta senza olio si può segnare ritirata, senza avvisi né conferme. Dopo il ritiro, se non c'è una consegna registrata, si può ancora scrivere la prima misura con «Modifica litri»: l'olio va nella botte, se è in deposito, e nasce la registrazione SIAN della molitura. Da lì l'olio è bloccato e cambia solo con la correzione (vedi [UC-MOL-05](UC-MOL-05-correggere-olio.md)). | Blocco · cambiata il 29/12/2026 |
| R13 | Chi completa sceglie la «Destinazione dell'olio»: «Restituzione immediata» (l'olio esce subito con il cliente) o «In deposito» (resta in una botte del frantoio, come olio del cliente). | Permesso |
| R14 | Se non si sceglie, vale la destinazione di prima (molitura riaperta), altrimenti la «Destinazione predefinita». | Automatico · configurabile |
| R15 | «In deposito» richiede la botte («Scegli la botte in cui va l'olio.») e vi carica l'olio come giacenza del cliente. Senza olio registra solo la scelta. | Blocco |
| R16 | Una botte ritirata non riceve olio; una botte senza spazio rifiuta: «La botte S1 non ha spazio: liberi N L.» | Blocco |
| R17 | Una botte che contiene olio di un altro proprietario: con «Botti con più proprietari» = «Avvisa» il carico passa con un avviso; con «Blocca» è rifiutato, se il cliente non ha già olio in quella botte. | Avviso · configurabile |
| R18 | Una botte con olio di provenienza diversa (biologico, DOP/IGP): con «Chiedi conferma» il completamento è rifiutato e la conferma si dà solo cambiando la destinazione dal badge; con «Avvisa soltanto» passa con un avviso. | Conferma · configurabile |
| R19 | In una botte con più clienti ogni kg ha il suo proprietario, e la giacenza di ciascuno non va mai sotto zero (vedi [UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)). | Calcolo |
| R20 | La destinazione si cambia dal badge della card solo mentre la partita è «Pronta», senza consegna e senza una correzione in attesa. | Blocco |
| R21 | La molitura di una partita nata da una prenotazione registra la linea dello slot prenotato. Le altre moliture non registrano una linea: vale l'unica linea attiva; con due o più linee attive, nessuna. | Automatico · cambiata il 29/12/2026 |
| R22 | Con «Blocco della modifica libera» = «Al completamento della molitura», una partita completata con olio non accetta più «Modifica litri» né «Riapri molitura»: l'olio cambia solo con la correzione (vedi [UC-MOL-05](UC-MOL-05-correggere-olio.md)). | Blocco · configurabile · scelta provvisoria |
| R23 | Con «Alla consegna», l'olio si modifica liberamente fino alla consegna, al ritiro o alla prima uscita dell'olio dalla botte. | Blocco · configurabile |
| R24 | «Modifica litri» ricalcola i kg con la densità in vigore oggi, non con quella salvata sulla molitura. | Calcolo |
| R25 | Al completamento il sistema valuta l'«estratto a freddo» (vedi [UC-QUA-02](../qualita/UC-QUA-02-estratto-a-freddo.md)), stima sansa e acque di vegetazione (vedi [UC-SOT-02](../sottoprodotti/UC-SOT-02-sansa.md), [UC-SOT-03](../sottoprodotti/UC-SOT-03-acque-vegetazione.md)) e prepara la registrazione SIAN (vedi [UC-SIA-01](../sian/UC-SIA-01-bozze-dagli-eventi.md)). | Automatico |
| R26 | Senza la linea (R21) l'olio non può dirsi «estratto a freddo» e le acque di vegetazione non si stimano. | Calcolo |
| R27 | «Riapri molitura» toglie l'olio dalla botte, cancella le registrazioni SIAN mai inviate e le stime di sansa e acque; l'olio scritto resta. | Automatico |
| R28 | Scrivono olio e destinazione l'ufficio, gli amministratori, il titolare e il tablet della molitura. | Permesso |
| R29 | Quando si scrive l'olio («Completa…», «Avanza…» o «Modifica litri») con una resa sotto l'8 % o sopra il 30 %, il sistema lo segnala ma salva. Dopo «Completa…» e «Avanza…» la pagina mostra l'avviso con il suo codice, «Avviso (…)», sotto «Partita #N completata, con avvisi sulla botte»; dopo «Modifica litri» non lo mostra. | Avviso · configurabile |
| R30 | La pagina «Coda» non fa scegliere la linea di lavorazione, né all'avvio né al completamento. | Permesso |

## Esempio
Densità 0,9160 kg/L, partita di 520,00 kg di olive.

| Misura scritta | Altra unità | Resa | Litri per kg |
|---|---|---|---|
| 52,40 L | 52,40 × 0,9160 = 47,998 → 48,00 kg | 48,00 ÷ 520,00 × 100 = 9,23 % | 0,101 |
| 48,00 kg | 48,00 ÷ 0,9160 = 52,402 → 52,40 L | 9,23 % | 0,101 |

Con «Resa attesa» = 12 % la card mostra «Resa sotto l'attesa». Con 26,00 kg di olio la resa è 26,00 ÷ 520,00 × 100 = 5,00 %: il sistema salva e segnala la resa fuori dall'intervallo 8-30 % (R29). Se la densità passa a 0,9150, questa partita resta a 48,00 kg; un'altra partita con 52,40 L avrebbe 47,95 kg (52,40 × 0,9150 = 47,946).

## Che cosa resta registrato
- Sulla molitura: inizio, fine, olio in kg e litri, densità usata, unità misurata, destinazione e botte.
- Nella botte: il carico del cliente, e lo storno se la molitura viene riaperta o la destinazione cambiata.
- Nel «Registro attività»: l'olio scritto (prima e dopo, con unità e densità), i cambi di destinazione, i movimenti di botte.
- L'olio cambiato con «Modifica litri», i cambi di destinazione e i movimenti di botte restano sempre nel registro. L'olio scritto con «Completa…» o «Avanza…» sta invece nella voce del cambio di stato, che si cancella da sola dopo «Conservazione degli eventi tecnici» (400 giorni all'inizio): il valore e l'ora di fine restano sulla molitura, ma non più chi l'ha scritto.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Densità dell'olio» (Impostazioni › Molitura e tempi attesi) | 0,9160 kg/L | Conversione (R4, R5) |
| «Resa attesa» (Impostazioni › Molitura e tempi attesi) | vuota | Avviso di resa bassa (R7) |
| «Destinazione predefinita» (Regole amministrative › Giacenze) | «Restituzione immediata (T0A)» | R14 |
| «Botti con più proprietari» (Regole amministrative › Giacenze) | «Avvisa» | R17 |
| «Botti con olio di provenienza diversa (BIO, DOP/IGP)» (Regole amministrative › Giacenze) | «Chiedi conferma» | R18 |
| «Blocco della modifica libera» (Regole amministrative › Conformità) | «Al completamento della molitura» | R22, R23 |
| Soglie dell'avviso di resa (non sono nella pagina «Impostazioni») | 8,00 % e 30,00 % | R29 |

## Casi d'uso collegati
- [UC-MOL-02 · Gestire la coda di molitura](UC-MOL-02-gestire-coda.md): avvio, completamento, riapertura.
- [UC-MOL-05 · Correggere l'olio dopo la molitura](UC-MOL-05-correggere-olio.md): dopo il blocco.
- [UC-OLI-01 · Consegnare l'olio al cliente](../olio/UC-OLI-01-consegnare-olio.md) e [UC-OLI-02 · Molenda](../olio/UC-OLI-02-molenda.md): usano l'olio registrato.
- [UC-OLI-03 · Gestire botti e giacenze](../olio/UC-OLI-03-botti-giacenze.md): l'olio in deposito.
- [UC-SIA-01 · Preparare le registrazioni SIAN dagli eventi](../sian/UC-SIA-01-bozze-dagli-eventi.md): la registrazione della molitura.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Misurate l'olio in litri o in kg? 0,916 kg/L è la densità che usate? | Molitura, Titolare | Il registro SIAN vuole i kg; la conversione dipende dalla densità (R4, R5). |
| D2 | Il programma ora fa così: una resa sotto l'8 % o sopra il 30 % si salva con un avviso (R29). Sono le soglie giuste? Basta l'avviso, o volete una conferma? | Titolare, Molitura | Prima un errore di battitura passava senza avvisi (R9). |
| D3 | Il programma ora fa così: una partita si ritira anche senza olio, senza avvisi, e la prima misura si scrive anche dopo il ritiro (R12). Va bene, o il ritiro senza olio deve essere impossibile? | Molitura, Ufficio | Prima, dopo il ritiro, l'olio non si scriveva più e la molitura non andava al SIAN. |
| D4 | Dopo il completamento, l'olio deve cambiare solo con la correzione formale, o l'operatore può correggerlo fino alla consegna? | Titolare | È una scelta provvisoria degli sviluppatori (R22); l'alternativa è R23. |
| D5 | Mettete olio di clienti diversi nella stessa botte? Basta l'avviso o va bloccato? | Titolare, Ufficio | R17. |
| D6 | Con quante linee lavorate e quale sistema di estrazione hanno? | Molitura, Titolare | Con più linee attive solo le partite prenotate hanno la linea; per le altre «estratto a freddo» e acque di vegetazione non si calcolano, e la pagina non fa scegliere la linea (R21, R26, R30). |
| D7 | Di solito l'olio va via con il cliente o resta in deposito? | Ufficio | Decide la «Destinazione predefinita» (R14). |

<!-- tecnico -->
## Riferimenti tecnici
- Olio: `apps/backend/oilmill/services/oil.py` (`parse_inputs`, `normalize`, `record`, `yield_percent`, `yield_warnings`, `liters_per_kg`, `DEFAULT_DENSITY` 0.9160, `MIN_DENSITY`/`MAX_DENSITY`, `MAX_YIELD_L_PER_KG` 999.999); `services/queue.transition` (milling → completed, `_record_on`), `advance`, `record_oil` (`PATCH /api/v1/milling-batches/{id}/`, `If-Match`).
- Modello: `MillingBatch` in `models.py` (`oil_kg`, `oil_liters`, `oil_density_kg_per_l`, `oil_measured_unit`, `sian_mode`, `storage_tank`, `line`); `AppConfiguration.oil_density_kg_per_l`, `expected_yield_percent`.
- Destinazione e botti: `services/stock.py` (`on_milling_completed`, `_resolve_destination`, `_load_batch`, `_move` con i controlli `tank_retired`, `tank_capacity_exceeded`, `tank_multiple_owners`, `tank_mixed_origin`; `on_milling_reopened`, `on_oil_recorded`, `change_destination`, `destination_lock`); `PUT /api/v1/milling-batches/{id}/destination/` (`QUEUE_OPERATORS`). Policy sezione `stock`: `default_milling_destination` `t0a`, `multi_owner_tank_policy` `warn`, `mixed_origin_tank_policy` `confirm`.
- Blocco: `compliance.oil_edit_allowed` (`AdminPolicy.oil_edit_lock` db_default `completion`), `services/queue._oil_locked`.
- Ganci del completamento: `services/milling_hooks.py` (qualità, sansa), `services/sian_hooks.on_milling_completed` (nessuna bozza senza olio), `on_milling_reopened` (`register.drop_unsent_for_ticket`).
- Linea (7a07237, dbfa16f): `services/queue._line` (`line_id` di `set-status` all'avvio o al completamento, 400 `invalid_line` se non attiva; altrimenti `ticket.booking.slot.line`; altrimenti `None`, letta da `ProcessingLine.for_batch` in `models.py`, come vuole `test_wave_g_schema`); `batch.line {id, code, name}` nel serializer; nessuna pagina manda `line_id`. `services/quality_cold.evaluate` (motivo `line_missing`), `services/vegetation_water.ratio_for(None)` → None.
- Avviso di resa (7df3b49): `oil.yield_warnings` con `AppConfiguration.yield_warning_min_percent` 8.00 e `yield_warning_max_percent` 30.00 (migrazione 0145 nel rilascio; solo da `PATCH /app-settings/`); `warnings` di `set-status` al completamento, di `advance-queue` (con `ticket_id`) e del `PATCH /milling-batches/{id}/` (sempre presente). UI: `QueuePage.submitOil` passa i `warnings` del completamento a `stockFormat.warningText`, che non ha testo per `yield_out_of_range` (`WARNING_NAMESPACES`, `features/stock/stockFormat.js:126`), e ignora quelli del PATCH.
- Ritiro senza olio (eb1d519): `compliance.oil_edit_allowed` rifiuta `oil_locked` su una `collected` solo con olio (`_has_oil`) o con una consegna (`OilSettlement`); `record_oil` per `completed` e `collected` → `stock.on_oil_recorded`, `sian_hooks.on_oil_recorded`; «Modifica litri» nel menu per `completed` e `collected` (`TicketCard.jsx:112-118`).
- UI: `pages/queue/CompleteDialog.jsx`, `features/oil/OilQuantityField.jsx`, `OilSummary.jsx`, `oilSettings.js` (`oilmill-oil-unit`), `features/stock/MillingDestinationField.jsx`, `DestinationBadge.jsx`.
- Conservazione (ce8cc93b): l'olio del completamento è solo nel payload di `queue.status_changed` o `queue.advanced` (`_oil_payload`), che sono `TECHNICAL_EVENT_TYPES` (`oilmill/audit_retention.py`, `audit_history_days` default 400); `milling.oil_recorded` (`record_oil`), `milling.destination_changed` e `stock.movement_recorded` sono regolatori.
- Test: `apps/backend/oilmill/tests/test_oil_kg.py`, `test_destination.py`, `test_stock.py`, `test_review_stock.py`, `test_queue_service.py`; E2E `tests/e2e/oil-kg.spec.js`, `stock.spec.js`, `tanks.spec.js`, `queues.spec.js`.
- Specifiche: `docs/specs/fase-2-funzioni-competitor.md` F1; `docs/specs/amministrazione-sian-pacchetti.md` §3 (ADM-1) e §4 (ADM-2); `docs/specs/amministrazione-revisione-ondata-e.md` A4; scelta provvisoria n. 2 in `docs/piano-ripresa.md` §4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12 | `transition` completed → collected non controlla l'olio; poi `oil_edit_allowed` risponde `oil_locked` (partita ritirata) e `request_correction` `correction_not_allowed` (niente olio). La molitura resta senza la bozza SIAN T0A/T0B. **Risolta in eb1d519 il 29/12/2026.** Scarto dalla Proposta: tra le opzioni è scelta la prima misura ammessa dopo il ritiro, ma con «Modifica litri» e non con la correzione formale; nessun avviso né conferma al ritiro (un test di schema condiviso ritira una partita senza olio). Da confermare con D3. | Avviso o conferma al ritiro senza olio, oppure prima misura ammessa con la correzione; da decidere con D3. |
| X2 | R9 | Nessun controllo di verosimiglianza della resa della molitura: `liters_per_kg` (`services/oil.py:153`) rifiuta solo oltre 999,999 L/kg, e la UI segnala solo la resa sotto l'attesa. Un avviso ±5 punti dalla «Resa attesa» esiste solo nella valorizzazione degli acquisti conto proprio (`purchases._expected_yield_warning`, `services/purchases.py:1240`). **Risolta in 7df3b49 il 29/12/2026**: avviso, mai rifiuto, fuori da 8-30 % (soglie configurabili, ma non in pagina); da confermare con D2. Per come la pagina lo mostra vedi X8. | Avviso oltre una soglia configurabile, anche riusando quello degli acquisti; da decidere con D2. |
| X3 | R21, R26 | `MillingBatch.line` non viene mai scritta (nessun servizio, campo in sola lettura, nessuna UI): vale `ProcessingLine.for_batch`, cioè l'unica linea attiva. Con due linee attive ogni molitura è `line_missing` (nessun «a freddo») e senza stima delle acque. **In parte risolta in 7a07237 e dbfa16f il 29/12/2026**: `set-status` accetta `line_id` all'avvio e al completamento e una partita prenotata prende la linea dello slot; senza indicazione la linea resta non detta e vale l'unica attiva. Resta che nessuna pagina fa scegliere la linea: con due linee attive le partite non prenotate restano `line_missing` (R30, D6). | Scegliere la linea all'avvio o al completamento; da decidere con D6. |
| X4 | R24 | `record_oil` usa `oil.record(..., density=None)`, cioè la densità configurata oggi; la correzione formale usa quella della molitura. La specifica F1 dice «la densità resta salvata sul batch». | Usare la densità del batch anche nella modifica libera. |
| X5 | R22 | La specifica ADM-1 (§3, tabella AdminPolicy) dà `oil_edit_lock` db_default `delivery`; il codice ha `completion` (revisione A4, scelta provvisoria n. 2). | Confermare con D4 e aggiornare la specifica. |
| X6 | R18 | Al completamento `_load_batch` passa `acknowledge=None`: con `mixed_origin_tank_policy=confirm` il completamento non può essere confermato, si passa per forza dal cambio di destinazione. | Ammettere la conferma nel dialogo «Completa…». |
| X7 | Che cosa resta registrato | Problema nuovo del rilascio: ce8cc93b classifica tecnici `queue.status_changed` e `queue.advanced`, che sono l'unica traccia di chi ha scritto l'olio al completamento e del valore scritto (`services/queue.py:401` e `:582`, `_oil_payload`). Dopo `audit_history_days` (400) si cancellano, mentre la stessa misura scritta con «Modifica litri» (`milling.oil_recorded`) resta per sempre: l'olio che apre il registro SIAN della molitura perde il suo autore. | Scrivere `milling.oil_recorded` anche al completamento con olio, oppure tenere regolatorio un cambio di stato che porta olio. |
| X8 | R29 | Problema nuovo del rilascio: l'avviso `yield_out_of_range` di 7df3b49 non ha un testo nei namespace che la coda legge (`stockFormat.WARNING_NAMESPACES`, `features/stock/stockFormat.js:126`; c'è solo `purchases.warnings.yield_out_of_range`, con altri parametri). Dopo «Completa…» la pagina mostra «Partita #N completata, con avvisi sulla botte» con «Avviso (yield_out_of_range)» (`pages/QueuePage.jsx:364-370`), lo stesso dopo «Avanza…»; dopo «Modifica litri» i `warnings` del PATCH non si leggono (`QueuePage.jsx:374-392`). Le soglie non sono nella pagina «Impostazioni». | Una frase con resa e soglie («Resa 5,00 %, fuori da 8-30 %») anche dopo «Modifica litri», un titolo che non parli solo di botte, e le due soglie in «Molitura e tempi attesi». |
