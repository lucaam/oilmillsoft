---
id: UC-PRO-02
titolo: Emettere un DDT
area: Confezionamento, etichette e vendita
attori: [Ufficio, Amministrazione]
revisori: [Amministrazione, Ufficio, Titolare]
stato: da revisionare
versione: 11
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PRO-02 · Emettere un DDT

## In breve
Il documento di trasporto (DDT) accompagna la merce che esce dal frantoio. Il caso più frequente è la **restituzione** al cliente dell'olio del suo deposito: le confezioni dei suoi lotti ([UC-PRO-01](UC-PRO-01-confezionamento.md)) o l'olio sfuso già ritirato. Con lo stesso documento e la stessa numerazione si fanno anche i DDT di **vendita** del confezionato del frantoio, di vendita dell'olio sfuso e della **sansa**.

Un DDT emesso non si modifica: se è sbagliato si annulla e se ne emette un altro.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): emette e stampa i DDT, quando il cliente ritira o quando la merce parte.
- **Amministrazione**: annulla un DDT sbagliato; dichiara da quale numero continuano i DDT dell'anno emessi prima del gestionale.

## Prima di iniziare
- Nelle Impostazioni ci sono ragione sociale, sede legale e partita IVA del frantoio ([UC-ACC-04](../accesso/UC-ACC-04-dati-frantoio.md)).
- Il cliente ha il nominativo in anagrafica, e possibilmente l'indirizzo.
- Per restituire confezioni: il lotto è registrato e ha confezioni da restituire. Per lo sfuso: il ritiro dal deposito è registrato ([UC-OLI-01](../olio/UC-OLI-01-consegnare-olio.md)).

## Come si svolge
1. Dalla richiesta di confezionamento, oppure da «Confezionamento» › «DDT», si sceglie «Emetti DDT».
2. Dalla richiesta il destinatario è già il cliente; dalla scheda «DDT» lo si sceglie.
3. Il sistema propone le «Confezioni dei lotti» con le «Disponibili» e l'«Olio sfuso ritirato» non ancora in un DDT. Si indicano le confezioni da restituire e si spuntano i ritiri.
4. Si controllano data, «Trasporto a cura del», «Numero di colli», «Causale del trasporto» e note.
5. Con «Emetti il DDT» il sistema assegna il numero, per esempio «DDT 12/2026 emesso», e chiude le richieste rimaste a zero.
6. Con «Stampa» si ottengono le copie da firmare.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Ritiro con un trasportatore | Si sceglie «Vettore» e se ne scrive la ragione sociale: si stampa anche la «Copia vettore». |
| V2 | DDT preparato in ritardo | Si sceglie una data passata e si scrive il «Motivo della data passata». |
| V3 | DDT sbagliato | Un amministratore sceglie «Annulla il DDT» con un motivo; poi se ne emette uno nuovo. |
| V4 | Vendita di confezioni del frantoio a un negozio o a un ristorante | Si fa da «Prodotto finito» ([UC-PRO-04](UC-PRO-04-magazzino-confezionato.md)): il destinatario è l'«acquirente». |
| V5 | Vendita di olio sfuso del frantoio | Si fa dalla vendita di sfuso ([UC-PRP-04](../conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)), con causale «Vendita olio sfuso». |
| V6 | Uscita o restituzione della sansa | Si fa da «Sottoprodotti» ([UC-SOT-02](../sottoprodotti/UC-SOT-02-sansa.md)). |
| V7 | Olio restituito subito alla molitura, senza deposito | Nessun DDT: si possono mettere in un DDT solo i ritiri dal deposito. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Un DDT di restituzione è di un solo cliente: ogni lotto e ogni ritiro devono essere suoi («La riga non è di questo cliente.»). | Blocco |
| R2 | Una riga è o un gruppo di confezioni di un lotto e di un formato, o un ritiro di olio sfuso dal deposito. Ogni lotto e formato, o ritiro, una volta sola. | Blocco |
| R3 | Le confezioni non superano quelle ancora da restituire: «Il lotto ha solo … confezioni da restituire.» | Blocco |
| R4 | Un lotto stornato non va in un DDT; un ritiro stornato neppure. | Blocco |
| R5 | Un ritiro di sfuso già in un DDT emesso non va in un altro: «Il ritiro è già in un DDT emesso.» | Blocco |
| R6 | Litri della riga = confezioni × capacità. Per formati come 0,375 L le ultime confezioni del lotto prendono il resto: la somma dei DDT è sempre uguale ai litri del lotto. | Calcolo |
| R7 | La data è oggi se non si cambia; non può essere futura né più vecchia di un anno. | Blocco |
| R8 | Una data passata richiede un motivo da 10 a 200 caratteri e resta l'avviso «DDT con data passata (… giorni fa): il motivo è annotato.» | Conferma |
| R9 | La data non precede il confezionamento del lotto né il ritiro dello sfuso. | Blocco |
| R10 | Il numero è progressivo per anno solare della data del DDT, nella forma «numero/anno» (12/2026), e riparte ogni 1° gennaio. | Calcolo |
| R11 | Restituzioni, vendite di confezionato, vendite di sfuso e sansa hanno una sola numerazione. | Automatico |
| R12 | La data non può precedere quella del DDT con il numero precedente dello stesso anno, anche se annullato: «Il DDT n. … è del …: la data non può precederlo.» | Blocco |
| R13 | Un numero non si riusa mai, nemmeno dopo l'annullamento. | Automatico |
| R14 | Causale vuota = «Restituzione olio ottenuto da lavorazione conto terzi in conto deposito»; al massimo 120 caratteri. | Calcolo |
| R15 | Il trasporto è a cura del «Destinatario (ritira il cliente)» se non si cambia; con «Vettore» il nome del vettore è obbligatorio, al massimo 120 caratteri. | Blocco |
| R16 | Il «Numero di colli» è facoltativo; se c'è è un intero maggiore di zero. | Blocco |
| R17 | Le note oltre 1000 caratteri vengono tagliate senza avviso. | Automatico |
| R18 | Senza ragione sociale, sede legale o partita IVA del frantoio il DDT non si emette: «Mancano i dati del frantoio (…): li completa un amministratore nelle Impostazioni.» | Blocco · cambiata il 29/12/2026 |
| R19 | I dati del frantoio nelle Impostazioni li vedono e li cambiano solo gli amministratori. | Permesso |
| R20 | Un cliente senza nominativo non riceve DDT: «Il cliente non ha un nominativo.» | Blocco |
| R21 | Un cliente senza indirizzo riceve il DDT con l'indirizzo vuoto, e l'avviso «Il cliente non ha un indirizzo: il DDT lo riporta vuoto.» | Avviso |
| R22 | Senza l'indirizzo dello stabilimento, il «Luogo di partenza» stampato è la sede legale, con un avviso. | Avviso |
| R23 | Nella restituzione le parti si chiamano «Mittente (frantoio)» e «Destinatario (proprietario dell'olio)»: non è una vendita. | Automatico |
| R24 | Le confezioni si descrivono con categoria, biologico, DOP/IGP e denominazione, formato e capacità: «Olio extra vergine di oliva, biologico - Latta 5 L (5 L)». | Calcolo |
| R25 | L'olio sfuso del deposito si descrive solo con la botte: «Olio sfuso, botte S1», senza categoria. | Calcolo |
| R26 | Con un formato per la ristorazione il DDT riporta la nota «Formati per la ristorazione: solo uso cucina e preparazione dei pasti…». | Automatico |
| R27 | Il DDT non riporta prezzi né importi. | Calcolo |
| R28 | Mittente, destinatario, vettore e righe si fissano all'emissione: la ristampa resta uguale anche se poi cambiano l'indirizzo del cliente o i dati del frantoio. | Registro |
| R29 | Un DDT emesso non si modifica: si annulla e se ne emette un altro. | Blocco |
| R30 | La stampa ha due copie, «Copia frantoio» e «Copia cliente», più la «Copia vettore» con un vettore; ognuna ha gli spazi per le firme. | Calcolo |
| R31 | Ogni stampa si conta nella colonna «Stampe» e resta nel registro; il PDF non si conserva, si rigenera ogni volta. | Registro |
| R32 | Un DDT annullato si ristampa con la scritta «ANNULLATO» e la data dell'annullamento. | Automatico |
| R33 | Solo gli amministratori annullano un DDT, con un motivo da 10 a 200 caratteri. Non è configurabile. | Permesso |
| R34 | Annullando un DDT i suoi lotti tornano da restituire e le richieste che aveva chiuso si riaprono; le confezioni vendute tornano nel magazzino; il registro SIAN si aggiorna. | Automatico |
| R35 | Un DDT citato da una fattura elettronica non annullata, anche in bozza, non si annulla: «Il DDT è in una fattura elettronica: elimina la bozza o stornala con una nota di credito, poi annulla il DDT.» Si annulla dopo aver eliminato la bozza, dopo l'annullamento della fattura scartata dallo SdI o quando la sua nota di credito è consegnata o messa a disposizione. | Blocco · cambiata il 29/12/2026 |
| R36 | Una consegna il cui ritiro di sfuso è in un DDT emesso non si annulla: «Il ritiro è nel DDT … del …: annulla prima il DDT in Confezionamento, poi la consegna.» | Blocco · cambiata il 29/12/2026 |
| R37 | Le restituzioni immediate di olio senza deposito non hanno DDT, e la causale proposta parla sempre di «conto deposito». | Automatico · decisa dall'integratore il 30/12/2026 |
| R38 | Il DDT di vendita del confezionato contiene solo lotti del frantoio, etichettati, entro la giacenza del magazzino; causale «Vendita olio confezionato», destinatario «Destinatario (acquirente)». | Blocco |
| R39 | Un lotto del frantoio «in attesa di classificazione» non va in un DDT di vendita: «Il lotto … è in attesa di classificazione: non si vende, non si regala e non va al punto vendita.» Neppure un lotto diventato lampante con la classificazione ([UC-PRO-01](UC-PRO-01-confezionamento.md) R21): «Il lotto … è olio lampante: non si vende, non si regala e non va al punto vendita.» In tutti e due i casi il numero del DDT non si consuma. Dal «Magazzino» la «Vendita con DDT» non è offerta per questi lotti ([UC-PRO-04](UC-PRO-04-magazzino-confezionato.md) R18, R40). | Blocco · obbligo di legge · cambiata il 31/12/2026 |
| R40 | Emettono e stampano i DDT ufficio e amministratori; tablet della molitura, mulettista e sola lettura no. | Permesso |
| R41 | Senza un numero di partenza (R42) il primo DDT dell'anno nel gestionale è il numero 1. Con il numero di partenza prende il successivo: dichiarato l'11, il primo è il 12/2027. | Calcolo · cambiata il 29/12/2026 |
| R42 | Il numero di partenza dei DDT di un anno, cioè l'ultimo numero e la sua data emessi con un altro programma o a mano, lo dichiara solo un amministratore, con un motivo da 10 a 300 caratteri, in Impostazioni › «Dati del frantoio per la fattura elettronica» › «Riprendi la numerazione», scegliendo la serie «DDT · Documenti di trasporto». Si cambia solo finché quell'anno non ha DDT nel gestionale. | Permesso · cambiata il 29/12/2026 |
| R43 | La data dichiarata con il numero di partenza conta come quella del DDT precedente (R12): il primo DDT del gestionale non può avere una data precedente a quella dell'ultimo DDT emesso prima. Dichiarato l'11 del 20/3/2027, un DDT 12 del 19/3 è rifiutato: «Il DDT n. 11 è del 20/03/2027: la data non può precederlo.» | Blocco · cambiata il 29/12/2026 |

## Esempio
Il DDT 11/2026 è del 20/11. Il 21/11 l'ufficio restituisce al cliente n. 123 20 latte da 5 L del lotto L26-0007: litri 20 × 5 = 100,00, numero 12/2026. Restano 10 latte (50,00 L) da restituire. Se l'ufficio provasse a datare il DDT 12 al 19/11, il sistema rifiuterebbe: «Il DDT n. 11 è del 20/11/2026: la data non può precederlo.»

## Che cosa resta registrato
- Il DDT con numero, anno, data, tipo, cliente, causale, trasporto, colli, note, righe, stato e numero di stampe.
- La fotografia delle parti e delle righe al momento dell'emissione, e l'eventuale motivo della data passata.
- Nel registro SIAN la bozza del T9 di ogni lotto restituito, con la categoria che il lotto ha quel giorno ([UC-PRO-01](UC-PRO-01-confezionamento.md) R53), e il documento del ritiro di sfuso (T6).
- Nel «Registro attività»: emissione, ogni stampa, annullamento con il motivo e le richieste riaperte.
- Nel «Registro attività» la dichiarazione del numero di partenza (R42), con il motivo, compare come «Punto di partenza della numerazione impostato», anche per i DDT.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Chiudi la richiesta al DDT che azzera l'ultimo lotto» (Regole amministrative › Confezionamento) | acceso | Il DDT chiude le richieste a zero |
| «Dati del frantoio (mittente dei DDT)» (Impostazioni) | vuoti | Senza ragione sociale, sede legale e partita IVA nessun DDT (R18) |

## Casi d'uso collegati
- [UC-PRO-01 · Confezionare l'olio su richiesta del cliente](UC-PRO-01-confezionamento.md): i lotti da restituire.
- [UC-OLI-01 · Consegnare l'olio al cliente](../olio/UC-OLI-01-consegnare-olio.md): il ritiro di olio sfuso.
- [UC-PRO-04 · Gestire il magazzino del confezionato](UC-PRO-04-magazzino-confezionato.md): la vendita con DDT.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): la fattura differita cita il DDT.
- [UC-SIA-01 · Preparare le registrazioni SIAN dagli eventi](../sian/UC-SIA-01-bozze-dagli-eventi.md): il T9 nasce dal DDT.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Oggi avete numerazioni separate per i DDT di restituzione, di vendita e della sansa, o una sola? | Amministrazione, Titolare | Il programma ne usa una sola (R11), in attesa del commercialista. |
| D2 | Bastano due copie (frantoio e cliente), più quella del vettore? | Ufficio | È il valore di oggi (R30). |
| D3 | Volete un DDT anche quando l'olio torna al cliente subito, senza deposito? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 8 del piano di ripresa): il titolare può cambiarla. Oggi non si può (R37). |
| D4 | L'olio sfuso restituito va descritto con la categoria (extra vergine, biologico…), come nelle vendite di sfuso? | Ufficio, Amministrazione | Oggi c'è solo la botte (R25). |
| D5 | Il programma ora fa così (R35): un DDT citato da una fattura differita non si annulla finché la fattura non è eliminata (bozza) o stornata con una nota di credito. Va bene? | Amministrazione | Prima si annullava senza avviso, e la fattura citava un DDT annullato. |
| D6 | Il programma ora fa così (R18, R19): il messaggio dice all'ufficio che i dati del frantoio li completa un amministratore, e l'ufficio non li vede. Va bene, o l'ufficio deve almeno vederli? | Titolare | Prima il messaggio diceva all'ufficio di completarli lui, in una parte delle Impostazioni che non vede. |
| D7 | Stessa scelta di [UC-PRO-04](UC-PRO-04-magazzino-confezionato.md) D3 (lotti «in attesa» o diventati lampanti; qui R39): rispondete lì. | Titolare | Obbligo di legge (le fonti sono nella domanda a cui rimanda): il programma lo blocca, non è un'impostazione e il titolare non può cambiarla. |
| D8 | L'annullamento di un DDT deve restare solo agli amministratori? | Titolare | Oggi non è configurabile (R33). |
| D9 | Il programma ora fa così (R41, R42): un amministratore dichiara l'ultimo numero di DDT dell'anno emesso prima del gestionale, e il primo DDT prende il successivo. Va bene? Ne avrete già emessi nello stesso anno con un altro programma o a mano? | Amministrazione | Senza il numero di partenza i numeri si ripeterebbero. |
| D10 | Il programma ora fa così (R43): il primo DDT del gestionale non può avere una data precedente a quella dell'ultimo DDT dichiarato, come per le fatture (vedi UC-FIS-01). Va bene? | Amministrazione | Prima la data dichiarata non si controllava. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/delivery_notes.py` (`issue`, `issue_product_sale`, `issue_pomace`, `void` (rifiuta `ddt_invoiced {note_id, einvoice_id}` con una `EInvoiceLine.delivery_note` di una fattura in `drafts.live_invoices()`, 0ec319e), `print_note`, `render_pdf`, `issue_day`, `_transport`, `_packages`, `_raw_lines`, `_snapshot`, `describe_run`, `recipient`, `sender`, `missing_mill_fields`, `REQUIRED_MILL_FIELDS`, `COPIES`, `CATERING_NOTE`, `NOTES_MAX=1000` con troncamento, `MAX_BACK_DAYS=365`; `issue_day` legge la data con `common.parse_day` (445ca836) e rifiuta il futuro con 400 `date_in_future` (6e8c1216; prima `invalid_date`), oltre un anno con 400 `invalid_date`); numerazione `allocate_number` (riga 68; fe56af2f, d70b2199), usata da `issue`, `issue_product_sale`, `issue_pomace` e da `bulk_oil.issue_sale_note`: `numbering.allocate("ddt:<year>")` con `floor` e controllo `ddt_date_before_previous {previous_number, previous_issued_on}` sul DDT precedente dell'anno (anche `voided`) o, se non c'è, sul numero di partenza dichiarato (`numbering.declared_start`, `services/numbering.py:38`). Vendita del confezionato: `issue_product_sale` chiama `finished_goods.require_classified` (`services/finished_goods.py:187`, chiamata in `services/delivery_notes.py:391`) prima del contatore: 409 `category_unclassified_sale {run_id, lot_code, category}` per il `pending` (15fc5ff) e 409 `category_lampante_sale` per il `lampante` (9cf4f37c), tutti e due tradotti in `labels.errors` (il secondo da 6840129a; testi «… non si vende, non si regala e non va al punto vendita.» da 85cd8eb1); il `MovementFlyout` del «Magazzino» non offre `sale` per un lotto `pending` o `lampante` (`labelsModel.notForSale`, 761acfa0). DDT di vendita di sfuso: `services/bulk_oil.py` (stessa serie, descrizione con la categoria della riga); sansa: `services/pomace.py` → `issue_pomace` (409 `movement_without_counterparty` per un'uscita salvata senza controparte, da 40d71018; prima `counterparty_required`).
- Numero di partenza (f86b32a): `services/einvoicing/starts.py` con la serie `DDT` (chiave `delivery_notes.key(year)`), `Counter.start_number` (migrazione 0135); `numbering.allocate` non scende sotto `start_number` (`services/numbering.py:32`). `PUT /api/v1/numbering/start/` `{series: "DDT", year, last_number, last_date, reason}` (`einvoicing.policy` ADMINS); `last_date` è obbligatoria con un numero ed è letta da `allocate_number` come data del DDT precedente (d70b2199). UI (dbd2bf1a): `features/einvoicing/NumberingDrawer.jsx`, aperto da «Riprendi la numerazione» in `MillEInvoiceDataPanel.jsx` (solo `einvoicing.policy`), serie `DDT_SERIES` «DDT · Documenti di trasporto», anni precedente, corrente e successivo; testi senza «fatture» (e42aa5a3). Audit `einvoice.series_start_set`. Annullo della consegna con il ritiro in un DDT: `stock.refuse_in_ddt` da `services/molenda.py:568` (cc653df8), testo `molenda.undo_refused.movement_in_ddt` (ecb09323).
- Viste: `apps/backend/oilmill/views/bottling.py` (`/delivery-notes/` STAFF, `/delivery-notes/{id}/pdf/` STAFF, `/delivery-notes/{id}/void/` `roles_required(*ADMINS)`, `/delivery-notes/bulk-candidates/`); vendita del confezionato `POST /finished-goods/sales/` in `views/labels.py` (`capability("labels.write")`).
- Modello: `DeliveryNote` (`KIND_OIL_RETURN`, `KIND_PRODUCT_SALE`, `KIND_OIL_SALE`, `KIND_POMACE`; `DEFAULT_REASON`, `PRODUCT_SALE_REASON`), `DeliveryNoteLine`.
- UI: `apps/web-ui/src/features/bottling/DdtFlyout.jsx`, `DdtTab.jsx`, `ddtPrint.js`, `MillLegalDataPanel.jsx` (montato in `pages/SettingsPage.jsx` solo con `isMillSettingsAdmin`); capability `ddt.issue` (STAFF), `ddt.void` (ADMINS). Etichette `bottling.ddt.*`, `bottling.errors.*`, `bottling.legal.*`.
- SIAN: `sian_hooks.on_delivery_note` / `on_delivery_note_voided` (`ddt:<id>:run:<run id>`: T9 per i lotti dei clienti, S1/S2/S3 per i lotti del frantoio; documento del T6). Da 111e9e94 T9 e S1/S2/S3 prendono la categoria del lotto al momento del DDT (`sources.lot_category` con `ddt_moment`: «in attesa» prima della classificazione che l'ha riclassificato), e `_note_keys` risincronizza anche l'O0/T10 dei lotti riclassificati (`lot_classification_keys`), i cui litri contano i DDT emessi prima della classificazione (UC-PRO-01 R52).
- Test: `apps/backend/oilmill/tests/test_delivery_notes.py`, `test_ddt_pdf.py`, `test_finished_goods.py`; E2E `tests/e2e/bottling.spec.js`, `tests/e2e/products.spec.js`.
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §8.3; `docs/specs/amministrazione-parere-ondata-f.md` §1, decisioni 6-9; `docs/specs/parere-ondata-h.md` §4.2 punto 8; scelte provvisorie 8 e 22 in `docs/piano-ripresa.md` §4. Domande al commercialista (piano §7): numerazione, copie, causale, indirizzo del destinatario.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R39 | `issue_product_sale` (e `finished_goods.record_movement`) non guardano la categoria del lotto, mentre il banco rifiuta `sale_category_not_retail` per l'olio in attesa: contrasta con la scelta provvisoria 22 («non si vende mai»). Vedi anche UC-PRO-04 X2. **Risolta in 15fc5ff il 29/12/2026**: R39, da confermare con D7. Scarto: si blocca solo il `pending`, non il `lampante` della proposta; con 38d0e73 un lotto «in attesa» può diventare lampante alla classificazione (UC-PRO-01 R21) e allora esce con il DDT di vendita (`services/finished_goods.py:188-193`). **Risolta in 9cf4f37c il 29/12/2026** anche la parte lampante: 409 `category_lampante_sale` (`services/finished_goods.py:197-199`; R39, scelta provvisoria con D7). | Rifiutare nel DDT di vendita i lotti `pending` (e `lampante`), come `retail._check_lot`; da decidere con D7. |
| X2 | R35 | `delivery_notes.void` non controlla le `EInvoiceLine.delivery_note` di fatture vive; `drafts` controlla lo stato del DDT solo alla creazione della bozza e `issue` non lo ricontrolla. Una TD24 può citare un DDT annullato. **Risolta in 0ec319e il 29/12/2026**: R35, da confermare con D5. La generazione non ricontrolla il DDT, ma non serve più: con una fattura viva, anche in bozza, il DDT non si annulla. | Rifiutare l'annullamento con una fattura viva che lo cita (come `bulk_oil.void_bulk_sale` con `sale_invoiced`) e ricontrollare il DDT alla generazione; da decidere con D5. |
| X3 | R25 | Le righe `bulk` della restituzione dicono «Olio sfuso, botte …»; il DDT di vendita di sfuso (`bulk_oil`) descrive categoria, biologico e DOP. La colonna stampata è «Descrizione dei beni (natura e qualità)». | Descrivere lo sfuso con la categoria della giacenza del cliente; da decidere con D4. |
| X4 | R36 | Punto aperto del piano §6: un `return_bulk` nato da una consegna si storna con l'annullamento della consegna e non è coperto da `movement_in_ddt`; il DDT resta emesso con un ritiro stornato. **Risolta in cc653df8 il 29/12/2026** (già prima di 0e683540; testo ecb09323): R36. | Rifiutare l'annullamento della consegna finché il ritiro è in un DDT emesso. |
| X5 | R18, R19 | `bottling.errors.mill_data_missing` dice «completali nelle Impostazioni», ma `MillLegalDataPanel` è visibile solo agli ADMINS. **Risolta in 5732bae8 il 29/12/2026**: il testo dice «li completa un amministratore nelle Impostazioni» (R18); il pannello resta dei soli ADMINS, da confermare con D6. | Dire all'ufficio di rivolgersi a un amministratore, o mostrargli i dati in sola lettura; da decidere con D6. |
| X6 | R28 | La ristampa prende dalla fotografia nome e dati del frantoio, ma il logo da `AppConfiguration` attuale. | Fissare anche il logo all'emissione, o accettarlo come voluto. |
| X7 | R41, D9 | Il numero è `numbering.allocate("ddt:<anno>")` (`services/delivery_notes.py`), senza un numero di partenza; il contatore nell'admin è in sola lettura. Vedi UC-FIS-01, stessa differenza per le fatture. **In parte risolta in f86b32a il 29/12/2026**: R41, R42. Scarto: per i DDT conta solo il numero; la data dichiarata non entra in `ddt_date_before_previous` (`services/delivery_notes.py:347-354`), il controllo della data contro l'ultimo DDT di prima non c'è ancora (R43, D10). Resta che nessuna pagina offre il numero di partenza; i testi dicono «fatture» anche per i DDT (`einvoicing.codes.series_in_use`, `audit.types.einvoice_series_start_set`). Da confermare con D9. **In parte risolta in dbd2bf1a ed e42aa5a3 il 29/12/2026**: la pagina (R42) e i testi. Resta solo la data (R43, D10; ora `services/delivery_notes.py:305-312`). **Risolta in d70b2199 il 29/12/2026**: la data dichiarata entra nel controllo (`allocate_number`, `services/delivery_notes.py:68`; R43), da confermare con D10. | Numero di partenza per anno, come per le serie delle fatture. |
