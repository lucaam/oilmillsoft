---
id: UC-CON-05
titolo: Prenotare la molitura
area: Conferimento e pesate
attori: [Ufficio, Molitura, Amministrazione, Titolare]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 12
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CON-05 · Prenotare la molitura

## In breve
Il frantoio può dare appuntamenti per la molitura: ogni linea ha un calendario diviso in fasce orarie, ognuna con una capienza in kg. L'ufficio registra le prenotazioni, per esempio al telefono, le conferma o le annulla. Quando il cliente arriva, l'ufficio o il tablet della molitura registrano l'arrivo e la prenotazione si collega alla partita in coda.

Questo caso d'uso descrive il lavoro dell'ufficio. La prenotazione fatta dal cliente sulla pagina pubblica è in [UC-CON-06](UC-CON-06-prenotazione-online.md).

## Chi lo fa e quando
- **Titolare e amministrazione**: decidono le regole (Regole amministrative › Prenotazioni), prima della campagna.
- **Ufficio**: prepara calendari e chiusure, registra, conferma e annulla le prenotazioni, durante la campagna.
- **Molitura** (tablet): vede le prenotazioni del giorno e registra gli arrivi.

## Prima di iniziare
- La linea ha la capacità in t/8 h nella sua scheda (pagina «Qualità»).
- Il calendario della linea è creato e «Attivo» (pagina «Prenotazioni», scheda «Calendari»).
- Per collegare l'arrivo a un cliente, il cliente è in anagrafica ([UC-CLI-01](../clienti/UC-CLI-01-registrare-cliente.md)).

## Come si svolge
1. In «Prenotazioni» › «Calendari» l'ufficio crea il calendario di una linea: orari di ogni giorno, «Durata della fascia oraria (minuti)», «Kg minimi», «Kg massimi», «Aperto dal», «Aperto fino al».
2. In «Chiusure» indica i periodi senza prenotazioni (una linea o «Tutte le linee»), con un motivo per l'ufficio.
3. Con «Nuova prenotazione» sceglie linea, giorno e fascia oraria (vede i kg «liberi»), scrive i kg stimati, BIO o DOP/IGP, la destinazione dell'olio, il cliente oppure nome e recapito di chi prenota.
4. Con «Conferma subito» spuntato la prenotazione nasce «Confermata»; il link di gestione per il cliente si mostra una sola volta.
5. Nella scheda «Giorno» si vedono le «Fasce orarie» («N confermati su M», «N in attesa», «Chiuso») e le «Prenotazioni del giorno».
6. All'arrivo si preme «Registra arrivo», si sceglie il cliente e, se lo dà, il consenso agli avvisi.
7. La prenotazione si collega alla partita del cliente e diventa «Diventata partita».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Prenotazione online spenta (all'inizio) | La pagina dice «Prenotazione online spenta»: l'ufficio prenota lo stesso, la pagina pubblica no. |
| V2 | Fascia oraria piena | L'ufficio conferma oltre la capienza solo scrivendo un motivo. |
| V3 | Il cliente arriva prima di avere pesate validate | La prenotazione resta «Arrivata»; quel giorno la prende la prima partita in cui entrano le sue pesate, nuova o già in coda senza un'altra prenotazione (R28). |
| V4 | Il cliente non si presenta | Due ore dopo la fine della fascia oraria la prenotazione diventa «Assente». Se arriva più tardi si registra l'arrivo lo stesso. |
| V5 | La partita viene tolta dalla coda | La prenotazione torna «Arrivata». |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Ogni linea ha al massimo un calendario: «La linea ha già un calendario.» | Blocco |
| R2 | Senza capacità della linea non si crea né si attiva un calendario: «La linea non ha una capacità (t/8 h): indicala nella scheda della linea (Qualità).» | Blocco |
| R3 | Gli «Orari» di un giorno sono intervalli come 08:00-12:00 e 14:00-18:00, che non si sovrappongono e durano almeno quanto una fascia oraria; un giorno vuoto è chiuso. | Blocco |
| R4 | La fascia oraria dura da 15 a 480 minuti; all'inizio 60. | Blocco |
| R5 | Capienza di una fascia oraria = capacità della linea (t/8 h) × 1000 ÷ 8 × ore della fascia oraria × «Quota della capienza offerta alle prenotazioni». | Calcolo · configurabile |
| R6 | La somma dei kg delle prenotazioni di una fascia oraria non supera la capienza × «Sovraprenotazione ammessa»: «La fascia oraria non ha più posto per questa quantità.» | Blocco · configurabile |
| R7 | Contano sulla capienza le prenotazioni confermate, arrivate e diventate partita; quelle «In attesa di conferma» no (tranne quelle trattenute per l'ufficio, [UC-CON-06](UC-CON-06-prenotazione-online.md)): si vedono come «in attesa». | Calcolo |
| R8 | I kg di una prenotazione stanno tra «Kg minimi» e «Kg massimi» della linea, se indicati: «Quantità di olive fuori dai limiti della linea.» | Blocco |
| R9 | Il calendario vale solo tra «Aperto dal» e «Aperto fino al»; si spegne, non si elimina. | Automatico |
| R10 | Una chiusura rende non prenotabili le fasce orarie del suo periodo, per una linea o per tutte. | Blocco |
| R11 | Una chiusura non annulla le prenotazioni già fatte: «Nel periodo chiuso ci sono N prenotazioni attive: annullale con un motivo se serve.» | Avviso |
| R12 | L'ufficio registra prenotazioni anche con la prenotazione online spenta. | Automatico |
| R13 | Una prenotazione dell'ufficio indica un cliente in anagrafica oppure almeno un dato di chi prenota: basta il nome, il telefono o l'email. Senza nessuno dei quattro «Registra la prenotazione» resta spento; se il sistema la rifiutasse lo stesso, la pagina direbbe «Servono il nome e un telefono o un'email.». | Blocco · cambiata il 01/01/2027 |
| R14 | L'ufficio prenota qualsiasi fascia oraria non ancora finita: finestra e preavviso della pagina pubblica non valgono per lui. | Automatico |
| R15 | «Conferma subito» è spuntato all'inizio; senza la spunta la prenotazione resta «In attesa di conferma» e una prenotazione che non entra nella fascia oraria è rifiutata. | Automatico |
| R16 | Oltre la capienza si va solo confermando subito e scrivendo un motivo (al massimo 200 caratteri); la prenotazione resta segnata «Confermata oltre la capienza della fascia oraria, con un motivo.» | Conferma |
| R17 | «Conferma» di una prenotazione in attesa è rifiutata se la fascia oraria è già finita; con la fascia oraria piena chiede il motivo. | Blocco |
| R18 | Una prenotazione «In attesa di conferma» non scade da sola: resta così finché l'ufficio non la conferma o la annulla. | Automatico |
| R19 | L'ufficio annulla («Annulla prenotazione») sempre con un motivo una prenotazione in attesa, confermata o arrivata; non quella «Diventata partita», che non ha il pulsante; se il sistema la rifiutasse, la pagina direbbe «La prenotazione non si può più annullare.». | Blocco · cambiata il 01/01/2027 |
| R20 | Il contatto riceve l'avviso di annullamento solo se la prenotazione era stata confermata. | Automatico |
| R21 | «Nuovo link di gestione» crea un link nuovo per il cliente; il vecchio smette di funzionare. | Automatico |
| R22 | Calendari, chiusure, prenotazioni, conferme e annullamenti sono dell'ufficio e degli amministratori. Il tablet della molitura vede «Giorno» ed «Elenco» e registra solo gli arrivi. | Permesso |
| R23 | Le regole della prenotazione le cambiano solo gli amministratori. | Permesso |
| R24 | «Registra arrivo» vale per una prenotazione confermata, trattenuta per l'ufficio (vedi [UC-CON-06](UC-CON-06-prenotazione-online.md) R33), già arrivata o «Assente» (cliente in ritardo); la prenotazione diventa «Arrivata». | Automatico · cambiata il 29/12/2026 |
| R25 | All'arrivo si sceglie un cliente in anagrafica; un cliente nuovo si crea prima in «Clienti». Senza cliente l'arrivo si registra con l'avviso «Arrivo senza un cliente associato: collegalo appena possibile.» | Avviso |
| R26 | Il consenso del cliente agli avvisi SMS o email si registra all'arrivo solo dall'ufficio, non dal tablet. | Permesso |
| R27 | All'arrivo la prenotazione si collega alla partita del cliente ancora in attesa, creata oggi e senza prenotazione. Se non c'è, le pesate validate e libere del cliente entrano in coda con la regola di [UC-MOL-01](../molitura/UC-MOL-01-formare-partita.md) R22, ma solo in una partita già in coda dello stesso giorno che non ha un'altra prenotazione; altrimenti in una partita nuova. La prenotazione si collega alla partita che ha ricevuto le pesate. | Automatico · cambiata il 30/12/2026 |
| R28 | Se il cliente non ha ancora pesate validate, la prenotazione aspetta: **lo stesso giorno** dell'arrivo la prende la prima partita in cui entrano le pesate del cliente, sia una partita nuova sia una partita già in coda che non ha un'altra prenotazione. Il messaggio è «La partita nascerà con la prima pesata del cliente.» | Automatico · cambiata il 30/12/2026 |
| R29 | Collegata alla partita, la prenotazione diventa «Diventata partita» e perde nome, telefono ed email di chi ha prenotato: restano sul cliente. | Automatico |
| R30 | Con «Priorità in coda» su «Ordine di arrivo» (all'inizio) la partita prenotata entra in fondo, come le altre. | Calcolo · configurabile |
| R31 | Con «Ordine delle fasce orarie» la partita prenotata prende il posto della prima partita in attesa arrivata dopo l'inizio della sua fascia oraria, o prenotata per una fascia oraria più tarda: quella partita e quelle dopo di lei scendono di un posto. Se si annulla l'inserimento in coda della partita prenotata, le partite spostate tornano al loro posto, se nel frattempo non si sono mosse. | Calcolo · configurabile · cambiata il 31/12/2026 |
| R32 | Se la partita viene tolta dalla coda la prenotazione torna «Arrivata»; annullando la rimozione si ricollega. | Automatico |
| R33 | Una prenotazione confermata senza arrivo, oppure trattenuta per l'ufficio, diventa «Assente» 2 ore dopo la fine della fascia oraria (controllo ogni 30 minuti). | Automatico · cambiata il 29/12/2026 |
| R34 | Le assenze si contano per contatto (stesso telefono o stessa email) nella campagna in corso e l'ufficio le vede: «Questo contatto è risultato assente N volte in questa campagna.» | Avviso |
| R35 | Destinazione «Vendita»: «Olio destinato alla vendita: può servire il fascicolo aziendale prima della molitura.» | Avviso |
| R36 | Una prenotazione dell'ufficio per un cliente, senza telefono o email scritti nella prenotazione, non riceve messaggi e non conta assenze. | Automatico |
| R37 | BIO e DOP/IGP della prenotazione sono un'informazione per l'ufficio: non impediscono di collegarla a una partita di olive diverse. | Automatico |
| R38 | La molitura di una partita collegata a una prenotazione registra la linea della fascia oraria prenotata, salvo che con «Avvia molitura» se ne scelga un'altra (vedi [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md) R21); anche con «Avanza…» resta sulla linea della prenotazione (vedi [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md) R33). Se un amministratore ha spento quella linea dopo la prenotazione, la partita mole come una partita senza prenotazione, e con due o più linee attive la pagina «Coda» chiede la linea senza proporre quella della prenotazione (vedi [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md) R21, R34 e R35). | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R39 | Annullare l'aggiunta delle pesate a una partita in coda («Togli dalla partita n. N») non toglie la prenotazione che la partita ha preso con quelle pesate (R28): la prenotazione resta «Diventata partita», collegata a quella partita. | Automatico · decisa dall'integratore il 30/12/2026 |

## Esempio
Linea L1 con capacità 8,00 t/8 h, fasce orarie di 60 minuti, quota 0,80: capienza = 8,00 × 1000 ÷ 8 × 1 × 0,80 = **800 kg** per fascia oraria.
La fascia oraria delle 9:00 ha 500 kg confermati: una prenotazione di 300 kg entra (800 kg); una di 301 kg è rifiutata, salvo che l'ufficio la confermi subito con un motivo.

## Che cosa resta registrato
- Sulla prenotazione: codice (per esempio «PR-7K3Q»), stato, chi l'ha confermata, annullata o registrata all'arrivo e quando, il motivo di annullamento o di superamento, la partita collegata, i messaggi inviati (tipo, canale, esito).
- Nel «Registro attività»: ogni operazione con codice, stato e kg, mai nome o recapito. Queste voci si cancellano da sole dopo «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico; 400 giorni all'inizio; con 0 non si cancellano mai).
- Le statistiche per stato con il totale dei kg, anche delle prenotazioni anonimizzate.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Quota della capienza offerta alle prenotazioni» (Regole amministrative › Prenotazioni) | 0,80 (da 0,01 a 1,00) | Capienza della fascia oraria (R5) |
| «Sovraprenotazione ammessa» (Regole amministrative › Prenotazioni) | 1,00 (da 1,00 a 2,00) | Fino a dove si riempie la fascia oraria (R6) |
| «Priorità in coda» (Regole amministrative › Prenotazioni) | «Ordine di arrivo» | Posizione della partita prenotata (R30, R31) |
| «Durata della fascia oraria (minuti)» (Prenotazioni › Calendari) | 60 | Fasce orarie e capienza (R4, R5) |
| «Kg minimi», «Kg massimi» (Prenotazioni › Calendari) | vuoti | Limiti di una prenotazione (R8) |

## Casi d'uso collegati
- [UC-CON-06 · Prenotazione online](UC-CON-06-prenotazione-online.md): la parte pubblica, la conferma col codice, la conservazione.
- [UC-MOL-01 · Formare la partita](../molitura/UC-MOL-01-formare-partita.md) e [UC-MOL-02 · Gestire la coda](../molitura/UC-MOL-02-gestire-coda.md): la partita che nasce dall'arrivo.
- [UC-CLI-04 · Consensi](../clienti/UC-CLI-04-consensi-privacy.md): il consenso registrato all'arrivo.
- [UC-OLI-04 · Fascicolo](../olio/UC-OLI-04-autoconsumo-fascicolo.md): l'avviso per l'olio da vendere.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Volete usare le prenotazioni? Per quali linee, con quali orari, durata della fascia oraria e kg minimi e massimi? | Titolare | Oggi nessun calendario è preparato. |
| D2 | Il 20 % della capacità lasciato a chi arriva senza prenotare va bene? | Titolare | R5. |
| D3 | Chi ha prenotato deve passare davanti in coda? | Titolare, Molitura | All'inizio no (R30, R31). |
| D4 | Se il cliente arriva la sera e le olive vanno in coda il giorno dopo, la prenotazione deve collegarsi lo stesso? | Ufficio, Molitura | Oggi si collega solo nello stesso giorno (R28). |
| D5 | Due ore dopo la fine della fascia oraria è il momento giusto per segnare un cliente assente? | Titolare | R33. |
| D6 | Per una prenotazione al telefono di un cliente in anagrafica volete i messaggi (conferma, promemoria) al suo recapito? | Ufficio | Oggi partono solo se il recapito è scritto nella prenotazione (R36). |
| D7 | Le prenotazioni rimaste in attesa devono scadere da sole alla fine della fascia oraria? | Ufficio | Oggi restano in attesa per sempre (R18). |
| D8 | Il programma ora fa così: se il cliente arriva prima delle pesate e poi le sue pesate entrano in una sua partita già in coda, la prenotazione si collega a quella partita (R28); se poi si annulla l'aggiunta delle pesate, la prenotazione resta collegata (R39). Va bene, o deve tornare «Arrivata»? | Ufficio, Titolare | Decisa dall'integratore il 30/12/2026 (scelta 72 del piano di ripresa): il titolare può cambiarla. Prima, in quel caso, la prenotazione restava «Arrivata» senza partita e non diventava mai «Assente» (X7). |
| D9 | Stessa scelta di [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md) D9 (la partita prenotata tiene la linea della prenotazione; qui R38): rispondete lì. | Titolare, Molitura | Decisa dall'integratore il 30/12/2026 con la domanda a cui rimanda: il titolare può cambiarla. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/booking.py` (`slot_capacity`, `parse_weekly_hours`, `calendar_slots`, `_materialize_and_lock`, `refresh_slot`, `_fits`, `create_calendar`, `update_calendar`, `create_closure`, `create_by_office`, `confirm`, `cancel_by_mill`, `reissue_link`, `check_in`, `_attach_partita`, `_open_partita`, `on_partita_created`, che da a12780c5 restituisce la prenotazione e le partite spostate, `on_partita_removed`, `on_partita_restored`, `_slot_order_next`, `mark_no_shows` con `NO_SHOW_GRACE = 2 h`, `booking_warnings`, `allowed_actions`, `stats`). Contatto dell'ufficio: `create_by_office` accetta nome, telefono o email (`services/booking.py:990-992`), come il pulsante del modulo (`NewBookingFlyout.jsx`, `contactGiven`). Ordine degli slot (R31, 8dd0c3c3): `_convert` mette la partita prenotata al posto della partita di `_slot_order_next` e sposta di un posto le partite in attesa da lì in poi con `queue.make_room` (sotto il lock della capienza, che da 8dd0c3c3 prende anche `enqueue_manual`); `queue.enqueued` e `booking.converted` scrivono `shifted_positions` (id e posizioni) e l'annullamento di `queue.enqueued` chiama `queue.restore_positions`, che rimette solo le partite ancora un posto più giù. Da a12780c5 `make_room` e `restore_positions` stanno in `services/queue.py`, prima in `services/booking.py` (`_make_room`).
- Agganci della coda: `services/queue.enqueue_weighings`, `enqueue_manual`, `remove`, `_restore_removed`; `services/weighings._leave_partita`. All'arrivo `_attach_partita` prende prima `queue.lock_capacity()` (9cb4cc92: le posizioni della coda lette per l'«Ordine degli slot» sono sotto il lock della capienza, nell'ordine slot, prenotazione, capienza, partita) e chiama `queue.enqueue_request` senza `target`: da ab5a453 vale `partita_join_mode`, da 8614a736 con `unbooked_only=True` (`_automatic_partita` salta le partite con una prenotazione); da 723cfae4 `_attach_partita` converte la prenotazione sulla partita che ha ricevuto le pesate se è in `WAITING` e senza prenotazione (`services/booking.py:1411-1417`). Da 999d4cc3 anche un'aggiunta a una partita esistente (`queue._join`, `services/queue.py:704-711`) chiama `on_partita_created`: la prenotazione `checked_in` di oggi del cliente, senza partita, prende la partita se questa non ne ha una, e `queue.weighings_attached` porta `booking_id`; l'annullamento `queue._detach` non tocca la prenotazione (R39). Linea dello slot: `services/queue._line` (`ticket.booking.slot.line`, 7a07237 e dbfa16f; da 402f2a1b solo se la linea `is_active`); in «Avanza…» da b6798dd8 (`_start_queued`). Da 5a6747e2 la prenotazione nel serializer della partita porta `line_id`, che la pagina «Coda» confronta con le linee attive (`queueModel.keepsBookingLine`, c393e93c; vedi [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md) X11).
- Viste: `views/booking.py` (`booking.manage` STAFF con lettura del tablet, `booking.checkin` QUEUE_OPERATORS, `fields_require(STAFF, "new_customer", "consent")`). `allowed_actions` dà a una trattenuta `confirm`, `check_in`, `cancel` (b54eb399); `check_in` la accettava già (`is_held`). Codici: `calendar_exists`, `line_capacity_missing`, `invalid_calendar`, `slot_full` (con `overbookable`), `slot_closed`, `slot_in_past`, `kg_out_of_range`, `booking_not_cancellable`, `booking_invalid_status`.
- Politica: sezione `booking` di `AdminPolicy` (`booking_capacity_ratio` 0.80, `booking_overbooking_ratio` 1.00, `booking_queue_priority` `none`); `BookingCalendar.slot_minutes` 60. Beat in `config/settings.py`: `booking-no-shows` ogni 30 min, `booking-reminders` alle 17:00, `booking-retention` alle 3:30.
- UI: `apps/web-ui/src/pages/BookingsPage.jsx` (stato della prenotazione online accanto al titolo, 9d9a5b8a), `features/booking/` (`BookingDayTab`, che da b9dd2934 lega con uno spazio indivisibile le ultime due parole del nome della linea negli slot e nelle prenotazioni del giorno, `keepPair`: «Linea» e «2» non vanno più a capo separati; `BookingListTab`, `CalendarsTab`, `NewBookingFlyout` con la casella `booking-new-confirm-now` (537d3c3e), `BookingFlyout`, `CheckInModal`, `BookingPolicyPanel`).
- Testi (59ddd094 #130): in `locales/it/booking.json` lo «slot» è diventato «fascia oraria» (`booking.fields.slot`, `calendars.slot_minutes`, `day.slots`, `new.pick_slot`, `warnings.slot_overbooked`, `errors.slot_full`, `flyout.overbook_title`, `policy.fields.booking_retention_days`, `policy.choices.booking_queue_priority.slot_order`…); chiavi, codici e nomi del modello restano `slot`. La pagina mostra i testi di `booking.errors.<code>` (`bookingApi.errorText`), tranne gli errori per campo del calendario (X9); da 29445948 anche i messaggi del server in `services/booking.py` dicono «fascia oraria» (`invalid_slot`, `slot_in_past`, `booking_cutoff`, `outside_booking_window`, `slot_closed`, `slot_full`, e in `parse_weekly_hours` «è più corta della durata della fascia oraria (N minuti)»), e quelli di `queue.remove` «togliere» (vedi [UC-MOL-01](../molitura/UC-MOL-01-formare-partita.md)). Da 59ddd094 nella scheda «Giorno» lo stato della fascia oraria sta su una riga sua.
- Conservazione del registro (ce8cc93b): gli eventi `booking.*` sono tra i `TECHNICAL_EVENT_TYPES` di `oilmill/audit_retention.py` (`audit_history_days`, default 400); `booking_calendar.*`, `booking_closure.*` e `privacy_notice.published` sono regolatori, mai cancellati.
- Test: `apps/backend/oilmill/tests/test_booking.py`, `test_booking.py`; E2E `tests/e2e/bookings.spec.js`.
- Specifica: `docs/specs/parere-ondata-h.md` §3 (B-01..B-10); decisione 25 in `docs/piano-ripresa.md` §4 e il punto aperto «Ondata H, prenotazione» del §6.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R28 | Il messaggio «La partita nascerà con la prima pesata del cliente» non è esatto: la partita nasce quando le pesate validate vanno in coda (a mano, oppure in automatico solo con «Accoda automaticamente le pesate validate» acceso), e `on_partita_created` collega solo i `checked_in_at` di oggi; `_open_partita` solo le partite create oggi. La specifica B-07 dice «check-in e prima pesata convalidata». | Collegare anche nei giorni successivi (prenotazione «Arrivata» più vecchia) e correggere il testo; D4. |
| X2 | R18 | Nessun task chiude le prenotazioni `pending_verification` rimaste in attesa: restano attive per sempre e non diventano mai `no_show` (`mark_no_shows` guarda solo `confirmed`). | Scadenza a fine slot (stato annullato con motivo di sistema) o avviso all'ufficio; D7. |
| X3 | R36 | `create_by_office` calcola gli HMAC dal recapito scritto nella prenotazione: con il solo `customer_id` HMAC vuoti, quindi niente messaggi (`booking_notices.channel_for`) e niente conteggio delle assenze. | Usare il recapito del cliente (con il suo consenso) oppure dirlo nel modulo; D6. |
| X4 | R4, R9 | Cambiare `slot_minutes` di un calendario con slot già materializzati: `_materialize_and_lock` riusa la riga `(line, starts_at)` esistente con la vecchia `ends_at`, mentre `refresh_slot` ricalcola la capienza con la nuova durata. | Rifiutare il cambio di durata con prenotazioni future, o ricreare gli slot. |
| X5 | R37 | `check_in` e `_attach_partita` non confrontano `is_organic`/`certification` della prenotazione con le pesate (la specifica §3.2 punto 2: «l'ufficio ne tiene conto»). | Un avviso quando la partita collegata ha un gruppo di provenienza diverso. |
| X6 | R27 | Problema nuovo del rilascio: all'arrivo `_attach_partita` (`services/booking.py:1368-1390`) accoda le pesate libere con `queue.enqueue_request`, che da ab5a453 può aggiungerle a una partita già in coda (`queue._join`, evento `queue.weighings_attached`) senza `booking.on_partita_created`: la prenotazione resta «Arrivata», senza partita, e `mark_no_shows` non la chiude. Succede se la partita dello stesso giorno ha già un'altra prenotazione o è nata un altro giorno. **In parte risolta in 723cfae4 il 29/12/2026**: la prenotazione si collega alla partita che ha ricevuto le pesate, anche nata un altro giorno, se non ne ha già una (R27; la prima opzione della Proposta). Resta «Arrivata», senza partita, quando quella partita ha già un'altra prenotazione. **Risolta in 8614a736 il 30/12/2026**: all'arrivo le pesate non entrano mai in una partita che ha già un'altra prenotazione; nascono in una partita nuova, che prende la prenotazione (R27). Per le pesate che arrivano dopo l'arrivo vedi X7. | Collegare la prenotazione alla partita che ha ricevuto le pesate, se non ne ha già una, oppure accodare con `target: "new"` all'arrivo. |
| X7 | R28 | Problema nuovo del rilascio, simile a X6: quando il cliente arriva senza pesate validate la prenotazione aspetta «la prima partita del cliente creata lo stesso giorno» (`booking.on_partita_created`, `services/booking.py:1313-1327`). Se poi le sue pesate entrano in una partita già in coda, con la regola dello stesso giorno o con la scelta «Aggiungi alla partita n. N» della pagina «Pesate» e, da 43c5eedb, di «Accoda» nella «Coda», nessuna partita nasce: `queue._join` (`services/queue.py:662-682`) non chiama nessun aggancio della prenotazione, che resta «Arrivata», senza partita; `mark_no_shows` non la chiude. **Risolta in 999d4cc3 il 30/12/2026**, come dice la Proposta: la prenotazione «Arrivata» di oggi si collega anche alla partita senza prenotazione che riceve le pesate (R28). L'annullamento dell'aggiunta lascia la prenotazione collegata (R39, scelta provvisoria); da confermare con D8. | Collegare la prenotazione «Arrivata» di oggi anche alla partita senza prenotazione che riceve le pesate in `_join`, come fa `_attach_partita` all'arrivo. |
| X8 | R31 | Trovata nell'aggiornamento del 31/12/2026. Con «Ordine degli slot» `booking._slot_order_position` dava alla partita prenotata la posizione `other.position - 1`, quasi sempre uguale a quella della partita prima, che non doveva superare: bacheca, modello e «Avanza…» risolvevano il pari merito in tre modi diversi, quindi l'ordine delle due partite cambiava da un posto all'altro e «Avanza…» poteva avviarle in un ordine diverso da quello della bacheca. **Risolta in 8dd0c3c3 il 31/12/2026** (R31): la partita prenotata prende la posizione di quella che supera e le successive scendono di un posto (`make_room`), e l'annullamento dell'inserimento le rimette a posto (`restore_positions`). | Dare alla partita prenotata una posizione sua, senza pari merito con un'altra. |
| X9 | R3 | Trovata nell'aggiornamento del 01/01/2027. Da 59ddd094 la pagina dice «fascia oraria» per lo slot, ma in «Orari» chiama ancora «fasce» gli intervalli di apertura (`booking.calendars.hours_help`), e gli errori per campo del calendario sono i testi del server, mostrati come sono sotto il campo (`CalendarsTab.jsx`, `fieldErrors` da `data.errors`): `parse_weekly_hours` (`services/booking.py:201-228`) scrive per esempio «mon: la fascia 08:00-08:30 è più corta di uno slot.» e «mon: le fasce orarie si sovrappongono.», con il giorno in codice inglese e «fasce orarie» per gli intervalli. **In parte risolta in 29445948 il 02/01/2027** (R3): il server non dice più «slot»: «mon: la fascia 08:00-08:30 è più corta della durata della fascia oraria (60 minuti).» (`services/booking.py:201-231`). Restano il giorno in codice inglese («mon:»), «fascia» e «fasce orarie» per gli intervalli di apertura («le fasce orarie si sovrappongono.») e, in «Orari», «Per ogni giorno le fasce, …» (`booking.calendars.hours_help`). | Riscrivere i testi del server con il giorno in italiano e le parole della pagina («è più corto di una fascia oraria», «gli orari si sovrappongono»), oppure tradurli per codice nella pagina; in «Orari» dire «intervalli» invece di «fasce». |

Nota del 29/12/2026: R33 segue 6a0e8de (UC-CON-06 X1), che segna «Assente» anche le prenotazioni trattenute.
