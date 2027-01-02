---
id: UC-QUA-02
titolo: Dichiarare l'olio «estratto a freddo»
area: Qualità e HACCP
attori: [Ufficio, Amministrazione, Titolare, Molitura]
revisori: [Titolare, Molitura]
stato: da revisionare
versione: 13
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-QUA-02 · Dichiarare l'olio «estratto a freddo»

## In breve
Le diciture «estratto a freddo» e «prima spremitura a freddo» si possono usare solo se l'olio è stato ottenuto sotto i 27 °C (Reg. UE 2022/2104 art. 10) e se il frantoio ha presentato la «Dichiarazione a freddo». Il gestionale raccoglie le temperature di ogni molitura, a mano o dalle sonde, decide se la molitura è «Idonea» e propone la dicitura sulla bozza SIAN della molitura.

## Chi lo fa e quando
- **Sonde** della linea: inviano le letture da sole.
- **Ufficio** (anche amministratori e titolare): scrive a mano le letture e ricalcola, nella pagina «Qualità», scheda «Moliture e temperature».
- **Amministrazione o Titolare**: registra la dichiarazione e le regole (Regole amministrative › Qualità) e le linee (scheda «Linee»).
- A ogni molitura; la dichiarazione una volta, finché l'impianto non cambia.

## Prima di iniziare
- La linea ha il «Sistema di estrazione» indicato (vedi [UC-QUA-03](UC-QUA-03-lotti-cartello-botte.md)).
- La «Dichiarazione a freddo» è stata presentata sul Portale dell'olio e la data è nelle regole.
- Le sonde, se ci sono, sono collegate (vedi [UC-ACC-05](../accesso/UC-ACC-05-dispositivi.md)).

## Come si svolge
1. Durante la molitura le sonde inviano le letture; oppure l'ufficio apre la molitura e registra la «Nuova lettura»: punto, giorno, ora, gradi e, per una molitura senza linea quando le linee attive sono più di una, la «Linea».
2. Al completamento il sistema guarda le letture tra avvio e completamento e decide: «Idonea» o «Non idonea», con i motivi.
3. Se la molitura è idonea, la bozza T0A o T0B della molitura riceve la dicitura ammessa dal sistema di estrazione.
4. L'ufficio, rivedendo la bozza, può togliere la dicitura (è facoltativa) ma non metterla se non è ammessa.
5. Una lettura arrivata o stornata dopo il completamento ricalcola l'idoneità; per altri cambi si preme «Ricalcola».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Lettura sbagliata | Si storna con il motivo: l'idoneità si ricalcola. |
| V2 | Linea a pressa | La dicitura ammessa è «Prima spremitura a freddo». |
| V3 | Il frantoio ritira la dichiarazione | Si scrive «Dichiarazione ritirata il»: da quel giorno nessuna molitura è idonea. |
| V4 | Olio «a freddo» travasato con olio che non lo è | La botte di arrivo perde la dicitura. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Pressa: solo «Prima spremitura a freddo». Centrifuga a due, tre o due fasi e mezzo, o percolamento: solo «Estratto a freddo». Mai entrambe. | Calcolo |
| R2 | Una molitura è «Idonea» se la linea ha il sistema indicato, la dichiarazione è valida il giorno del completamento, c'è almeno una lettura tra avvio e completamento e la più alta è sotto la soglia. | Calcolo |
| R3 | La soglia è 27,0 °C con confronto stretto: una lettura di 27,0 °C rende la molitura non idonea. | Calcolo |
| R4 | I punti di misura sono «Pasta in gramola», «Ingresso decanter», «Pressa», «Acqua di processo». Se «Punti di misura che contano» è vuoto, contano tutte le letture, acqua di processo compresa. | Calcolo · configurabile · scelta provvisoria |
| R5 | I motivi di una molitura non idonea sono: «Linea non indicata», «Sistema di estrazione della linea non indicato», «Manca la «Dichiarazione a freddo»», «Nessuna lettura di temperatura», «Temperatura massima non inferiore a 27 °C», «Soglia dei 27 °C non definita». | Registro |
| R6 | Con più linee attive, chi preme «Avvia molitura» nella «Coda», ufficio o tablet della molitura, vede «Su quale linea va la partita n. …?» e sceglie una delle linee attive in quel momento, oppure l'ultima voce: «Quella della prenotazione», già scelta, per una partita prenotata su una linea ancora attiva, o «Non indicata» per le altre. Per una partita prenotata su una linea disattivata dopo la prenotazione il dialogo dice «La linea della prenotazione non è più attiva: scegli la linea.» e non ha niente di già scelto. Senza una linea scelta vale quella dell'orario prenotato, se la partita viene da una prenotazione e quella linea è ancora attiva; altrimenti l'unica linea attiva del frantoio, che la molitura registra (R28). Con più linee attive una molitura avviata con «Non indicata», senza prenotazione o prenotata su una linea disattivata, non ha la linea ed è «Linea non indicata». Per «Avanza…» vale R26. | Automatico · cambiata il 30/12/2026 |
| R7 | La «Linea 1» iniziale non ha il sistema di estrazione: finché non si indica, nessuna molitura è idonea. | Automatico |
| R8 | Le letture a mano le registrano ufficio e amministratori, dalla pagina «Qualità»: gradi da −5 a 60 con un decimale, momento non futuro e non più vecchio di un anno. Il tablet della molitura no. | Permesso |
| R9 | Con più linee attive la lettura a mano di una molitura senza linea chiede la «Linea», da «Scegli la linea» tra le linee attive: senza, la lettura non parte. Senza linee attive il campo dice «Nessuna linea attiva: un amministratore la attiva nella scheda Linee.»; se le linee non si leggono, «Caricamento delle linee non riuscito.» con «Riprova». Non la chiede se la molitura ha già la linea o se il frantoio ha una sola linea attiva. | Blocco · cambiata il 30/12/2026 |
| R10 | Le letture delle sonde arrivano con un riferimento: lo stesso riferimento non si registra due volte; con valori diversi è un conflitto e la lettura già registrata non cambia. | Automatico |
| R11 | Una lettura della sonda senza molitura va all'unica molitura in corso su quella linea in quell'istante; se non ce n'è una sola, resta senza molitura e non conta. | Automatico |
| R12 | Una lettura fuori dalla durata della molitura si registra ma non conta. | Avviso |
| R13 | Le letture non si modificano: si stornano con un motivo da 10 a 300 caratteri. | Blocco |
| R14 | L'idoneità si calcola al completamento; riaprendo la molitura torna «Non valutata». | Automatico |
| R15 | Ogni lettura registrata o stornata dopo il completamento ricalcola l'idoneità. | Automatico |
| R16 | Un cambio della dichiarazione, dei punti di misura o della linea non ricalcola le moliture già completate: la scheda mostra «Con i dati di adesso sarebbe: …» e serve «Ricalcola» su ciascuna. | Automatico |
| R17 | Con «Menzione «a freddo» sulle bozze» su «Suggerita» la bozza T0A/T0B di una molitura idonea riceve la dicitura; con «Mai dal sistema» non la riceve mai. | Automatico · configurabile |
| R18 | La dicitura si toglie sempre; si mette solo se la molitura è idonea, la dichiarazione è valida, è coerente con il sistema della linea e l'olio non è lampante. | Blocco |
| R19 | Dopo un ricalcolo, una riga SIAN ancora in bozza prende la nuova dicitura; una riga confermata o inviata perde solo una dicitura non più ammessa. | Automatico |
| R20 | La dichiarazione (data di presentazione, riferimento, data di ritiro non precedente) la scrivono solo gli amministratori. | Permesso |
| R21 | Dal giorno del ritiro della dichiarazione nessuna molitura completata è idonea; quelle completate prima restano idonee. | Calcolo |
| R22 | Una linea creata, o con sistema o potenzialità cambiati, dopo la dichiarazione dà l'avviso «Impianto della linea cambiato dopo la dichiarazione a freddo». | Avviso |
| R23 | In botte la dicitura resta solo se tutto l'olio presente la ha: mescolare olio «a freddo» con altro la fa perdere («Il miscuglio perde la menzione «a freddo»»). Una botte svuotata riparte da zero. | Calcolo |
| R24 | Il ricalcolo di una molitura aggiorna la sua botte T0B, non le botti in cui il suo olio è già stato travasato. | Calcolo |
| R25 | La dicitura vale solo per l'extra vergine e il vergine. | Calcolo |
| R26 | Con «Avanza…» nella «Coda», una partita prenotata su una linea ancora attiva entra in molitura sulla linea della prenotazione. La linea che la molitura completata libera va alla prima delle altre partite avviate, se una partita prenotata non l'ha già presa; le successive, e la molitura completata che non ha una linea, prendono la «Linea» scelta in «Avanza…». Una partita prenotata su una linea disattivata conta tra le altre. Con più linee attive «Avanza…» la chiede, anche al tablet, quando decide qualcosa; con «Non indicata: nessuna linea registrata» quelle partite restano senza linea. | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R27 | Quando una lettura a mano indica la linea di una molitura che non ne ha, la molitura prende quella linea, una volta sola, e da lì la valutazione «a freddo» usa quella linea. Una lettura successiva su un'altra linea non la sposta; le letture delle sonde non la assegnano. La linea si sceglie nel modulo della lettura (R9). Una linea disattivata mentre il modulo era aperto resta sulla lettura, ma non passa alla molitura. | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R28 | Con una sola linea attiva la molitura registra quella linea all'avvio e al completamento: attivata poi una seconda linea, la molitura la tiene. Le moliture registrate prima senza linea la prendono una volta sola, con l'aggiornamento del programma, se il frantoio ha sempre avuto una sola linea; altrimenti restano come sono. | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |

## Esempio
| Linea | Dichiarazione | Letture (°C) | Esito |
|---|---|---|---|
| Centrifuga a tre fasi | presentata | 24,0 · 26,9 · 25,5 | Idonea: «Estratto a freddo» |
| Centrifuga a tre fasi | presentata | 24,0 · 27,0 | Non idonea: «Temperatura massima non inferiore a 27 °C» |
| Pressa | presentata | 25,0 | Idonea: «Prima spremitura a freddo» |
| Centrifuga | assente | 22,0 | Non idonea: «Manca la «Dichiarazione a freddo»» |
| Centrifuga | presentata | nessuna | Non idonea: «Nessuna lettura di temperatura» |

## Che cosa resta registrato
- Ogni lettura con linea, molitura, punto, istante, gradi, origine («A mano», «Sonda», «Importazione»), riferimento della sonda, storno.
- Sulla molitura: stato, temperatura massima, motivi.
- Nel «Registro attività»: ogni valutazione (completamento, lettura, ricalcolo, riapertura), letture e storni, cambi delle linee.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Menzione «a freddo» sulle bozze» (Regole amministrative › Qualità) | «Suggerita» | R17 |
| «Punti di misura che contano» (Regole amministrative › Qualità) | nessuno spuntato: tutte | R4 |
| «Dichiarazione a freddo presentata il», «Riferimento della dichiarazione», «Dichiarazione ritirata il» (Regole amministrative › Qualità) | vuoti | R2, R21 |
| Soglia «a freddo» (Regole amministrative › Conformità › «Soglie di legge») | 27,0 °C dal 24/11/2022 | R3 |
| «Sistema di estrazione» della linea (Qualità › «Linee») | non indicato | R1, R7 |

## Casi d'uso collegati
- [UC-QUA-03 · Lotti e cartello della botte](UC-QUA-03-lotti-cartello-botte.md): le linee e la dicitura sul cartello.
- [UC-SIA-02 · Rivedere, correggere e confermare le registrazioni](../sian/UC-SIA-02-rivedere-confermare.md): la dicitura sulla bozza T0A/T0B.
- [UC-MOL-04 · Registrare la molitura e l'olio prodotto](../molitura/UC-MOL-04-registrare-molitura.md): avvio e completamento.
- [UC-PRO-03 · Preparare e stampare le etichette](../prodotto/UC-PRO-03-etichette.md): la dicitura in etichetta.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Che sistema di estrazione ha ogni linea? | Titolare | Senza, nessuna molitura è idonea (R7). |
| D2 | Avete presentato la «Dichiarazione a freddo» sul Portale dell'olio? In che data? | Titolare | Senza, nessuna molitura è idonea (R2). |
| D3 | Avete sonde in gramola o nel decanter? Chi legge le temperature a mano, e dove le scrive? | Molitura | Oggi a mano scrive solo l'ufficio, non il tablet (R8). |
| D4 | Anche la temperatura dell'acqua di processo deve restare sotto i 27 °C? | Titolare, Molitura | Oggi contano tutte le letture (scelta provvisoria 16, R4). In pausa con l'ICQRF (piano di ripresa §8.1, n. 37). |
| D5 | Il programma ora fa così (R6, R9, R26): con più linee attive chi avvia la molitura dalla «Coda», ufficio o tablet, sceglie la linea, e «Avanza…» la chiede quando decide qualcosa; una molitura con «Non indicata» non è idonea finché una lettura a mano non ne indica la linea (R27, chiesta in D7). Va bene così? Per la partita prenotata che con «Avanza…» resta sulla linea della prenotazione rispondete a [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md) D9. | Titolare, Molitura | Decisa dall'integratore il 30/12/2026 (scelta 68 del piano di ripresa): il titolare può cambiarla. La modifica ha risposto alla domanda precedente: ora anche il tablet sceglie la linea. La linea della partita prenotata si chiede una volta sola, in UC-MOL-04. |
| D6 | Dopo un cambio della dichiarazione o della linea, volete che le moliture si ricalcolino da sole? | Titolare | Oggi serve «Ricalcola» su ognuna (R16). |
| D7 | Il programma ora fa così (R27, R9): una molitura avviata senza linea prende la linea della prima lettura a mano che la indica, e poi non la cambia più; le sonde non la assegnano. Va bene, o la linea deve sceglierla solo chi avvia la molitura? | Titolare, Molitura | Decisa dall'integratore il 30/12/2026 (scelta 82 del piano di ripresa): il titolare può cambiarla. |
| D8 | Il programma ora fa così (R28): con una sola linea attiva la molitura la registra, e le moliture già registrate senza linea la prendono se il frantoio ha sempre avuto una sola linea. Va bene, o le moliture vecchie devono restare senza linea finché qualcuno non la indica? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 76 del piano di ripresa): il titolare può cambiarla. La linea registrata decide il «a freddo» e la stima delle acque. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/quality_cold.py` (`flags_for_system`, `declaration_active`, `line_warnings`, `save_line`, `counted_points`, `window_readings`, `evaluate`, `on_milling_completed`, `on_milling_reopened`, `recompute`, `cold_spec`, `cold_flag_refusal`, `refresh_drafts`, `batch_at`, `_line` con 400 `line_required` alla riga 451, `parse_reading` (il momento con `quality_common.parse_moment`: 400 `date_in_future` nel futuro, da 6e8c1216, prima `invalid_date`), `record_reading`, `ingest`, `void_reading`, `tank_cold_state`, `cold_after_load`). Soglia `COLD_EXTRACTION_MAX_C` 27.0 (`migrations/0089_g0_seed_line_cold_quality_limits.py`, con la linea `L1` senza sistema).
- Linea della molitura: `ProcessingLine.for_batch` (`models.py:5318`: la linea della molitura, altrimenti l'unica attiva, altrimenti None). `MillingBatch.line` è scritta da `services/queue.transition` e `_start_queued` con `queue._line(ticket, line_id)` (`services/queue.py:216`, commit 7a07237 e dbfa16f): il `line_id` di `POST /api/v1/queue-tickets/{id}/set-status/` all'avvio o al completamento (400 `invalid_processing_line` se non attiva, dal commit 350761b5; prima `invalid_line`), altrimenti la linea di `ticket.booking.slot` se è attiva (commit 402f2a1b, `services/queue.py:224`), altrimenti l'unica linea attiva (`ProcessingLine.for_batch(None)`, 27dbc780), altrimenti None. `MillingBatchSerializer` la espone come `line {id, code, name}`. UI (commit faffe590): `QueuePage.move` (`pages/QueuePage.jsx:296`) apre `LineDialog` (`pages/queue/LineDialog.jsx`, `queue-line-dialog`, opzioni `queue-line-option-<id>` e `-default`) solo per una partita `queued` con più di una linea in `useMillingLines(user)` (`GET /processing-lines/?active=true`, con `queue.manage`, cioè anche per il tablet, dal commit 43c5eedb; `pages/queue/useQueueData.js:237`) e manda `line_id` nella stessa `set-status`; «Non indicata» o «Quella della prenotazione» non mandano nulla. Prenotazione su una linea spenta (c393e93c, con 5a6747e2, 0c37b21f, fa5e57db, 0b69df63): `booking.line_id` dello slot (`serializers.py:455`) e `queueModel.keepsBookingLine` (`pages/queue/queueModel.js:94`) in `LineDialog` (`:12-14`, nessuna voce già scelta e `queue.board.line_booking_off`) e in `AdvanceDialog` (`:58`); le linee attive si rileggono prima dell'avvio e all'apertura di «Avanza…» (`reloadMillingLines`, `pages/QueuePage.jsx:301`, `:462`). Avanzamento (commit 13623d1c, ebef8fd7): `queue.advance(..., line_id=None)` (`services/queue.py:463`) valida il `line_id` di `POST /api/v1/queue-tickets/advance-queue/` (400 `invalid_processing_line`, nulla scritto) e lo scrive sulla molitura completata che non ha linea. In `_start_queued` (`services/queue.py:419`, righe `:443-451`, commit b6798dd8) una partita con la linea di prenotazione attiva (`_line(ticket)`) mole su quella; la linea liberata va alla prima senza linea di prenotazione, salvo che una prenotata prima l'abbia presa (`given`); le altre prendono `line_id`. UI (commit eb99f2fb, b90fe83c, 8ebf3cd9, 1dc16017): `AdvanceDialog` (`pages/queue/AdvanceDialog.jsx:64`, `asksLine`: più di una linea e una molitura completata senza linea, partite senza prenotazione oltre quella che prende la linea liberata, avvii non noti, o una prenotata con una linea liberata) chiede `queue-advance-line`, con `queue.board.advance_line_freed` o `advance_line_completed` come aiuto e `advance_line_default` che non manda nulla; una linea rifiutata resta disabilitata; `QueuePage.confirmAdvance` (`pages/QueuePage.jsx:466`) manda `line_id`. Test `test_queue_service.py` (`test_the_partita_the_advance_starts_mills_on_the_line_the_completed_one_frees`, `test_the_advance_names_the_line_of_the_tablet_on_the_milling_it_starts_and_on_the_one_it_completes`). Il tablet legge le linee dal commit d462fbad (`ProcessingLineListView`, `capability("quality.policy", read=QUEUE_OPERATORS)`, solo `id`, `code`, `name` per chi non è STAFF), e dal commit 43c5eedb la UI le chiede anche per lui. Test `test_queue_service.py` (`test_a_partita_of_a_booking_mills_on_the_line_of_its_slot`, `test_with_two_lines_the_start_names_the_line_and_the_milling_keeps_it`, `test_without_a_line_named_two_active_lines_leave_the_milling_without_one`).
- Viste: `apps/backend/oilmill/views/quality.py` (`quality/millings/`, `.../evaluate/`, `quality/temperature-readings/`, `.../void/`, `quality/temperature-readings/ingest/` con `device_required("temperature")`). Sonde: `docs/ingest-contract.md` (token `OILMILL_TEMPERATURE_DEVICE_TOKEN`, massimo 500 letture per invio).
- SIAN: `services/sian/review.py` usa `cold_flag_refusal` (409 `cold_not_supported`, `cold_declaration_missing`, `cold_flag_system_mismatch`).
- UI: `apps/web-ui/src/features/quality/MillingsTab.jsx` (`readingBody(batchId, form, lineNeeded)`, con `line_id` quando la molitura non ha la linea, a12f57bd), `LinesTab.jsx`, `QualityPolicyPanel.jsx`; capability `quality.write` = STAFF.
- Test: `apps/backend/oilmill/tests/test_quality_cold.py`; E2E `tests/e2e/quality.spec.js` (Q-10).
- Specifiche: `docs/specs/parere-ondata-g.md` §1.2 «Estratto a freddo», §1.4, §1.5 (Q-10…Q-15). Domanda esterna Q-ICQRF-3 (punti di misura) e se la dicitura va anche su T12/M1 e TL.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R6, R9 | `MillingBatch.line` non viene mai assegnata: con più linee attive `for_batch` è None, ogni molitura è `line_missing` e la lettura a mano dalla UI è rifiutata con `line_required`. **In parte risolta in 7a07237 e dbfa16f il 29/12/2026**: la molitura registra la linea indicata all'avvio o al completamento, o quella della prenotazione (R6). Resta che nessuna pagina (coda, tablet) invia la linea e che `MillingsTab.readingBody` non ha `line_id`: con più linee attive una molitura senza prenotazione è ancora `line_missing` e la sua lettura a mano è rifiutata (R9). Inoltre l'unica linea attiva non si scrive: attivata una seconda linea, il ricalcolo di una molitura già completata la trova senza linea. **In parte risolta in faffe590 il 29/12/2026**: con più linee attive «Avvia molitura» della «Coda» chiede la linea e la invia come `line_id` (R6). Resta che la chiede solo a chi ha `quality.read` (STAFF, `useMillingLines` in `pages/queue/useQueueData.js:188`): il tablet non la vede, anche se d462fbad gli fa leggere codice e nome delle linee. Restano anche la lettura a mano senza `line_id` (R9) e l'unica linea attiva non scritta. **In parte risolta in ebef8fd7 il 30/12/2026**: con «Avanza…» la prima partita avviata prende la linea della molitura che si completa (R26). Resta che nessuna pagina manda la linea del tablet: `advance-queue` accetta `line_id` dal commit 13623d1c, ma `QueuePage.confirmAdvance` (`pages/QueuePage.jsx:451-454`) non lo invia; restano la lettura a mano senza `line_id` e l'unica linea attiva non scritta. **In parte risolta in eb99f2fb, b90fe83c, 8ebf3cd9 e 1dc16017 il 30/12/2026**: con più linee attive «Avanza…» chiede la linea, anche al tablet, e la manda come `line_id` (`pages/QueuePage.jsx:449-464`, R26). Il tablet sceglie la linea anche con «Avvia molitura» dal commit 43c5eedb, che era già nel rilascio precedente (`useMillingLines` con `queue.manage`, `pages/queue/useQueueData.js:189-190`, R6). Restano la lettura a mano senza `line_id` (`readingBody`, `features/quality/MillingsTab.jsx:21-25`, R9) e l'unica linea attiva non scritta. **In parte risolta in 94e7744e il 30/12/2026** (R27): una lettura a mano con la linea assegna quella linea alla molitura che non ne ha, una volta sola (`record_reading`, `milling_line_set` nell'audit `quality.reading_recorded`; `test_a_milling_without_a_line_takes_the_one_of_its_first_manual_reading`). Resta che il modulo non manda `line_id` (`readingBody`, `features/quality/MillingsTab.jsx:21-25`): con più linee attive la lettura a mano di una molitura senza linea è ancora rifiutata (R9), finché il seguito dell'interfaccia (checkpoint 11) non chiede la linea. Da confermare con D7. **Risolta per la lettura a mano in a12f57bd il 30/12/2026** (R9): il modulo chiede la «Linea» quando il dettaglio della molitura non ne ha, e la manda come `line_id` (`readingBody(batchId, form, lineNeeded)`, `features/quality/MillingsTab.jsx`; E2E Q-10b). Resta, come prima, l'unica linea attiva non scritta: `services/queue._line` lascia la linea vuota e `ProcessingLine.for_batch` usa l'unica linea attiva solo quando legge, quindi attivata una seconda linea una molitura già completata risulta senza linea al ricalcolo. **Risolta in 27dbc780 e 160ca962 il 30/12/2026** (R27, R28): `services/queue._line` restituisce `ProcessingLine.for_batch(None)`, l'unica linea attiva, e la molitura la registra all'avvio e al completamento; la migrazione dati 0159 la dà alle moliture senza linea se il frantoio ha avuto una sola linea (indietro: nulla). Una lettura su una linea disattivata nel frattempo non la passa più alla molitura (`reading.line.is_active`, `milling_line_set` falso). Da confermare con D8. | Far indicare la linea all'avvio della molitura (coda o tablet) e nel modulo della lettura; da decidere con D5. |
| X2 | R16 | Cambiare dichiarazione, `cold_temperature_points` o una linea non chiama `recompute` (piano-ripresa §6). | Ricalcolare le moliture della campagna non ancora inviate al salvataggio delle regole; da decidere con D6. |
| X3 | R8 | Il testo `haccp.temperatures.paste_help` dice «registrate in coda o dalle sonde», ma coda e tablet non registrano letture: `quality.write` è STAFF. **Risolta in 39ab7d5 il 29/12/2026**: il testo dice ora «Le letture delle moliture, in sola lettura.». Se il tablet della molitura debba registrare le letture resta da decidere con D3. | Correggere il testo, o dare la lettura al tablet se D3 lo chiede. |
| X4 | R24 | Il ricalcolo aggiorna solo la botte T0B della molitura (piano-ripresa §6). **Difetto noto, parere del 2/1, §7a**: difetto reale, priorità MEDIA (ALTA se la dicitura va in etichetta): i travasi e i lotti confezionati dopo tengono la dicitura anche quando la molitura risulta non idonea (`docs/specs/limiti-novembre-pareri.md` §7, specifica R7.1-R7.4). | Propagare ai travasi successivi, se serve. |
