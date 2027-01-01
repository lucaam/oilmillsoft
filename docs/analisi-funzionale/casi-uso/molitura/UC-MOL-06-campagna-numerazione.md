---
id: UC-MOL-06
titolo: Campagna e numerazione
area: Coda e molitura
attori: [Titolare, Amministrazione, Ufficio]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 5
aggiornato: 2026-12-30
codice: 30246f49
---

# UC-MOL-06 · Campagna e numerazione

## In breve
Il gestionale ragiona per **campagna**: quella del registro SIAN, dal 1° luglio al 30 giugno dell'anno dopo. Le partite in coda e le ricevute di conferimento si numerano da 1 in ogni campagna. Altri documenti (DDT, fatture, lotti) si numerano invece per anno solare, come chiede la legge o la prassi. Nessuno apre o chiude la campagna a mano: cambia da sola il 1° luglio.

La «campagna di raccolta» stampata in etichetta è un'altra cosa ([UC-PRO-03](../prodotto/UC-PRO-03-etichette.md)).

## Chi lo fa e quando
- Nessuno in particolare: numeri e campagne li assegna il sistema.
- **Titolare e amministrazione** controllano che i numeri siano quelli attesi, soprattutto a cavallo del 1° luglio e del 1° gennaio.

## Prima di iniziare
Niente: la prima campagna nasce con la prima operazione che ne ha bisogno.

## Come si svolge
1. Dal 1° luglio la prima operazione che usa la campagna (per esempio una partita messa in coda) apre la nuova campagna, per esempio «2027/28», e la rende quella in corso.
2. La prima partita della nuova campagna prende il numero 1, la seconda il 2, e così via.
3. La prima ricevuta stampata per una pesata della nuova campagna prende il numero 1.
4. Gli altri documenti seguono la loro numerazione (tabella delle regole).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Partite della campagna vecchia ancora in coda il 1° luglio | Tengono numero e posto; le nuove si mettono dietro. |
| V2 | Pesate del 30 giugno messe in coda il 1° luglio | La ricevuta è della campagna vecchia, la partita della nuova (R6, R11). |
| V3 | Dati vecchi importati o pesate con una data passata | La campagna di quella data nasce da sola, anche se nessuno ci ha mai lavorato. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | La campagna va dal 1° luglio al 30 giugno e si chiama con i due anni, per esempio «2026/27». | Calcolo |
| R2 | La campagna non si apre e non si chiude a mano: dal 1° luglio la prima operazione che ne ha bisogno apre la nuova, che diventa quella in corso. | Automatico |
| R3 | C'è sempre una sola campagna in corso. | Automatico |
| R4 | Una data passata appartiene alla sua campagna: se quella campagna non esiste ancora, il sistema la crea. | Automatico |
| R5 | Ogni partita ha un numero che ricomincia da 1 in ogni campagna; nella stessa campagna due partite non hanno mai lo stesso numero. | Calcolo |
| R6 | La partita prende la campagna del giorno in cui entra in coda, non quella del giorno delle pesate. | Calcolo |
| R7 | Il numero di una partita non si riusa mai: una partita tolta dalla coda, o rimasta senza pesate, lascia un buco. | Automatico |
| R8 | Una partita rimessa in coda dalla molitura tiene il suo numero e va in fondo alla coda. | Automatico |
| R9 | Annullando la rimozione di una partita, la partita torna con lo stesso numero. | Automatico |
| R10 | L'ordine della coda non ricomincia con la campagna: le partite della campagna vecchia ancora in attesa restano davanti alle nuove. | Automatico |
| R11 | Le ricevute di conferimento si numerano per campagna del giorno della pesata, alla prima stampa; per le olive comprate dal frantoio già alla validazione ([UC-CON-04](../conferimento/UC-CON-04-ricevuta-conferimento.md)). | Calcolo |
| R12 | I numeri delle ricevute possono avere buchi (pesata eliminata); le ristampe tengono il numero. | Automatico |
| R13 | I campioni delle analisi si numerano per campagna del giorno del prelievo, con un codice come «C26-0001» (C, anno di inizio della campagna, progressivo). | Calcolo |
| R14 | I lotti del confezionato si numerano per anno solare del confezionamento, con il «Formato del lotto» «L{yy}-{nnnn}»: un lotto del gennaio 2027 è «L27-0001» anche se la campagna è la 2026/27. | Calcolo · configurabile · decisa dall'integratore il 30/12/2026 |
| R15 | Il «Formato del lotto» deve contenere l'anno e il progressivo e iniziare con L: «Il formato deve contenere l'anno ({yy} o {yyyy}).» | Blocco |
| R16 | Un numero di lotto non si riusa, neanche dopo lo storno del confezionamento. | Automatico |
| R17 | I DDT si numerano per anno solare della data del documento; un DDT non può avere una data precedente al DDT prima di lui nello stesso anno. | Blocco |
| R18 | Le fatture elettroniche si numerano per serie e anno solare; la data non può precedere l'ultima fattura della serie né, per la prima fattura dell'anno, la data indicata per il programma usato prima (R27). | Blocco · cambiata il 29/12/2026 |
| R19 | I contratti di acquisto delle olive si numerano per anno solare della data di inizio, anche se appartengono alla campagna di quella data. | Calcolo |
| R20 | Le non conformità HACCP si numerano per anno solare di apertura. | Calcolo |
| R21 | Il numero cliente è unico per tutto il gestionale e non ricomincia con la campagna; un numero più alto scritto a mano fa ripartire la numerazione da lì. | Calcolo |
| R22 | Il numero di socio della cooperativa è unico e non ricomincia, oppure è quello del libro soci cartaceo. | Calcolo |
| R23 | Le registrazioni del registro SIAN hanno un progressivo interno unico, che non ricomincia mai. | Calcolo |
| R24 | Il codice di una prenotazione (per esempio «PR-7K3Q») non è un progressivo: è scelto a caso, senza 0, O, 1 e I. | Automatico |
| R25 | Due operazioni fatte nello stesso istante non prendono mai lo stesso numero. | Automatico |
| R26 | Contano per campagna anche: limiti di autoconsumo, assenze delle prenotazioni, statistiche, previsione di resa. | Calcolo |
| R27 | Per un anno e una serie di fatture elettroniche, oppure per i DDT di un anno, un amministratore indica con un motivo l'ultimo numero e la data emessi dal programma usato prima: la numerazione riprende dal numero successivo. Si fa in Impostazioni › «Dati del frantoio per la fattura elettronica» › «Numerazione da un altro programma» › «Riprendi la numerazione» › «Indica l'ultimo documento», con la rete. | Calcolo · configurabile · cambiata il 29/12/2026 |
| R28 | Per i DDT valgono il numero e la data indicati in R27: il primo DDT dell'anno non può avere una data precedente a quella dell'ultimo DDT del programma usato prima, ed è rifiutato come un DDT con una data precedente a quello prima di lui (R17). | Blocco · cambiata il 29/12/2026 |
| R29 | Il punto di partenza di R27 si indica solo prima del primo documento della serie in quell'anno: dopo la pagina dice «La serie … ha già documenti nel …: il punto di partenza non si cambia più.» La data indicata deve essere dello stesso anno: «La data dell'ultima fattura deve cadere nell'anno della numerazione.», anche per i DDT. | Blocco · cambiata il 29/12/2026 |
| R30 | Il progressivo dei file delle fatture inviati allo SdI non ricomincia mai; un amministratore può solo portarlo avanti, con un motivo, da «Riprendi la numerazione» › «Imposta l'ultimo progressivo», che mostra il nome del prossimo file. Un numero più basso è rifiutato: «Il progressivo di invio non torna indietro: indicane uno dopo N.» | Blocco · cambiata il 29/12/2026 |
| R31 | Una partita contiene solo pesate della sua campagna: una pesata di un'altra campagna non entra in una partita già in coda e fa una partita nuova (vedi [UC-MOL-01](UC-MOL-01-formare-partita.md) R22). | Blocco |

## Esempio
| Fatto | Data | Numero |
|---|---|---|
| Ultima partita della campagna 2025/26 | 29/6/2026 | partita n. 812 |
| Pesata del cliente n. 123, ricevuta stampata il giorno dopo | 30/6/2026 | ricevuta n. 940 della 2025/26 |
| La stessa pesata entra in coda | 1/7/2026 | partita n. 1 della 2026/27 |
| Partita tolta dalla coda | 2/7/2026 | n. 2: buco, il successivo è il 3 |
| Lotto confezionato | 15/1/2027 | «L27-0001» (campagna 2026/27) |

## Che cosa resta registrato
- Sulla partita: campagna e numero; sulla ricevuta: campagna, numero e stampe.
- Nel «Registro attività»: la rimozione di una partita con il suo numero e la campagna, l'eliminazione di una pesata con il numero della sua ricevuta. I buchi nei numeri si spiegano da lì.
- L'eliminazione di una pesata resta sempre; la rimozione di una partita si cancella da sola dopo «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico; 400 giorni all'inizio; con 0 non si cancellano mai): dopo, il buco nei numeri delle partite non ha più una spiegazione nel registro.
- Nel «Registro attività» restano anche il punto di partenza indicato per una serie («Punto di partenza della numerazione impostato») e il progressivo dello SdI portato avanti («Progressivo d'invio allo SdI impostato»), con il motivo.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Formato del lotto» (Regole amministrative › Confezionamento) | «L{yy}-{nnnn}» | Codice dei lotti (R14, R15) |

## Casi d'uso collegati
- [UC-MOL-01 · Formare la partita](UC-MOL-01-formare-partita.md) e [UC-MOL-02 · Gestire la coda](UC-MOL-02-gestire-coda.md): quando nasce, esce o torna in coda una partita.
- [UC-CON-04 · Ricevuta di conferimento](../conferimento/UC-CON-04-ricevuta-conferimento.md): numerazione delle ricevute.
- [UC-PRO-02 · DDT](../prodotto/UC-PRO-02-ddt.md), [UC-FIS-01 · Fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md), [UC-PRO-03 · Etichette](../prodotto/UC-PRO-03-etichette.md): documenti numerati per anno.
- [UC-SIA-05 · Scadenze SIAN](../sian/UC-SIA-05-scadenze.md) e [UC-CTR-02 · Statistiche](../controllo/UC-CTR-02-statistiche-campagna.md): ciò che conta per campagna.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Olive pesate il 30 giugno e molite dal 1° luglio: la partita deve stare nella campagna nuova (come oggi) o in quella delle pesate, come la ricevuta? | Titolare, Amministrazione | R6 e R11 danno campagne diverse alla stessa consegna. |
| D2 | Il lotto deve contenere l'anno solare (L27- a gennaio) o l'anno della campagna? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 6 del piano di ripresa): il titolare può cambiarla. |
| D3 | I buchi nei numeri delle partite e delle ricevute (partite tolte, pesate eliminate) vi creano problemi con i clienti o con i controlli? | Amministrazione, Ufficio | R7, R12. |
| D4 | I contratti di acquisto vanno numerati per anno solare o per campagna? | Amministrazione | Oggi per anno solare (R19). |
| D5 | Il primo anno con il gestionale continuerete le fatture e i DDT del programma di prima? Con quali serie, ultimo numero e data? Il programma ora ha la pagina per indicarlo (R27, R30): vi è chiara? | Amministrazione | Prima il sistema lo permetteva, ma senza una pagina. |

<!-- tecnico -->
## Riferimenti tecnici
- Campagna: `Campaign` in `apps/backend/oilmill/models.py` (`bounds_for`, `for_date` con `get_or_create`, `current` che sposta `is_current`; vincolo `uq_single_current_campaign`).
- Contatori: `Counter` e `services/numbering.py` (`allocate(key, floor)` con `select_for_update`, `queue_key = "queue:<label>"`, `next_position` globale `queue-position`, `next_customer_number` con `_customer_floor`).
- Partita: `QueueTicket.save` (campagna `Campaign.current()`, `next_queue_number`, `next_position`; vincolo `uq_queue_number_per_campaign`); aggiunta di pesate solo della stessa campagna (`queue._same_day` e `_check_joinable`, 409 `partita_other_campaign`, ab5a453); rimessa in coda `services/queue.transition` (`ticket.position = next_position()`); rimozione e annullo `queue.remove`, `_restore_removed` (numero ripristinato se libero).
- Punto di partenza (R27-R30, f86b32ad; pagina `features/einvoicing/NumberingDrawer.jsx` aperta da `MillEInvoiceDataPanel.jsx` con `einvoicing.policy`, dbd2bf1a, testi in 7e6c68c6 ed e42aa5a3; rifiuti tradotti da `einvoicing.errors.*`): `Counter.start_number`, `start_date`, `start_reason`, `start_set_by`, `start_set_at` (migrazione 0135 nel rilascio, `0135_counter_start`); `numbering.allocate` non scende mai sotto `start_number`; `services/einvoicing/starts.py` (`set_series_start`, serie `DDT` o una `EInvoiceSeries`, `MAX_START_NUMBER`, 409 `series_in_use`, 400 `start_date_outside_year`; `set_progressive`, 400 `progressive_not_increasing`); `drafts.last_of_series` usa `starts.last_declared` per `issue.date_before_previous`; da d70b2199 anche `delivery_notes.allocate_number` confronta la data con `numbering.declared_start` quando l'anno non ha ancora DDT (409 `ddt_date_before_previous` con `previous_number`, `previous_issued_on`). Viste `GET/PUT /api/v1/numbering/start/` e `/api/v1/numbering/progressive/` (`einvoicing.policy` = ADMINS, lettura STAFF); da 5f42aa1c `GET /numbering/start/?series=AS` risponde 400 `invalid_series` a chi non vede le fatture per conto dei soci (`starts._series`, `sees_member_invoices`). Audit `einvoice.series_start_set`, `einvoice.progressive_set`.
- Conservazione (ce8cc93b): `queue.removed` è tra i `TECHNICAL_EVENT_TYPES` (`oilmill/audit_retention.py`, `audit_history_days` default 400), `weighing.deleted` è regolatorio.
- Chiavi degli altri contatori: `receipt:<label>` (`services/receipts.py`, `services/purchases.ensure_receipt`), `sample:<label>` e `sample_code` (`services/quality.py`), `lot:<yy>` e `render_lot_code` (`services/bottling.py`, `AdminPolicy.lot_format` default `L{yy}-{nnnn}`), `ddt:<anno>` (`services/delivery_notes.py`, 409 `ddt_date_before_previous`), `einvoice:<serie>:<anno>` e `einvoice:progressive` (`services/einvoicing/issue.py`), `contract:<anno>` (`services/purchases.py`), `nonconformity:<anno>` (`services/haccp.py`), `member` (`services/cooperative.py`), `sian:registration` (`services/sian/register.py`), `privacy_notice:booking`; codice prenotazione `services/booking.new_code`.
- Test: `apps/backend/oilmill/tests/test_campaign_numbering_audit.py`, `test_queue_service.py`, `test_receipts.py`.
- Decisioni: «Numerazione per campagna, ticket rimesso in coda tiene il numero» e default 6 (formato del lotto) in `docs/piano-ripresa.md` §4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R6, R11 | `QueueTicket.save` usa `Campaign.current()` (giorno della creazione), mentre `receipts.campaign_of` usa il giorno locale della pesata: a cavallo del 1° luglio la stessa consegna ha ricevuta 2025/26 e partita 2026/27. | Decidere con D1 quale data comanda e allineare. |
| X2 | R19 | `create_contract` assegna `campaign = Campaign.for_date(start_date)` ma numera con `contract:<start_date.year>`: due contratti della stessa campagna (ottobre e febbraio) hanno numerazioni diverse, e due contratti n. 1 nella stessa campagna. | Confermare con D4 o numerare per campagna. |
| X3 | R27, R28 | f86b32ad aggiunge `GET/PUT /api/v1/numbering/start/` e `/api/v1/numbering/progressive/`, ma nessuna pagina della web-ui li usa (c'è solo l'etichetta del registro `audit.einvoice_series_start_set`); e per i DDT `start_date` non entra nel controllo `ddt_date_before_previous` (`services/delivery_notes.py:350`), mentre per le fatture sì. **In parte risolta in dbd2bf1a il 29/12/2026**: la pagina c'è («Riprendi la numerazione»). Resta il controllo della data per il primo DDT dell'anno (`services/delivery_notes.py:304-312`), e il rifiuto `start_date_outside_year` parla di «ultima fattura» anche per i DDT (`einvoicing.errors.start_date_outside_year`). **In parte risolta in d70b2199 il 29/12/2026**: il primo DDT dell'anno non precede la data dichiarata (R28). Resta il testo `einvoicing.errors.start_date_outside_year`, che dice «ultima fattura» anche per i DDT. | Una sezione in Regole amministrative per serie, anno, ultimo numero, data e motivo; usare la data dichiarata anche per il primo DDT dell'anno; D5. |
