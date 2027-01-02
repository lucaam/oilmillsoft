---
id: UC-PAG-05
titolo: Registrare i documenti fiscali
area: Prezzi, addebiti e pagamenti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Amministrazione, Ufficio]
stato: da revisionare
versione: 9
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PAG-05 · Registrare i documenti fiscali

## In breve
Ogni incasso deve avere il suo documento fiscale: lo scontrino (documento commerciale) del registratore, una fattura, oppure un «altro» documento (autofattura, operazione esonerata…). Il gestionale **registra** i documenti già emessi, li **collega** agli incassi e alle partite e calcola quanto di ogni partita è **certificato**.

Le fatture elettroniche emesse dal gestionale e i documenti del registratore telematico hanno i loro casi d'uso ([UC-FIS-01](../fatture/UC-FIS-01-fattura-elettronica.md), [UC-FIS-02](../fatture/UC-FIS-02-documento-commerciale-rt.md)) ma compaiono nella stessa lista.

## Chi lo fa e quando
- **Ufficio** (e amministratori): registra e collega i documenti, insieme all'incasso o dopo.
- **Amministratori** (Amministrazione e Titolare): stornano un documento sbagliato e confermano i documenti «altro»; solo loro vedono i documenti delle fatture emesse per conto dei soci della cooperativa (R31).

## Prima di iniziare
- Il documento emesso, con numero, data e importo; per lo scontrino anche la matricola del registratore.
- Per collegarlo: l'incasso o la partita del cliente (con consegna o credito).

## Come si svolge
1. **Con l'incasso** ([UC-PAG-03](UC-PAG-03-incassi-crediti.md)): in «Documento fiscale» si scrivono numero, data, matricola e importo del documento commerciale o della fattura.
2. **Dopo l'incasso**: nella scheda «Contabilità» del cliente, sull'incasso «senza documento», «Collega documento»: un documento nuovo o uno già registrato.
3. **Da solo**: in «Crediti aperti», scheda «Documenti fiscali», «Nuovo documento»: «Tipo», «Numero», «Matricola del registratore», «Data», importo, «Cliente», «Collegamenti ai crediti»; poi «Salva documento».
4. **Per una partita**: dalla riconciliazione, «Documento della partita» mostra «Da certificare … (molenda …), certificato …» e collega un documento con l'importo da certificare. Oppure, nella scheda «Contabilità» del cliente, «Collega un documento» sul credito della partita: si sceglie un documento già registrato e l'«Importo da collegare», poi «Collega».
5. **Togliere un collegamento**: nella scheda «Contabilità» del cliente, sul documento di un credito, «Scollega il documento» e la conferma.
6. La lista si filtra per tipo, «Senza collegamenti», «Solo da confermare» e si cerca per numero o cliente.
7. Un amministratore usa «Storna» per un documento sbagliato e «Conferma» per un «altro» da confermare. Sullo scontrino di una vendita al banco «Storna» corregge solo un errore di inserimento; per annullare la vendita c'è «Annulla dal banco» (R36-R38).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Partita pagata in parte con la molenda | Lo scontrino della consegna comprende anche il valore della molenda (R10). |
| V2 | Fattura elettronica emessa dal gestionale | Si annulla solo con una nota di credito e le sue partite non si cambiano da qui. |
| V3 | Annullo o reso del registratore, nota di credito, autofattura elettronica | Non certificano nulla e non si collegano. |
| V4 | Scontrino del banco | È collegato alla vendita al banco ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)), non a un incasso; nella lista la vendita conta tra gli «Incassi collegati» (R29). Da qui si storna solo come errore di inserimento; l'annullo si registra dal banco (R36-R38). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Il numero è obbligatorio (al massimo 40 caratteri), la matricola facoltativa (al massimo 20), la data non può essere futura. | Blocco |
| R2 | L'importo è obbligatorio e maggiore di zero, tranne per un documento commerciale scritto con l'incasso: senza importo prende quello dell'incasso. | Blocco |
| R3 | Per una fattura scritta con l'incasso l'importo è obbligatorio: «Indica l'importo della fattura.» | Blocco |
| R4 | Non si registra un doppione: «Esiste già un documento con lo stesso tipo, matricola, numero e data.» Un documento stornato non conta. | Blocco |
| R5 | Un documento non si modifica: si storna e se ne registra uno nuovo. | Blocco |
| R6 | Un «Altro documento» richiede il «Sottotipo» (Autofattura, Operazione esonerata, Altro) e una nota di almeno 10 caratteri. | Blocco |
| R7 | Un «Altro documento» di sottotipo «Altro» certifica solo dopo la «Conferma» di un amministratore; fino ad allora l'incasso resta «senza documento». | Conferma |
| R8 | Autofattura e operazione esonerata certificano subito, senza conferma. | Calcolo |
| R9 | Collegato a un incasso, il documento si collega alle stesse partite dell'incasso, per le stesse somme, entro il suo importo. | Automatico |
| R10 | Se l'importo del documento lascia spazio, il collegamento comprende anche il valore della molenda di quelle partite ancora da certificare. | Automatico |
| R11 | Un documento già registrato si collega a un incasso solo se è dello stesso cliente o senza cliente («Il documento è di un altro cliente.») e non è stornato («Il documento è stornato.»). | Blocco |
| R12 | Un incasso ha un solo documento valido: «L'incasso ha già un documento fiscale.» | Blocco |
| R13 | I collegamenti alle partite non superano l'importo del documento («I collegamenti superano l'importo del documento.») e una partita si collega una volta sola («Il documento è già collegato a questo credito.»). | Blocco |
| R14 | Si collega solo una partita con una consegna o un credito: «La partita non ha né una consegna né un credito da certificare.» | Blocco |
| R15 | Un documento senza cliente prende il cliente della prima partita a cui si collega, quando si registra con i collegamenti o si collega a una partita. Collegato a un incasso, invece, resta senza cliente. | Automatico |
| R16 | Annulli e resi del registratore, note di credito e autofatture elettroniche non si collegano: «Il documento è una rettifica, un'autofattura, un annullo o un reso: …» | Blocco |
| R17 | Una fattura elettronica non si storna da qui: «Una fattura elettronica si annulla con una nota di credito (TD04), dalle fatture elettroniche.» Le sue partite non si cambiano. | Blocco |
| R18 | Una fattura elettronica certifica solo quando è consegnata al cliente o emessa senza consegna; generata e non ancora inviata, o scartata, non certifica. | Calcolo |
| R19 | Solo gli amministratori stornano un documento, scegliendo «Errore di inserimento» o «Annullamento fiscale» e scrivendo un motivo di almeno 3 caratteri. | Permesso |
| R20 | Per un «Annullamento fiscale» servono numero e data del documento rettificativo, non prima della data del documento e non futura: altrimenti «Il documento rettificativo non può precedere quello annullato.». | Blocco · cambiata il 01/01/2027 |
| R21 | Dopo lo storno gli incassi collegati restano «senza documento» e i collegamenti non certificano più. Il punto «Incasso senza documento» si apre di nuovo, sempre: questo punto non si chiude a mano ([UC-PAG-06](UC-PAG-06-riconciliazione.md) R18). | Automatico · cambiata il 29/12/2026 |
| R22 | Stornare un incasso non storna il suo documento: il documento resta valido e collegato alle partite. | Automatico |
| R23 | Collegare, togliere o stornare una fattura ricalcola la scadenza dei crediti di un'impresa ([UC-PAG-08](UC-PAG-08-scadenze-termini.md)). | Automatico |
| R24 | Di una partita consegnata è «da certificare» il totale della consegna (denaro e molenda); «certificato» è la somma dei collegamenti dei documenti validi. | Calcolo |
| R25 | Manca da certificare: il valore della molenda più gli incassi con documento, meno il certificato. Un incasso senza documento non conta qui: è già un punto aperto. | Calcolo |
| R26 | Il ritardo di certificazione sono i giorni tra l'incasso (o la consegna, per la molenda) e la data del documento. | Calcolo |
| R27 | Registrano e collegano ufficio e amministratori; stornano e confermano solo gli amministratori. | Permesso |
| R28 | Nel registro attività restano creazione, collegamento, scollegamento, storno (con tipo e documento rettificativo) e conferma di ogni documento. | Registro |
| R29 | Nella lista dei documenti, «Incassi collegati» somma gli incassi, le vendite di sottoprodotti e le vendite al banco confermate pagate con quel documento. Le righe di sottoprodotto di una vendita al banco si contano una volta sola, con la vendita al banco. | Calcolo · cambiata il 29/12/2026 |
| R30 | Il filtro «Senza collegamenti» non mostra i documenti pagati da una vendita al banco confermata, né la fattura elettronica di una vendita al banco. | Calcolo · cambiata il 29/12/2026 |
| R31 | I documenti delle fatture emesse per conto dei soci della cooperativa li vedono solo gli amministratori. Per l'ufficio è come se non esistessero: non li trova nella lista, nella ricerca né tra quelli da collegare, non ne apre il dettaglio, non ne vede le operazioni nel «Registro attività», e se ne indica uno per un incasso o per una vendita di sottoprodotti il sistema risponde «Documento fiscale non trovato.». | Permesso · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |
| R32 | «Collega un documento», su ogni credito non annullato della scheda «Contabilità», offre i documenti già registrati e non stornati del cliente o senza cliente, tranne quelli che non si collegano (R16) e le fatture elettroniche, purché non siano ancora collegati a quella partita e abbiano ancora un importo da collegare. Senza documenti adatti: «Nessun documento del cliente con un importo ancora da collegare.» | Calcolo · cambiata il 29/12/2026 |
| R33 | L'«Importo da collegare» proposto è il più piccolo tra quanto resta da collegare del documento e quanto manca da certificare della partita (se non manca nulla, l'importo del credito). | Calcolo · cambiata il 29/12/2026 |
| R34 | L'importo collegato non supera quanto resta da collegare del documento: «Al massimo …: quanto resta da collegare del documento.» | Blocco · cambiata il 29/12/2026 |
| R35 | «Scollega il documento» chiede la conferma «Scollegare … dalla partita …?»: il documento resta registrato e la partita non ne è più certificata. Non compare su un documento stornato, e il sistema non scollega comunque un documento stornato: «Il documento è stornato.». Una fattura elettronica non si scollega (R17). Lo fanno ufficio e amministratori. | Conferma · cambiata il 29/12/2026 |
| R36 | Sullo scontrino di una vendita al banco, qualunque sia lo stato della vendita, «Storna» offre solo «Errore di inserimento», con la spiegazione «Solo per un documento registrato male: lo scontrino stampato resta valido e la vendita torna «Da emettere». Per annullare la vendita usa «Annulla dal banco».» | Blocco · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R37 | Lo storno per errore di inserimento lascia la vendita al banco confermata, con la merce venduta e le sue registrazioni SIAN, e le toglie il documento: tra le vendite del banco il documento torna «Da emettere» e ricompare «Registra documento». Nella riconciliazione si apre subito il punto «Vendita al banco senza documento commerciale». | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R38 | L'annullo fiscale dello scontrino di una vendita al banco si registra dal banco, che riprende anche la merce: «Annulla dal banco» apre le vendite del banco del giorno della vendita, anche se lo scontrino è stato registrato in un giorno successivo («Il documento è di una vendita al banco: annullo e reso si registrano dal Banco, che riprende anche la merce.»). Da qui l'«Annullamento fiscale» non si sceglie (R36); se la richiesta arriva comunque, il sistema la rifiuta con il numero della vendita: «Il documento è della vendita al banco n. 31: l'annullamento fiscale si registra dal Banco.» | Blocco · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R39 | Se nel frattempo il documento ha ricevuto un incasso o un collegamento, lo storno è rifiutato: «Il documento è cambiato nel frattempo: riprova.». | Blocco · cambiata il 01/01/2027 |

## Esempio
Partita n. 20, consegna con totale 60,00 € IVA inclusa: 40,00 € pagati con la molenda, 20,00 € in contanti.

| Scontrino registrato con l'incasso di 20,00 € | Certificato | Manca | Effetto |
|---|---|---|---|
| importo 60,00 € | 20,00 + 40,00 (molenda, R10) = 60,00 € | 0,00 € | nessun punto aperto |
| importo 20,00 € | 20,00 € | 40,00 € | dal giorno dopo la consegna «Molitura non certificata» ([UC-PAG-06](UC-PAG-06-riconciliazione.md)) |

## Che cosa resta registrato
- Ogni documento con tipo, numero, matricola, data, importo, cliente, incassi e partite collegati, chi l'ha registrato; se stornato, quando, da chi, perché e il documento rettificativo; se confermato, da chi.
- Nel «Registro attività» le operazioni di R28.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Documento fiscale dell'incasso» (Regole amministrative › Crediti e incassi) | Obbligatorio | se l'incasso deve avere un documento ([UC-PAG-03](UC-PAG-03-incassi-crediti.md)) |
| «Giorni prima di «documento senza riscontro»» (Regole amministrative › Crediti e incassi) | 7 | [UC-PAG-06](UC-PAG-06-riconciliazione.md) |
| «Giorni dopo la consegna prima di segnalare una molitura non certificata» (Regole amministrative › Crediti e incassi) | 1 | [UC-PAG-06](UC-PAG-06-riconciliazione.md) |

## Casi d'uso collegati
- [UC-PAG-03 · Registrare incassi e crediti](UC-PAG-03-incassi-crediti.md): il documento nasce con l'incasso.
- [UC-PAG-06 · Riconciliare](UC-PAG-06-riconciliazione.md): incassi senza documento, documenti senza riscontro, moliture non certificate.
- [UC-FIS-01 · Fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md) e [UC-FIS-02 · Documenti del registratore](../fatture/UC-FIS-02-documento-commerciale-rt.md).
- [UC-OLI-02 · Molenda](../olio/UC-OLI-02-molenda.md): il valore della molenda da certificare.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Lo scontrino della consegna comprende anche il valore della molenda? | Amministrazione | Il sistema se lo aspetta (R10, R25): altrimenti la partita resta «non certificata». |
| D2 | Usate documenti «altro» (autofatture, operazioni esonerate, altro)? In quali casi? | Amministrazione | Il sottotipo «Altro» deve essere confermato da un amministratore (R7). |
| D3 | Quando si storna un incasso, il suo documento va stornato anche lui? | Amministrazione | Oggi resta valido e collegato (R22). |
| D4 | Registrate documenti senza cliente, per esempio scontrini da abbinare dopo? | Ufficio | Si può (R15); dopo 7 giorni senza collegamenti diventano un punto aperto. |
| D5 | Il programma ora fa così: nella scheda «Contabilità» del cliente si collega a una partita un documento già registrato («Collega un documento», R32-R34) e si toglie un collegamento («Scollega il documento», R35). Vi basta? | Ufficio, Amministrazione | Prima un documento già registrato si collegava a una partita solo dalla riconciliazione, e il collegamento non si toglieva da nessuna pagina. |
| D6 | Stessa scelta di [UC-FIS-02](../fatture/UC-FIS-02-documento-commerciale-rt.md) D7 (documento di una vendita al banco; qui R36, R37, R38): rispondete lì. | Titolare, Amministrazione, Banco | Decisa dall'integratore il 30/12/2026 con la domanda a cui rimanda: il titolare può cambiarla. |
| D7 | Stessa scelta di [UC-FIS-01](../fatture/UC-FIS-01-fattura-elettronica.md) D13 (fatture per conto dei soci; qui R31): rispondete lì. | Titolare | Decisa dall'integratore il 30/12/2026 con la domanda a cui rimanda: il titolare può cambiarla. |

<!-- tecnico -->
## Riferimenti tecnici
- Documenti nascosti (R31): `credits._existing_document(..., actor)` usa `visible_fiscal_documents` (400 `document_not_found` per incassi e `link_payment_document`), così `byproducts.record_sale` (5f42aa1c); gli eventi del «Registro attività» con target quei documenti li nasconde `services/audit.visible_events` (d54ca920).
- Scontrino del banco (R36-R38): `credits.void_document` con `allow_counter` (vero solo da `einvoicing/rt.py`, lo storno del banco): per un documento di una `RetailSale` di qualunque stato, `void_kind = fiscal_cancellation` → 409 `use_source_action` con `document_id`, `retail_sale_id`, `sold_on`, `action: void_retail_sale` (db63fa8e, c82bb262); `entry_error` storna il documento e mette `RetailSale.fiscal_document = None`, `rt_document_pending = True` (`services/credits.py:1599`), poi `refresh_reconciliation(document=document, retail_sale=locked_sale)` (`:1609`; 97ee7910, con il nome di `services/common.py` da 445ca836) apre subito `RETAIL_WITHOUT_RT_DOCUMENT` (test `test_a_counter_document_voided_as_an_entry_error_opens_the_sales_item_at_once`). UI: `FiscalDocumentsTab.jsx:309-319` (con `retail_sale_id != null`, anche di una vendita annullata, «Storna» con `VoidModal` `kinds={['entry_error']}` e `credits.fiscal.void_counter_help`, e «Annulla dal banco» `credits.fiscal.counter_void` verso `/retail?tab=sales&date=<sold_on ?? issued_on>`; e55245f9, a01a370f, 754f2c26; lo stesso criterio in `RtDocumentFlyout.jsx` `isCounterSale`). Il 409 `use_source_action` ha il testo `credits.errors.use_source_action` (`locales/it/credits.json:404`, con `retail_sale_id`, 754f2c26).
- Ordine dei lock dello storno (c757ad46, §1.4 di `docs/specs/amministrazione-sian-pacchetti.md`): `void_document` blocca per primi i clienti del documento e dei suoi incassi (`credits.document_customers`, `lock_customers`), poi la vendita al banco, gli incassi (`lock_document_payments`), le partite dei crediti, dei collegamenti e degli incassi (`locked_credits(..., ticket_ids=document_partite(...) | _payments_partite(...))`, 8dd0c3c3), i crediti, il documento. Lo storno del banco (`einvoicing/rt.locked_original`, `_customer_ids`) blocca anche i clienti e le partite dell'originale. Due storni contemporanei di un incasso e del suo documento non vanno più in deadlock. Da 3c85007b (#171) i nomi sono pubblici (`locked_credits`, `document_partite`, `rt.locked_original`) e i clienti si bloccano con una sola `credits.lock_customers`, la stessa del banco, del registratore e della cooperativa: stesse righe, stesso ordine. Da 43116200 (#143) un deadlock che il database annulla comunque è 503 `database_conflict` con `Retry-After: 1` («Un'altra operazione ha appena cambiato gli stessi dati: riprova.»), non 500.
- Servizio: `apps/backend/oilmill/services/credits.py` (`_document_fields`, `_duplicate` con 409 `document_duplicate` per R4, `_create_document`, `_link_document_to_credits`, `linkable`, `check_linkable`, `_existing_document`, `link_payment_document`, `create_document`, `_parse_links`, `_link_targets`, `void_document`, `confirm_document`, `_check_links_mutable`, `link_credit`, `unlink_credit`, `certification`, `certification_delay`).
- Modello: `FiscalDocument` (`KIND_*`, `OTHER_KINDS_CERTIFYING`, `SOURCE_SDI`, `RT_*`, `needs_confirmation`, `certifies`, `certifying_q`, vincolo `uq_fiscal_document_active`), `FiscalDocumentCredit`, `RetailSale.fiscal_document`.
- Viste: `apps/backend/oilmill/views/credits.py` (filtro `unlinked` anche con `retail_sales_count=0` e `einvoice__retail_sale__isnull=True`; `_documents_queryset` con `retail_sales_amount`, `retail_sales_count` e `paid_amount` = incassi + sottoprodotti senza `retail_sale` + vendite al banco `STATUS_CONFIRMED`, eb21ae0; `visible_documents` passa da `einvoicing.common.visible_fiscal_documents`, che senza `sees_member_invoices` (capability `cooperative.settlement`, ADMINS) esclude i documenti delle fatture con `source = member_settlement`, qualunque serie (cc065eeb; prima `einvoice__series__code = MEMBER_SERIES`, 5b2488e); `_visible_document` dà 404 `not_found` anche a void, confirm, `credits/` e `credits/{link}/` (5f42aa1c); `document_payload` con `retail_sale_id` e `sold_on` (c82bb262); `document_payload` con `retail_sales` nel dettaglio; `FiscalDocumentsView` con i filtri `unlinked` e `to_confirm`, `FiscalDocumentVoidView` e `FiscalDocumentConfirmView` ADMINS, `FiscalDocumentCreditsView`, `FiscalDocumentCreditDetailView`, `PaymentFiscalDocumentView`).
- UI: `apps/web-ui/src/features/credits/FiscalDocumentsTab.jsx`, `OtherDocumentFields.jsx`, `LinkDocumentFlyout.jsx`, `PartitaDocumentFlyout.jsx`, `PaymentFlyout.jsx`, `VoidModal.jsx`; `CustomerAccountPanel.jsx` con «Scollega il documento» (`DELETE /fiscal-documents/{id}/credits/{link_id}/`, nascosto per i documenti `voided`, 96387a77) e `LinkCreditDocumentModal.jsx` (`POST /fiscal-documents/{id}/credits/` con `{credit_id, amount}`; documenti da `loadUsableDocuments` filtrati con `creditLinkable`, senza `einvoice_id`, b7fce3b5); capability `fiscal_documents.write` (STAFF), `fiscal_documents.void` e `fiscal_documents.confirm` (ADMINS).
- Da 21d0c88d (#101) `FiscalDocumentsTab` e le scelte del documento della partita mostrano una lettura fallita con «Riprova» invece di una scelta vuota.
- Test: `apps/backend/oilmill/tests/test_fiscal_documents.py`, `test_fiscal_certification.py` (C1, C3, C4, C5); E2E `tests/e2e/credits.spec.js`.
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §5.3; revisione C1-C5 in `docs/specs/amministrazione-revisione-ondata-e.md`; quale documento serve per acconti e saldi è da verificare col commercialista (pagamenti §4.4).
- Da 231fe52c (#112) un documento rettificativo datato prima di quello annullato dà 400 `corrective_before_voided` (`credits.void_fields`, `services/credits.py:1064-1086`, anche per gli incassi). Da a1103680 (#106) lo storno e il reso di una vendita al banco anonima bloccano per primi, per id, i clienti della vendita, del suo documento e dei suoi incassi (`retail._lock_document_customers`), come `credits.void_document`.
- Da 26fd266a (#114) `void_document` rilegge incassi e collegamenti sotto il lock del documento e dà 409 `document_changed` se sono cambiati (R39; `services/credits.py:1580-1582`); `record_payment` con un documento esistente, `allocate`, `unallocate`, `void_payment`, `confirm_document` e `void_document` bloccano le partite che citano, nell'ordine del §1.4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | V4 | La lista dei documenti conta come «Incassi collegati» solo incassi e vendite di sottoprodotti (`_documents_queryset`), non le vendite al banco (`RetailSale.fiscal_document`): lo scontrino di una vendita al banco di sole confezioni mostra 0,00 € ed esce con il filtro «Senza collegamenti», mentre la riconciliazione lo considera pagato (`detect_documents`). **Risolta in eb21ae0 il 29/12/2026** (R29, R30). | Contare le vendite al banco confermate nel pagato, nei conteggi e nel filtro `unlinked`, come fa la riconciliazione. |
| X2 | V4 | Lo stesso conteggio somma anche le righe di sottoprodotto di una vendita al banco (senza il filtro `retail_sale__isnull=True` usato in `detect_documents`). **Risolta in eb21ae0 il 29/12/2026** (R29). | Allineare i due conteggi. |
| X3 | D5 | Il collegamento documento-partita si toglie solo dal server (`DELETE /fiscal-documents/{id}/credits/{link_id}/`): nessuna pagina lo offre. **Risolta in 96387a77 il 29/12/2026** (R35). Scarto dalla Proposta: «Scollega il documento» è nella scheda «Contabilità» del cliente, sul credito, non nel dettaglio del documento; con b7fce3b5 c'è anche «Collega un documento» (R32-R34). Da confermare con D5. | Aggiungere «Scollega» nel dettaglio del documento. |
| X4 | R1 | «Nuovo documento» mostra «Matricola del registratore» anche per fatture e documenti «altro». | Mostrarla solo per il documento commerciale. |
| X5 | R22, D3 | Stornare un incasso lascia il suo documento valido e collegato: le partite restano «certificate» per un pagamento che non c'è più. | Proporre lo storno del documento insieme a quello dell'incasso, o avvisare; D3. |
| X6 | R28 | `unlink_credit` non controlla se il documento è stornato: si possono togliere collegamenti da un documento già stornato. **In parte risolta in 96387a77 il 29/12/2026**: la pagina non offre «Scollega il documento» su un documento stornato; il server lo accetta ancora (`services/credits.py:1616-1623`, solo `_check_links_mutable`). **Risolta in 3c5f35cb il 29/12/2026** (R35): 409 `document_voided`, come `link_credit`. | Rifiutare come `link_credit` (409 `document_voided`). |
| X7 | R37 | Trovata nell'aggiornamento del 29/12/2026. Lo storno per errore di inserimento toglie il documento alla vendita al banco (`services/credits.py:1599`) prima di ricalcolare i punti con `_refresh(document=document)`; `reconciliation.refresh` cerca le vendite del documento (`reconciliation.py:470`) e non trova più quella vendita. Il punto «Vendita al banco senza documento commerciale» si apre solo al ricalcolo del mattino (6:45) o alla prossima operazione sulla vendita, e intanto la riconciliazione non segnala la vendita senza documento. **Risolta in 97ee7910 il 30/12/2026** (R37). | Ricalcolare anche la vendita: `_refresh(document=document, retail_sale=…)`, con un test sul punto. |
| X8 | R38 | Trovata nell'aggiornamento del 29/12/2026. «Annulla dal banco» apre le vendite del giorno del documento (`row.issued_on`, `FiscalDocumentsTab.jsx:316`), non di quello della vendita: uno scontrino registrato dopo con «Registra documento» può avere una data successiva alla vendita (`services/retail.py:637-639` rifiuta solo una data prima della vendita, `date_before_sale`) e allora la vendita non è nella lista che si apre. La riga porta `retail_sale_id` e `sold_on` (c82bb262, seguito 51) ma la pagina non li usa. **Risolta in 754f2c26 il 30/12/2026** (R38): «Annulla dal banco» apre il giorno della vendita, e un documento è del banco quando la riga nomina una vendita (R36). | Usare `sold_on` e `retail_sale_id` della riga, come fa la riconciliazione (`ReconciliationPage.jsx:464`). |
| X9 | R36, R37 | Trovata nell'aggiornamento del 29/12/2026. La spiegazione dello storno (`credits.fiscal.void_counter_help`, `locales/it/credits.json:311`) dice che la vendita torna «documento da registrare», ma tra le vendite del banco lo stato è «Da emettere» (`locales/it/retail.json:131`) e l'azione «Registra documento». **Risolta in 2df7fafa il 30/12/2026** (R36). | Usare le parole del banco: «la vendita torna con il documento «Da emettere»». |
