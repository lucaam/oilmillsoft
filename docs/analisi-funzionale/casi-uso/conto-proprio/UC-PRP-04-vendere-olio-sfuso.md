---
id: UC-PRP-04
titolo: Vendere olio sfuso
area: Conto proprio
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 2
aggiornato: 2026-12-29
codice: 0e683540
---

# UC-PRP-04 · Vendere olio sfuso

## In breve
Il frantoio vende l'olio sfuso delle sue botti a un'azienda (imbottigliatore, raffineria, commerciante), lo porta in deposito presso terzi o lo sposta in un'altra sua sede. Il sistema scarica le botti, prepara le righe SIAN (S1, S2, S3, S4 o S5), emette il DDT e suggerisce la fattura: immediata (TD01) o differita con i DDT del mese (TD24).

L'olio ancora «in attesa di classificazione» non si vende mai.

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
5. Salva: il sistema scarica le botti e mostra la fattura suggerita con le sue scadenze.
6. Preme «Emetti DDT»: data, «Trasporto a cura del», vettore, «Numero di colli», note. Poi «Stampa DDT».
7. L'amministrazione crea la fattura in «Fatture elettroniche» scegliendo l'origine «Vendita di sfuso».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Deposito presso terzi | L'olio resta del frantoio: riga S5, nessuna fattura. |
| V2 | Altra sede dell'azienda | Riga S4, senza acquirente; il DDT ha l'indirizzo del frantoio come destinatario. |
| V3 | Triangolazione | L'acquirente è il committente, il destinatario riceve la merce: lo dicono le note della riga SIAN. |
| V4 | Fattura differita | Si raccolgono i DDT del mese dello stesso acquirente in una TD24 entro il 15 del mese dopo. |
| V5 | Vendita sbagliata | «Storna» con un motivo: i movimenti si annullano. Prima va annullato il DDT emesso. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Si vende solo olio del frantoio, entro la giacenza della botte: oltre, «Quantità oltre la giacenza disponibile (…).» | Blocco |
| R2 | Una botte compare una sola volta per vendita: «Una botte compare due volte.» | Blocco |
| R3 | La categoria di ogni riga è quella del registro SIAN per l'olio del frantoio in quella botte; senza, quella della giacenza iniziale; senza, «in attesa di classificazione». | Calcolo |
| R4 | L'olio «in attesa di classificazione» non si vende: «L'olio della botte è in attesa di classificazione: non si vende (guida SIAN v6 p. 56).» Non c'è conferma che lo permetta. | Blocco · scelta provvisoria |
| R5 | Provenienza (biologico, DOP/IGP) e origine della riga sono quelle dell'olio del frantoio nella botte. | Calcolo |
| R6 | Il prezzo è facoltativo; una riga con prezzo in una vendita richiede l'aliquota IVA esplicita: «Indica l'aliquota IVA della riga.» | Blocco |
| R7 | Un'aliquota zero richiede la natura IVA. | Blocco |
| R8 | Importo della riga = kg × prezzo; IVA per riga; il totale è imponibile più IVA. | Calcolo |
| R9 | Riga SIAN per botte dal paese dell'acquirente: S1 Italia, S2 Unione Europea, S3 extra UE; S5 per il deposito presso terzi; S4 per l'altra sede. | Automatico |
| R10 | Nella triangolazione il codice segue il paese dell'acquirente, non del destinatario. | Automatico |
| R11 | Il «Destinatario diverso» si indica solo per una «Vendita». | Blocco |
| R12 | La vendita non controlla chi è l'acquirente: è accettato anche un cliente con «Regime IVA» «Privato». | Avviso |
| R13 | Al «Banco» invece lo sfuso non si vende mai al consumatore finale: «Lo sfuso non si vende al consumatore finale (Reg. UE 2022/2104 art. 4).» | Blocco · scelta provvisoria |
| R14 | Dopo il salvataggio il sistema suggerisce la fattura: TD01 entro 12 giorni dalla consegna, oppure TD24 entro il 15 del mese successivo. | Avviso · configurabile |
| R15 | Con «Fattura della vendita di sfuso» su «Chiedi», la fattura chiede di scegliere: «Scegli fattura immediata (TD01) o differita con i DDT (TD24).» | Blocco · configurabile |
| R16 | Una TD24 richiede il DDT emesso di ogni vendita. | Blocco |
| R17 | Una fattura raccoglie vendite di un solo acquirente, ogni riga con prezzo e aliquota; depositi e trasferimenti non si fatturano. | Blocco |
| R18 | Una vendita già in una fattura viva non entra in un'altra. | Blocco |
| R19 | Il DDT non può avere una data precedente alla consegna, né al DDT precedente della numerazione; una data passata chiede un motivo. | Blocco |
| R20 | Il DDT richiede i dati del frantoio: «Mancano i dati del frantoio (mittente) nelle impostazioni: …». | Blocco |
| R21 | Una vendita ha al massimo un DDT emesso. | Blocco |
| R22 | Destinatario senza indirizzo: «Il destinatario non ha un indirizzo: completalo prima di stampare il DDT.» | Avviso |
| R23 | Una volta emesso, il DDT diventa il documento delle righe SIAN della vendita. | Automatico |
| R24 | Lo storno chiede un motivo da 10 a 200 caratteri; è rifiutato con il DDT emesso, con una fattura viva o con incassi imputati. | Blocco |
| R25 | Data e ora della consegna non possono essere nel futuro. | Blocco |
| R26 | Con «ALI-COMP nelle fatture» su «Sì», ogni riga riporta la percentuale di compensazione; senza percentuale la fattura è rifiutata. | Calcolo · configurabile |
| R27 | Registrano, emettono il DDT e stornano l'ufficio e gli amministratori. | Permesso |
| R28 | Dall'interfaccia l'incasso dell'acquirente non si collega alla vendita: la vendita non mostra pagato né residuo. | Automatico |

## Esempio
Vendita di 5.000,00 kg di extra vergine dalla botte P1 a una società italiana, consegna il 10/11, prezzo 8,0000 €/kg, IVA 4 %.
- Riga SIAN S1 di 5.000,00 kg da P1.
- Imponibile 40.000,00 €, IVA 1.600,00 €, totale 41.600,00 €.
- Fattura suggerita: TD01 entro il 22/11, oppure TD24 entro il 15/12 con il DDT.
- Stessa vendita a una società francese: S2. Dalla botte P2 «in attesa»: rifiutata.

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
| D2 | Vi capita di vendere sfuso a privati? | Titolare | Al banco è vietato (R13), qui il sistema lo accetta (R12). |
| D3 | Fattura immediata o differita con i DDT del mese? | Amministrazione | Oggi il sistema chiede ogni volta (R15). |
| D4 | Portate olio in deposito presso terzi o in altre vostre sedi? | Titolare | V1, V2. |
| D5 | Come registrate oggi l'incasso di una vendita di sfuso? | Amministrazione | La pagina non lo collega alla vendita (R28). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/bulk_oil.py` `record_bulk_sale`, `_sale_lines`, `register_category`, `invoice_suggestion` (`INVOICE_ISSUE_DAYS`=12, `DEFERRED_INVOICE_DAY`=15), `void_bulk_sale` (409 `sale_in_ddt`, `sale_invoiced`, `sale_paid`), `issue_sale_note` (`DeliveryNote.KIND_OIL_SALE`, `ddt_before_delivery`, `ddt_date_before_previous`, `mill_data_missing`).
- Fattura: `services/einvoicing/drafts.py` `bulk_sale_document_type` (400 `document_type_required`), `_bulk_sale_lines` (`customer_mismatch`, `not_a_sale`, `ddt_required`, `price_missing`, `already_invoiced`, ALI-COMP con `compensation_rate`).
- Incassi: `services/credits.py` `allocate` con `{bulk_sale_id, amount}`, `bulk_sale_allocated` (solo API: `PaymentFlyout.jsx` invia `auto_allocate` o `allocations` con `credit_id`, `AllocateModal.jsx` `{credit_id, amount}`: le pagine imputano solo ai crediti delle partite). Da 99066265 il conto del cliente mostra un'imputazione a una vendita («Vendita di sfuso · …», `credits.account.allocation_bulk_sale`) e la toglie (`DELETE /payments/{id}/allocations/{id}/`), ma non la crea.
- Banco: `services/retail.py` `_parse_lines` (409 `bulk_to_consumer_forbidden`).
- SIAN: `services/sian/sources.py` `sale_spec` (`SALE_CODES`, `principal_customer_id`).
- Politiche: `bulk_sale_unclassified` (solo `block`, migrazione `0132`), `bulk_sale_invoice_mode` (`ask`), `einvoice_ali_comp` (`off`).
- UI: `features/purchases/BulkSalesTab.jsx` (il commento di testa cita ancora una conferma per l'olio in attesa, che non esiste più); da 50fe5f0 `purchases.errors.sale_paid` ha il testo «La vendita ha incassi imputati: togli prima le imputazioni.» in italiano e in inglese.
- Test: `apps/backend/oilmill/tests/test_wave_h_bulk_oil.py` (P-09), `test_wave_h_fix_round.py` (tipi di fattura, vendite accreditate, `PaymentAllocation.bulk_sale`); E2E `tests/e2e/purchases.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §1.2 punto 9, P-09; `revisione-dominio-ondata-h.md` M-5 (in attesa mai in vendita), B-7 (area nella triangolazione, Q-H-ICQRF-17), deviazione WH-R sullo sfuso al consumatore. Scelte provvisorie 22 e 23.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12, R13 | La scelta 23 (sfuso mai al consumatore finale) è applicata solo al banco (`retail._parse_lines`, `services/retail.py:380-383`); `record_bulk_sale` (`services/bulk_oil.py:510`) non legge il regime IVA dell'acquirente e accetta qualsiasi cliente, anche `vat_regime=private`. | Rifiutare (o confermare con motivo) un acquirente privato nella vendita di sfuso; da decidere con D2. |
| X2 | R28 | `PaymentAllocation.bulk_sale` esiste nel servizio, ma nessuna pagina imputa un incasso a una vendita di sfuso: il residuo non si vede e `sale_paid` scatta solo per imputazioni fatte via API. | Aggiungere l'imputazione alle vendite nel conto del cliente; da decidere con D5. |
| X3 | R10 | Nella triangolazione il codice usa l'area dell'acquirente; la guida non è chiara (B-7, Q-H-ICQRF-17). | Attendere la risposta dell'ICQRF. |
