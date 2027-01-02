---
id: UC-FIS-02
titolo: Registrare i documenti commerciali del registratore telematico
area: Fatture elettroniche e registratore telematico
attori: [Banco, Ufficio, Amministrazione]
revisori: [Amministrazione, Banco]
stato: da revisionare
versione: 9
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-FIS-02 · Registrare i documenti commerciali del registratore telematico

## In breve
Il registratore telematico (RT) stampa il documento commerciale (lo «scontrino»), fa la chiusura del giorno e trasmette i corrispettivi all'Agenzia delle Entrate. Il gestionale **non parla con il registratore**: l'operatore copia nel gestionale i dati del documento stampato.

Così il gestionale sa quali partite, incassi e vendite al banco sono certificati, e confronta i pagamenti elettronici con il POS e i totali del giorno con la chiusura. I documenti sono di tre tipi: vendita, annullo e reso.

## Chi lo fa e quando
- **Banco** (ufficio e amministratori): alla conferma di ogni vendita al banco ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)).
- **Ufficio**: per un documento emesso fuori dal banco, per esempio per la molitura di un privato, da «Fatture elettroniche» › «Documento commerciale RT».
- **Amministratori**: registrano annulli e resi da «Documento commerciale RT»; al banco li registra chi è indicato in «Chi annulla e registra i resi».
- Ogni volta che il registratore stampa un documento.

## Prima di iniziare
- Il documento è già stato stampato dal registratore: il gestionale ne riporta i dati.
- Per collegare partite e incassi: il cliente è in anagrafica e gli incassi sono registrati ([UC-PAG-03](../pagamenti/UC-PAG-03-incassi-crediti.md)).

## Come si svolge
**Al banco**
1. L'operatore prepara la vendita e la prenota; poi emette il documento sul registratore.
2. Copia «Matricola RT», «Numero del documento» e, se serve, «Data del documento» e «Importo stampato». Il sistema propone la matricola e il numero successivo all'ultimo documento registrato.
3. Con «Conferma con il documento» il sistema registra il documento e conferma la vendita.

**Fuori dal banco**
1. L'ufficio apre «Fatture elettroniche» › «Documento commerciale RT».
2. Sceglie il «Tipo»: «Vendita», «Annullo» o «Reso». Per annullo e reso sceglie il «Documento originale»: quelli delle vendite al banco sono segnati «… · vendita al banco» e non si scelgono (R19).
3. Scrive «Matricola dell'RT», «Numero» e «Data del documento», poi gli importi divisi in «Contanti», «Pagamento elettronico» e «Non riscosso».
4. Se vuole indica la «Ripartizione IVA (facoltativa)» e il «Cliente (facoltativo)». Per una vendita sceglie le «Partite certificate» e gli «Incassi documentati» del cliente.
5. Conferma con «Registra il documento».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Vendita al banco confermata prima di stampare il documento | Con «Conferma senza documento» la vendita è confermata; il documento si registra dopo con «Registra documento» dall'elenco delle vendite ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)). |
| V2 | Annullo di una vendita al banco | Si fa dal banco con «Annulla»: si copia il documento di annullo stampato dal registratore, dello stesso importo, e la merce torna in giacenza. |
| V3 | Reso di una parte di una vendita al banco | Si fa dal banco con «Reso»: si copia il documento di reso e le confezioni vanno in quarantena ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)). |
| V6 | Documento di una vendita al banco registrato male (lo scontrino stampato è giusto) | Un amministratore lo storna da Crediti › «Documenti fiscali» come «Errore di inserimento»; la vendita torna «Da emettere» e dal banco si registra quello giusto (R34). |
| V4 | Il cliente del banco chiede la fattura | La bozza di fattura rimanda al documento commerciale ([UC-FIS-01](UC-FIS-01-fattura-elettronica.md)). |
| V5 | Molitura di un cliente privato pagata con lo scontrino | Da «Documento commerciale RT» si registra la vendita collegando la partita e l'incasso del cliente. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Il gestionale non stampa e non trasmette nulla: l'operatore riporta i dati del documento stampato dal registratore. | Automatico · scelta provvisoria |
| R2 | La «Matricola» ha da 1 a 20 lettere e cifre; le minuscole diventano maiuscole. | Blocco |
| R3 | Il numero si scrive come lo stampa il registratore, chiusura e progressivo di 4 cifre ciascuno: per esempio 0042-0017. | Blocco |
| R4 | La data vuota è oggi; non può essere futura. | Calcolo |
| R5 | Il totale del documento è la somma di contanti, pagamento elettronico e non riscosso; nessuno è negativo e il totale deve essere maggiore di zero. | Calcolo |
| R6 | La ripartizione IVA è facoltativa; se c'è deve dare esattamente il totale. Un'aliquota zero vuole la natura e nessuna imposta. | Blocco |
| R7 | Lo stesso tipo di documento con la stessa matricola, numero e data non si registra due volte: «Esiste già un documento con lo stesso tipo, matricola, numero e data.» | Blocco |
| R8 | Un documento di vendita può certificare partite del cliente e documentare suoi incassi; i collegamenti alle partite non superano l'importo del documento. Il documento di una vendita al banco invece non ne collega: «Il documento di una vendita al banco non collega partite né incassi.». | Blocco · cambiata il 01/01/2027 |
| R9 | Un incasso già documentato da un altro documento non si collega. | Blocco |
| R10 | Da «Documento commerciale RT» annulli e resi li registrano solo gli amministratori. | Permesso |
| R11 | Annullo e reso indicano il documento originale: un documento di vendita non ancora annullato. | Blocco |
| R12 | L'annullo ha l'importo intero del documento originale: «L'annullo ha l'importo del documento originale (…).» | Blocco |
| R13 | Il reso non supera quanto resta del documento originale dopo i resi precedenti. | Blocco |
| R14 | Un reso che non esaurisce l'originale lascia l'avviso «Reso parziale: il documento originale resta valido per …». | Avviso |
| R15 | Annullo e reso non possono avere una data precedente all'originale e sono del suo stesso cliente; con il cliente vuoto prendono quello dell'originale. | Blocco |
| R16 | Annullo e reso non certificano partite né incassi. | Blocco |
| R17 | L'annullo, o il reso che esaurisce l'originale, annulla il documento originale con il numero e la data del nuovo documento: le partite e gli incassi che certificava non sono più certificati. | Automatico |
| R18 | Un annullo vuole l'importo intero anche quando l'originale ha già un reso parziale. | Blocco |
| R19 | Da «Documento commerciale RT» non si annullano né si rendono i documenti delle vendite al banco, qualunque sia lo stato della vendita. Nella scelta del «Documento originale» compaiono segnati «… · vendita al banco» e non si scelgono; la pagina dice «Le vendite al banco si annullano e si rendono dal Banco.» con «Apri le vendite del banco», che apre le vendite del giorno della vendita. Se il programma lo rifiuta lo stesso: «Il documento è della vendita al banco n. …: annulla la vendita dal Banco, che registra anche il documento di annullo.» (o «… registra il reso dal Banco …»). Dal banco l'annullo e il reso riportano anche merce, sottoprodotti e S0. | Blocco · cambiata il 30/12/2026 |
| R20 | Al banco l'importo del documento deve essere quello della vendita: «Il documento del registratore (…) non ha l'importo della vendita (…).» | Blocco |
| R21 | Al banco il documento non può avere una data precedente alla vendita. | Blocco |
| R22 | Al banco la ripartizione IVA si calcola dalle righe della vendita; manca se una riga ha aliquota zero. | Calcolo |
| R23 | Al banco il numero proposto è quello dell'ultimo documento registrato più uno, con la stessa chiusura: dopo la chiusura del giorno l'operatore lo corregge. | Calcolo |
| R24 | Al banco annulli e resi li fa chi è indicato in «Chi annulla e registra i resi»: all'inizio solo gli amministratori. | Permesso · configurabile |
| R25 | Al banco il reso richiede che la vendita abbia il suo documento commerciale, non annullato. | Blocco |
| R26 | Una vendita al banco con una fattura elettronica non si annulla: prima si elimina la bozza o si fa la nota di credito. | Blocco |
| R27 | Una vendita al banco confermata senza documento apre un punto di riconciliazione, che si chiude da solo quando il documento viene registrato. | Automatico · configurabile |
| R28 | Se il documento ha incassi o una vendita al banco collegati, la parte elettronica si confronta con il POS: una differenza apre «Pagamento elettronico RT diverso dal POS», di severità alta. | Automatico |
| R29 | Un documento di vendita senza incassi, partite né vendite collegati, dopo i giorni di «Giorni prima di «documento senza riscontro»», apre «Documento senza riscontro». Annulli e resi mai. | Automatico · configurabile |
| R30 | Nella chiusura del giorno il totale atteso di un registratore è: vendite del giorno meno annulli e resi del giorno. Le vendite annullate da un annullo restano nel giorno della vendita; quelle annullate per errore di inserimento non contano. | Calcolo |
| R31 | Un documento commerciale si può registrare anche da Crediti › documenti fiscali, con regole diverse: numero libero, matricola facoltativa, senza ripartizione dei pagamenti. | Automatico |
| R32 | Fattura chiesta per una vendita al banco: il sistema avvisa «Fattura e documento commerciale della stessa vendita: come non contare due volte i corrispettivi è da verificare.» | Avviso |
| R33 | Possono registrare documenti di vendita l'ufficio, gli amministratori e il titolare; tablet della molitura, mulettista e sola lettura no. | Permesso |
| R34 | Da Crediti › «Documenti fiscali» il documento di una vendita al banco, qualunque sia lo stato della vendita, non si annulla con un annullamento fiscale: la riga offre «Annulla dal banco», che apre le vendite del banco del giorno della vendita, e il programma rifiuta l'annullamento fiscale («Il documento è della vendita al banco n. …: l'annullamento fiscale si registra dal Banco.»). Con «Storna» un amministratore lo annulla solo come «Errore di inserimento» («Solo per un documento registrato male: lo scontrino stampato resta valido e la vendita torna «Da emettere»…»): la vendita resta confermata, con merce e S0, il banco offre di nuovo «Registra documento» e in «Riconciliazione» si apre subito «Vendita senza documento commerciale» ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md) R24). | Blocco · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |

## Esempio
Documento di vendita 0042-0017 del 12/12, matricola 99MEX012345 (esempio), totale 50,00 €: 30,00 € in contanti e 20,00 € con il POS. È collegato a un incasso POS di 15,00 €: si apre «Pagamento elettronico RT diverso dal POS» per 5,00 €.

Reso parziale 0043-0002 del 13/12 di 20,00 €: resta valido per 30,00 €. Un secondo reso di 30,00 € esaurisce l'originale e lo annulla. Un annullo dopo il primo reso deve invece essere di 50,00 € (R18): la chiusura del 13/12 sottrarrebbe 70,00 € per una vendita di 50,00 €.

## Che cosa resta registrato
- Il documento con tipo, matricola, numero, data, importi per pagamento, ripartizione IVA, cliente e documento originale.
- Il collegamento alle partite, agli incassi e alla vendita al banco.
- Sull'originale annullato: numero e data del documento di annullo o di reso.
- Nel «Registro attività»: ogni documento registrato con i suoi importi, l'annullamento dell'originale, i collegamenti.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Adattatore del registratore telematico» (Regole amministrative › Fatturazione elettronica) | manual | L'operatore copia i dati (R1): non ce n'è un altro |
| «Chi annulla e registra i resi» (Regole amministrative › Banco) | Amministratori | R24 |
| «Vendita senza documento del registratore» (Regole amministrative › Banco) | Punto di riconciliazione di severità alta | R27 |
| «Giorni prima di «documento senza riscontro»» (Regole amministrative › Crediti e incassi) | 7 | R29 |

## Casi d'uso collegati
- [UC-PRO-05 · Vendere al banco](../prodotto/UC-PRO-05-vendita-banco.md): la vendita, la chiusura giornaliera e la S0.
- [UC-FIS-01 · Emettere una fattura elettronica](UC-FIS-01-fattura-elettronica.md): la fattura chiesta al banco.
- [UC-PAG-03 · Registrare incassi e crediti](../pagamenti/UC-PAG-03-incassi-crediti.md) e [UC-PAG-05 · Registrare i documenti fiscali](../pagamenti/UC-PAG-05-documenti-fiscali.md): incassi e documenti che il documento commerciale certifica.
- [UC-PAG-06 · Riconciliare](../pagamenti/UC-PAG-06-riconciliazione.md): POS, documenti senza riscontro, chiusura che non torna.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quale registratore telematico usate (marca e modello) e come si collega (rete, USB)? | Titolare | Oggi i dati si copiano a mano (R1): con il modello si può valutare il collegamento diretto. In pausa (piano di ripresa §8.1, n. 61). |
| D2 | Alla molitura dei privati date lo scontrino o la fattura? | Ufficio, Amministrazione | Il gestionale permette entrambi (V5). |
| D3 | Vi capita di annullare uno scontrino dopo averne reso una parte? | Banco, Amministrazione | Oggi l'annullo vuole comunque l'importo intero (R18). |
| D4 | Il programma ora fa così (R19): annulli e resi degli scontrini del banco si registrano solo dal banco. Va bene? | Banco, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 49 del piano di ripresa): il titolare può cambiarla. Prima si potevano registrare anche da «Documento commerciale RT», senza aggiornare merce e vendita. |
| D5 | Registrate scontrini anche da Crediti › documenti fiscali? | Ufficio | Esistono due modi con controlli diversi (R31). |
| D6 | Quando il cliente chiede la fattura dopo lo scontrino, come la gestite oggi nei corrispettivi? | Amministrazione | Il doppio conteggio è da verificare (R32), anche con il commercialista. |
| D7 | Il programma ora fa così (R34): dai «Documenti fiscali» il documento di una vendita al banco si storna solo per un errore di inserimento, e la vendita torna «Da emettere»; l'annullo fiscale si fa solo dal banco. Va bene, o anche l'errore di inserimento va corretto solo dal banco? | Amministrazione, Titolare | Decisa dall'integratore il 30/12/2026 (scelta 49 del piano di ripresa): il titolare può cambiarla. Prima un amministratore annullava il documento senza effetti su merce e S0. |

<!-- tecnico -->
## Riferimenti tecnici
- Adattatore: `apps/backend/oilmill/services/einvoicing/rt.py` (`RtAdapter`, `ManualRtAdapter.record`, `last_document`, `RT_ADAPTERS`, `rt_adapter`); `NUMBER_RE = ^[0-9]{4}-[0-9]{4}$`, `SERIAL_RE = ^[A-Z0-9]{1,20}$`; `_split`, `_breakdown`; `void_amount_mismatch`, `return_exceeds_original`, `date_before_original`, `rt_customer_mismatch`, `links_not_allowed`, `rt_original_invalid`, `document_voided`; `credits.void_document(void_kind="fiscal_cancellation")`; `retail_branch` → `services/retail.attach_document`. `_refuse_counter_document` (riga 67, chiamata alla riga 236; 5136255): 409 `use_source_action {document_id, retail_sale_id, action: void_retail_sale | retail_return}` se l'originale certifica una `RetailSale` e `record` non riceve quella vendita come `retail_sale` (lo passa solo `services/retail`).
- Vista: `POST /api/v1/rt-documents/` (`RtDocumentsView`, `capability("einvoice.issue")` + `fields_require(ADMINS, "rt_original_id")`); il banco chiama `rt.record` dal servizio (`retail.confirm`, `record_document`, `void`, `return_sale`) con i permessi `retail.sell` e `retail_void_roles`.
- Banco: `services/retail.py` (`_document_body`, `vat_breakdown`, `rt_day_totals`, `close_difference`, `invoice_note`, `INVOICE_DOUBLE_COUNT`, `rt_document_missing`, `sale_invoiced`); UI `features/retail/SaleTab.jsx` (`nextNumber` in `retailModel.js`).
- Documenti manuali: `services/credits._document_fields`, `create_document` (UI `features/credits/FiscalDocumentsTab.jsx`), `rt_document_kind=""`: contano come vendite in `rt_day_totals` e come originali in `rt.record`, ma non in `last_document`.
- Storno dai documenti fiscali (db63fa8e, c82bb262): `credits.void_document` (`services/credits.py:1543`, `allow_counter`): con una `RetailSale` del documento e `void_kind` `fiscal_cancellation` 409 `use_source_action {document_id, retail_sale_id, sold_on, action: void_retail_sale}` (riga 1558); con `entry_error` blocca la vendita, la stacca dal documento con `rt_document_pending=True` (riga 1599) e scrive `retail_sale_id` nell'audit `fiscal_document.voided`; `rt.record` passa `allow_counter=True`. Righe di `/fiscal-documents/` con `retail_sale_id` e `sold_on` della vendita più recente del documento, qualunque sia il suo stato (`views/credits.py:576-577`, `:640-641`). UI (e55245f9, a01a370f, 754f2c26): `FiscalDocumentsTab.jsx:309-320`, per `retail_sale_id` non vuoto «Storna» con il solo `entry_error` (`VoidModal` `kinds`, testo `credits.fiscal.void_counter_help`, «Da emettere» da 2df7fafa) e «Annulla dal banco» (`/retail?tab=sales&date=<sold_on>`, o `issued_on` senza `sold_on`); il 409 `use_source_action` si legge in `credits.errors.use_source_action`. Riconciliazione dopo l'`entry_error`: `refresh_reconciliation(document=document, retail_sale=locked_sale)` (`services/credits.py:1609`, 97ee7910; da 445ca836 `services/common.refresh_reconciliation` al posto di `_refresh`), vedi UC-PRO-05 X7. Da c757ad46 `void_document` blocca prima i clienti del documento e dei suoi incassi, e l'annullo o il reso da `rt.record` anche i clienti e le partite dell'originale (`_customer_ids`, `locked_original`): lo stesso ordine dello storno di un incasso. Da 3c85007b (#171) `ManualRtAdapter.record` blocca i clienti con `credits.lock_customers` (prima `rt._lock_customers`, tolta), la stessa funzione degli incassi, del banco e della cooperativa, e `locked_original` è pubblica (la usa anche `einvoicing/issue._refresh_after`): stesse righe, stesso ordine.
- Riconciliazione: `services/reconciliation.detect_documents` (`RT_POS_MISMATCH` alta in `severity_for`, `DOCUMENT_UNMATCHED` dopo `document_unmatched_grace_days`, annulli e resi esclusi).
- UI: `apps/web-ui/src/features/einvoicing/RtDocumentFlyout.jsx` (annullo e reso con `einvoice.override`; la data si chiama `einvoicing.rt.date` «Data del documento», f7361764; originali del banco, `retail_sale_id` non vuoto (`RtDocumentFlyout.jsx:23`, 754f2c26; prima `retail_sales_count > 0`), disabilitati con `einvoicing.rt.counter_option` e `counter_hint`, 409 `use_source_action` tradotto con `einvoicing.codes.use_source_action_<action>`, 96009d72; «Apri le vendite del banco» sul giorno `sold_on` o `issued_on`, 1e63f74e), `pages/EInvoicesPage.jsx`; etichette `einvoicing.rt.*`, `retail.rt.*`.
- Test: `apps/backend/oilmill/tests/test_rt_documents.py` (F-17, annullo, resi parziali, validazione), `test_retail.py`, `test_fiscal_documents.py`; E2E `tests/e2e/einvoices.spec.js` (documento RT con POS che non torna), `tests/e2e/retail.spec.js`.
- Specifiche: `docs/specs/parere-ondata-g.md` §3.6; `docs/specs/parere-ondata-h.md` §5.2 (banco); scelte provvisorie 12 e 27 in `docs/piano-ripresa.md` §4. Domande per il commercialista: molitura dei privati con il documento commerciale (§3.11 n. 1), fattura chiesta dopo il documento commerciale (piano §7).
- Da 26fd266a (#114) un documento RT che nomina una vendita al banco e porta collegamenti o incassi dà 400 `sale_document_without_links` (`services/einvoicing/rt.py:202-206`): il banco blocca la vendita e gli articoli prima di partite, crediti e incassi.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R18 | `ManualRtAdapter.record` confronta l'annullo con `original.amount`, non con quanto resta dopo i resi: annullo e resi parziali insieme superano l'originale e `rt_day_totals` sottrae troppo. Il banco invece rifiuta l'annullo dopo un reso (`sale_has_returns`). | Rifiutare l'annullo di un originale con resi, o pretendere l'importo residuo; da decidere con D3. |
| X2 | R19 | `rt.record` non controlla se l'originale certifica una `RetailSale`: un annullo o reso dal form generico annulla il documento del banco senza stornare merce, sottoprodotti e S0; dopo, la vendita confermata accetta un nuovo documento (`attach_document`). **In parte risolta in 5136255 il 29/12/2026**: R19, da confermare con D4. Resta un'altra strada fuori dal banco: da Crediti › documenti fiscali un amministratore annulla il documento della vendita (`credits.void_document`, che non guarda la `RetailSale`) e merce, sottoprodotti e S0 restano; la vendita torna «senza documento» (UC-PRO-05 R24). **Risolta in db63fa8e e c82bb262 il 29/12/2026** (interfaccia e55245f9, a01a370f, 96009d72, 1e63f74e): dai documenti fiscali l'annullamento fiscale del documento del banco è rifiutato (R34). Scarto: l'errore di inserimento resta ammesso e rimette la vendita in attesa del documento (scelta provvisoria, D7); il modulo RT non offre gli originali del banco (R19). Vedi UC-PRO-05 X7 per la riconciliazione. | Rifiutare annullo e reso di un documento del banco fuori dal banco; da decidere con D4. |
| X3 | R31 | Due vie per lo stesso documento: `credits.create_document` (numero libero, senza matricola obbligatoria, senza ripartizione) e `rt.record` (`zzzz-nnnn`, matricola, ripartizione). Il controllo dei doppioni confronta il numero esatto: lo stesso scontrino scritto in due formati entra due volte. | Far passare i documenti commerciali solo da `rt.record`; da decidere con D5. |
