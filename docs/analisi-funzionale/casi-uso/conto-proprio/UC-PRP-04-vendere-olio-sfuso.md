---
id: UC-PRP-04
titolo: Vendere olio sfuso
area: Conto proprio
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PRP-04 · Vendere olio sfuso

## In breve
Il frantoio vende l'olio sfuso delle sue botti a un'azienda (imbottigliatore, raffineria, commerciante), lo porta in deposito presso terzi o lo sposta in un'altra sua sede. Il sistema scarica le botti, prepara le righe SIAN (S1, S2, S3, S4 o S5), emette il DDT e suggerisce la fattura: immediata (TD01) o differita con i DDT del mese (TD24).

L'olio ancora «in attesa di classificazione» non si vende mai, e lo sfuso non si vende a un consumatore finale.

## Chi lo fa e quando
- **Ufficio** (e amministratori): registra la vendita quando l'olio esce, emette e stampa il DDT.
- **Amministrazione**: prepara la fattura elettronica ([UC-FIS-01](../fatture/UC-FIS-01-fattura-elettronica.md)).

## Prima di iniziare
- L'olio è del frantoio ed è classificato ([UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md)).
- L'acquirente è in anagrafica con paese e indirizzo; i dati del frantoio (mittente del DDT) sono completi ([UC-ACC-04](../accesso/UC-ACC-04-dati-frantoio.md)).

## Come si svolge
1. L'ufficio apre «Acquisti» › «Vendite di sfuso» › «Nuova vendita».
2. Sceglie la «Destinazione»: «Vendita», «Deposito presso terzi» o «Altra sede».
3. Indica l'acquirente (o il «Depositario»), se serve il «Destinatario diverso (triangolazione)», il contratto e la «Consegna» (vuota: adesso).
4. Aggiunge una riga per botte del frantoio: botte, quantità, prezzo, «IVA» e, con aliquota zero, la «Natura IVA».
5. Salva. Se l'acquirente non risulta un operatore dell'olio il sistema chiede di confermarlo con un motivo. Poi scarica le botti e mostra la fattura suggerita con le sue scadenze.
6. Preme «Emetti DDT»: data, «Trasporto a cura del», vettore, «Numero di colli», note. Poi «Stampa DDT».
7. L'amministrazione crea la fattura in «Fatture elettroniche» scegliendo l'origine «Vendita di sfuso»; per un acquirente estero la fattura si emette fuori dal gestionale e si registra in «Documenti fiscali».
8. L'incasso dell'acquirente si imputa alla vendita dal conto del cliente, con «Imputa acconto» ([UC-PAG-03](../pagamenti/UC-PAG-03-incassi-crediti.md)).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Deposito presso terzi | L'olio resta del frantoio: riga S5, nessuna fattura. |
| V2 | Altra sede dell'azienda | Riga S4, senza acquirente; il DDT ha l'indirizzo del frantoio come destinatario. |
| V3 | Triangolazione | L'acquirente è il committente, il destinatario riceve la merce: lo dicono le note della riga SIAN. |
| V4 | Fattura differita | Si raccolgono i DDT del mese dello stesso acquirente in una TD24 entro il 15 del mese dopo. |
| V5 | Vendita sbagliata | «Storna» con un motivo: i movimenti si annullano. Prima va annullato il DDT emesso. |
| V6 | Acquirente estero | La fattura suggerita è «Fattura esterna (emessa fuori dal gestionale)»: si emette fuori dal gestionale e si registra in «Documenti fiscali» (R30). |
| V7 | Acquirente senza codice SIAN | Il salvataggio chiede di confermare con un motivo che rivende o confeziona l'olio (R29). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Si vende solo olio del frantoio, entro la giacenza della botte: oltre, «Quantità oltre la giacenza disponibile (…).» | Blocco |
| R2 | Una botte compare una sola volta per vendita: «Una botte compare due volte.» | Blocco |
| R3 | La categoria di ogni riga è quella del registro SIAN per l'olio del frantoio in quella botte; senza, quella della giacenza iniziale; senza, «in attesa di classificazione». | Calcolo |
| R4 | L'olio «in attesa di classificazione» non si vende: «L'olio della botte è in attesa di classificazione: non si vende.» Non c'è conferma che lo permetta. | Blocco · obbligo di legge · cambiata il 31/12/2026 |
| R5 | Provenienza (biologico, DOP/IGP) e origine della riga sono quelle dell'olio del frantoio nella botte. | Calcolo |
| R6 | Il prezzo è facoltativo; una riga con prezzo in una vendita richiede l'aliquota IVA esplicita: «Indica l'aliquota IVA della riga.» | Blocco |
| R7 | Un'aliquota zero richiede la natura IVA. | Blocco |
| R8 | Importo della riga = kg × prezzo; IVA per riga; il totale è imponibile più IVA. | Calcolo |
| R9 | Riga SIAN per botte dal paese dell'acquirente: S1 Italia, S2 Unione Europea, S3 extra UE; S5 per il deposito presso terzi; S4 per l'altra sede. | Automatico |
| R10 | Nella triangolazione il codice segue il paese dell'acquirente, non del destinatario. | Automatico |
| R11 | Il «Destinatario diverso» si indica solo per una «Vendita». | Blocco |
| R12 | In una «Vendita» l'acquirente e il «Destinatario diverso» non possono essere consumatori finali: un cliente con «Regime IVA» «Privato» o senza partita IVA è rifiutato, sotto il suo campo, con «È un consumatore finale: l'olio sfuso non gli si vende.». Non esce olio e non nasce nessuna riga SIAN. Deposito presso terzi e altra sede non hanno questo controllo. | Blocco · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |
| R13 | Al «Banco» invece lo sfuso non si vende mai al consumatore finale: «Lo sfuso non si vende al consumatore finale.» | Blocco · obbligo di legge · cambiata il 31/12/2026 |
| R14 | Dopo il salvataggio il sistema suggerisce la fattura a un acquirente italiano: TD01 entro 12 giorni dalla consegna, oppure TD24 entro il 15 del mese successivo. Per un acquirente estero vale R30. | Avviso · configurabile · cambiata il 29/12/2026 |
| R15 | Con «Fattura della vendita di sfuso» su «Chiedi», la fattura chiede di scegliere: «Scegli fattura immediata (TD01) o differita con i DDT (TD24).» | Blocco · configurabile |
| R16 | Una TD24 richiede il DDT emesso di ogni vendita. | Blocco |
| R17 | Una fattura raccoglie vendite di un solo acquirente, ogni riga con prezzo e aliquota; depositi e trasferimenti non si fatturano. | Blocco |
| R18 | Una vendita già in una fattura viva non entra in un'altra. | Blocco |
| R19 | Il DDT non può avere una data precedente alla consegna, né al DDT precedente della numerazione; per il primo DDT dell'anno vale la data dell'ultimo DDT del vecchio programma indicata nel punto di partenza della numerazione. Una data passata chiede un motivo. | Blocco · cambiata il 29/12/2026 |
| R20 | Il DDT richiede i dati del frantoio: «Mancano i dati del frantoio (mittente) nelle impostazioni: …». | Blocco |
| R21 | Una vendita ha al massimo un DDT emesso. | Blocco |
| R22 | Destinatario senza indirizzo: «Il destinatario non ha un indirizzo: completalo prima di stampare il DDT.» | Avviso |
| R23 | Una volta emesso, il DDT diventa il documento delle righe SIAN della vendita. | Automatico |
| R24 | Lo storno chiede un motivo da 10 a 200 caratteri; è rifiutato con il DDT emesso, con una fattura viva o con incassi imputati. | Blocco |
| R25 | Data e ora della consegna non possono essere nel futuro. | Blocco |
| R26 | Con «ALI-COMP nelle fatture» su «Sì», ogni riga riporta la percentuale di compensazione; senza percentuale la fattura è rifiutata. | Calcolo · configurabile |
| R27 | Registrano, emettono il DDT e stornano l'ufficio e gli amministratori. | Permesso |
| R28 | L'incasso dell'acquirente si imputa alla vendita dal conto del cliente: «Imputa acconto» elenca, sotto «Vendite di sfuso», le vendite non stornate ancora da incassare con il loro residuo («Vendita di sfuso #… · … · residuo …») e ne propone una se il cliente non ha partite aperte. L'importo non supera il residuo della vendita né quanto resta dell'incasso. L'elenco delle vendite di sfuso non mostra pagato né residuo. | Calcolo · cambiata il 29/12/2026 |
| R29 | Un acquirente, o un «Destinatario diverso», con partita IVA ma senza «Codice soggetto SIAN» nella scheda chiede una conferma con motivo: «L'acquirente non risulta un operatore dell'olio: conferma che lo rivende o lo confeziona.» Il sistema non la chiede per un cliente segnato «Operatore dell'olio» nella sua scheda («Può comprare olio sfuso anche senza codice SIAN.»), voce che l'ufficio vede e cambia accanto a «Commerciante di olive». | Conferma · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |
| R30 | Per un acquirente fuori dall'Italia, nell'Unione Europea o extra UE, la fattura suggerita è «Fattura esterna (emessa fuori dal gestionale)», senza le scadenze TD01 e TD24: «Emessa la fattura, registrala in Documenti fiscali › Nuovo documento.» Il DDT resta il documento delle righe S2 o S3. | Avviso · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |
| R31 | Le uscite di sfuso verso un'altra sede del frantoio (S4) o in deposito presso terzi (S5) non controllano se il destinatario è un consumatore finale: l'olio resta del frantoio, non è una vendita. | Automatico · decisa dall'integratore il 30/12/2026 |
| R32 | Quando il salvataggio chiede di confermare degli avvisi (per esempio R29), gli avvisi compaiono sotto «Conferma questi avvisi per proseguire» e il cursore ci va da solo. «Conferma e salva» si attiva solo dopo 0,6 secondi e con un motivo valido, e Invio non conferma: un doppio clic su «Salva» non basta a confermare avvisi non letti. | Conferma · cambiata il 02/01/2027 |

## Esempio
Vendita di 5.000,00 kg di extra vergine dalla botte P1 a una società italiana, consegna il 10/11, prezzo 8,0000 €/kg, IVA 4 %.
- Riga SIAN S1 di 5.000,00 kg da P1.
- Imponibile 40.000,00 €, IVA 1.600,00 €, totale 41.600,00 €.
- Fattura suggerita: TD01 entro il 22/11, oppure TD24 entro il 15/12 con il DDT.
- Stessa vendita a una società francese: S2, e la fattura suggerita è esterna (R30). Dalla botte P2 «in attesa»: rifiutata.
- Stessa vendita al cliente n. 123, privato: rifiutata (R12). A una società senza codice SIAN: si salva dopo la conferma con motivo (R29).
- Il 20/11 l'acquirente paga 20.000,00 € con un bonifico: con «Imputa acconto» si imputano alla vendita, che resta con 21.600,00 € da incassare (R28).

## Che cosa resta registrato
- La vendita con destinazione, acquirente e destinatario, contratto, consegna, righe per botte (kg, categoria, origine, provenienza, prezzo, aliquota) e totali.
- I movimenti di scarico, le bozze SIAN e il DDT con la sua copia congelata.
- Nel «Registro attività»: vendita, DDT e storno, senza il nome dell'acquirente.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Vendita di olio in attesa di classificazione» (Regole amministrative › Conto proprio) | «Blocco» (unica scelta) | R4 |
| «Fattura della vendita di sfuso» (Regole amministrative › Conto proprio) | «Chiedi» | R14, R15 |
| «ALI-COMP nelle fatture» (Regole amministrative › Conto proprio) | «No» | R26 |

## Casi d'uso collegati
- [UC-PRO-02 · Emettere un DDT](../prodotto/UC-PRO-02-ddt.md): numerazione e regole comuni dei DDT.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): TD01 e TD24 della vendita.
- [UC-PRO-05 · Vendere al banco](../prodotto/UC-PRO-05-vendita-banco.md): il divieto dello sfuso al consumatore (R13).
- [UC-PAG-03 · Registrare incassi e crediti](../pagamenti/UC-PAG-03-incassi-crediti.md): gli incassi dei clienti.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Vendete olio sfuso? A chi: imbottigliatori, raffinerie, commercianti, altri frantoi? | Titolare | Decide quanto si usano S1, S2, S3 (R9). |
| D2 | Il programma ora fa così: lo sfuso non si vende a un privato o a un cliente senza partita IVA, e un acquirente senza codice SIAN si conferma con un motivo (R12, R29). Va bene? A ristoranti, mense o negozi vendete sfuso? | Titolare | Prima la vendita accettava qualunque acquirente. La regola è decisa dall'integratore il 30/12/2026 (scelta 53 del piano di ripresa); resta aperta la parte su ristoranti e mense, in pausa con l'ICQRF (piano di ripresa §8.1, n. 35). |
| D3 | Fattura immediata o differita con i DDT del mese? | Amministrazione | Oggi il sistema chiede ogni volta (R15). |
| D4 | Portate olio in deposito presso terzi o in altre vostre sedi? | Titolare | V1, V2. |
| D5 | Il programma ora fa così: l'incasso di una vendita di sfuso si imputa dal conto del cliente (R28). Va bene, o volete vedere pagato e residuo anche nell'elenco delle vendite? | Amministrazione | Prima la pagina non collegava l'incasso alla vendita. |
| D6 | Vendete sfuso all'estero? Chi emette la fattura, visto che il gestionale suggerisce di emetterla fuori (R30)? | Amministrazione | Le fatture a clienti esteri il gestionale non le emette: che si emettano fuori è deciso dall'integratore il 30/12/2026 (scelta 44 del piano di ripresa); le condizioni delle fatture estere sono in pausa con il commercialista (piano di ripresa §8.1, n. 53). |
| D7 | Il programma ora fa così: un acquirente che lavora l'olio senza codice SIAN si segna «Operatore dell'olio» nella sua scheda, e le sue vendite non chiedono più la conferma (R29). Va bene? Avete acquirenti in questa situazione? | Ufficio, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 53 del piano di ripresa): il titolare può cambiarla. Prima la conferma si chiedeva a ogni loro vendita, perché la scheda non aveva la voce. |
| D8 | Le uscite verso un'altra vostra sede o in deposito presso terzi non controllano chi riceve l'olio (R31), perché restano vostre. Va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 53 del piano di ripresa): il titolare può cambiarla. |
| D9 | Confermate che l'olio «in attesa di classificazione» non si vende mai, nemmeno con una conferma (R4), e che lo sfuso non va mai al consumatore finale (R13)? | Titolare | Obbligo di legge (guida SIAN §7.7 e D.Lgs. 103/2016 art. 3 per l'olio «in attesa»; Reg. UE 2022/2104 art. 4 per lo sfuso): il programma lo blocca, non è un'impostazione e il titolare non può cambiarla. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/bulk_oil.py` `record_bulk_sale`, `_trade_warnings` (e7e6ac5, solo `DEST_SALE`, acquirente e destinatario: 409 `bulk_to_consumer_forbidden` `{customer_id, field}` con `vat_regime=private` o `vat_number` vuoto; conferma `bulk_buyer_not_oil_operator` senza `sian_subject_code` né `Customer.is_oil_operator`, migrazione `0141`), `_sale_lines`, `register_category`, `invoice_suggestion` (`INVOICE_ISSUE_DAYS`=12, `DEFERRED_INVOICE_DAY`=15; da 246b9e2 `document_type: external_invoice` e scadenze nulle per un acquirente fuori da `AREA_IT`), `void_bulk_sale` (409 `sale_in_ddt`, `sale_invoiced`, `sale_paid`), `issue_sale_note` (`DeliveryNote.KIND_OIL_SALE`, `ddt_before_delivery`, `mill_data_missing`; da fe56af2f e d70b2199 il numero viene da `delivery_notes.allocate_number`, che rifiuta `ddt_date_before_previous` anche contro il punto di partenza dichiarato dell'anno, `numbering.declared_start`).
- Fattura: `services/einvoicing/drafts.py` `bulk_sale_document_type` (400 `document_type_required`), `_bulk_sale_lines` (`customer_mismatch`, `not_a_sale`, `ddt_required`, `price_missing`, `already_invoiced`, ALI-COMP con `compensation_rate`).
- Incassi: `services/credits.py` `allocate` con `{bulk_sale_id, amount}`, `bulk_sale_allocated`. Da 40c6d59 `features/credits/AllocateModal.jsx` legge `loadBulkSales({buyer_id})`, tiene le vendite `destination=sale`, vive, con `residual` > 0 (gruppo `credits.allocate.group_sales`) e invia `{bulk_sale_id, amount}`; da a71fd19 `CustomerAccountPanel.jsx` offre «Imputa acconto» per ogni incasso con un non imputato, anche senza partite aperte (`credits.allocate.nothing` se non c'è nulla), e il titolo della rimozione nomina la vendita (`credits.account.unallocate_sale_title`). `BulkSalesTab.jsx` non mostra `paid` né `residual`, che la vista restituisce (`views/purchases.py:191`).
- Banco: `services/retail.py` `_parse_lines` (409 `bulk_to_consumer_forbidden`). Da 40c741c5 `purchases.errors.category_unclassified_sale` (R4) e `retail.errors.bulk_to_consumer_forbidden` (R13), come i testi del server, non citano più la guida SIAN né il Reg. UE 2022/2104, e l'aiuto `purchases.policy.help.bulk_sale_unclassified` neppure.
- SIAN: `services/sian/sources.py` `sale_spec` (`SALE_CODES`, `principal_customer_id`); da 111e9e94 codice, controparte e committente li sceglie `sale_subject`, che usa anche l'elenco dei fatti senza riga del registro. Da 111e9e94 il controllo `category_consistent` (bloccante) rifiuta anche una riga S1, S2 o S3 con l'olio «in attesa di classificazione» (`pending_sold`, «L'olio in attesa di classificazione non si vende, non si regala e non va al punto vendita.»), oltre al rifiuto della vendita (R4).
- Politiche: `bulk_sale_unclassified` (solo `block`, migrazione `0132`), `bulk_sale_invoice_mode` (`ask`), `einvoice_ali_comp` (`off`).
- Scheda del cliente: da 40c599ee `pages/customers/CustomerForm.jsx` ha la casella `is_oil_operator` («Operatore dell'olio», aiuto `customers.form.is_oil_operator_help`) accanto a `is_olive_trader`, solo con `customers.manage` e quando il server manda il campo (STAFF in `CustomerSerializer`); E2E in `tests/e2e/customers-edit.spec.js`.
- UI: `features/purchases/BulkSalesTab.jsx` (il commento di testa cita ancora una conferma per l'olio in attesa, che non esiste più; da 4c8d4c74, #165, il 409 `confirmation_required` di `BulkSaleFlyout` passa da `useConfirmation` di `src/ui`, R32: `ConfirmWarnings` in `ConfirmationNotice` con il focus, «Conferma e salva» `armed` dopo `CONFIRM_ARM_MS` 600 ms e non più un pulsante di invio, `guardSubmit` sul modulo; da 55e1608 il rifiuto `bulk_to_consumer_forbidden` va sotto il campo `buyer_id` o `recipient_id`, l'avviso `purchases.warnings.bulk_buyer_not_oil_operator` si conferma con il motivo, `purchases.sales.suggestion_external` e `suggestion_external_help` per `external_invoice`); da 50fe5f0 `purchases.errors.sale_paid` ha il testo «La vendita ha incassi imputati: togli prima le imputazioni.» in italiano e in inglese.
- Test: `apps/backend/oilmill/tests/test_bulk_oil.py` (P-09), `test_own_account_edits_bulk_sales.py` (tipi di fattura, vendite accreditate, `PaymentAllocation.bulk_sale`); E2E `tests/e2e/purchases.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §1.2 punto 9, P-09; `revisione-dominio-ondata-h.md` M-5 (in attesa mai in vendita), B-7 (area nella triangolazione, Q-H-ICQRF-17), deviazione WH-R sullo sfuso al consumatore. Scelte provvisorie 22 e 23.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12, R13 | La scelta 23 (sfuso mai al consumatore finale) è applicata solo al banco (`retail._parse_lines`, `services/retail.py:225-230`); `record_bulk_sale` (`services/bulk_oil.py:510`) non legge il regime IVA dell'acquirente e accetta qualsiasi cliente, anche `vat_regime=private`. **Risolta in e7e6ac5 il 29/12/2026** (la pagina in 55e1608): rifiuto per acquirente e destinatario privati o senza partita IVA (R12), conferma con motivo per chi non ha il codice SIAN (R29); da confermare con D2. | Rifiutare (o confermare con motivo) un acquirente privato nella vendita di sfuso; da decidere con D2. |
| X2 | R28 | `PaymentAllocation.bulk_sale` esiste nel servizio, ma nessuna pagina imputa un incasso a una vendita di sfuso: il residuo non si vede e `sale_paid` scatta solo per imputazioni fatte via API. **Risolta in 40c6d59 e a71fd19 il 29/12/2026**: «Imputa acconto» del conto del cliente imputa anche alle vendite di sfuso, con il loro residuo (R28); l'elenco delle vendite non mostra ancora pagato e residuo (D5). | Aggiungere l'imputazione alle vendite nel conto del cliente; da decidere con D5. |
| X3 | R10 | Nella triangolazione il codice usa l'area dell'acquirente; la guida non è chiara (B-7, Q-H-ICQRF-17). | Attendere la risposta dell'ICQRF. |
| X4 | R29, D7 | `Customer.is_oil_operator` (e7e6ac5) evita la conferma `bulk_buyer_not_oil_operator`, ma nessuna pagina lo scrive: `pages/customers/CustomerForm.jsx` ha lo switch del commerciante di olive (`:584`) e non questo, e il campo è solo nel corpo del cliente per lo STAFF. Senza codice SIAN, ogni vendita dello stesso imbottigliatore chiede di nuovo la conferma. **Risolta in 40c599ee il 29/12/2026**: la scheda del cliente ha «Operatore dell'olio» per l'ufficio (R29); da confermare con D7. | Aggiungere lo switch «Operatore dell'olio» nella scheda del cliente, accanto a «Commerciante di olive»; da decidere con D7. |
