---
id: UC-SOT-03
titolo: Gestire le acque di vegetazione
area: Sottoprodotti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare]
stato: da revisionare
versione: 12
aggiornato: 2026-12-31
codice: f64fee8f
---

# UC-SOT-03 · Gestire le acque di vegetazione

## In breve
Le moliture producono acque di vegetazione, che si stoccano in vasche o cisterne e poi si spandono sui terreni o si smaltiscono. Il gestionale tiene i contenitori, stima le acque di ogni molitura (o usa la misura), segue la giacenza nel tempo e avvisa quando le acque restano stoccate troppo a lungo: la legge ammette al massimo 30 giorni.

## Chi lo fa e quando
- **Sistema**: al completamento di ogni molitura carica la stima delle acque nel contenitore predefinito.
- **Ufficio** (anche amministratori e titolare): crea i contenitori, registra misure, travasi, cali, uscite come rifiuto, dalla pagina «Sottoprodotti», scheda «Acque di vegetazione». Storna una misura sbagliata finché la molitura non è confermata nel registro SIAN (R32).
- **Chi può rettificare** (all'inizio solo gli amministratori): registra la giacenza iniziale e storna i movimenti sbagliati.
- Ogni giorno di campagna; dopo la campagna finché i contenitori non sono vuoti.

## Prima di iniziare
- Esiste almeno un contenitore attivo segnato come «Contenitore predefinito delle moliture».
- La linea di lavorazione ha il sistema di estrazione o il suo valore di «Acque di vegetazione (m³/t)» (Qualità › «Linee», vedi [UC-QUA-03](../qualita/UC-QUA-03-lotti-cartello-botte.md)).
- Lo stoccaggio è stato comunicato al sindaco e il riferimento è scritto sul contenitore.

## Come si svolge
1. L'ufficio crea il contenitore con «Nuovo contenitore»: codice, nome, volume in m³, comune (codice ISTAT), ubicazione, «Comunicazione di stoccaggio al sindaco» con la data.
2. A ogni molitura completata il sistema carica la stima delle acque nel contenitore predefinito.
3. Se si misurano le acque, l'ufficio registra la «Misura» dalla riga della stima: la misura sostituisce la stima. Per una molitura rimasta senza acque usa «Nuovo movimento» › «Misura di una molitura».
4. Quando le acque si spostano, l'ufficio registra il «Travaso» tra due contenitori.
5. La scheda mostra per ogni contenitore la giacenza, il volume e l'«Età» delle acque più vecchie.
6. Le acque escono con uno spandimento (vedi [UC-SOT-04](UC-SOT-04-spandimento.md)) o con una «Uscita come rifiuto».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Prima campagna con il gestionale | Chi può rettificare registra la «Giacenza iniziale» del contenitore con il motivo. |
| V2 | Acque evaporate o perse | Si registra un «Calo» con il motivo. |
| V3 | Acque mandate a un impianto come rifiuto | «Uscita come rifiuto» con codice EER, numero del FIR e il FIR; facoltativi controparte, trasportatore e documento di trasporto. |
| V4 | Movimento sbagliato | Chi può rettificare lo storna; un travaso si storna tutto insieme. La misura di una molitura la storna anche l'ufficio, finché la molitura non è confermata nel registro SIAN (R32); poi la molitura torna tra quelle da misurare. |
| V5 | Molitura riaperta | Le sue acque si tolgono, salvo che siano già uscite dal contenitore. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Il contenitore ha un codice unico (fino a 16 caratteri), un nome (fino a 80) e un volume in m³ con tre decimali. Il comune, se indicato, è un codice ISTAT di 6 cifre. | Blocco |
| R2 | C'è un solo contenitore predefinito: sceglierne un altro toglie il segno al precedente. Un contenitore non attivo non è mai predefinito. | Automatico |
| R3 | I contenitori non si cancellano, si disattivano. Il codice di un contenitore con movimenti non cambia. | Blocco |
| R4 | Al completamento della molitura la stima = kg di olive / 1.000 × m³ per tonnellata, al millesimo di m³, nel contenitore predefinito, con la data del completamento. | Calcolo |
| R5 | I m³ per tonnellata sono quelli della linea; altrimenti la stima per sistema di estrazione: pressa 0,65, centrifuga a due fasi 0,15, a tre fasi 1,00, a due fasi e mezzo 0,65. Percolamento o sistema non indicato: nessuna stima. | Calcolo · configurabile |
| R6 | Senza stima possibile o senza contenitore predefinito attivo, la molitura non carica acque e non le recupera da sola dopo: le sue acque si registrano con «Nuovo movimento» › «Misura di una molitura» (R29). | Automatico · cambiata il 29/12/2026 |
| R7 | La linea della molitura è quella scelta all'avvio; altrimenti quella della prenotazione da cui viene la partita, se quella linea è ancora attiva; altrimenti l'unica linea attiva del frantoio, che la molitura registra ([UC-QUA-02](../qualita/UC-QUA-02-estratto-a-freddo.md) R28). Con più linee attive, «Avvia molitura» di una partita in coda chiede, all'ufficio e al tablet della molitura, «Su quale linea va la partita n. …?»: una delle linee attive in quel momento, oppure l'ultima voce, «Quella della prenotazione», già scelta, per una partita prenotata su una linea ancora attiva, o «Non indicata» per le altre. Per una partita prenotata su una linea disattivata dopo la prenotazione il dialogo dice «La linea della prenotazione non è più attiva: scegli la linea.» e non ha niente di già scelto. Per «Avanza…», che tratta allo stesso modo una partita così, vedi [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md). Con più linee attive, una partita avviata con «Non indicata», senza prenotazione o prenotata su una linea disattivata, non ha una linea e le sue acque non si stimano, a meno che durante la molitura una lettura a mano della temperatura non ne indichi la linea ([UC-QUA-02](../qualita/UC-QUA-02-estratto-a-freddo.md) R27): allora la stima usa quella linea. Una lettura dopo il completamento dà la linea alla molitura ma non rifà la stima. | Automatico · cambiata il 30/12/2026 |
| R8 | La «Misura» si registra per una molitura completata, ha di default la data del completamento e prevale: storna la stima. | Calcolo |
| R9 | La misura non può essere più bassa dell'acqua di quella molitura già uscita dopo. | Blocco |
| R10 | Stornare una misura non rimette la stima: la molitura resta senza acque finché non si registra una nuova misura. | Calcolo |
| R11 | Calo e giacenza iniziale chiedono un motivo da 10 a 200 caratteri. | Blocco |
| R12 | L'uscita come rifiuto richiede codice EER (6 cifre, con l'asterisco se pericoloso), numero del FIR e il file del FIR, che resta nell'archivio protetto. | Blocco |
| R13 | Il travaso è tra due contenitori diversi; quello di arrivo deve essere attivo. | Blocco |
| R14 | La giacenza di un contenitore non scende mai sotto zero, né al momento del movimento né dopo: un'uscita retrodatata non prende acque arrivate più tardi. Il sistema mostra «Il contenitore resterebbe senz'acqua il …». | Blocco |
| R15 | Oltre il volume del contenitore il sistema avvisa «Il contenitore supera il suo volume», ma registra. | Avviso |
| R16 | Un contenitore senza il riferimento della comunicazione di stoccaggio che riceve acque fa comparire «Il contenitore non ha la comunicazione di stoccaggio al sindaco». | Avviso |
| R17 | Un contenitore non attivo non riceve acque, ma si può svuotare. | Blocco |
| R18 | Le acque escono in ordine di arrivo: le prime entrate sono le prime a uscire. Un travaso porta con sé la data delle acque spostate. | Calcolo |
| R19 | L'«Età» di un contenitore sono i giorni dalle acque più vecchie ancora presenti fino a oggi. | Calcolo |
| R20 | Da «Avviso sulle acque stoccate dopo (giorni)» (all'inizio 25) l'età è segnalata come avviso. L'avviso e il superamento del limite hanno ciascuno la propria icona oltre al colore, e chi usa un lettore di schermo sente «Avviso:» o «Oltre il limite:» prima dei giorni; la guida sotto la tabella cita i giorni impostati. | Avviso · configurabile · cambiata il 30/12/2026 |
| R21 | Oltre il limite di stoccaggio si apre il punto «Acque stoccate oltre il limite», ad alta priorità, in «Riconciliazione». Il limite è il più basso tra i 30 giorni di legge e lo «Stoccaggio massimo delle acque (giorni)» della versione in vigore delle regole della regione (all'inizio 30). Non si blocca nulla. | Automatico · configurabile · cambiata il 29/12/2026 |
| R22 | Il punto si chiude quando le acque vecchie escono (spandimento, rifiuto, calo) oppure con un motivo da chi chiude i punti di riconciliazione. | Automatico · configurabile |
| R23 | Si storna una volta, con un motivo da 10 a 200 caratteri, da chi può rettificare; la misura di una molitura anche dall'ufficio, alle condizioni di R32. Uno storno non si storna; la stima si toglie riaprendo la molitura, lo spandimento annullandolo; un travaso si storna tutto. | Blocco · cambiata il 30/12/2026 |
| R24 | Uno storno non può togliere acque già uscite dopo. | Blocco |
| R25 | Riaprire una molitura toglie le sue acque, a meno che siano già uscite: in quel caso restano e decide l'ufficio. | Automatico |
| R26 | Calo, misura, travaso e uscita come rifiuto li registra anche l'ufficio. La «Giacenza iniziale» la registra solo chi può rettificare, come quella della sansa: per gli altri non compare tra i tipi di movimento. | Permesso · configurabile · cambiata il 29/12/2026 · decisa dall'integratore il 30/12/2026 |
| R27 | Le acque di vegetazione non hanno righe nel registro SIAN. | Automatico |
| R28 | Tablet della molitura, mulettista e sola lettura non vedono questa scheda. | Permesso |
| R29 | Con «Nuovo movimento» › «Misura di una molitura» si sceglie la «Molitura», il contenitore e i m³: serve alle moliture completate rimaste senza acque. La misura prende la data della molitura. Una molitura che ha già la sua stima si misura dalla riga della stima (R8). | Calcolo · cambiata il 30/12/2026 |
| R30 | In «Misura di una molitura» la «Molitura» si sceglie tra le moliture completate che non hanno acque, né stimate né misurate: le 50 avviate più di recente. Una più vecchia non compare. | Blocco · cambiata il 30/12/2026 |
| R31 | Il FIR di un'uscita come rifiuto si riscarica dai movimenti con «Scarica il FIR». | Registro |
| R32 | La misura di una molitura (dalla riga della stima o con «Misura di una molitura») la storna anche l'ufficio, con «Storna» e il motivo, finché nessuna riga SIAN di quella molitura è confermata, anche solo dalla prima delle due persone, o inviata, anche se poi scartata. Dopo, per l'ufficio la riga non offre più «Storna» e lo storno spetta a chi può rettificare; se la conferma arriva mentre l'ufficio storna, il sistema rifiuta con «La molitura è già in un'operazione SIAN confermata: lo storno della misura spetta a un amministratore.» e ricarica l'elenco. | Permesso · configurabile · decisa dall'integratore il 30/12/2026 |

## Esempio
Linea a tre fasi, stima 1,000 m³ per tonnellata.

| Fatto | Calcolo | Risultato |
|---|---|---|
| Partita di 2.000 kg completata | 2.000 / 1.000 × 1,000 | +2,000 m³ nel contenitore predefinito |
| Misura con il contalitri: 1,850 m³ | la misura prevale | stima stornata, giacenza +1,850 m³ |
| Acque entrate il 1/11 e ancora presenti | età al 26/11: 25 giorni | avviso |
| Stesse acque al 1/12 | età 30 giorni | avviso, nessun punto aperto |
| Stesse acque al 2/12 | età 31 giorni | punto in «Riconciliazione» |

## Che cosa resta registrato
- I contenitori con le modifiche e gli estremi della comunicazione di stoccaggio.
- Ogni movimento: tipo, m³, misurato o stimato, data, molitura, EER e FIR, motivo, utente; gli storni collegati.
- Nel «Registro attività»: contenitori, movimenti, storni e acque tolte dalle moliture riaperte (solo identificativi, m³ e codici).
- In «Riconciliazione»: i contenitori con acque oltre il limite di stoccaggio.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Avviso sulle acque stoccate dopo (giorni)» (Regole amministrative › Spandimento) | 25 | Inizio dell'avviso (R20) |
| «Stoccaggio massimo delle acque (giorni)» delle «Regole per regione» (Regole amministrative › Spandimento), mai oltre la soglia di legge | 30 giorni | Punto in Riconciliazione (R21) |
| «Acque di vegetazione (m³/t)» e «Sistema di estrazione» della linea (Qualità › «Linee») | nessuno | Stima della molitura (R5) |
| «Possono rettificare» (Regole amministrative › Giacenze) | «Solo gli amministratori» | Storni e giacenza iniziale (R23, R26); lo storno della misura di una molitura già confermata nel registro SIAN (R32) |
| «Chi chiude i punti» (Regole amministrative › Crediti e incassi) | «Amministratori» | Chiusura del punto con un motivo (R22) |

## Casi d'uso collegati
- [UC-SOT-04 · Pianificare e comunicare lo spandimento](UC-SOT-04-spandimento.md): l'uscita più frequente delle acque.
- [UC-SOT-02 · Tenere il registro della sansa](UC-SOT-02-sansa.md): l'altro sottoprodotto di ogni molitura.
- [UC-QUA-03 · Lotti e cartello della botte](../qualita/UC-QUA-03-lotti-cartello-botte.md): le linee di lavorazione.
- [UC-PAG-06 · Riconciliare molitura, incassi, documenti e SIAN](../pagamenti/UC-PAG-06-riconciliazione.md): il punto dello stoccaggio oltre i 30 giorni.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quante vasche o cisterne avete, di che volume? Avete comunicato lo stoccaggio al sindaco? | Titolare | Servono i contenitori e il riferimento della comunicazione (R1, R16). |
| D2 | Misurate le acque di ogni molitura (contalitri, livello della vasca) o basta la stima? | Titolare, Molitura | La misura prevale sulla stima (R8). |
| D3 | Che sistema di estrazione ha ogni linea? | Titolare | Senza, le acque non si stimano (R5). |
| D4 | Il programma ora fa così (R7): con più linee attive la linea la sceglie all'avvio chi avvia la molitura, ufficio o tablet; una partita prenotata su una linea disattivata dopo la prenotazione è trattata come se non fosse prenotata, e il dialogo dell'avvio chiede di sceglierle la linea. Va bene? Lavorate con più di una linea attiva, e chi avvia di solito la molitura? | Titolare | Senza linea, una partita non prenotata non stima le acque (R7). Prima nessuna pagina faceva scegliere la linea, poi la sceglieva solo l'ufficio. La scelta della linea è decisa dall'integratore il 30/12/2026 (scelta 68 del piano di ripresa); il numero delle linee è un dato del frantoio (piano di ripresa §8.2, n. 3). |
| D5 | 25 giorni vanno bene per l'avviso, prima del limite dei 30? | Titolare | È il valore iniziale (R20). |
| D6 | Dove vanno le acque: spandimento sui vostri terreni, su terreni di terzi, impianto di smaltimento? | Titolare | Per capire quali uscite servono davvero (V3). |
| D7 | Il programma ora fa così (R26): la giacenza iniziale delle acque la registra solo chi può rettificare, come quella della sansa; il calo invece anche l'ufficio. Va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 60 del piano di ripresa): il titolare può cambiarla. La modifica ha allineato la giacenza iniziale alla sansa. |
| D8 | Il programma ora fa così (R6, R29, R30): le acque di una molitura senza stima si registrano con «Misura di una molitura», scegliendo tra le moliture completate rimaste senza acque, le 50 più recenti. Va bene? Vi serve anche un elenco nella scheda, come quello della sansa? | Titolare, Ufficio | Oggi le moliture rimaste senza acque si vedono solo scegliendo «Misura di una molitura». |
| D9 | Il programma ora fa così (R32): l'ufficio storna da solo una misura sbagliata finché la molitura non è confermata nel registro SIAN; dopo serve chi può rettificare. Va bene? Chi corregge da voi una misura sbagliata? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 67 del piano di ripresa): il titolare può cambiarla. Prima l'ufficio registrava la misura ma non poteva correggerla. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/vegetation_water.py` (`create_container`, `update_container`, `on_milling_completed`, `on_milling_reopened`, `ratio_for`, `estimate_m3`, `record_movement`, `transfer`, `reverse_movement`, `check_timeline`, `ages`, `age_state`, `storage_limits`). Stime in `services/pomace.ESTIMATES`; linea da `ProcessingLine.for_batch` (`models.py:5311`): `MillingBatch.line` se c'è, altrimenti l'unica linea attiva. `MillingBatch.line` la scrive `services/queue._line` (riga 216, 7a072371 e dbfa16ff): il `line_id` di `set-status` all'avvio o al completamento (400 `invalid_processing_line`, 350761b5), altrimenti la linea dello slot della prenotazione se è attiva (402f2a1b, riga 224). «Avanza…»: `_start_queued` (riga 419, b6798dd8; vedi UC-MOL-04). UI (faffe590, 43c5eedb): `pages/queue/LineDialog.jsx` all'avvio di una partita `queued` con più di una linea attiva (`QueuePage.jsx:298-302`), linee da `useMillingLines` (`pages/queue/useQueueData.js:237`, con `queue.manage`: ufficio e tablet). Linea della prenotazione spenta (c393e93c, con 5a6747e2, 0c37b21f, fa5e57db): la prenotazione della partita porta `line_id` dello slot (`QueueTicketSerializer.get_booking`, `serializers.py:445`); `queueModel.keepsBookingLine(ticket, lines)` (`pages/queue/queueModel.js:94`: vero solo se la linea è tra le attive, o se il dato manca) decide in `LineDialog` (`:12-14`: senza, nessuna voce già scelta, «Non indicata» e `queue.board.line_booking_off` in `queue-line-booking-off`) e in `AdvanceDialog` (`:58`); 0b69df63 rilegge le linee attive prima dell'avvio (`reloadMillingLines`, `QueuePage.jsx:301`) e all'apertura di «Avanza…» (`:462`), e se la lettura fallisce tiene le precedenti. Test vitest `LineDialog.test.jsx`, `AdvanceDialog.test.jsx`, `queueModel.test.js`, `QueuePage.test.jsx`; E2E `tests/e2e/bookings.spec.js` PR-5 (ddfc34d8).
- Punto `AV_STORAGE_OVER_30_DAYS`: `services/spreading.detect_items`; soglia `AV_STORAGE_MAX_DAYS` 30 (migrazione `0091_g0_seed_pomace_codes_spreading.py`); `SpreadingRuleSet.storage_max_days` 30 nei due set seminati.
- Viste: `apps/backend/oilmill/views/pomace.py` (`vegetation-water/containers/`, `vegetation-water/movements/` con `[POMACE, WaterOpeningBalance]` alla riga 563 (la giacenza iniziale chiede `stock_adjustment_roles`, riga 43; acbc65d), `vegetation-water/transfers/`, `.../reverse/` con `[POMACE, WaterReversal]` (riga 590, e88818c8: `stock_adjustment_roles`, oppure `byproducts.pomace` per una `production` con `measured`, riga 52), `.../fir/`). Storno della misura dall'ufficio (e88818c8, scelta provvisoria dell'integratore): `vegetation_water.reverse_movement` (riga 508) blocca le righe SIAN della molitura (`lock_milling_sian_lines`, riga 233, dopo i punti di riconciliazione) e senza `has_policy_role(actor, "stock_adjustment_roles")` (`permissions.py:209`) rifiuta 403 `milling_sian_confirmed {movement_id, milling_batch_id}` se una è in `SIAN_SETTLED` (riga 60: `awaiting_second`, `confirmed`, `exported`, `accepted`, `accepted_with_errors`, `rejected`); testo del server da 402f2a1b. I movimenti portano `milling_sian_confirmed` (annotazione `sian_settled`, riga 228, in `_water_queryset`). UI (77506af7): `VegetationWaterTab.jsx:181` offre «Storna» con `stock.adjust`, oppure con `byproducts.pomace` per una misura senza `milling_sian_confirmed`; il 403 ricarica l'elenco (riga 69), testo `pomace.errors.milling_sian_confirmed`.
- Codici: 400 `fir_required`, `invalid_eer_code`, `invalid_comune_code`, `invalid_container`, `date_in_future` (una data futura, dal commit 6e8c1216, prima `invalid_date`); 409 `duplicate_code` (codice del contenitore già usato, dal commit 40d71018, prima 400), `stock_negative` (`at`, `day`, `shortfall_m3`), `container_inactive`, `container_in_use`, `milling_not_completed`, `use_source_action`, `already_reversed`; avvisi `container_over_volume`, `storage_notice_missing`, `water_estimate_missing`, `water_container_missing` (questi due solo nel log del completamento).
- Impostazioni: `AdminPolicy.av_storage_warning_days` (25, 1-365); `ProcessingLine.vegetation_water_m3_per_t`, `extraction_system`.
- UI: `apps/web-ui/src/features/pomace/VegetationWaterTab.jsx` (`WaterMovementModal` offre `opening_balance` solo con `stock.adjust`, 9db3df19; il tipo `production` è la «Misura di una molitura», con `milling_batch_id` scelto da `/quality/millings/?without_water_production=1&page_size=50` (riga 378, 7aad5b3b: le completate senza una produzione di acque non stornata, `vegetation_water.without_production` riga 239, aa2e0058; prima `?page_size=50` filtrato sulle completate, 2cd1dbf0); testo `pomace.water.milling_help` da 16012a0b; «Scarica il FIR», 982ab80f), `PomaceForms.jsx`. Titolo del punto `reconciliation.types.AV_STORAGE_OVER_30_DAYS` (de7e5678). Limite in `vegetation_water.storage_limits` (riga 562: minimo tra la soglia `AV_STORAGE_MAX_DAYS` e `storage_max_days` della versione in vigore).
- Test: `apps/backend/oilmill/tests/test_vegetation_water.py`; E2E `tests/e2e/pomace.spec.js` (WGS-4).
- Specifiche: `docs/specs/parere-ondata-g.md` §2.3 punti 1-3, §2.5, §2.6 (S-07, S-11, S-14). Domande esterne: documenti dello stoccaggio e codici EER (consulente ambientale).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R7 | `MillingBatch.line` non viene mai assegnata (nessuna vista, nessun servizio, l'admin è in sola lettura): con più linee attive `for_batch` restituisce None e nessuna molitura stima le acque. **In parte risolta in 7a072371 e dbfa16ff il 29/12/2026**: la molitura prende la linea della prenotazione della partita, o quella indicata con `line_id` nel cambio di stato (R7). Resta che nessuna pagina invia `line_id`: con più linee attive le partite senza prenotazione non stimano le acque. Da decidere con D4. **In parte risolta in faffe590 il 29/12/2026**: la coda chiede la linea all'avvio a chi ha `quality.read` (R7). Resta il tablet della molitura (`useMillingLines`, `pages/queue/useQueueData.js:188`), e con «Non indicata» la partita senza prenotazione resta senza linea. Da confermare con D4. **In parte risolta in 43c5eedb il 29/12/2026**: anche il tablet sceglie la linea (`useMillingLines` con `queue.manage`, `pages/queue/useQueueData.js:189`; R7). Resta che con «Non indicata» la partita senza prenotazione resta senza linea, e da 402f2a1b anche una partita prenotata su una linea disattivata (X7). Da confermare con D4. **In parte risolta in 94e7744e e a12f57bd il 30/12/2026** (R7): una lettura a mano durante la molitura, che con più linee attive chiede la linea, la dà alla molitura, e la stima al completamento (`on_milling_completed`, `ratio_for(ProcessingLine.for_batch(batch))`) la usa. Resta che una molitura senza letture a mano resta senza linea, e che una lettura dopo il completamento non rifà la stima. | Far scegliere la linea alla molitura (vedi UC-QUA-03 X1); da decidere con D4. |
| X2 | R6 | Gli avvisi `water_estimate_missing` e `water_container_missing` finiscono solo nel log del server: l'ufficio non sa che una molitura non ha caricato acque. **In parte risolta in 2cd1dbf0 il 29/12/2026**: le acque di una molitura senza stima si registrano con «Misura di una molitura» (R6, R29). Resta che gli avvisi finiscono ancora solo nel log (`services/pomace.py:377-381`) e l'elenco delle moliture non dice quali non hanno acque; si sceglie tra le ultime 50 avviate (R30). Da confermare con D8. Il server elenca le completate senza acque da aa2e0058 (`?without_water_production=1`), la pagina non lo usa; gli avvisi restano nel log (`services/pomace.py:380`). **In parte risolta in 7aad5b3b il 30/12/2026**: «Misura di una molitura» propone solo le moliture completate senza acque (R30). Resta che gli avvisi finiscono solo nel log (`logger.info`, `services/pomace.py:365` a a7df9405) e che la scheda non elenca le moliture senza acque fuori dal modulo, oltre le 50 più recenti; da confermare con D8. | Mostrarli nella scheda (moliture senza acque) o alla chiusura della molitura. |
| X3 | R10 | Lo storno di una misura lascia stornata anche la stima: la molitura resta a zero. | Ripristinare la stima o avvisare di registrare una nuova misura. |
| X4 | R26 | Giacenza iniziale e calo delle acque richiedono solo STAFF; la giacenza iniziale della sansa richiede `stock_adjustment_roles` (`views/pomace.py:299` contro `:625`). **In parte risolta in acbc65d il 29/12/2026** (interfaccia 9db3df19): la giacenza iniziale delle acque chiede `stock_adjustment_roles` come quella della sansa (`views/pomace.py:41`, `:538`; R26). Resta il calo, che registra anche l'ufficio; da confermare con D7. La domanda D10 di UC-SOT-02 resta aperta. Il calo lasciato anche all'ufficio è voluto (integratore, 29/12/2026): è un'operazione corrente, non una giacenza iniziale. Scelta provvisoria, confermata con D7. | Allineare; da decidere con D7. |
| X5 | R16 | L'avviso controlla solo il riferimento della comunicazione, non la data. | Valutare se basta. |
| X6 | R29, R30 | Da 7aad5b3b «Misura di una molitura» propone solo le moliture senza acque, ma la guida del campo dice ancora «Anche senza stima: la misura vale alla data della molitura e sostituisce la stima, se c'è.» (`pomace.water.milling_help`, `locales/it/pomace.json:325`, en uguale): nessuna molitura dell'elenco ha una stima da sostituire. Nato con 7aad5b3b. **Risolta in 16012a0b il 30/12/2026**: la guida dice «Le moliture completate senza acque registrate; la misura prende la data di fine molitura. Una stima si misura dalla sua riga.» (`locales/it/pomace.json:326`, en allineato). | Un testo come «Le moliture completate rimaste senza acque: la misura vale alla data della molitura.», in it ed en. |
| X7 | R7, D4 | Da 402f2a1b il server tratta una partita prenotata su una linea poi disattivata come senza prenotazione (`services/queue.py:223`), ma la finestra della linea propone ancora a ogni partita prenotata «Quella della prenotazione», già scelta (`pages/queue/LineDialog.jsx:11-12`, `:31-35`, testo `queue.board.line_booking`): con più linee attive, confermando, la molitura resta senza linea e le acque non si stimano, senza che nessuno lo veda. Nato con 402f2a1b. **Risolta in c393e93c il 30/12/2026** (con 5a6747e2, 0c37b21f, fa5e57db e 0b69df63): la prenotazione della partita dice la linea del suo orario; per una partita prenotata su una linea disattivata il dialogo dell'avvio non propone «Quella della prenotazione», non ha niente di già scelto e dice «La linea della prenotazione non è più attiva: scegli la linea.»; «Avanza…» la conta tra le partite senza prenotazione e chiede la linea; le linee attive si rileggono prima dell'avvio e all'apertura di «Avanza…» (R7). Resta che con «Non indicata» la partita resta senza linea e le acque non si stimano (X1, D4). | Non proporre «Quella della prenotazione» quando la linea della prenotazione non è più tra le attive, o dire che la partita resterà senza linea; da decidere con D4. |
