---
id: UC-PRO-05
titolo: Vendere al banco
area: Confezionamento, etichette e vendita
attori: [Banco, Ufficio, Amministrazione]
revisori: [Banco, Amministrazione, Titolare]
stato: da revisionare
versione: 2
aggiornato: 2026-12-29
codice: 0e683540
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
3. Se il cliente vuole la fattura lo si sceglie in «Cliente» e si spunta «Il cliente chiede la fattura».
4. Con «Prenota la giacenza» nasce la bozza: le confezioni restano prenotate per 2 ore.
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
| R2 | Lo sfuso non si vende mai al consumatore: «Lo sfuso non si vende al consumatore finale (Reg. UE 2022/2104 art. 4).» | Blocco · scelta provvisoria |
| R3 | Un lotto in attesa di classificazione non si vende mai, neppure con una conferma, e non compare tra i prodotti; l'olio lampante neppure. | Blocco · scelta provvisoria |
| R4 | Le confezioni di un lotto senza etichetta non si vendono: «Le confezioni del lotto non sono etichettate.» | Blocco |
| R5 | L'articolo deve avere lo stesso formato e la stessa categoria del lotto. | Blocco |
| R6 | I prodotti in vendita sono ordinati dal termine «da consumarsi preferibilmente entro» più vicino. | Calcolo |
| R7 | Non si vendono più confezioni di quelle disponibili: magazzino meno le confezioni prenotate dalle altre bozze. I resi in quarantena non sono disponibili. | Blocco |
| R8 | Una bozza prenota le confezioni per 120 minuti; dopo non le prenota più, ma si può ancora confermare se la merce c'è. | Automatico |
| R9 | Una vendita ha da 1 a 30 righe; lo stesso lotto e formato, o lo stesso sottoprodotto, una volta sola. | Blocco |
| R10 | Il prezzo è quello della voce del listino in vigore il giorno della bozza: senza voce «L'articolo non ha un prezzo nel listino in vigore.», senza aliquota «La voce di listino non ha la sua aliquota IVA.» | Blocco |
| R11 | Il prezzo è da socio se il cliente scelto è socio, altrimenti da non socio; una vendita senza cliente è a prezzo da non socio. | Calcolo |
| R12 | L'elenco dei prodotti mostra sempre i prezzi da non socio, anche dopo aver scelto un cliente socio. Con un socio il totale del sistema è diverso da quello mostrato e la bozza è rifiutata: «Contanti, POS e non riscosso devono fare il totale.» | Blocco |
| R13 | Contanti, elettronico e non riscosso devono fare il totale; senza indicazioni è tutto in contanti. | Blocco |
| R14 | Contanti da 5.000 € in su sono rifiutati: «Contanti non ammessi da … in su.» Il controllo si ripete alla conferma sui contanti del documento. | Blocco · configurabile |
| R15 | Con un cliente indicato: se i suoi contanti nei 7 giorni prima e dopo, più questi, arrivano a 5.000 €, serve una conferma con una nota. | Conferma · configurabile |
| R16 | Il «Non riscosso» si registra, ma non diventa un credito del cliente né un promemoria: nessuno lo segue dopo. | Automatico |
| R17 | Il cliente è facoltativo; serve solo per la fattura: «Una fattura richiede il cliente.» Una vendita anonima non salva dati personali. | Blocco |
| R18 | Un sottoprodotto classificato come rifiuto non si vende; uno non verificato come sottoprodotto segue la regola dei sottoprodotti (blocco, conferma o avviso). | Blocco · configurabile |
| R19 | La conferma vuole matricola (da 1 a 20 lettere maiuscole e cifre), numero nella forma zzzz-nnnn e data del documento. Il sistema propone la matricola e il numero successivo all'ultimo documento. | Blocco |
| R20 | L'importo del documento deve essere quello della vendita: «Il documento del registratore (…) non ha l'importo della vendita (…).» | Blocco |
| R21 | Il documento non può essere futuro né precedere il giorno della bozza; la vendita prende la data del documento. | Blocco |
| R22 | La ripartizione del documento tra contanti, POS e non riscosso è quella della vendita, se non si scrive altro. | Calcolo |
| R23 | «Conferma senza documento» è sempre possibile: apre «Vendita senza documento commerciale», di severità alta o solo avviso secondo le regole; si chiude da solo quando il documento viene registrato. | Avviso · configurabile |
| R24 | Se il documento di una vendita viene annullato fuori dal banco e la vendita resta, si riapre «Vendita senza documento commerciale». | Automatico |
| R25 | Alla conferma le confezioni escono dal magazzino e la vendita entra nella S0 del suo periodo. | Automatico |
| R26 | S0 settimanale per lotto (da lunedì a domenica): data la domenica, da registrare entro il sabato dopo. In alternativa una S0 per giorno e lotto, o per ogni vendita. | Calcolo · configurabile · scelta provvisoria |
| R27 | Con la fattura chiesta nella vendita nasce una bozza di fattura che cita lo scontrino, con l'avviso «Fattura e documento commerciale della stessa vendita: come non contare due volte i corrispettivi è da verificare.» | Avviso |
| R28 | La fattura chiesta dopo la vendita dà anche l'avviso «Fattura chiesta dopo la vendita (art. 22 DPR 633/72): verifica con il commercialista.» La fattura la prepara chi può emettere fatture elettroniche. | Avviso |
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
| R45 | Un documento commerciale registrato da Crediti senza ripartizione entra nel totale atteso ma non in contanti né in POS: la chiusura giusta mostra una differenza sui pagamenti. | Calcolo |
| R46 | Vendono e registrano chiusure ufficio e amministratori; tablet della molitura, mulettista e sola lettura no. | Permesso |

## Esempio
Due bottiglie da 0,75 L del lotto L26-0004 a 12,00 € l'una: totale 24,00 €, 10,00 € in contanti e 14,00 € con il POS. Il documento 0042-0017 deve essere di 24,00 €: uno da 23,00 € è rifiutato. Con la S0 settimanale, 1,50 L venduti lunedì 23/11/2026 e 3,00 L sabato 28/11 danno una S0 di 4,50 L del lotto, datata domenica 29/11, da registrare entro sabato 5/12. Se si annulla la vendita di sabato, la S0 torna a 1,50 L.

## Che cosa resta registrato
- La vendita con righe, lotti, prezzi, aliquote, pagamento, cliente se indicato, documento commerciale, stato, periodo della S0.
- Resi con rimborso e documento; rimesse in vendita; chiusure con numero Z, totali e confronto.
- Nel registro SIAN le bozze S0 e C8; nella riconciliazione i punti «Vendita senza documento commerciale» e chiusura diversa dai documenti.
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
| D2 | La S0 settimanale per lotto va bene, o preferite giornaliera o per vendita? | Amministrazione | È una scelta provvisoria (R26). |
| D3 | Vendete a soci a prezzo da socio al banco? | Titolare, Banco | Oggi l'elenco mostra il prezzo da non socio e con un socio la vendita si blocca (R12). |
| D4 | Al banco capita di non incassare subito? Chi segue poi quei soldi? | Banco, Titolare | Il «Non riscosso» oggi non diventa un credito (R16). |
| D5 | Chi deve poter annullare una vendita e registrare un reso: solo gli amministratori o anche l'ufficio? | Titolare | Oggi solo gli amministratori (R30). |
| D6 | Le confezioni rese tornano in vendita dopo un controllo, o si scartano? | Titolare | Oggi vanno in quarantena (R40); l'ICQRF non ha ancora risposto. |
| D7 | Un reso su una vendita già fatturata deve chiedere prima la nota di credito, come l'annullo? | Amministrazione | Oggi l'annullo la chiede, il reso no (R34, R35). |
| D8 | Registrate scontrini anche da Crediti › documenti fiscali, per esempio per la molitura? | Amministrazione | Quei documenti falsano il confronto della chiusura sui pagamenti (R45). |
| D9 | Una vendita senza scontrino deve poter essere confermata, o va impedita? | Titolare | Oggi si conferma sempre e resta un punto aperto (R23). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/retail.py` (`create_sale`, `_parse_lines` con `bulk_to_consumer_forbidden`, `_check_lot`, `_lot_category`, `article_quote`, `_split`, `check_cash`, `CASH_SPLIT`, `DRAFT_MINUTES=120`, `MAX_LINES=30`, `confirm`, `confirm_without_document`, `record_document`, `attach_document`, `_confirm`, `s0_period`, `period_day`, `_invoice_draft`, `request_invoice`, `invoice_lines`, `void`, `return_sale`, `_refund_of`, `_default_refund_split`, `restock`, `rt_day_totals`, `close_difference`, `record_close`, `void_close`, `day_summary`, `detect_sale_items`, `detect_close_items`). RT: `services/einvoicing/rt.py`. Prezzi: `pricing.item_price` (socio / non socio). Soglia `CASH_LIMIT` 5000 (migrazione `0061`), `cash_split_window_days` 7.
- Viste: `apps/backend/oilmill/views/retail.py` (`retail.sell` STAFF; `VOID = policy_roles("retail_void_roles")` per annullo, reso, rimessa in vendita, annullo della chiusura; fattura con `einvoice.issue`; `CatalogueView` accetta `?customer_id=` per i prezzi).
- Politica: sezione `retail` (`retail_require_rt_document` require, `retail_s0_period` weekly, `retail_return_restock` false, `retail_void_roles` admins); `retail_bulk_sale` resta in `RETIRED_FIELDS`.
- UI: `apps/web-ui/src/pages/RetailPage.jsx`, `features/retail/` (`SaleTab.jsx` chiama `loadCatalogue` senza cliente, `SalesTab.jsx`, `CloseTab.jsx`, `RetailPolicyPanel.jsx`, `retailModel.js` `splitOf`, `nextNumber`). Etichette `retail.*`.
- SIAN: `sian_hooks.on_retail_sale` (`retail:<run id>:<periodo>`), C8 con `on_finished_goods_movement`; `services/sian/sources.py` `retail_spec`.
- Test: `apps/backend/oilmill/tests/test_retail.py`, `test_rt_documents.py`, `test_finished_goods.py`; E2E `tests/e2e/retail.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §5 (WH-R); la revisione di dominio dell'ondata H ha rovesciato §5.2 punto 9 (sfuso al consumatore: da conferma a blocco, scelta provvisoria 23); scelte provvisorie 12, 22, 23, 27 in `docs/piano-ripresa.md` §4. Domande esterne: Q-H-ICQRF-7 (rimessa in vendita dei resi), S0 a cavallo del 30/6, C8 con il documento commerciale; commercialista: fattura chiesta dopo il documento commerciale (doppio conteggio).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12 | `SaleTab` carica il catalogo senza `customer_id` e invia la ripartizione sul totale da non socio; `create_sale` prezza con `item_price(item, customer)`: con un socio il totale differisce e la bozza fallisce con `payment_split_mismatch`. | Ricaricare il catalogo con il cliente scelto (la vista lo supporta), o prezzare al banco sempre da non socio; da decidere con D3. |
| X2 | R45 | `rt_day_totals` somma `amount_cash`/`amount_electronic` con `Coalesce(Sum)`: i documenti di `credits.create_document` (`rt_document_kind=""`, ripartizione nulla) entrano nel totale ma non nei pagamenti; la chiusura giusta mostra `RT_DAILY_TOTAL_MISMATCH` sui pagamenti (vedi UC-FIS-02 X3). | Considerare i documenti senza ripartizione a parte nel confronto, o imporre la ripartizione; da decidere con D8. |
| X3 | R16 | `amount_not_collected` del banco non crea un `PartitaCredit` né un punto di riconciliazione. | Creare un credito o un punto per il non riscosso; da decidere con D4. |
| X4 | R35 | `void` rifiuta `sale_invoiced`, `return_sale` non guarda `live_invoices()`: un reso su una vendita fatturata lascia la fattura intera. | Chiedere la nota di credito anche per il reso; da decidere con D7. |
| X5 | R3 | Il banco rifiuta l'olio in attesa, ma DDT di vendita, omaggi e trasferimenti no (UC-PRO-02 X1, UC-PRO-04 X2); e la categoria del lotto non si aggiorna dopo la classificazione (UC-PRO-01 X2): un lotto «in attesa» resta invendibile al banco per sempre. | Allineare i controlli a `retail._check_lot` e aggiornare la categoria del lotto. |
| X6 | — | `retail.policy.description` cita «lo sfuso al consumatore», che non è più un'impostazione (`RETIRED_FIELDS`); in `SalesTab.jsx:272` `t('retail.close')` è un gruppo di chiavi, non un testo, e il pulsante mostra l'errore di i18next; mancano `einvoicing.sources.retail_sale` e `labels.kinds.restock` (si vedono i codici grezzi) e `retail_sale` non è tra i filtri delle fatture. **Risolta in 0740beb5, 5f6a1e14, 48dab3de e c1a4c786 il 29/12/2026**: la descrizione delle regole non cita più lo sfuso, il pulsante dice «Chiudi» (`ui.close`), la fonte si chiama «Vendita al banco» ed è nel filtro «Origine», il movimento si chiama «Rimesso in vendita». | Correggere i testi e aggiungere le chiavi in `it` ed `en`. |
