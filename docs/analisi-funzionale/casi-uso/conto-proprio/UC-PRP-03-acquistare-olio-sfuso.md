---
id: UC-PRP-03
titolo: Comprare olio sfuso
area: Conto proprio
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 5
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PRP-03 · Comprare olio sfuso

## In breve
Il frantoio compra olio sfuso e lo mette in una sua botte. L'olio può venire da un **fornitore** (un altro frantoio, un'azienda, anche estera) oppure da un **cliente** del conto terzi: olio che il cliente ha in deposito in una botte, oppure parte dell'olio appena molito e restituito subito.

Il sistema registra il carico nella botte del frantoio, prepara la riga SIAN (C0, C1 o C2) e, se c'è il prezzo, l'importo da pagare.

## Chi lo fa e quando
- **Ufficio** (e amministratori): registra l'acquisto quando l'olio entra in botte.
- **Amministrazione**: registra poi la fattura del fornitore o l'autofattura e il pagamento ([UC-PRP-05](UC-PRP-05-pagare-fornitori.md)).

## Prima di iniziare
- Il fornitore (o il cliente) è in anagrafica, con il paese giusto: decide il codice SIAN e l'origine.
- La botte del frantoio esiste ed è attiva ([UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)).
- Se c'è un contratto d'acquisto di olio, è in «Acquisti» › «Contratti» con oggetto «Olio sfuso (acquisto)».

## Come si svolge
1. L'ufficio apre «Acquisti» › «Acquisti di olio» › «Nuovo acquisto».
2. Sceglie l'«Origine dell'acquisto», il venditore e, se l'olio è entrato in botte prima, la «Data e ora dell'acquisto» («Vuota: adesso.»):
   - «Da un fornitore»: fornitore, «Botte del frantoio», «Quantità», «Prezzo», «Contratto», «Categoria dichiarata», «Origine (macro-area)», «Biologico», «DOP/IGP», «DDT del fornitore» e «Data del DDT»;
   - «Olio in deposito di un cliente»: cliente, «Botte del cliente» e, se diversa, la «Botte del frantoio» (vuota: «La stessa botte»), quantità e prezzo;
   - «Olio di una molitura del cliente»: cliente, la «Partita del cliente» restituita subito, la botte del frantoio, quantità e prezzo.
3. Se il sistema chiede di confermare degli avvisi, l'ufficio scrive il motivo e preme «Conferma e salva».
4. L'acquisto compare nell'elenco con botte, kg, categoria e importo; origine e prezzo si aggiungono da «Colonne». Un acquisto stornato porta «Stornato» accanto al numero.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | La botte contiene già olio del frantoio di un'altra origine | Serve una conferma; la riga SIAN prende l'origine della miscela (per esempio «3», Unione Europea). |
| V2 | Olio di un cliente in deposito | Il sistema scarica l'olio dal cliente (T6, «vedasi note») e lo carica come olio del frantoio (C0), anche nella stessa botte. |
| V3 | Olio di una molitura del cliente restituito subito (T0A) | Il T0A della molitura resta per tutto l'olio; si aggiunge solo il C0 della parte comprata. |
| V4 | Acquisto sbagliato | «Storna» con un motivo: i movimenti della botte si annullano. |
| V5 | Acquisto senza prezzo | Si registra l'olio; l'importo manca finché non si conosce, e l'acquisto non è pagabile né autofatturabile. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | L'olio comprato si carica nella botte scelta come olio del frantoio. | Automatico |
| R2 | Riga SIAN dal paese del venditore: C0 Italia, C1 Unione Europea, C2 extra UE. Vale anche per un cliente. | Automatico |
| R3 | La categoria dichiarata dal fornitore è obbligatoria: extra vergine, vergine, lampante o in attesa di classificazione. | Blocco |
| R4 | Se l'ultima analisi del frantoio su quella botte propone un'altra categoria compare «La categoria dichiarata (…) è diversa dall'ultima analisi della botte (…).» | Avviso |
| R5 | L'origine, se non indicata, è quella del paese del fornitore: Italia la macro-area predefinita del frantoio, un Paese UE «2», un Paese extra UE «4». | Calcolo |
| R6 | Se la botte ha già olio del frantoio di un'altra origine serve una conferma con motivo; la riga C prende l'origine proposta della miscela. Non vale per l'olio DOP/IGP. | Conferma |
| R7 | L'olio DOP/IGP da un fornitore extra UE è rifiutato: «Il codice non è ammesso per l'olio DOP/IGP.» | Blocco · cambiata il 31/12/2026 |
| R8 | Una botte riservata all'olio dei clienti chiede una conferma con motivo. | Conferma |
| R9 | Valgono i controlli della botte: capienza, botte dismessa, olio di altri proprietari ([UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)). | Blocco |
| R10 | Il motivo di una conferma ha da 10 a 200 caratteri. | Conferma |
| R11 | Olio in deposito di un cliente: non si compra più della sua giacenza in quella botte: «Quantità oltre la giacenza disponibile (…).» | Blocco |
| R12 | Olio in deposito di un cliente: la categoria è quella del registro per l'olio del cliente in quella botte, altrimenti «in attesa di classificazione». | Calcolo |
| R13 | Olio di una molitura: solo partite del cliente conto terzi con molitura completata e olio restituito subito: «Si compra così solo l'olio di una molitura restituito subito (T0A).» | Blocco |
| R14 | Olio di una molitura: non si compra più dell'olio prodotto meno quello già comprato: «Quantità oltre la giacenza disponibile (…).», con i kg ancora acquistabili. | Blocco |
| R15 | Il T6 dell'olio del cliente ha la nota dell'acquisto diretto del frantoio e aspetta il riferimento della fattura o dell'autofattura. | Automatico |
| R16 | Il prezzo è facoltativo (fino a 4 decimali). Importo = kg × prezzo, al centesimo. | Calcolo |
| R17 | L'importo si considera stabilito il giorno dell'acquisto: da lì partono i 60 giorni per pagare. | Calcolo |
| R18 | Il contratto è facoltativo; se indicato deve essere un contratto di acquisto di olio della stessa controparte, non annullato. | Blocco |
| R19 | Un acquisto di olio senza contratto scritto non dà nessun avviso (a differenza delle olive). | Avviso |
| R20 | I prezzi del contratto di olio non si applicano: il prezzo si scrive su ogni acquisto. | Calcolo |
| R21 | «Data e ora dell'acquisto» è il momento del carico nella botte, della riga SIAN e della campagna, e il giorno da cui partono i 60 giorni (R17); vuota, vale il momento del salvataggio. | Automatico · cambiata il 29/12/2026 |
| R22 | Lo storno chiede un motivo da 10 a 200 caratteri ed è rifiutato se l'acquisto è pagato o in una fattura o autofattura. | Blocco |
| R23 | Lo storno annulla i movimenti della botte (prima il carico del frantoio, poi lo scarico del cliente) e la riga SIAN. | Automatico |
| R24 | Registrano e stornano gli acquisti l'ufficio e gli amministratori. | Permesso |
| R25 | Documento della riga C: il DDT del fornitore, se indicato. Per l'olio di un cliente «vedasi note». | Automatico |
| R26 | «Data e ora dell'acquisto» non può essere nel futuro (la scelta arriva fino a oggi): altrimenti, sotto il campo, «La data non può essere futura.». | Blocco · cambiata il 31/12/2026 |
| R27 | Quando il salvataggio chiede di confermare degli avvisi (R6, R8), gli avvisi compaiono sotto «Conferma questi avvisi per proseguire» e il cursore ci va da solo. «Conferma e salva» si attiva solo dopo 0,6 secondi e con un motivo valido, e Invio non conferma: un doppio clic su «Salva» non basta a confermare avvisi non letti. | Conferma · cambiata il 02/01/2027 |

## Esempio
Il cliente n. 123 ha 500,00 kg di olio in deposito nella botte S1. Il frantoio ne compra 200,00 kg a 7,5000 €/kg, nella stessa botte.
- Scarico del cliente: T6 di 200,00 kg su S1, «vedasi note».
- Carico del frantoio: C0 di 200,00 kg su S1. Al cliente restano 300,00 kg.
- Importo: 200 × 7,50 = 1.500,00 €, da pagare entro 60 giorni dall'acquisto.
- Con 600,00 kg l'acquisto è rifiutato: oltre la giacenza del cliente.

## Che cosa resta registrato
- L'acquisto con fonte, venditore, botte, kg, categoria dichiarata, origine dichiarata e origine usata, provenienza, DDT, prezzo, importo, avvisi e motivo della conferma.
- I movimenti della botte e le bozze SIAN (C0/C1/C2, e il T6 per l'olio di un cliente).
- Nel «Registro attività»: registrazione e storno, senza il nome del venditore.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Origine predefinita» (Regole amministrative › Registro SIAN) | «1» | R5 per un fornitore italiano |

## Casi d'uso collegati
- [UC-PRP-05 · Pagare i fornitori e le autofatture](UC-PRP-05-pagare-fornitori.md): documento del fornitore, autofattura, pagamento.
- [UC-PRP-04 · Vendere olio sfuso](UC-PRP-04-vendere-olio-sfuso.md): l'olio comprato si rivende.
- [UC-OLI-03 · Gestire botti e giacenze](../olio/UC-OLI-03-botti-giacenze.md): le botti e i loro controlli.
- [UC-OLI-02 · Pagare la molitura in olio (molenda)](../olio/UC-OLI-02-molenda.md): l'altro modo in cui l'olio di un cliente passa al frantoio.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Comprate olio sfuso? Da chi e con quali origini (italiana, UE, extra UE)? | Titolare | Decide quanto si usano C1, C2 e le miscele (R2, R6). |
| D2 | Comprate olio dai vostri clienti, in deposito o appena molito? | Titolare | Sono i due percorsi di V2 e V3. |
| D3 | Quando comprate parte dell'olio appena molito di un cliente, il cliente la porta via e ve la rivende, o resta in frantoio? | Ufficio, Titolare | Oggi il sistema registra la restituzione di tutto l'olio (T0A) e poi il vostro acquisto (V3). |
| D4 | Fate contratti scritti per l'olio? Volete un avviso quando manca, come per le olive? | Titolare | Oggi nessun avviso (R19) e i prezzi del contratto non si usano (R20). |
| D5 | Il programma ora fa così: un acquisto registrato dopo prende la «Data e ora dell'acquisto» indicata, e senza data vale il momento del salvataggio (R21, R26). Va bene? | Ufficio | Prima la pagina usava sempre il momento del salvataggio. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/bulk_oil.py` `record_oil_purchase` → `_from_supplier` / `_from_customer`, `tank_mill_origins`, `last_mill_category`, `_reserved_warning` (conferma), `_confirmations`, `_contract`, `_finish_purchase`, `void_oil_purchase`. Movimenti `stock._move` con `KIND_PURCHASE_LOAD`, `KIND_SOLD_TO_MILL_UNLOAD`.
- Errori: 400 `invalid_category`, `invalid_contract`, `invalid_ticket`; 409 `confirmation_required` (`origin_tank_mismatch`, `tank_reserved_mismatch`), `dop_code_not_allowed` (da 40c741c5 `purchases.errors.dop_code_not_allowed` senza il rimando alla guida SIAN, R7), `stock_negative`, `not_t0a`, `contract_voided`, `contract_supplier_mismatch`, `oil_purchase_paid`, `oil_purchase_invoiced`; info `category_declared_unverified`.
- Viste: `views/purchases.py` `purchases/oil-purchases/` GET/POST, `{id}/void/` (`purchases.write`). Il servizio accetta `purchased_at` (`purchases.parse_moment`: un'ora senza fuso è locale, mai oltre 2 minuti nel futuro: da 6e8c1216 400 `date_in_future` con `field`, letto in `purchases.errors.date_in_future`, e 400 `invalid_date` solo per una data mancante o malformata), che da a28ea79 `OilPurchasesTab.jsx` invia dal campo `oil-purchase-purchased-at` (`DateField withTime`, `max` oggi alle 23:59) e mostra il rifiuto sotto il campo; vale per `purchased_at`, `occurred_at` del movimento, `campaign` e `amount_fixed_on`.
- SIAN: `services/sian/sources.py` `purchase_load_spec` (`PURCHASE_CODES`), `sold_to_mill_spec` (T6, `PURCHASE_T6_NOTE`, `INVOICE_PLACEHOLDER`).
- Scadenza: `services/purchases.py` `payable_of` (olio: `AGRI_PAYMENT_DAYS_NON_PERISHABLE` = 60).
- UI: `features/purchases/OilPurchasesTab.jsx` (da 2a1e9b4 `source`, `origin_code` e `unit_price` hanno `defaultHidden`, lo stato stornato sta accanto al numero, `VoidedNumber`; da 4c8d4c74, #165, il 409 `confirmation_required` passa da `useConfirmation` di `src/ui`, R27: `ConfirmWarnings` di `Warnings.jsx` in `ConfirmationNotice` con il focus, «Conferma e salva» `armed` dopo `CONFIRM_ARM_MS` 600 ms e non più un pulsante di invio, `guardSubmit` sul modulo); etichette `purchases.oil.*`.
- Test: `apps/backend/oilmill/tests/test_bulk_oil.py` (P-08, P-15), `test_own_account_edits_bulk_sales.py`; E2E `tests/e2e/purchases.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §1.2 punti 6-7, P-08, P-15. Domanda esterna Q-H-ICQRF-4 (T6 più C0 nella stessa botte).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R20 | Un contratto `bulk_oil` ha prezzi per data e modo del prezzo, ma `_from_supplier` e `_from_customer` usano solo `unit_price` del corpo: i prezzi del contratto non servono a nulla. | Proporre il prezzo del contratto in vigore il giorno dell'acquisto; da decidere con D4. |
| X2 | R19 | Per le olive manca il contratto scritto dà `contract_missing` (politica `purchase_contract_required`); per l'olio no, anche se il D.Lgs. 198/2021 vale per tutti i prodotti agricoli e alimentari. | Applicare la stessa politica agli acquisti di olio. |
| X3 | R8 | Botte riservata ai clienti: qui conferma, alla molitura del frantoio solo avviso ([UC-PRP-02](UC-PRP-02-molitura-conto-proprio.md) X2). | Allineare. |
| X4 | R21 | L'interfaccia non ha il campo data e ora: un acquisto registrato il giorno dopo ha la data sbagliata nel registro SIAN e nella scadenza. **Risolta in a28ea79 il 29/12/2026**: «Data e ora dell'acquisto» nel modulo (R21, R26); da confermare con D5. | Aggiungere il campo (il servizio lo accetta già); da decidere con D5. |
