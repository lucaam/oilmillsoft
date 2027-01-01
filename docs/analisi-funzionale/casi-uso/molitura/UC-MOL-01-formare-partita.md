---
id: UC-MOL-01
titolo: Formare la partita e metterla in coda
area: Coda e molitura
attori: [Ufficio, Molitura, Mulettista]
revisori: [Ufficio, Molitura, Titolare]
stato: da revisionare
versione: 8
aggiornato: 2026-12-31
codice: 26fd266a
---

# UC-MOL-01 · Formare la partita e metterla in coda

## In breve
La partita è l'insieme delle pesate di **un solo cliente** che si moliscono insieme. Il gestionale la forma dalle pesate validate, le dà un numero e la mette in fondo alla coda di molitura, con una scadenza. Finché è in coda, le pesate dello stesso cliente e dello stesso giorno che si accodano dopo entrano nella stessa partita; con «Accoda» nella «Coda» e dalla pagina «Pesate» si sceglie anche in quale partita in coda del cliente metterle, o se farne una nuova.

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
2. La scheda «Suggerimenti» elenca, dal più vecchio, un suggerimento per cliente e provenienza: codice e nome del cliente, numero di pesate, kg e scadenza. Sopra l'elenco dice «Accoda mette le pesate validate in una partita nuova o, se le Impostazioni lo permettono, chiede in quale partita del cliente in coda aggiungerle.»
3. Si preme «Accoda» sul suggerimento.
4. Se il cliente ha partite in coda che possono ricevere le pesate del suggerimento, si apre «In quale partita vanno le pesate di 123?»: si sceglie «Aggiungi alla partita n. N» oppure «Crea una partita nuova» e si conferma (R30). Con una partita scelta le pesate entrano lì e la pagina dice, per esempio, «3 pesate aggiunte alla partita n. 57».
5. Altrimenti il sistema crea la partita con tutte le pesate del suggerimento, le dà il numero e la mette in fondo alla corsia «In coda».

**Dalla pagina «Pesate»**
1. Su una pesata validata non ancora in coda si sceglie «Inserisci in coda».
2. Se il cliente ha partite in coda che possono ricevere la pesata, si apre «In quale partita va la pesata N?»: si sceglie «Aggiungi alla partita n. N» oppure «Crea una partita nuova» e si conferma (R27). Altrimenti il sistema crea una partita con quella sola pesata.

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
| V2 | Il cliente scarica altre olive quando la sua partita è già in coda | Le nuove pesate validate compaiono in un nuovo suggerimento. Con «Accoda» la pagina propone la sua partita in coda, già scelta se le pesate sono dello stesso giorno (R30); con l'accodamento automatico le pesate dello stesso giorno e della stessa provenienza entrano da sole nella sua partita (R22). La partita tiene numero e posto (R23). Le pesate di un altro giorno entrano nella sua partita solo se lo si sceglie, con «Accoda» o dalla pagina «Pesate» (R27, R30); arrivate quando la partita è già in molitura, fanno una partita nuova. |
| V3 | Due persone premono «Accoda» sullo stesso suggerimento | La seconda legge «Le pesate sono già nella partita n. N.»: non nasce una partita doppia. |
| V4 | Il tablet è senza rete | «Accoda» e «Inserimento manuale» restano sul dispositivo e partono al ritorno della rete; la card mostra «#—» finché non ha il numero (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). «Inserisci in coda» dalla pagina «Pesate» propone solo «Secondo le Impostazioni» o «Crea una partita nuova» (R29). «Rimuovi dalla coda» richiede la rete. |
| V5 | Il cliente si era prenotato e ha fatto il check-in | La prima partita del giorno in cui entrano le sue pesate, nuova o già in coda senza un'altra prenotazione, si collega alla prenotazione (vedi [UC-CON-05](../conferimento/UC-CON-05-prenotare-molitura.md) R27, R28); con «Priorità in coda» = «Ordine degli slot» può passare davanti (vedi [UC-CON-05](../conferimento/UC-CON-05-prenotare-molitura.md) R31). |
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
| R8 | «Inserisci in coda» dalla pagina «Pesate» mette la pesata nella partita scelta (R27) o, se il cliente non ha partite in coda che possano riceverla, in una partita nuova con quella sola pesata. | Automatico · cambiata il 29/12/2026 |
| R9 | Con «Accoda automaticamente le pesate validate» acceso, ogni pesata validata entra subito in coda con la regola di R22: tre pesate dello stesso cliente e dello stesso giorno fanno una sola partita, se la prima è ancora in coda quando arrivano le altre. Con «Pesate successive dello stesso cliente» su «Chiedi all'operatore» o «Sempre in una partita nuova» ogni pesata fa una partita nuova (R28). | Automatico · configurabile · cambiata il 29/12/2026 |
| R10 | Con l'accodamento automatico le pesate si aggiungono a una partita già in coda solo con la regola di R22: non si sceglie la partita, non si aggiungono pesate di un altro giorno e non si fa una partita nuova quando ce n'è una dello stesso giorno. Con «Accoda» nella «Coda» e dalla pagina «Pesate» si sceglie (R27, R30). | Blocco · cambiata il 30/12/2026 |
| R11 | Una nuova partita va in fondo alla coda e prende il numero successivo della campagna (vedi [UC-MOL-06](UC-MOL-06-campagna-numerazione.md)). | Automatico |
| R12 | La scadenza di molitura è l'ora della prima validazione tra le pesate della partita più i «Giorni di scadenza della molitura». Con 0 giorni non c'è scadenza. | Calcolo · configurabile |
| R13 | La scadenza si fissa quando la partita entra in coda e si ricalcola, con i giorni in vigore in quel momento, quando la partita riceve altre pesate o le perde con un annullamento. Cambiare i giorni non tocca le altre partite già in coda. | Automatico · cambiata il 29/12/2026 |
| R14 | La scadenza è solo un avviso: la card mostra «Scade il …», «Scade domani», «Scade oggi» o «Scaduta» e il filtro «Scadute» le raccoglie. Niente si blocca e nessuno riceve un avviso. | Avviso |
| R15 | Una partita scritta a mano ha solo cliente e kg (più di 0, al massimo due decimali): niente pesate, niente provenienza. | Calcolo |
| R16 | La scadenza di una partita scritta a mano si calcola dalle pesate validate del cliente non ancora in coda, che però non fanno parte della partita. Se il cliente non ne ha, la partita non ha scadenza. | Calcolo |
| R17 | Formano partite l'ufficio, gli amministratori, il titolare e il tablet della molitura. Il mulettista può solo «Inserisci in coda» dalla pagina «Pesate». | Permesso |
| R18 | Si toglie una partita dalla coda solo prima della molitura («In coda»), con conferma e con la rete. | Blocco |
| R19 | Una partita non si toglie dalla coda se ha olio registrato, addebiti, avvisi già mandati al cliente o righe già inviate al SIAN. Il messaggio dice il motivo. | Blocco |
| R20 | «Togli dalla coda» sulla pagina «Pesate» toglie dalla coda tutta la partita di quella pesata, non solo la pesata. | Automatico |
| R21 | Una partita rimessa in coda dopo l'annullamento della rimozione torna con il suo numero, se nessun'altra l'ha preso, e con le sole pesate ancora libere e validate. | Automatico |
| R22 | Una pesata che si accoda in automatico, all'arrivo di una prenotazione o senza una partita scelta («Secondo le Impostazioni» senza rete, R29) entra in una partita del cliente se questa è ancora «In coda», ha già una pesata dello stesso giorno con la stessa provenienza (R3), è della stessa campagna, ha gli addebiti aperti e nessuna riga nel registro SIAN. Se più partite vanno bene, entra nella prima in coda; più pesate insieme entrano solo se ognuna è dello stesso giorno di una pesata della partita. Altrimenti nasce una partita nuova. | Automatico · configurabile · cambiata il 30/12/2026 |
| R23 | La partita che riceve pesate tiene il suo numero e il suo posto in coda; i suoi kg diventano la somma di tutte le sue pesate. | Calcolo |
| R24 | Una partita scritta a mano, senza pesate, non riceve pesate: le pesate del cliente fanno una partita nuova. | Automatico |
| R25 | Dopo un'aggiunta la pagina dice «Pesata aggiunta alla partita n. N» (nella «Coda», con più pesate, «3 pesate aggiunte alla partita n. N»), e «Annulla» in alto propone «Togli dalla partita n. N»: toglie solo le pesate aggiunte, finché la partita è in coda, ha gli addebiti aperti e conserva almeno una delle pesate di prima. Se non ne conserva nessuna: «La partita resterebbe senza pesate: toglila dalla coda invece di annullare l'aggiunta.» | Automatico · cambiata il 29/12/2026 |
| R26 | Nel «Registro attività» l'aggiunta di pesate a una partita e il suo annullamento non si cancellano da soli. Compaiono come «Pesate aggiunte a una partita» («2 pesate aggiunte alla partita n. 57 (123)») e «Aggiunta di pesate annullata», e l'ufficio può annullare l'aggiunta anche da lì, alle condizioni di R25. | Registro · cambiata il 29/12/2026 |
| R27 | Su «Inserisci in coda», se il cliente ha partite «In coda» che possono ricevere la pesata (stessa provenienza e campagna, addebiti aperti, nessuna riga SIAN, almeno una pesata), la pagina chiede «In quale partita va la pesata N?»: «Aggiungi alla partita n. N» per ciascuna, con «In coda · pesate dello stesso giorno» o «In coda · pesate di un altro giorno», oppure «Crea una partita nuova» («Una partita a sé, molita separatamente.»). La partita dello stesso giorno è già scelta, salvo con «Chiedi all'operatore» (R28); senza una partita dello stesso giorno nessuna scelta è fatta in anticipo. | Conferma · configurabile |
| R28 | «Pesate successive dello stesso cliente» decide come le pesate entrano in una partita già in coda: con «Nella partita dello stesso giorno, da sole» (all'inizio) vale R22 e le pagine propongono la partita dello stesso giorno; con «Chiedi all'operatore» la pagina «Pesate» e «Accoda» nella «Coda» chiedono senza proporre nulla, mentre l'accodamento automatico fa una partita nuova; con «Sempre in una partita nuova» ogni accodamento fa una partita nuova e nessuna pagina chiede. La cambiano gli amministratori. | Automatico · configurabile · cambiata il 30/12/2026 |
| R29 | Senza rete la pagina «Pesate» non conosce le partite in coda: «Inserisci in coda» dice «Senza rete la partita la decide il server secondo le Impostazioni.» e propone «Secondo le Impostazioni» (già scelta) o «Crea una partita nuova». | Automatico |
| R30 | Su «Accoda» nella «Coda», se il cliente ha partite «In coda» che possono ricevere tutte le pesate del suggerimento (le condizioni di R27), la pagina chiede «In quale partita vanno le pesate di 123?», con il codice del cliente: «Aggiungi alla partita n. N» per ciascuna, con «In coda · pesate dello stesso giorno» o «In coda · pesate di un altro giorno», oppure «Crea una partita nuova». La partita dello stesso giorno è già scelta, salvo con «Chiedi all'operatore» (R28); senza una scelta la pagina dice «Scegli dove accodare le pesate.» e non si conferma. | Conferma · configurabile |

## Esempio
«Giorni di scadenza della molitura» = 4. Il cliente n. 123 ha due pesate validate il 10/11: la prima alle 9:15 (395,500 kg netti), la seconda alle 11:40 (280,250 kg netti).

| Momento | Che cosa succede |
|---|---|
| 10/11 ore 12:00 | «Accoda» crea la partita #57 con 675,75 kg (395,500 + 280,250) e scadenza 14/11 ore 9:15. |
| 10/11 ore 15:00 | Il cliente scarica un terzo carico (150,000 kg), validato alle 15:10: compare un nuovo suggerimento. «Accoda» chiede «In quale partita vanno le pesate di 123?» con «Aggiungi alla partita n. 57» già scelta («In coda · pesate dello stesso giorno»): confermando, il carico entra nella #57, che passa a 825,75 kg e tiene numero, posto e scadenza (R23, R30). Con l'accodamento automatico entrerebbe nella #57 da solo (R22). |
| 11/11 ore 9:00 | Un quarto carico dello stesso cliente, pesato l'11/11: con «Accoda», o con «Inserisci in coda» dalla pagina «Pesate», si sceglie tra «Aggiungi alla partita n. 57» («In coda · pesate di un altro giorno») e «Crea una partita nuova», senza una scelta già fatta (R27, R30). Con l'accodamento automatico fa una partita nuova, la #58, anche se la #57 è ancora in coda. |
| 14/11 ore 8:00 | La card della #57, se è ancora in coda, mostra «Scade oggi». |
| 14/11 ore 9:15 | La card mostra «Scaduta» e la partita entra nel filtro «Scadute». |

## Che cosa resta registrato
- La partita: numero, campagna, posizione in coda, cliente, pesate, kg, scadenza, prenotazione collegata.
- Nel «Registro attività»: l'inserimento in coda (con le pesate e se era automatico), la rimozione (numero, posizione, pesate, kg, scadenza) e i loro annullamenti. Queste voci si cancellano da sole dopo «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico; 400 giorni all'inizio; con 0 non si cancellano mai).
- Nel «Registro attività» anche l'aggiunta di pesate a una partita già in coda, con la partita prima e dopo, e il suo annullamento: queste voci non si cancellano da sole (R26).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Giorni di scadenza della molitura» (Impostazioni › Molitura e tempi attesi) | 4 | Scadenza della partita (R12) |
| «Accoda automaticamente le pesate validate» (Impostazioni › Coda, archivio e storico) | spento | Le pesate validate entrano in coda da sole (R9) |
| «Pesate successive dello stesso cliente» (Impostazioni › Coda, archivio e storico) | «Nella partita dello stesso giorno, da sole» | Come le pesate entrano in una partita già in coda (R9, R22, R27, R28) |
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
| D1 | Il programma ora fa così: con l'accodamento automatico le pesate dello stesso giorno e della stessa provenienza entrano da sole nella partita del cliente in coda (R10, R22); con «Accoda» nella «Coda» e con «Inserisci in coda» dalla pagina «Pesate» si sceglie «Aggiungi alla partita n. N», anche di un altro giorno, o «Crea una partita nuova», con la partita dello stesso giorno già proposta (R27, R30). Va bene? Vi serve anche un'azione per aggiungere pesate dalla card di una partita in coda? | Ufficio, Molitura, Titolare | Decisa dall'integratore il 30/12/2026 (scelta 29 del piano di ripresa): il titolare può cambiarla. Prima le pesate validate dopo l'accodamento formavano sempre una seconda partita; poi solo la pagina «Pesate» faceva scegliere. |
| D2 | Usate o volete usare l'accodamento automatico? Il programma ora mette nella stessa partita le pesate dello stesso cliente e dello stesso giorno (R9). Va bene? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 29 del piano di ripresa): il titolare può cambiarla. Prima creava una partita per ogni pesata. |
| D3 | 4 giorni dalla prima validazione è la scadenza giusta? Volete un avviso a qualcuno quando una partita scade? | Titolare | Oggi la scadenza è solo un'etichetta sulla card (R14). |
| D4 | In quali casi scrivete una partita a mano, senza pesate? | Ufficio | Non ha provenienza (R15) e la sua scadenza dipende da pesate che non ne fanno parte (R16). |
| D5 | Il mulettista deve poter mettere in coda le pesate? Il tablet della molitura deve poter scrivere partite a mano e toglierle dalla coda? | Titolare | Oggi possono (R17). |
| D6 | Quando usate «Togli dalla coda» su una pesata, vi aspettate che esca tutta la partita o solo quella pesata? | Ufficio | Oggi esce tutta la partita (R20). |
| D7 | Una partita scritta a mano, con i soli kg, deve poter ricevere le pesate del cliente registrate dopo? | Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 29 del piano di ripresa): il titolare può cambiarla. Oggi non le riceve (R24): le pesate fanno una partita nuova. |

<!-- tecnico -->
## Riferimenti tecnici
- Invarianti della partita: `apps/backend/oilmill/services/partita.py` (`create_partita`, `attach_weighings`, `_check`, `_check_group` con `group_identity`, `partita_group_key`, `total_kg`, KG = 0.01).
- Suggerimenti: `QueueTicketViewSet.suggestions` in `apps/backend/oilmill/views/queue.py` (`GET /api/v1/queue-tickets/suggestions/`, `SUGGESTIONS_LIMIT = 20`, raggruppati per `(customer, group_identity)` da 0ed5aac).
- Accodamento: `POST /api/v1/queue-tickets/enqueue-weighings/` → `services.queue.enqueue_request` (codici `already_enqueued`, `nothing_to_enqueue`, `mixed_groups`, `invalid_weighing_ids`, `invalid_target`); `POST /api/v1/queue-tickets/enqueue-customer/` → `enqueue_manual` (`POST /queue-tickets/` risponde 405 da bff052e); `POST /api/v1/weighings/{id}/enqueue/` (`WeighingViewSet.enqueue`, permesso `INTAKE`). Risposta 200 con `attached: true` quando le pesate entrano in una partita esistente, 201 per una partita nuova.
- Pesate successive (ab5a453): `AppConfiguration.partita_join_mode` (`same_day` | `ask` | `never`, `db_default` `same_day`, migrazione 0144 nel rilascio; in `AppConfigurationSerializer`; nella pagina «Impostazioni» da 532bbbce, `settings.partita_join_mode`, `settings.operational` = ADMINS; da c775b630 `GET /app-settings/` lo dà anche a tablet e forklift). Senza `target` (`target_from`: `"new"` o `target_ticket_id`) `enqueue_request` e `enqueue_automatic` usano `_automatic_partita` (solo con `same_day`: prima partita di `_open_partite` in ordine di `position` per cui `_same_day` vale per ogni pesata: stessa campagna, stesso `group_identity` della prima pesata, una pesata dello stesso `local_day`). `_join` → `_check_joinable` (409 `stale_status`, `charges_closed`, `sian_line_sent`, `partita_without_weighings`, `partita_other_campaign`) → `attach_weighings`, `milling_due_date` ricalcolata; evento `queue.weighings_attached` annullabile (`_detach`: `not_undoable` se le pesate aggiunte non ci sono più, da 59946c8f 409 `partita_would_be_empty` se la partita resterebbe senza le sue pesate). `POST /queue-tickets/{id}/attach-weighings/` (QUEUE_OPERATORS, `Idempotency-Key`). `WeighingSerializer.joinable_partite` (calcolato per pagina da `queue.joinable_partite`: `[{id, queue_number, status, same_day}]`, vuoto con `never`, `null` se la pesata non è accodabile); da 54eb4b4b anche ogni suggerimento ha `joinable_partite` (`queue.group_joinable`, le partite comuni a tutte le sue pesate). Lock: capienza, pesate, partita (`lock_capacity` anche in `validate(auto_enqueue)` e, da 8dd0c3c3, in `enqueue_manual`, perché la prenotazione che la partita prende può spostare le partite in attesa).
- UI della scelta (6d42907a, ffa40160): `WeighingsPage.enqueue` apre `pages/weighings/EnqueueTargetModal.jsx` se `joinable_partite` non è vuoto, o per l'ufficio sulle righe della copia locale (`data.savedAt`: `RULE` o `new`); `sendEnqueue` manda `target`/`target_ticket_id` con `offline/operations.enqueueTarget`, anche dall'outbox (`queue.enqueue_weighings`). Scelta iniziale: la partita `same_day`, nessuna con `joinMode === 'ask'`; `joinMode` viene da `usePartitaJoinMode(perms.manage)` (`useWeighingsData.js`), da 43c5eedb per chi accoda, mulettista compreso (`WeighingsPage.jsx:161`). Messaggi con `attached` (8d5b8906): `weighings_lifecycle.attached`/`undo_attach`, `QueuePage.afterEnqueue` con `queue.board.attached_one`/`_other` e `queue.undo_attach`; `queue.board.suggestions_hint` aggiornato (di nuovo in 66d3414f, per ogni valore di `partita_join_mode`). «Accoda» (43c5eedb): `QueuePage.enqueueSuggestion` apre lo stesso `EnqueueTargetModal.jsx` con `suggestion` quando `joinable_partite` del suggerimento non è vuoto (titolo `queue.board.enqueue_choice_title` con `customer_number`, `queue.board.enqueue_choose`, conferma `queue.board.enqueue`; `data-test-subj` `queue-suggestion-target-*`), poi manda `target`; `joinMode` da `usePartitaJoinMode(can(user, 'queue.manage'))`. Nessuna azione chiama `attach-weighings`. Da 01c71bd9 i testi italiani dicono «partita n. N» (`#N` resta solo sulle card della bacheca e sulla TV). `pages/AuditPage.jsx` ha da d9d398c8 `queue.weighings_attached` e `queue.undo.weighings_attached` tra i tipi, con etichette e descrizioni (`audit.events.queue_weighings_attached`), e `queue.weighings_attached` in `UNDOABLE_EVENTS`.
- UI: `apps/web-ui/src/pages/queue/AddToQueueFlyout.jsx` (da a7df9405 il «Riprova» dei suggerimenti è quello di `ui/ErrorAlert.jsx`, `queue-suggestions-retry`, e la chiave `queue.board.retry` non c'è più), `TicketCard.jsx` (menu `queue-card-menu`, solo icona con `queue.board.more_for`, 9d9a5b8a), `QueuePage.jsx` (`enqueueSuggestion`, `enqueueManual`, `remove`), `pages/WeighingsPage.jsx` (`enqueue` con `weighingIds: [weighing.id]`, `unqueue` su `/queue-tickets/{id}/remove/`), `pages/weighings/weighingModel.js` (`canEnqueue`, `canUnqueue`), `pages/queue/queueModel.js` (`dueState`).
- Automatico: `services/weighings.validate(auto_enqueue=…)` → `queue.enqueue_automatic(weighing.customer, [weighing])` (aggiunta con `_join(auto=True)` o `enqueue_weighings(auto=True)`); impostazione `AppConfiguration.auto_enqueue_validated_weighings` (default False).
- Scadenza: `services.queue.due_date_after`, `milling_due_date` (min di `validated_at or occurred_at`); `AppConfiguration.milling_due_days` default 4.
- Rimozione: `services.queue.remove` (`REMOVABLE`, codici `not_removable`, `has_oil`, `sian_line_sent`); uscita di una pesata: `services/weighings._leave_partita`.
- Conservazione del registro (ce8cc93b): `queue.enqueued`, `queue.removed`, `queue.undo.enqueued`, `queue.undo.removed` e `queue.undo.status_changed` sono tra i `TECHNICAL_EVENT_TYPES` di `oilmill/audit_retention.py` (`audit_history_days`, default 400); `queue.weighings_attached` e `queue.undo.weighings_attached` non ci sono, quindi sono regolatori: si cancellano solo a mano, oltre almeno 10 anni solari (`manage.py purge_regulatory_audit`, df7d0430).
- Prenotazione: `services/booking.on_partita_created`, chiamato da `enqueue_weighings`, `enqueue_manual` e, da 999d4cc3, da `_join` (la prenotazione arrivata oggi prende la partita che riceve le pesate se non ne ha una; `queue.weighings_attached` porta `booking_id`; `_detach` non la scollega), `_convert`, `AdminPolicy.booking_queue_priority` (default `none`). Con `slot_order` (8dd0c3c3) `_convert` mette la partita prenotata al posto della partita di `_slot_order_next` e sposta di un posto quelle da lì in poi con `queue.make_room`; `queue.enqueued` porta `shifted_positions`, che l'annullamento rimette con `queue.restore_positions` (da a12780c5 in `services/queue.py`; vedi [UC-CON-05](../conferimento/UC-CON-05-prenotare-molitura.md) R31).
- Test: `apps/backend/oilmill/tests/test_partita.py`, `test_queue_service.py`, `test_queue_conflicts.py`, `test_provenance.py`, `test_partita_closed_charges.py`, `test_oil_kg.py` (`partita_join_mode` letto dai ruoli, c775b630); `apps/web-ui/src/pages/__tests__/WeighingsPage.test.jsx`, `QueuePage.test.jsx`, `SettingsPage.test.jsx`, `AuditPage.test.jsx`; E2E `tests/e2e/queue-board.spec.js`, `queues.spec.js`, `offline-queue.spec.js`, `weighings-flow.spec.js`.
- Specifiche: `docs/specs/fase-2-ux-offline.md` §2.2 (flyout «Aggiungi partita»), `docs/specs/fase-2-funzioni-competitor.md` F2 (gruppi di provenienza); decisione «partita = N pesate di un solo cliente» in `docs/piano-ripresa.md` §4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R9 | L'accodamento automatico chiama `enqueue_weighings(customer, [weighing])` a ogni validazione: una partita per pesata, contro la decisione «partita = N pesate di un solo cliente». **Risolta in ab5a453 il 29/12/2026**: la pesata entra nella partita in coda del cliente che ha una pesata dello stesso giorno (R9, R22), come dice il parere di rilascio (punto 1); da confermare con D2. | Agganciare la pesata alla partita ancora in coda dello stesso cliente e gruppo, se esiste; da decidere con D2. |
| X2 | R10 | `services.partita.attach_weighings` esiste ed è testata, ma nessun endpoint né pagina la usa per le partite conto terzi (solo `purchases.attach_to_own_partita` per il conto proprio). **In parte risolta in ab5a453 il 29/12/2026**: `POST /queue-tickets/{id}/attach-weighings/` la espone, con annullamento, e l'accodamento accetta `target`/`target_ticket_id`. Resta che nessuna pagina li usa: niente «Aggiungi pesate» sulla card, niente scelta «Aggiungi alla partita #N» o «Nuova partita» su «Inserisci in coda» con `joinable_partite`, che il parere di rilascio (punto 1) chiede per l'accodamento manuale; `partita_join_mode` non è nella pagina «Impostazioni», e con `ask` nessuno chiede e nasce sempre una partita nuova. **In parte risolta in 6d42907a e 532bbbce il 29/12/2026**: «Inserisci in coda» nella pagina «Pesate» fa scegliere la partita (R27) e la regola è nelle Impostazioni (R28). Restano: nessuna azione «Aggiungi pesate» sulla card; «Accoda» nella «Coda» non usa i `joinable_partite` dei suggerimenti (54eb4b4b) e, con `ask`, fa una partita nuova senza chiedere. Da confermare con D1. **In parte risolta in 43c5eedb il 30/12/2026**: «Accoda» fa scegliere la partita con i `joinable_partite` del suggerimento, anche con `ask` (R30). Resta che la card di una partita in coda non ha «Aggiungi pesate»; da decidere con D1. | Un'azione «Aggiungi pesate» sulla card in coda; da decidere con D1. |
| X3 | R16 | `enqueue_manual` calcola `milling_due_date(free_weighings(customer))`: la scadenza viene da pesate che non sono nella partita. | Scadenza dalla creazione della partita, oppure nessuna; da decidere con D4. |
| X4 | R5 | Il server accoda anche pesate a mano non validate (`_eligible`: `is_validated or source == "manual"`, in `enqueue_request` con `weighing_ids` e in `POST /weighings/{id}/enqueue/`); la UI offre solo pesate validate e UC-CON-01 R19 dice che una pesata non validata non entra nei conteggi. Da ab5a453 vale anche per l'aggiunta a una partita esistente (`_queueable`, `_join`). | Richiedere sempre la validazione lato server. |
| X5 | R20 | «Togli dalla coda» sulla riga di una pesata rimuove l'intera partita: l'etichetta non lo dice (la conferma sì). | Rinominarla «Togli la partita dalla coda», o farla agire sulla sola pesata; da decidere con D6. |
| X6 | V6 | `_leave_partita` elimina la partita rimasta senza pesate senza controllare `sian_operations` (lo fa `remove`, 409 `sian_line_sent`): una partita rimessa in coda con una riga SIAN già inviata (possibile con `oil_edit_lock=delivery` e T0A) darebbe un errore 500 (`ProtectedError`). | Stesso controllo di `remove` in `_leave_partita`. |
| X7 | R19 | Il blocco SIAN di `remove` (`services/queue.py:901`) guarda qualsiasi riga della partita, ma il messaggio parla di righe «già inviate». Nei fatti coincide: alla riapertura `drop_unsent_for_ticket` cancella le bozze mai inviate, e restano solo righe esportate, accettate, respinte o con un invio o un inserimento manuale. | Nessuna urgenza; il messaggio può citare anche le righe esportate o respinte. |
| X8 | R22, R25 | Problema nuovo del rilascio: i testi della pagina non dicono che le pesate possono entrare in una partita già in coda. «Accoda crea una partita con tutte le pesate validate del cliente.» (`queue.board.suggestions_hint`, `locales/it/queue.json:84`) e l'annullamento «Annulla l'inserimento della partita #N» (`queue.undo_enqueue`, `:160`) valgono anche quando le pesate sono state aggiunte alla #N e l'annullamento toglie solo quelle; per la pagina «Pesate» vedi [UC-CON-02](../conferimento/UC-CON-02-validare-correggere-pesata.md) X11. **Risolta in 8d5b8906 il 29/12/2026**: «Pesata aggiunta alla partita #N» (o «N pesate aggiunte…»), «Togli dalla partita #N» e il testo dei suggerimenti «Accoda mette le pesate validate del cliente in una partita nuova, o nella sua partita in coda dello stesso giorno.» (R25). Dal 30/12/2026 (66d3414f) il testo dei suggerimenti vale anche per «Chiedi all'operatore» e «Sempre in una partita nuova»: «Accoda mette le pesate validate in una partita nuova o, se le Impostazioni lo permettono, chiede in quale partita del cliente in coda aggiungerle.» | Con `attached` nella risposta: «Pesate aggiunte alla partita #N» e «Togli le pesate aggiunte alla partita #N»; aggiornare il testo dei suggerimenti. |
| X9 | R26 | Problema nuovo del rilascio: `queue.weighings_attached` e `queue.undo.weighings_attached` non hanno un'etichetta in `locales/it/audit.json`, mancano dai tipi del filtro e da `UNDOABLE_EVENTS` di `pages/AuditPage.jsx:110`: il «Registro attività» le mostra con il nome tecnico e non offre l'annullamento, che il server ammette (`services/queue.py:57`). **Risolta in d9d398c8 il 29/12/2026** (R26). | Etichetta, descrizione (partita, pesate) e annullamento come per `queue.enqueued`. |
| X10 | R27, R28 | Problema nuovo del rilascio: c775b630 dà `partita_join_mode` anche al mulettista, ma `WeighingsPage` lo legge solo per l'ufficio (`usePartitaJoinMode(perms.price)`, `pages/WeighingsPage.jsx:160`): con «Chiedi all'operatore» il mulettista trova già scelta la partita dello stesso giorno, come con «Nella partita dello stesso giorno, da sole». **Risolta in 43c5eedb il 30/12/2026**: la pagina «Pesate» legge la regola per chi accoda (`perms.manage`), la «Coda» per chi la gestisce (`queue.manage`). | Leggere `partita_join_mode` per chi accoda (`weighings.manage`), non solo per chi vede i prezzi. |
| X11 | R26 | Problema nuovo del rilascio: da 4bfc2cdf `queue.undo.weighings_attached` porta numero e campagna della partita (`queue_number`, `campaign`, anche su quelli già scritti con la migrazione 0156), ma il «Registro attività» la descrive ancora con l'id del database: «Tolte dal ticket #812 le 2 pesate aggiunte» (`describeAuditEvent` legge `payload.ticket_id`, `pages/AuditPage.jsx:160-161`; testo `audit.events.queue_undo_weighings_attached_*`, `locales/it/audit.json:371-372`). Lo stesso per gli altri annullamenti della coda: vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md) X10. **Risolta in 5debce8b il 30/12/2026**: «Tolte dalla partita n. 57 le 2 pesate aggiunte»; per una partita rimossa il numero viene da un'altra sua voce (702658f0) oppure la voce dice «Tolte da una partita rimossa le 2 pesate aggiunte» (a863ee39). | Leggere `queue_number` e dire «partita n. 57», come `queue.weighings_attached`. |
