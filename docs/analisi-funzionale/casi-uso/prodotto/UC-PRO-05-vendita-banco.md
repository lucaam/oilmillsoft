---
id: UC-PRO-05
titolo: Vendere al banco
area: Confezionamento, etichette e vendita
attori: [Banco, Ufficio, Amministrazione]
revisori: [Banco, Amministrazione, Titolare]
stato: da revisionare
versione: 11
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PRO-05 · Vendere al banco

## In breve
Al banco il frantoio vende al consumatore le confezioni dei **propri** lotti, che stanno nel magazzino del confezionato ([UC-PRO-04](UC-PRO-04-magazzino-confezionato.md)), e alcuni sottoprodotti come il nocciolino in sacchi. Lo scontrino lo stampa il **registratore telematico** (RT): il gestionale non comunica con il registratore, l'operatore ne copia i dati ([UC-FIS-02](../fatture/UC-FIS-02-documento-commerciale-rt.md)).

La vendita ha due tempi: la **bozza** prenota le confezioni, il **documento commerciale** la conferma. A fine giornata si registra la chiusura del registratore e il sistema la confronta con i documenti del giorno. Le vendite entrano nel registro SIAN come S0.

## Chi lo fa e quando
- **Banco** (nel programma: ufficio, amministratori e titolare): vende, registra i documenti e la chiusura del giorno.
- **Amministrazione**: all'inizio è la sola che annulla vendite, registra resi e rimette in vendita i resi.
- Durante l'apertura del punto vendita, a ogni cliente; la chiusura una volta al giorno per registratore.

## Prima di iniziare
- Nel magazzino ci sono confezioni etichettate di lotti del frantoio.
- Ogni articolo ha un prezzo nel listino in vigore, con la sua aliquota IVA ([UC-PAG-01](../pagamenti/UC-PAG-01-listino.md)).
- Il registratore è acceso e se ne conosce la matricola.

## Come si svolge
1. In «Banco» › «Vendita» si cercano gli articoli tra i «Prodotti in vendita» e si aggiungono con «Aggiungi», indicando i «Pezzi».
2. Il sistema mostra il «Totale da incassare (IVA inclusa)». Si sceglie il pagamento: «Tutto in contanti», «Tutto con il POS» oppure «Contanti», «Elettronico (POS)» e «Non riscosso».
3. Se il cliente vuole la fattura, o è un socio, lo si sceglie in «Cliente»: i prodotti mostrano i suoi prezzi e il pagamento torna «Tutto in contanti». Per la fattura si spunta «Il cliente chiede la fattura».
4. Con «Crea la bozza di vendita» nasce la bozza: le confezioni restano prenotate per 2 ore.
5. Si emette lo scontrino sul registratore e se ne copiano «Matricola RT», «Numero del documento» (per esempio 0042-0017) e «Importo stampato».
6. Con «Conferma con il documento» la vendita è «Confermata»: le confezioni escono dal magazzino.
7. A fine giornata, in «Chiusura», si copiano i totali della chiusura giornaliera (Z) con «Registra la chiusura» e si guarda il «Confronto con i documenti».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Lo scontrino non è ancora stato emesso | «Documento da emettere» › «Conferma senza documento»: si apre un punto di riconciliazione; il documento si registra dopo con «Registra documento». |
| V2 | Il cliente rinuncia prima dello scontrino | «Scarta la bozza»: la prenotazione finisce. |
| V3 | La fattura è chiesta dopo la vendita | Da «Vendite» › «Fattura»: nasce la bozza di fattura con un avviso. |
| V4 | Errore di vendita | Da «Vendite» › «Annulla» con il documento di annullo del registratore: la merce torna disponibile. |
| V5 | Il consumatore riporta una confezione | Da «Vendite» › «Reso» con il documento di reso: la confezione va in quarantena. |
| V6 | Reso da rimettere in vendita | Da «Chiusura» › «Resi in quarantena» › «Rimetti in vendita». |
| V7 | Chiusura registrata male | «Annulla la chiusura» con un motivo, poi la si registra di nuovo. |
| V8 | Vendita di sottoprodotti | Il nocciolino si vende allo stesso modo; non si rende, si annulla la vendita ([UC-SOT-01](../sottoprodotti/UC-SOT-01-nocciolino.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Al banco si vendono solo confezioni dei lotti del frantoio e sottoprodotti; i lotti dei clienti no. | Blocco |
| R2 | Lo sfuso non si vende mai al consumatore: «Lo sfuso non si vende al consumatore finale.» | Blocco · obbligo di legge · cambiata il 31/12/2026 |
| R3 | Un lotto in attesa di classificazione non si vende mai, neppure con una conferma, e non compare tra i prodotti: «Il lotto … è in attesa di classificazione: non si vende, non si regala e non va al punto vendita.» Un lotto diventato lampante neppure: «Il lotto … è olio lampante: non si vende, non si regala e non va al punto vendita.» Quando l'olio della sua botte viene classificato extra vergine o vergine, il lotto prende la categoria e si vende ([UC-PRO-01](UC-PRO-01-confezionamento.md) R21). | Blocco · obbligo di legge · cambiata il 31/12/2026 |
| R4 | Le confezioni di un lotto senza etichetta non si vendono: «Le confezioni del lotto non sono etichettate.» | Blocco |
| R5 | L'articolo deve avere lo stesso formato e la stessa categoria del lotto. | Blocco |
| R6 | I prodotti in vendita sono ordinati dal termine «da consumarsi preferibilmente entro» più vicino. | Calcolo |
| R7 | Non si vendono più confezioni di quelle disponibili: magazzino meno le confezioni prenotate dalle altre bozze. I resi in quarantena non sono disponibili. | Blocco |
| R8 | Una bozza prenota le confezioni per 120 minuti; dopo non le prenota più, ma si può ancora confermare se la merce c'è. | Automatico |
| R9 | Una vendita ha da 1 a 30 righe; lo stesso lotto e formato, o lo stesso sottoprodotto, una volta sola. | Blocco |
| R10 | Il prezzo è quello della voce del listino in vigore il giorno della bozza: senza voce «L'articolo non ha un prezzo nel listino in vigore.», senza aliquota «La voce di listino non ha la sua aliquota IVA.» | Blocco |
| R11 | Il prezzo è da socio se il cliente scelto è socio, altrimenti da non socio; una vendita senza cliente è a prezzo da non socio. | Calcolo |
| R12 | Scelto un cliente, l'elenco dei prodotti si ricarica con i suoi prezzi (da socio per un socio) e il carrello li prende; il pagamento torna «Tutto in contanti». Finché i prezzi del cliente non sono arrivati la bozza non si prenota. | Calcolo · cambiata il 29/12/2026 |
| R13 | Contanti, elettronico e non riscosso devono fare il totale; senza indicazioni è tutto in contanti. | Blocco |
| R14 | Contanti da 5.000 € in su sono rifiutati: «Contanti non ammessi da … in su.» Il controllo si ripete alla conferma sui contanti del documento. | Blocco · configurabile |
| R15 | Con un cliente indicato: se i suoi contanti nei 7 giorni prima e dopo, più questi, arrivano a 5.000 €, serve una conferma con una nota: «I contanti dello stesso cliente dal … al … raggiungono la soglia (… su …): conferma con una nota.», con il primo e l'ultimo giorno controllati. | Conferma · configurabile · cambiata il 30/12/2026 |
| R16 | Una vendita confermata con un «Non riscosso» apre in «Riconciliazione» un punto con l'importo, di severità avviso, che porta alle vendite del banco. Resta aperto finché chi chiude i punti lo chiude a mano, dopo l'incasso; sparisce se la vendita si annulla. Non diventa un credito del cliente. In «Riconciliazione» si chiama «Vendita al banco non riscossa» («Vendita al banco n. … del …, non riscossi …»), è tra i tipi del filtro, la chiusura lo ricorda («Chiudilo quando l'importo è incassato: non si chiude da solo…») e «Apri le vendite del banco» apre le vendite del giorno della vendita. | Automatico · cambiata il 29/12/2026 |
| R17 | Il cliente è facoltativo; serve solo per la fattura: «Una fattura richiede il cliente.» Una vendita anonima non salva dati personali. | Blocco |
| R18 | Un sottoprodotto classificato come rifiuto non si vende; uno non verificato come sottoprodotto segue la regola dei sottoprodotti (blocco, conferma o avviso). | Blocco · configurabile |
| R19 | La conferma vuole matricola (da 1 a 20 lettere maiuscole e cifre), numero nella forma zzzz-nnnn e data del documento. Il sistema propone la matricola e il numero successivo all'ultimo documento. | Blocco |
| R20 | L'importo del documento deve essere quello della vendita: «Il documento del registratore (…) non ha l'importo della vendita (…).» | Blocco |
| R21 | Il documento non può essere futuro né precedere il giorno della bozza; la vendita prende la data del documento. | Blocco |
| R22 | La ripartizione del documento tra contanti, POS e non riscosso è quella della vendita, se non si scrive altro. | Calcolo |
| R23 | «Conferma senza documento» è sempre possibile: apre «Vendita senza documento commerciale», di severità alta o solo avviso secondo le regole; si chiude da solo quando il documento viene registrato. | Avviso · configurabile |
| R24 | Annullo e reso del documento di una vendita si registrano dal banco: da «Documento commerciale RT» e da Crediti › «Documenti fiscali» sono rifiutati ([UC-FIS-02](../fatture/UC-FIS-02-documento-commerciale-rt.md) R19, R34). Dai «Documenti fiscali» un amministratore annulla il documento solo come errore di inserimento: la vendita resta confermata, con merce e S0, e torna «Da emettere», con «Registra documento». Il punto «Vendita senza documento commerciale» si apre subito in «Riconciliazione», come per una vendita confermata senza documento (R23). | Automatico · cambiata il 30/12/2026 |
| R25 | Alla conferma le confezioni escono dal magazzino e la vendita entra nella S0 del suo periodo. | Automatico |
| R26 | S0 settimanale per lotto (da lunedì a domenica): data la domenica, da registrare entro il sabato dopo. In alternativa una S0 per giorno e lotto, o per ogni vendita. | Calcolo · configurabile · scelta provvisoria |
| R27 | Con la fattura chiesta nella vendita nasce una bozza di fattura che cita lo scontrino, con l'avviso «Fattura e documento commerciale della stessa vendita: come non contare due volte i corrispettivi è da verificare.» | Avviso |
| R28 | La fattura chiesta dopo la vendita dà anche l'avviso «Fattura chiesta dopo la vendita: verifica con il commercialista.» La fattura la prepara chi può emettere fatture elettroniche. | Avviso · cambiata il 31/12/2026 |
| R29 | Una riga con aliquota zero non si fattura dal banco: manca la natura IVA. | Blocco |
| R30 | Annulli, resi e rimesse in vendita li fa chi è indicato in «Chi annulla e registra i resi»: all'inizio solo gli amministratori. | Permesso · configurabile |
| R31 | Annullo e reso chiedono un motivo da 10 a 200 caratteri. | Blocco |
| R32 | L'annullo di una vendita con il suo documento vuole il documento di annullo del registratore, dello stesso importo; una vendita senza documento si annulla senza. | Blocco |
| R33 | Una vendita con un reso non si annulla: «La vendita ha un reso: registra il reso del resto.» | Blocco |
| R34 | Una vendita con una fattura elettronica non si annulla: «… eliminala (bozza) o stornala con una nota di credito prima.» | Blocco |
| R35 | Il reso, invece, si registra anche su una vendita già fatturata: nessun controllo sulla fattura. | Automatico |
| R36 | L'annullo riporta le confezioni in magazzino, annulla la vendita dei sottoprodotti e corregge la S0. | Automatico |
| R37 | Il reso vuole il documento commerciale della vendita, non annullato: «Registra prima il documento commerciale della vendita.» | Blocco |
| R38 | Il reso non supera le confezioni rimaste della riga; un sottoprodotto non si rende. | Blocco |
| R39 | Rimborso = importo della riga × confezioni rese ÷ confezioni vendute; le ultime confezioni prendono il resto. Il rimborso va in contanti se la vendita ne aveva, altrimenti sul POS. | Calcolo |
| R40 | Le confezioni rese vanno in quarantena, fuori dalla giacenza vendibile, con l'avviso «Il reso è in quarantena…»; con «Il reso torna subito in vendita» tornano disponibili. Nel registro SIAN nasce un C8. | Automatico · configurabile |
| R41 | «Rimetti in vendita» non supera le confezioni in quarantena del lotto e chiede un motivo. | Blocco |
| R42 | Una sola chiusura per registratore e giorno: «La chiusura di questo registratore e giorno è già registrata.» Numero della chiusura di 4 cifre; contanti, elettronico e non riscosso fanno il totale. | Blocco |
| R43 | Totale atteso della chiusura = documenti di vendita del giorno − annulli e resi del giorno, per totale e per pagamento. | Calcolo |
| R44 | Una differenza è solo un avviso («La chiusura differisce dai documenti del giorno di …») e apre un punto di riconciliazione. | Avviso |
| R45 | Un documento commerciale registrato da Crediti senza ripartizione dei pagamenti entra nel totale atteso. La chiusura torna se il totale è giusto e i pagamenti scritti superano quelli attesi proprio dell'importo di quei documenti, comunque diviso tra contanti, elettronico e non riscosso; se un pagamento è sotto l'atteso, la chiusura non torna. In «Chiusura» la riga del registratore dice l'importo di quei documenti («… senza ripartizione»), e il confronto lo spiega: «… da documenti senza ripartizione: nella chiusura possono stare in contanti, elettronico o non riscosso.» | Calcolo · cambiata il 29/12/2026 |
| R46 | Vendono e registrano chiusure ufficio e amministratori; tablet della molitura, mulettista e sola lettura no. | Permesso |

## Esempio
Due bottiglie da 0,75 L del lotto L26-0004 a 12,00 € l'una: totale 24,00 €, 10,00 € in contanti e 14,00 € con il POS. Il documento 0042-0017 deve essere di 24,00 €: uno da 23,00 € è rifiutato. Con la S0 settimanale, 1,50 L venduti lunedì 23/11/2026 e 3,00 L sabato 28/11 danno una S0 di 4,50 L del lotto, datata domenica 29/11, da registrare entro sabato 5/12. Se si annulla la vendita di sabato, la S0 torna a 1,50 L.

## Che cosa resta registrato
- La vendita con righe, lotti, prezzi, aliquote, pagamento, cliente se indicato, documento commerciale, stato, periodo della S0.
- Resi con rimborso e documento; rimesse in vendita; chiusure con numero Z, totali e confronto.
- Nel registro SIAN le bozze S0 e C8; nella riconciliazione i punti «Vendita senza documento commerciale», chiusura diversa dai documenti e non riscosso (R16).
- Nel «Registro attività»: bozze, conferme, scarti, annulli, resi, rimesse in vendita, chiusure, con importi e motivi, senza nomi.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Vendita senza documento del registratore» (Regole amministrative › Banco) | Punto di riconciliazione di severità alta | R23 |
| «Periodo della S0» (Regole amministrative › Banco) | Settimanale per lotto | R26 |
| «Il reso torna subito in vendita» (Regole amministrative › Banco) | spento | R40 |
| «Chi annulla e registra i resi» (Regole amministrative › Banco) | Amministratori | R30 |
| «Finestra dei contanti frazionati (giorni)» (Regole amministrative › Crediti e incassi) | 7 giorni | R15 |
| «Limite del contante» (Regole amministrative › Conformità › «Soglie di legge») | 5.000 € | R14 |

## Casi d'uso collegati
- [UC-PRO-04 · Gestire il magazzino del confezionato](UC-PRO-04-magazzino-confezionato.md): da dove escono le confezioni.
- [UC-FIS-02 · Registrare i documenti commerciali del registratore telematico](../fatture/UC-FIS-02-documento-commerciale-rt.md): scontrini, annulli e resi.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): la fattura chiesta dal cliente.
- [UC-PAG-06 · Riconciliare molitura, incassi, documenti e SIAN](../pagamenti/UC-PAG-06-riconciliazione.md): i punti aperti dal banco.
- [UC-SIA-01 · Preparare le registrazioni SIAN dagli eventi](../sian/UC-SIA-01-bozze-dagli-eventi.md): S0 e C8.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quale registratore telematico usate (marca e modello)? | Titolare | Oggi si copiano i dati a mano (R19); con il modello si può collegarlo. |
| D2 | La S0 settimanale per lotto va bene, o preferite giornaliera o per vendita? | Amministrazione | È una scelta provvisoria (R26). In pausa con l'ICQRF (piano di ripresa §8.1, n. 39). |
| D3 | Il programma ora fa così (R11, R12): scelto un socio, il banco mostra e fa pagare i prezzi da socio. Va bene? Vendete a soci a prezzo da socio al banco? | Titolare, Banco | Prima l'elenco mostrava il prezzo da non socio e con un socio la vendita si bloccava. |
| D4 | Il programma ora fa così (R16): il «Non riscosso» apre un punto in «Riconciliazione» che si chiude a mano dopo l'incasso, senza diventare un credito del cliente. Va bene, o deve diventare un credito? Chi segue quei soldi? | Banco, Titolare | Prima nessuno lo seguiva. |
| D5 | Chi deve poter annullare una vendita e registrare un reso: solo gli amministratori o anche l'ufficio? | Titolare | Oggi solo gli amministratori (R30). |
| D6 | Le confezioni rese tornano in vendita dopo un controllo, o si scartano? | Titolare | Oggi vanno in quarantena (R40); l'ICQRF non ha ancora risposto. |
| D7 | Un reso su una vendita già fatturata deve chiedere prima la nota di credito, come l'annullo? | Amministrazione | Oggi l'annullo la chiede, il reso no (R34, R35). |
| D8 | Il programma ora fa così (R45): uno scontrino registrato da Crediti › documenti fiscali, senza i pagamenti, conta nella chiusura su qualunque pagamento. Va bene? Ne registrate, per esempio per la molitura? | Amministrazione | Prima quei documenti facevano risultare sbagliata una chiusura giusta. |
| D9 | Una vendita senza scontrino deve poter essere confermata, o va impedita? | Titolare | Decisa dal titolare il 12/11/2026 (piano di ripresa §4.1): uno scontrino dimenticato si sistema con lo scontrino, e intanto resta un punto aperto (R23). Può sempre cambiarla. |
| D10 | Confermate che al banco lo sfuso non si vende mai (R2) e che un lotto «in attesa» o lampante non compare tra i prodotti (R3)? | Titolare, Banco | Obbligo di legge (Reg. UE 2022/2104 art. 4 per lo sfuso; Reg. UE 1308/2013, all. VII parte VIII, per il lampante; guida SIAN §7.7 e D.Lgs. 103/2016 art. 3 per l'olio «in attesa»): il programma lo blocca, non è un'impostazione e il titolare non può cambiarla. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/retail.py` (`create_sale`, `_parse_lines` con `bulk_to_consumer_forbidden`, `_check_lot` con `finished_goods.require_classified` (`services/finished_goods.py:187-199`; d65e3842: 409 `category_unclassified_sale` al posto di `sale_category_not_retail` per il `pending`; 9cf4f37c: 409 `category_lampante_sale`; `sale_category_not_retail` resta per le altre categorie), `_lot_category`, `article_quote`, `_split`, `check_cash` (400 `cash_limit`, da 6e8c1216; prima 409), `CASH_SPLIT` (avviso da `credits.cash_split_warning` con `window_from`, `window_to`, 72e5a278), `DRAFT_MINUTES=120`, `MAX_LINES=30`, `confirm`, `confirm_without_document`, `record_document`, `attach_document`, `_confirm`, `s0_period`, `period_day`, `_invoice_draft`, `request_invoice`, `invoice_lines`, `void`, `return_sale`, `_refund_of`, `_default_refund_split`, `restock`, `rt_day_totals` (con `unsplit`, ddd59e5), `close_difference` (`expected_unsplit`, `_payments_match`), `record_close` (giorno con `common.parse_day`, 445ca836: 400 `invalid_date`, `date_in_future`), `void_close`, `day_summary`, `detect_sale_items` (anche `RETAIL_NOT_COLLECTED {retail_sale_id, amount, sold_on}`, avviso, azioni `open_retail_sale` e `close`, aca2b5b; `services/reconciliation.py:60`, `:92`), `detect_close_items`). RT: `services/einvoicing/rt.py`. Prezzi: `pricing.item_price` (socio / non socio). Soglia `CASH_LIMIT` 5000 (migrazione `0061`), `cash_split_window_days` 7.
- Viste: `apps/backend/oilmill/views/retail.py` (`retail.sell` STAFF; `VOID = policy_roles("retail_void_roles")` per annullo, reso, rimessa in vendita, annullo della chiusura; fattura con `einvoice.issue`; `CatalogueView` accetta `?customer_id=` per i prezzi e risponde con `customer_id` e `price_basis` `member`/`non_member`, 9c20ad9; il catalogo non elenca mai un lotto `pending`, la cui categoria non è quella dell'articolo).
- Politica: sezione `retail` (`retail_require_rt_document` require, `retail_s0_period` weekly, `retail_return_restock` false, `retail_void_roles` admins); `retail_bulk_sale` resta in `RETIRED_FIELDS`.
- UI: `apps/web-ui/src/pages/RetailPage.jsx`, `features/retail/` (`SaleTab.jsx` ricarica il catalogo con `loadCatalogue(customerId)` e prenota solo con `pricesReady`, 8a554ddf; `retailErrorText` (`retailModel.js:134`) traduce `retail.errors.category_unclassified_sale` e, da 6840129a, `retail.errors.category_lampante_sale` (da 85cd8eb1 tutti e due «… non si vende, non si regala e non va al punto vendita.»); da 40c741c5 `retail.errors.bulk_to_consumer_forbidden` e `retail.warnings.invoice_requested_after_sale` senza la citazione di legge; la mappatura di `sale_category_not_retail` con categoria `pending` su `sale_category_pending` e le due chiavi `sale_category_pending` sono tolte (6840129a); `retail.warnings.cash_split_suspect` dice i giorni con `window_from` e `window_to` (2df7fafa); `CloseTab.jsx` mostra `registers[].unsplit` e `comparison.expected_unsplit` (c109d396); `SalesTab.jsx` legge e tiene il giorno in `?date=` (6b910a9b); `SalesTab.jsx` e `CloseTab.jsx` tengono il rifiuto di un'azione separato dall'errore di lettura, legato al giorno (e allo stato), così una rilettura della lista non lo cancella (13bb2d4d); `SalesTab.jsx`, `CloseTab.jsx`, `RetailPolicyPanel.jsx`, `retailModel.js` `splitOf`, `nextNumber`). Etichette `retail.*`.
- SIAN: `sian_hooks.on_retail_sale` (`retail:<run id>:<periodo>`), C8 con `on_finished_goods_movement`; `services/sian/sources.py` `retail_spec`.
- Test: `apps/backend/oilmill/tests/test_retail.py`, `test_rt_documents.py`, `test_finished_goods.py`; E2E `tests/e2e/retail.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §5 (WH-R); la revisione di dominio dell'ondata H ha rovesciato §5.2 punto 9 (sfuso al consumatore: da conferma a blocco, scelta provvisoria 23); scelte provvisorie 12, 22, 23, 27 in `docs/piano-ripresa.md` §4. Domande esterne: Q-H-ICQRF-7 (rimessa in vendita dei resi), S0 a cavallo del 30/6, C8 con il documento commerciale; commercialista: fattura chiesta dopo il documento commerciale (doppio conteggio).
- Da c26e6ba8 (#128) il pulsante della vendita è «Crea la bozza di vendita» (`retail.sale.book`, con `confirm_warnings` e `acknowledge` allineati), la chiusura Z non ha più un numero d'esempio (`retail.close.z_number_help`, «4 cifre, come stampato.») e offre «Riprova».

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12 | `SaleTab` carica il catalogo senza `customer_id` e invia la ripartizione sul totale da non socio; `create_sale` prezza con `item_price(item, customer)`: con un socio il totale differisce e la bozza fallisce con `payment_split_mismatch`. **Risolta in 9c20ad9 e 8a554ddf il 29/12/2026**: R12, da confermare con D3. Il server dice di chi sono i prezzi (`price_basis`), la pagina ricarica il catalogo con il cliente scelto. | Ricaricare il catalogo con il cliente scelto (la vista lo supporta), o prezzare al banco sempre da non socio; da decidere con D3. |
| X2 | R45 | `rt_day_totals` somma `amount_cash`/`amount_electronic` con `Coalesce(Sum)`: i documenti di `credits.create_document` (`rt_document_kind=""`, ripartizione nulla) entrano nel totale ma non nei pagamenti; la chiusura giusta mostra `RT_DAILY_TOTAL_MISMATCH` sui pagamenti (vedi UC-FIS-02 X3). **Risolta in ddd59e5 il 29/12/2026**: R45, da confermare con D8. Le due vie di registrazione restano (UC-FIS-02 X3). | Considerare i documenti senza ripartizione a parte nel confronto, o imporre la ripartizione; da decidere con D8. |
| X3 | R16 | `amount_not_collected` del banco non crea un `PartitaCredit` né un punto di riconciliazione. **Risolta in aca2b5b il 29/12/2026**: R16, da confermare con D4. Scarto: un punto di riconciliazione `RETAIL_NOT_COLLECTED`, non un credito. Nato con aca2b5b: la UI non conosce il codice, che manca da `reconciliation.codes` (`locales/it/reconciliation.json`) e da `RECON_CODES` (`features/credits/creditsApi.js:21-25`): la pagina «Riconciliazione» mostra la chiave al posto del nome e il filtro per tipo non lo offre. **Risolta in 6b910a9b il 29/12/2026** (con 98a64e27): nome, soggetto con l'importo non riscosso, filtro, testo della chiusura e «Apri le vendite del banco» sul giorno della vendita (R16). | Creare un credito o un punto per il non riscosso; da decidere con D4. |
| X4 | R35 | `void` rifiuta `sale_invoiced`, `return_sale` non guarda `live_invoices()`: un reso su una vendita fatturata lascia la fattura intera. | Chiedere la nota di credito anche per il reso; da decidere con D7. |
| X5 | R3 | Il banco rifiuta l'olio in attesa, ma DDT di vendita, omaggi e trasferimenti no (UC-PRO-02 X1, UC-PRO-04 X2); e la categoria del lotto non si aggiorna dopo la classificazione (UC-PRO-01 X2): un lotto «in attesa» resta invendibile al banco per sempre. **Risolta in 15fc5ff e 38d0e73 il 29/12/2026**: DDT di vendita e omaggi rifiutano il `pending` (UC-PRO-02 X1, UC-PRO-04 X2) e la classificazione aggiorna la categoria dei lotti (UC-PRO-01 X2). Il punto vendita aziendale resta ammesso. Con 85cd8eb1 il 31/12/2026 anche il punto vendita aziendale rifiuta il `pending` e il `lampante` (UC-PRO-04 X8). | Allineare i controlli a `retail._check_lot` e aggiornare la categoria del lotto. |
| X6 | — | `retail.policy.description` cita «lo sfuso al consumatore», che non è più un'impostazione (`RETIRED_FIELDS`); in `SalesTab.jsx:272` `t('retail.close')` è un gruppo di chiavi, non un testo, e il pulsante mostra l'errore di i18next; mancano `einvoicing.sources.retail_sale` e `labels.kinds.restock` (si vedono i codici grezzi) e `retail_sale` non è tra i filtri delle fatture. **Risolta in 0740beb5, 5f6a1e14, 48dab3de e c1a4c786 il 29/12/2026**: la descrizione delle regole non cita più lo sfuso, il pulsante dice «Chiudi» (`ui.close`), la fonte si chiama «Vendita al banco» ed è nel filtro «Origine», il movimento si chiama «Rimesso in vendita». | Correggere i testi e aggiungere le chiavi in `it` ed `en`. |
| X7 | R24 | Dopo lo storno per errore di inserimento del documento di una vendita da `POST /fiscal-documents/<id>/void/`, `credits.void_document` stacca il documento dalla vendita (oggi `services/credits.py:1600`) prima di `_refresh(document=document)` (oggi `refresh_reconciliation`, riga 1609), che cerca le vendite del banco con quel documento (`services/reconciliation.py:469`) e non la trova più: il punto `RETAIL_WITHOUT_RT_DOCUMENT` della vendita non si apre fino alla scansione notturna (`reconciliation.nightly_scan`) o a quella a mano. Il test `test_the_fiscal_cancellation_of_a_counter_document_is_the_counters_an_entry_error_waits_for_it_again` non guarda la riconciliazione. Nato con c82bb262. **Risolta in 97ee7910 il 30/12/2026**: `void_document` tiene la vendita bloccata e la passa a `refresh_reconciliation(document=document, retail_sale=locked_sale)` (`services/credits.py:1609`): il punto si apre nella stessa transazione (R24); test `test_a_counter_document_voided_as_an_entry_error_opens_the_sales_item_at_once` (`tests/test_retail.py`). | Ricalcolare anche `retail_sale` della vendita staccata (`_refresh(retail_sale=...)`) nella stessa transazione. |
