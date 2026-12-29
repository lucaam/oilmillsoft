---
id: UC-MOL-01
titolo: Formare la partita e metterla in coda
area: Coda e molitura
attori: [Ufficio, Molitura, Mulettista]
revisori: [Ufficio, Molitura, Titolare]
stato: da revisionare
versione: 2
aggiornato: 2026-12-29
codice: 0e683540
---

# UC-MOL-01 · Formare la partita e metterla in coda

## In breve
La partita è l'insieme delle pesate di **un solo cliente** che si moliscono insieme. Il gestionale la forma dalle pesate validate, le dà un numero e la mette in fondo alla coda di molitura, con una scadenza.

Una partita si può anche scrivere a mano, con i soli kg, per olive pesate altrove. Finché non è in molitura, la partita si può togliere dalla coda.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare) e **Molitura** (tablet della coda): dalla pagina «Coda», con «Aggiungi partita».
- **Ufficio** e **Mulettista**: dalla pagina «Pesate», una pesata alla volta, con «Inserisci in coda».
- **Il sistema da solo**, se è acceso «Accoda automaticamente le pesate validate».
- Durante tutta la campagna, dopo la validazione delle pesate del cliente.

## Prima di iniziare
- Le pesate devono essere validate e avere il cliente (vedi [UC-CON-02](../conferimento/UC-CON-02-validare-correggere-pesata.md)).
- Le pesate devono essere conto terzi: quelle conto proprio formano le partite del frantoio (vedi [UC-PRP-02](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md)).
- La provenienza delle pesate (biologico, DOP/IGP) deve essere giusta (vedi [UC-CON-03](../conferimento/UC-CON-03-provenienza.md)): decide quali pesate possono stare insieme.

## Come si svolge
**Dai suggerimenti (percorso normale)**
1. In «Coda» si apre «Aggiungi partita (N)»: N è il numero di suggerimenti.
2. La scheda «Suggerimenti» elenca, dal più vecchio, un suggerimento per cliente e provenienza: codice e nome del cliente, numero di pesate, kg e scadenza.
3. Si preme «Accoda» sul suggerimento.
4. Il sistema crea la partita con tutte le pesate del suggerimento, le dà il numero e la mette in fondo alla corsia «In coda».

**Dalla pagina «Pesate»**
1. Su una pesata validata non ancora in coda si sceglie «Inserisci in coda».
2. Il sistema crea una partita con quella sola pesata.

**Partita scritta a mano**
1. In «Aggiungi partita» si apre la scheda «Inserimento manuale».
2. Si sceglie il cliente e si scrivono i «Kg olive».
3. Il sistema crea una partita senza pesate, con quei kg.

**Togliere una partita dalla coda**
1. Sulla card della partita si apre il menu ⋯ delle altre azioni, si sceglie «Rimuovi dalla coda» e si conferma «Togliere questa partita dalla coda?».
2. La partita sparisce; le sue pesate tornano tra i suggerimenti.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il cliente ha pesate biologiche e convenzionali, o DOP/IGP e altre | Compaiono due suggerimenti, uno per provenienza: diventano due partite. |
| V2 | Il cliente scarica altre olive quando la sua partita è già in coda | Le nuove pesate validate formano un nuovo suggerimento e quindi una seconda partita (R10). |
| V3 | Due persone premono «Accoda» sullo stesso suggerimento | La seconda legge «Le pesate sono già nella partita #N.»: non nasce una partita doppia. |
| V4 | Il tablet è senza rete | «Accoda» e «Inserimento manuale» restano sul dispositivo e partono al ritorno della rete; la card mostra «#—» finché non ha il numero (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). «Rimuovi dalla coda» richiede la rete. |
| V5 | Il cliente si era prenotato e ha fatto il check-in | La sua prima partita del giorno si collega alla prenotazione (vedi [UC-CON-05](../conferimento/UC-CON-05-prenotare-molitura.md)); con «Priorità in coda» = «Ordine degli slot» può passare davanti. |
| V6 | Si vuole togliere **una** pesata da una partita in coda | Si annulla la validazione della pesata o la si elimina (vedi [UC-CON-02](../conferimento/UC-CON-02-validare-correggere-pesata.md)): la pesata esce e i kg si ricalcolano. Se era l'ultima, la partita sparisce dalla coda. |
| V7 | Ci si accorge subito di aver accodato o rimosso per errore | «Annulla» in alto riporta la situazione di prima (vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Una partita contiene pesate di un solo cliente. | Blocco |
| R2 | Una pesata sta al massimo in una partita. | Blocco |
| R3 | Una partita non mescola olive biologiche e convenzionali, né olive DOP/IGP con altre o con un'altra denominazione. Messaggio: «Le pesate del cliente hanno provenienze diverse (biologico, DOP/IGP): indica il gruppo da accodare.» | Blocco |
| R4 | I kg di olive della partita sono la somma dei netti delle sue pesate, arrotondata al centesimo di kg. | Calcolo |
| R5 | I suggerimenti contengono solo pesate validate, con cliente, conto terzi e non ancora in una partita. | Automatico |
| R6 | I suggerimenti sono in ordine di prima validazione, dal più vecchio, e se ne mostrano al massimo 20. | Automatico |
| R7 | «Accoda» mette in partita le pesate del suggerimento; quelle che nel frattempo sono state invalidate, eliminate o accodate altrove vengono saltate senza avviso. | Automatico |
| R8 | «Inserisci in coda» dalla pagina «Pesate» crea una partita con una sola pesata. | Automatico |
| R9 | Con «Accoda automaticamente le pesate validate» acceso, ogni pesata validata diventa subito una partita a sé: tre pesate dello stesso cliente fanno tre partite. | Automatico · configurabile |
| R10 | A una partita già in coda non si possono aggiungere pesate: bisogna toglierla dalla coda e accodare tutte le pesate insieme. | Blocco |
| R11 | Una nuova partita va in fondo alla coda e prende il numero successivo della campagna (vedi [UC-MOL-06](UC-MOL-06-campagna-numerazione.md)). | Automatico |
| R12 | La scadenza di molitura è l'ora della prima validazione tra le pesate della partita più i «Giorni di scadenza della molitura». Con 0 giorni non c'è scadenza. | Calcolo · configurabile |
| R13 | La scadenza si fissa quando la partita entra in coda: cambiare i giorni dopo non tocca le partite già in coda. | Automatico |
| R14 | La scadenza è solo un avviso: la card mostra «Scade il …», «Scade domani», «Scade oggi» o «Scaduta» e il filtro «Scadute» le raccoglie. Niente si blocca e nessuno riceve un avviso. | Avviso |
| R15 | Una partita scritta a mano ha solo cliente e kg (più di 0, al massimo due decimali): niente pesate, niente provenienza. | Calcolo |
| R16 | La scadenza di una partita scritta a mano si calcola dalle pesate validate del cliente non ancora in coda, che però non fanno parte della partita. Se il cliente non ne ha, la partita non ha scadenza. | Calcolo |
| R17 | Formano partite l'ufficio, gli amministratori, il titolare e il tablet della molitura. Il mulettista può solo «Inserisci in coda» dalla pagina «Pesate». | Permesso |
| R18 | Si toglie una partita dalla coda solo prima della molitura («In coda»), con conferma e con la rete. | Blocco |
| R19 | Una partita non si toglie dalla coda se ha olio registrato, addebiti, avvisi già mandati al cliente o righe già inviate al SIAN. Il messaggio dice il motivo. | Blocco |
| R20 | «Togli dalla coda» sulla pagina «Pesate» toglie dalla coda tutta la partita di quella pesata, non solo la pesata. | Automatico |
| R21 | Una partita rimessa in coda dopo l'annullamento della rimozione torna con il suo numero, se nessun'altra l'ha preso, e con le sole pesate ancora libere e validate. | Automatico |

## Esempio
«Giorni di scadenza della molitura» = 4. Il cliente n. 123 ha due pesate validate il 10/11: la prima alle 9:15 (395,500 kg netti), la seconda alle 11:40 (280,250 kg netti).

| Momento | Che cosa succede |
|---|---|
| 10/11 ore 12:00 | «Accoda» crea la partita #57 con 675,75 kg (395,500 + 280,250) e scadenza 14/11 ore 9:15. |
| 10/11 ore 15:00 | Il cliente scarica un terzo carico (150,000 kg), validato alle 15:10: compare un nuovo suggerimento, non va nella #57 (R10). |
| 14/11 ore 8:00 | La card della #57, se è ancora in coda, mostra «Scade oggi». |
| 14/11 ore 9:15 | La card mostra «Scaduta» e la partita entra nel filtro «Scadute». |

## Che cosa resta registrato
- La partita: numero, campagna, posizione in coda, cliente, pesate, kg, scadenza, prenotazione collegata.
- Nel «Registro attività»: l'inserimento in coda (con le pesate e se era automatico), la rimozione (numero, posizione, pesate, kg, scadenza) e i loro annullamenti. Queste voci si cancellano da sole dopo «Conservazione dello storico azioni» (Impostazioni › Coda, archivio e storico; 400 giorni all'inizio; con 0 non si cancellano mai).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Giorni di scadenza della molitura» (Impostazioni › Molitura e tempi attesi) | 4 | Scadenza della partita (R12) |
| «Accoda automaticamente le pesate validate» (Impostazioni › Coda, archivio e storico) | spento | Una partita per ogni pesata validata (R9) |
| «Priorità in coda» (Regole amministrative › Prenotazioni) | «Ordine di arrivo» | Posizione delle partite prenotate (V5) |

## Casi d'uso collegati
- [UC-CON-02 · Validare, correggere o eliminare una pesata](../conferimento/UC-CON-02-validare-correggere-pesata.md): il passo prima; togliere una pesata da una partita.
- [UC-CON-03 · Indicare la provenienza delle olive](../conferimento/UC-CON-03-provenienza.md): decide i gruppi di R3.
- [UC-MOL-02 · Gestire la coda di molitura](UC-MOL-02-gestire-coda.md): il passo dopo; l'annullamento.
- [UC-MOL-06 · Campagna e numerazione](UC-MOL-06-campagna-numerazione.md): il numero della partita.
- [UC-CON-05 · Prenotare la molitura](../conferimento/UC-CON-05-prenotare-molitura.md): la prenotazione collegata.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quando un cliente scarica più carichi nella giornata, li molite in una sola partita? Volete poter aggiungere pesate a una partita già in coda? | Ufficio, Molitura, Titolare | Oggi le pesate validate dopo l'accodamento formano una seconda partita (V2, R10). |
| D2 | Usate o volete usare l'accodamento automatico? Deve raccogliere in una partita le pesate dello stesso cliente? | Titolare, Ufficio | Oggi crea una partita per ogni pesata (R9), mentre la partita dovrebbe raccogliere tutte le pesate del cliente. |
| D3 | 4 giorni dalla prima validazione è la scadenza giusta? Volete un avviso a qualcuno quando una partita scade? | Titolare | Oggi la scadenza è solo un'etichetta sulla card (R14). |
| D4 | In quali casi scrivete una partita a mano, senza pesate? | Ufficio | Non ha provenienza (R15) e la sua scadenza dipende da pesate che non ne fanno parte (R16). |
| D5 | Il mulettista deve poter mettere in coda le pesate? Il tablet della molitura deve poter scrivere partite a mano e toglierle dalla coda? | Titolare | Oggi possono (R17). |
| D6 | Quando usate «Togli dalla coda» su una pesata, vi aspettate che esca tutta la partita o solo quella pesata? | Ufficio | Oggi esce tutta la partita (R20). |

<!-- tecnico -->
## Riferimenti tecnici
- Invarianti della partita: `apps/backend/oilmill/services/partita.py` (`create_partita`, `_check`, `_check_group`, `partita_group_key`, `total_kg`, KG = 0.01).
- Suggerimenti: `QueueTicketViewSet.suggestions` in `apps/backend/oilmill/views/queue.py` (`GET /api/v1/queue-tickets/suggestions/`, `SUGGESTIONS_LIMIT = 20`, raggruppati per `(customer, partita_group_key)`).
- Accodamento: `POST /api/v1/queue-tickets/enqueue-weighings/` → `services.queue.enqueue_request` → `enqueue_weighings` (codici `already_enqueued`, `nothing_to_enqueue`, `mixed_groups`, `invalid_weighing_ids`); `POST /api/v1/queue-tickets/enqueue-customer/` (e `POST /queue-tickets/`) → `enqueue_manual`; `POST /api/v1/weighings/{id}/enqueue/` (`WeighingViewSet.enqueue`, permesso `INTAKE`).
- UI: `apps/web-ui/src/pages/queue/AddToQueueFlyout.jsx`, `TicketCard.jsx` (menu `queue-card-menu`, solo icona con `queue.board.more_for`, 9d9a5b8a), `QueuePage.jsx` (`enqueueSuggestion`, `enqueueManual`, `remove`), `pages/WeighingsPage.jsx` (`enqueue` con `weighingIds: [weighing.id]`, `unqueue` su `/queue-tickets/{id}/remove/`), `pages/weighings/weighingModel.js` (`canEnqueue`, `canUnqueue`), `pages/queue/queueModel.js` (`dueState`).
- Automatico: `services/weighings.validate(auto_enqueue=…)` → `enqueue_weighings(weighing.customer, [weighing], auto=True)`; impostazione `AppConfiguration.auto_enqueue_validated_weighings` (default False).
- Scadenza: `services.queue.due_date_after`, `milling_due_date` (min di `validated_at or occurred_at`); `AppConfiguration.milling_due_days` default 4.
- Rimozione: `services.queue.remove` (`REMOVABLE`, codici `not_removable`, `has_oil`, `sian_line_sent`); uscita di una pesata: `services/weighings._leave_partita`.
- Conservazione del registro (ce8cc93b): `queue.enqueued`, `queue.removed` e `queue.undo.*` sono tra i `TECHNICAL_EVENT_TYPES` di `oilmill/audit_retention.py` (`audit_history_days`, default 400).
- Prenotazione: `services/booking.on_partita_created`, `_convert`, `AdminPolicy.booking_queue_priority` (default `none`).
- Test: `apps/backend/oilmill/tests/test_partita.py`, `test_queue_service.py`, `test_queue_conflicts.py`, `test_provenance.py`, `test_wave_d_fixes.py`; E2E `tests/e2e/queue-board.spec.js`, `queues.spec.js`, `offline-queue.spec.js`, `weighings-flow.spec.js`.
- Specifiche: `docs/specs/fase-2-ux-offline.md` §2.2 (flyout «Aggiungi partita»), `docs/specs/fase-2-funzioni-competitor.md` F2 (gruppi di provenienza); decisione «partita = N pesate di un solo cliente» in `docs/piano-ripresa.md` §4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R9 | L'accodamento automatico chiama `enqueue_weighings(customer, [weighing])` a ogni validazione: una partita per pesata, contro la decisione «partita = N pesate di un solo cliente». | Agganciare la pesata alla partita ancora in coda dello stesso cliente e gruppo, se esiste; da decidere con D2. |
| X2 | R10 | `services.partita.attach_weighings` esiste ed è testata, ma nessun endpoint né pagina la usa per le partite conto terzi (solo `purchases.attach_to_own_partita` per il conto proprio). | Un'azione «Aggiungi pesate» sulla card in coda; da decidere con D1. |
| X3 | R16 | `enqueue_manual` calcola `milling_due_date(free_weighings(customer))`: la scadenza viene da pesate che non sono nella partita. | Scadenza dalla creazione della partita, oppure nessuna; da decidere con D4. |
| X4 | R5 | Il server accoda anche pesate a mano non validate (`_eligible`: `is_validated or source == "manual"`, in `enqueue_request` con `weighing_ids` e in `POST /weighings/{id}/enqueue/`); la UI offre solo pesate validate e UC-CON-01 R19 dice che una pesata non validata non entra nei conteggi. | Richiedere sempre la validazione lato server. |
| X5 | R20 | «Togli dalla coda» sulla riga di una pesata rimuove l'intera partita: l'etichetta non lo dice (la conferma sì). | Rinominarla «Togli la partita dalla coda», o farla agire sulla sola pesata; da decidere con D6. |
| X6 | V6 | `_leave_partita` elimina la partita rimasta senza pesate senza controllare `sian_operations` (lo fa `remove`, 409 `sian_line_sent`): una partita rimessa in coda con una riga SIAN già inviata (possibile con `oil_edit_lock=delivery` e T0A) darebbe un errore 500 (`ProtectedError`). | Stesso controllo di `remove` in `_leave_partita`. |
| X7 | R19 | Il blocco SIAN di `remove` (`services/queue.py:786`) guarda qualsiasi riga della partita, ma il messaggio parla di righe «già inviate». Nei fatti coincide: alla riapertura `drop_unsent_for_ticket` cancella le bozze mai inviate, e restano solo righe esportate, accettate, respinte o con un invio o un inserimento manuale. | Nessuna urgenza; il messaggio può citare anche le righe esportate o respinte. |
