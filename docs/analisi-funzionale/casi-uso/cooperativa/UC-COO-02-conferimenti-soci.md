---
id: UC-COO-02
titolo: Conferimenti dei soci
area: Cooperativa
attori: [Ufficio, Pesatore, Amministrazione, Titolare]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 9
aggiornato: 2026-12-30
codice: a6df55d4
---

# UC-COO-02 · Conferimenti dei soci

## In breve
Con la cooperativa accesa, quando un socio porta le olive la consegna può essere:
- un **conferimento**: le olive diventano della cooperativa, che le molisce come sue e paga il socio con la liquidazione ([UC-COO-03](UC-COO-03-liquidazione.md));
- un **servizio**: molitura conto terzi al prezzo da socio, come per ogni cliente.

Il sistema decide alla validazione della pesata, con la regola della cooperativa o l'impegno del socio. Il conferimento ha la sua riga SIAN A1 con il socio come controparte, e poi il B3 della partita del frantoio.

## Chi lo fa e quando
- **Pesatore**: pesa come sempre ([UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md)).
- **Ufficio**: assegna il socio alla pesata, la valida, forma le partite dei conferimenti, registra un conferimento da una pesata già validata.
- **Amministrazione, Titolare**: fissano la regola e gli impegni; vedono i valori liquidati.
- A ogni consegna di un socio, durante la campagna.

## Prima di iniziare
- La cooperativa è accesa e il socio è nel libro soci, attivo alla data della consegna ([UC-COO-01](UC-COO-01-libro-soci.md)).
- Il socio ha il fascicolo aziendale valido nella campagna.

## Come si svolge
1. La pesata del socio si registra e gli si assegna il cliente.
2. Prima della validazione, nel «Conto della consegna» della pesata, l'ufficio legge che cosa diventerà: per esempio «Socio n. 12: alla convalida sarà un conferimento (A1).» e da dove viene la scelta («Scelta per questa pesata.», «Dall'impegno del socio per la campagna.» oppure «Dalla regola della cooperativa: cambia il codice SIAN.»).
3. Se il socio chiede il servizio per questa sola consegna, l'ufficio sceglie «Servizio» in «Consegna del socio» prima della convalida (o salva «Conto terzi» in «Le olive sono»); allo stesso modo «Conferimento» ne fa un conferimento.
4. Alla validazione, se è un conferimento, la pesata diventa conto proprio e nasce l'assunzione «Conferimento del socio» con la bozza A1.
5. L'ufficio conferma gli avvisi dell'assunzione, se ce ne sono ([UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md)).
6. L'ufficio mette i conferimenti in una partita del frantoio, una per socio ([UC-PRP-02](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md)), che si molisce dalla coda.
7. In «Soci» › «Conferimenti» si vedono i conferimenti della campagna: consegna, socio, olive, ricevuta, partita («Da molire» se non ancora molita), avvisi e, per gli amministratori, il valore «Liquidato».
8. Una pesata validata conto proprio di un socio si trasforma in conferimento con «Pesata conto proprio» e «Registra il conferimento».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Impegno del socio con consegna «Servizio» | Le sue pesate della campagna restano conto terzi, a prezzo da socio. |
| V2 | Regola «Consegna predefinita del socio» su «Servizio» | Tutte le consegne dei soci restano conto terzi, salvo impegno «Conferimento». |
| V3 | Socio non ancora ammesso o già uscito alla data della pesata | Nessun conferimento automatico: la pesata resta del conto scelto. |
| V4 | Acquisto di un socio già registrato, non ancora valorizzato | Con «Registra il conferimento» l'acquisto diventa conferimento. |
| V5 | Socio sovventore | Il conferimento passa, con un avviso. |
| V6 | Il socio chiede il servizio per una sola consegna | Prima della convalida si sceglie «Servizio» in «Consegna del socio», o si salva «Conto terzi» in «Le olive sono»: quella pesata resta conto terzi, a prezzo da socio (R4, R26). |
| V7 | Si cambia il cliente della pesata dopo aver scelto conferimento o servizio | La scelta si toglie: alla validazione decidono l'impegno o la regola del nuovo cliente (R27). Il «Conto della consegna» mostra subito il conto rimasto alla pesata e poi i controlli del nuovo cliente; un conto scelto lì e non salvato si perde. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Con la cooperativa accesa, alla validazione la consegna di un socio attivo diventa un conferimento se l'impegno della campagna o la regola dicono «Conferimento», salvo che sulla pesata sia salvato «Conto terzi» (R4). | Automatico · configurabile · cambiata il 29/12/2026 |
| R2 | L'impegno del socio per la campagna vale prima della regola della cooperativa. | Automatico |
| R3 | La scheda della pesata mostra in sola lettura che cosa diventerà la consegna e da dove viene la scelta. Per un socio l'aiuto di «Le olive sono» dice «Per un socio, Conto terzi salvato prima della convalida fa della consegna un servizio.» | Avviso · cambiata il 29/12/2026 |
| R4 | Per un socio, salvare «Conto terzi» in «Le olive sono» prima della convalida fa di quella sola pesata un servizio: alla validazione resta conto terzi, a prezzo da socio, anche se l'impegno o la regola dicono «Conferimento». La scheda mostra «Scelta per questa pesata.» | Automatico · cambiata il 29/12/2026 |
| R5 | Una pesata già in una partita prima della validazione non viene trasformata. | Automatico |
| R6 | Il socio è attivo dal giorno dell'ammissione al giorno prima dell'uscita; fuori da questo periodo niente conferimento automatico. | Calcolo |
| R7 | Un conferimento chiesto esplicitamente per un non socio è rifiutato: «Non è un socio: la consegna si registra come acquisto.» | Blocco |
| R8 | Un conferimento chiesto per un socio non attivo è rifiutato: «Il socio non è attivo alla data.» | Blocco |
| R9 | Il conferimento è un'assunzione «Conferimento del socio»: kg e data della pesata, il socio come controparte. | Automatico |
| R10 | Riga SIAN: A1 (A2 o A3 per un socio estero) con il socio come controparte; con la regola, una riga per pesata o una al giorno per socio. | Automatico · configurabile |
| R11 | Per un conferimento non si cerca il contratto e non c'è l'avviso di contratto mancante. | Automatico |
| R12 | Un socio senza fascicolo valido nella campagna chiede una conferma con motivo: «Fascicolo aziendale del socio da verificare.» Non blocca la liquidazione. | Conferma |
| R13 | Socio sovventore: «Il socio n. … è sovventore: il conferimento è da verificare.» | Avviso |
| R14 | Per un socio commerciante di olive vale il controllo delle 6 ore. | Avviso |
| R15 | Il conferimento non ha prezzo di molitura, consegna, molenda, portale né ricevuta con PIN per il socio. | Blocco |
| R16 | «Registra il conferimento» vale per una pesata validata conto proprio di un socio attivo; per una pesata senza cliente il sistema mostra «Non è un socio: la consegna si registra come acquisto.» | Blocco |
| R17 | Un acquisto si trasforma in conferimento solo se non è valorizzato, pagato, fatturato o collegato a un documento: «L'acquisto è già valorizzato, pagato o fatturato.» | Blocco |
| R18 | Il valore del conferimento lo dà solo il piano di liquidazione: la scheda dell'assunzione non offre «Valorizza» né «Approva il prezzo» e dice «Il conferimento del socio si valorizza e si paga con la liquidazione della Cooperativa.». Il conferimento non compare tra le scadenze dei fornitori e un pagamento al fornitore non si imputa a lui. | Calcolo · cambiata il 30/12/2026 |
| R19 | Un conferimento in un piano approvato non si storna né si invalida la sua pesata. Il rifiuto dice «Il conferimento è in un piano di liquidazione approvato: non si storna più.», sia in «Assunzioni» sia invalidando la pesata. | Blocco · cambiata il 30/12/2026 |
| R20 | Se il socio ha anche un solo acconto non stornato nella campagna, nessun suo conferimento della campagna si storna. Il rifiuto è lo stesso in «Assunzioni» e invalidando la pesata. All'ufficio dice «Il socio ha acconti nella campagna: chiedi a un amministratore di stornarli (Soci › Liquidazioni).»; ad amministratori e titolare «Il socio ha acconti nella campagna: storna prima gli acconti (Soci › Liquidazioni), e di un acconto pagato prima i suoi pagamenti.» | Blocco · cambiata il 30/12/2026 |
| R21 | Un amministratore può ancora correggere i kg della pesata di un conferimento già liquidato, se la partita non è in molitura: la differenza si recupera solo con un piano di rettifica. | Automatico |
| R22 | La scheda «Conferimenti» la vede l'ufficio; il valore «Liquidato», gli impegni e la prevalenza solo gli amministratori. | Permesso |
| R23 | Con la cooperativa spenta nessuna pesata diventa conferimento: il socio è un cliente con il prezzo da socio. | Automatico |
| R24 | Un conferimento valorizzato da «Assunzioni» (prezzo «Valorizzata» o «Approvata») non si liquida anche con il piano: il calcolo del piano lo segnala con «Socio n. …: il conferimento #… è già valorizzato come acquisto (Approvata).» e il piano non si approva finché ce n'è uno ([UC-COO-03](UC-COO-03-liquidazione.md) R35). | Blocco · cambiata il 29/12/2026 |
| R25 | Salvare di nuovo «Conto proprio» sulla pesata di un socio toglie la scelta del servizio: alla validazione decidono di nuovo l'impegno o la regola (R1, R2). | Automatico · cambiata il 29/12/2026 |
| R26 | Prima della convalida, fuori da una partita, la pesata di un socio ha «Consegna del socio» con «Conferimento» e «Servizio» («Scelta per questa pesata, prima della convalida: il conto segue.»). «Servizio» rende la pesata conto terzi, «Conferimento» conto proprio; la scheda mostra poi «Scelta per questa pesata.», che vale prima dell'impegno e della regola. «Conferimento» chiede un socio attivo alla data (R8). | Automatico · cambiata il 29/12/2026 |
| R27 | Quando si cambia il cliente di una pesata non ancora validata, la scelta «Conferimento» o «Servizio» fatta per il cliente di prima si toglie; se era «Conferimento», la pesata torna conto terzi. Alla validazione decidono l'impegno o la regola del nuovo cliente (R1, R2); per un nuovo cliente non socio la pesata resta conto terzi. | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |
| R28 | Un conferimento approvato da «Assunzioni» prima della regola di R18 mostra «Revoca l'approvazione» ad amministratori e titolare, che scrivono un motivo; la finestra dice «Il conferimento torna da valorizzare, senza la valorizzazione: lo prende il piano di liquidazione. Non si revoca un conferimento pagato o in un documento.» Non la mostra se il conferimento è in un'autofattura o in un documento del fornitore non annullato ([UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md) R42). | Permesso · cambiata il 30/12/2026 |
| R29 | Revocata l'approvazione, il conferimento torna «Da valorizzare» e perde la valorizzazione fatta in «Assunzioni»: importo, prezzo, righe del prezzo e resa. Il piano di liquidazione lo prende come gli altri conferimenti e non resta più fermo (R24). | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |

## Esempio
Cooperativa accesa, regola «Conferimento». Il socio n. 12 consegna 2.000 kg il 5/11; il socio n. 15 ha l'impegno «Servizio».
- Socio n. 12: alla validazione conferimento, riga A1 di 2.000 kg con il socio n. 12 come controparte.
- Socio n. 15: resta conto terzi, prezzo da socio, T0A o T0B alla molitura.
- Socio n. 12, nuova consegna del 9/11 per cui chiede il servizio: l'ufficio salva «Conto terzi» prima della convalida e la pesata resta conto terzi (R4).
- Socio n. 18 uscito il 1/11, pesata del 5/11: nessun conferimento automatico; un conferimento chiesto esplicitamente è rifiutato.

## Che cosa resta registrato
- L'assunzione di tipo conferimento, con la ricevuta numerata e la bozza A1.
- Il conto della pesata e, nel «Registro attività», quando l'ha deciso la regola o l'impegno invece dell'ufficio; il cambio di cliente registra anche il conto e la scelta di prima e di dopo.
- Nel «Registro attività» «Conferimento registrato» e «Conferimento o servizio scelto sulla pesata» li legge anche l'ufficio, con il numero del socio; le altre voci della cooperativa solo amministratori e titolare ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) R27).
- Nel «Registro attività»: numero di socio, kg e identificativi, mai il nome.
- La revoca dell'approvazione di un conferimento resta nel «Registro attività» con il motivo; la valorizzazione di prima e lo stato di dopo restano conservati, ma non si vedono nella pagina ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) R7, R8).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Funzioni della cooperativa» (Regole amministrative › Cooperativa) | «Spente» | R23 |
| «Consegna predefinita del socio» (Regole amministrative › Cooperativa) | «Conferimento» | R1, V2 |
| «Consegna» dell'impegno (Soci › Conferimenti › Impegni di conferimento) | «Come le regole» | R2, V1 |
| «Righe A1» (Regole amministrative › Conto proprio) | «Un A1 per pesata» | R10 |

## Casi d'uso collegati
- [UC-COO-01 · Libro soci e quote](UC-COO-01-libro-soci.md): socio attivo e impegni.
- [UC-COO-03 · Liquidare i soci](UC-COO-03-liquidazione.md): il valore dei conferimenti.
- [UC-PRP-02 · Molire le olive del frantoio](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md): la partita dei conferimenti e il B3.
- [UC-CON-02 · Validare, correggere o eliminare una pesata](../conferimento/UC-CON-02-validare-correggere-pesata.md): il momento della scelta.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | I vostri soci conferiscono le olive alla cooperativa, o le fanno molire e si riprendono l'olio? | Titolare | Decide la regola di R1. |
| D2 | Il programma ora fa così: per la pesata di un socio si sceglie «Conferimento» o «Servizio» in «Consegna del socio», consegna per consegna, prima della convalida (R26); anche «Conto terzi» salvato prima della convalida ne fa un servizio, e «Conto proprio» toglie la scelta (R4, R25). Va bene così? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 59 del piano di ripresa): il titolare può cambiarla. Prima la scelta della singola pesata passava solo dal conto. |
| D3 | Se un conferimento è stato validato per errore al posto di un servizio, come volete correggerlo? | Ufficio, Amministrazione | Rifatta la validazione, la regola lo rende di nuovo conferimento, salvo «Conto terzi» salvato prima (R4); dopo un acconto non si storna (R20). |
| D4 | Il socio che conferisce vuole seguire la sua consegna dal portale con il PIN? | Titolare | Oggi non è possibile (R15). |
| D5 | Dopo l'approvazione della liquidazione, i kg di un conferimento si possono ancora correggere? | Amministrazione | Oggi sì, se la partita non è in molitura (R21). |
| D6 | Il programma ora fa così: un solo conferimento valorizzato da «Assunzioni» ferma l'approvazione di tutto il piano (R24). Va bene, o preferite che resti fuori solo quel conferimento? | Amministrazione, Titolare | Finché resta valorizzato, nessun socio riceve il saldo. |
| D7 | Se si sbaglia socio su una pesata e si cambia il cliente, la scelta conferimento o servizio fatta prima si perde e una pesata scelta come conferimento torna conto terzi (R27). Va bene, o la scelta deve passare al nuovo cliente quando è anche lui socio? | Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 59 del piano di ripresa): il titolare può cambiarla. Prima la scelta restava e passava in silenzio a un altro socio, o faceva rifiutare la validazione di un non socio. |
| D8 | Il programma ora fa così: un conferimento approvato da «Assunzioni» prima della regola, quando un amministratore ne revoca l'approvazione, torna «Da valorizzare» e perde il valore dato in «Assunzioni»; poi lo valorizza il piano di liquidazione (R29). Va bene, o quel valore deve restare come riferimento per il piano? | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 75 del piano di ripresa): il titolare può cambiarla. Prima la revoca lo riportava a «Valorizzata» e il piano non si approvava (R24). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `services/cooperative.py` `on_weighing_validating` (chiamato da `services/weighings.validate`), `intake_kind`, `delivery_default`, `delivery_preview` (`source: chosen` quando `member_delivery` è scritto), `set_weighing_delivery` (endpoint `POST cooperative/weighings/{id}/delivery/`), `on_customer_changed` (da c3a08f8e, chiamato da `services/weighings.assign_customer` e `edit` al cambio di cliente: azzera `member_delivery` e riporta `account` a `third_party` se era un conferimento `own`; l'audit `weighing.customer_assigned`/`weighing.edited` ha `account` e `member_delivery` prima e dopo; prima la scelta restava e la validazione di un non socio dava `not_a_member`), `on_account_set` (chiamato da `services/purchases.set_weighing_account`: `third_party` → `member_delivery=service`, `own` con `service` → `""`; audit `cooperative.weighing_delivery_set` con `source: "account"`), `check_contributor`, `contribution_warnings`, `record_contribution`, `_check_convertible` (409 `intake_not_convertible`), `contributions`.
- Piano: `services/cooperative_settlement.py` `compute` scarta un conferimento con `price_status != open` (errore `contribution_priced_as_purchase` `{intake_id, price_status, member_number}`); `approve_plan` risponde 409 con il primo errore. UI: `cooperative.errors.contribution_priced_as_purchase`, stato da `purchases.price_statuses`.
- Assunzione: `services/purchases.py` `record_intake(kind=contribution)`, `_check_voidable` → `cooperative_settlement.check_intake_voidable` (409 `intake_settled` con `plan_ids` e `settlement_ids`; da 40c8133b il testo del server è «… non si storna più.», che fino a 12d25264 la pagina delle pesate mostrava com'è; da 872ab82e il testo dipende dal motivo: con `plan_ids` «Il conferimento è in un piano di liquidazione approvato: non si storna più.», con i soli acconti «Il socio ha acconti nella campagna: stornali prima, poi storna il conferimento.»; da 3e46031f la pagina delle assunzioni sceglie `purchases.errors.intake_settled_plan` con `plan_ids`, altrimenti `intake_settled_advances` (`purchasesApi.js` `VARIANTS`), che da 21df1790 manda l'ufficio da un amministratore; da 21df1790 `cooperative.errors.intake_settled` è sostituito da `intake_settled_plan` e `intake_settled_advances` con lo stesso `VARIANTS` in `cooperativeModel.js`, e `purchases.errors.intake_approved` ha un testo; da 37682c30 un conferimento con `price_status=approved` si ferma prima su `intake_approved`; da 12d25264 `pages/WeighingsPage.jsx` (`refusalText`) passa ogni codice `intake_*` da `purchasesApi.errorText` con l'utente, e `VARIANTS.intake_settled` sceglie `intake_settled_advances_admin` con `cooperative.settlement`; da 125ea501 `intake_settled_advances` e `_admin` nominano tutti gli acconti e, per uno pagato, i suoi pagamenti (`settlement_paid`), `cooperative.errors.intake_settled_advances` è uguale a `_admin` (d0fb2a35, 125ea501), e `VARIANTS.intake_approved` sceglie `intake_approved_admin` con `purchases.prices`); `check_intake_editable` non guarda i piani di liquidazione (R21); `on_weighing_edited` non ricalcola `investor_contribution`.
- Revoca (R28, R29): `services/purchases.py` `revoke_approval` (da f831e61f un `kind=contribution` torna `price_status=open` con `priced_at`, `price_mode`, `yield_*`, `oil_kg`, `analysis`, `category`, `unit_price`, `amount`, `amount_fixed_on` e `price_lines` vuoti, così `cooperative_settlement.compute` non dà più `contribution_priced_as_purchase`; un acquisto resta `priced`; l'audit `purchase.intake_approval_revoked` ha `price_status` e `before`/`after`), `intake_invoiced` (usato da `revoke_approval` e dal campo `invoiced` di `views/purchases.py` `intake_payload`, vero solo con `price_status=approved`). Pagina: `features/purchases/IntakesTab.jsx:59` `revocable = approved && !intake.invoiced && !(centsOf(intake.payable?.paid) > 0)` (35fa79bb, 4fda021c), `:187` senza `purchase &&`. Il `payable` di un conferimento è sempre nullo (`payable_of` solo `kind=purchase`): per un conferimento pagato come acquisto prima di 02303d5 la pagina offre la revoca e il server la rifiuta con `intake_paid`, che la finestra mostra. Test: `test_purchases.py` `test_a_contribution_approved_as_a_purchase_is_revoked_and_never_self_invoiced`, `purchasesTabs.test.jsx` («the intakes that are not purchases»), E2E WHP-7 (la revoca di un acquisto dalla pagina).
- UI: `features/purchases/WeighingAccountPanel.jsx` (anteprima `member_delivery`, chiave `purchases.weighing.member_delivery_*`; da 3ae9ca9 la scelta `weighing-member-delivery-choice` chiama `setWeighingDelivery` di `cooperativeApi.js`, `POST cooperative/weighings/{id}/delivery/ {mode}`, poi rilegge i controlli; da a0757975, quando la pesata torna con un altro cliente, il pannello azzera `checks`, `delivery` e il conto scelto e non salvato, e riparte dal conto del server), `features/cooperative/ContributionsTab.jsx`; `features/purchases/IntakesTab.jsx` (da 5c10e84 e a71fd19 niente valorizzazione, approvazione né revoca per `kind !== 'purchase'`; da 35fa79bb la revoca torna per ogni assunzione approvata, R28).
- Viste: `views/cooperative.py` `cooperative/contributions/` (`purchases.write`; `settled_value` solo con `cooperative.settlement`); registro attività: da 6d4a54ef `cooperative.contribution_recorded` e `cooperative.weighing_delivery_set` si leggono con `purchases.write` (`services/audit.AUDIT_EVENT_TYPES`, [UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md)); `views/purchases.py` `purchases/weighings/{id}/checks/` (`member_delivery`).
- SIAN: `services/sian/sources.py` `_intake_line` (A1/A2/A3 per `kind=contribution`, AP solo per `own_harvest`).
- Test: `test_cooperative.py` (C-01, C-09), `test_cooperative.py` (anteprima, sovventore), `test_cooperative.py` (`test_the_third_party_account_chosen_for_a_members_weighing_is_its_service`, `test_a_contribution_valued_as_a_purchase_is_never_settled_by_a_plan_too`); E2E `tests/e2e/cooperative.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §2.2 punti 1 e 8, C-01, C-09; `revisione-dominio-ondata-h.md` WH-C («la scelta tra conferimento e servizio solo via API, purché la UI mostri prima della validazione … la modalità che risulterà»). Domande esterne: A1 con prezzo da determinare, correzione da A1 a T0A (ICQRF).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R18 | `price_intake` e `approve_intake` non guardano il tipo (`services/purchases.py:1248`, `:1329`): l'ufficio valorizza un conferimento da «Assunzioni» e un amministratore lo approva. Diventa una scadenza del fornitore (`payables`, `:1727`, nessun filtro sul tipo) che l'ufficio può pagare (`_plan`, `:1852`), oltre alla liquidazione del piano, che lo valorizza comunque (`cooperative_settlement.compute`, `:364`): rischio di doppio pagamento. L'autofattura di un socio esonerato oggi è ferma solo perché mancano le percentuali di compensazione ([UC-PRP-05](../conto-proprio/UC-PRP-05-pagare-fornitori.md) X1). **In parte risolta in afe3caf il 29/12/2026**: il piano non liquida più un conferimento con `price_status` `priced` o `approved` e non si approva finché ce n'è uno (R24, D6); resta il lato acquisti: `price_intake` e `approve_intake` accettano ancora un conferimento e la sua scadenza del fornitore si paga ancora (la correzione degli acquisti non è nel rilascio 0e683540). **Risolta in 02303d5 il 29/12/2026** (la pagina in 5c10e84 e a71fd19): `price_intake` e `approve_intake` rifiutano un conferimento (409 `intake_not_purchase`), `payables` e `_plan` lo escludono, e la scheda dell'assunzione non offre più le azioni (R18). | Rifiutare valorizzazione e approvazione per `kind=contribution` e nasconderle nella pagina. |
| X2 | R3, R4 | L'aiuto di «Consegna predefinita del socio» dice «Si cambia sulla singola pesata o nell'impegno di campagna», ma la pagina non offre la scelta per pesata e salvare «Conto terzi» non registra `member_delivery`, quindi `on_weighing_validating` riporta la pesata a `own`. **Risolta in 1cc3aa7 il 29/12/2026.** Scarto: nessuna scelta conferimento/servizio a parte; «Conto terzi» salvato sulla pesata di un socio è la scelta del servizio per quella pesata e «Conto proprio» la toglie (R1, R4, R25). Gli aiuti ora dicono «Conto terzi su una pesata la fa servizio.» e «Per un socio, Conto terzi salvato prima della convalida fa della consegna un servizio.» Da confermare con D2. Con 3ae9ca9 (29/12/2026) c'è anche la scelta a parte proposta, «Consegna del socio» con «Conferimento» e «Servizio» (R26): lo scarto non c'è più. | Aggiungere la scelta conferimento/servizio nella scheda della pesata, o correggere l'aiuto; da decidere con D2. |
| X3 | R20 | `check_intake_voidable` blocca lo storno di ogni conferimento del socio appena esiste un acconto vivo nella campagna, anche non legato a quel conferimento. I testi del 29/12/2026 non lo raccontano del tutto: `purchases.errors.intake_settled_advances` (3e46031f) manda l'ufficio a «Soci › Liquidazioni», che è solo degli amministratori, e nomina solo gli acconti non pagati, mentre anche uno pagato blocca (si storna dopo il suo pagamento, `settlement_paid`); il testo del server (40c8133b), che la pagina delle pesate mostra, dice «non si storna più» anche quando basta stornare gli acconti. **In parte risolta in 872ab82e e 21df1790 il 30/12/2026**: il testo del server dice di stornare prima gli acconti quando non c'è un piano approvato, e «Assunzioni» manda l'ufficio da un amministratore (R19, R20); restano il blocco di tutti i conferimenti del socio, e i testi che nominano solo gli acconti «non pagati» (quello di «Assunzioni») o tutti senza dire che uno pagato si storna dopo il suo pagamento (quello della pesata). **In parte risolta in 12d25264 e 125ea501 il 30/12/2026**: «Assunzioni» e la pesata mostrano lo stesso testo, che nomina tutti gli acconti e, a chi li storna, dice di stornare prima i pagamenti di quello pagato (R20); resta il blocco di tutti i conferimenti del socio. | Limitare il blocco ai conferimenti che l'acconto stima; da decidere con D3. |
| X4 | R21 | Il piano-ripresa (§6) dice che un conferimento in un piano approvato non si corregge più; la correzione dei pesi della pesata invece passa e risincronizza l'assunzione. | Rifiutare la modifica con `intake_settled`, o accettarla e chiederne la rettifica; da decidere con D5. |
| X5 | R18, R24 | Un conferimento già approvato da «Assunzioni» prima di 02303d5 resta bloccato: la pagina non offre più «Revoca l'approvazione» (`features/purchases/IntakesTab.jsx:178`, `purchase &&` da a71fd19) né «Storna» (`:173`, solo se non approvato), mentre `revoke_approval` (`services/purchases.py:1235`) non guarda il tipo. Finché resta approvato il piano non si approva (R24). Senza dati in produzione riguarda solo installazioni di prova. Il 29/12/2026 31eb1180 ha tolto questi conferimenti dai candidati dell'autofattura e ha fissato con un test che `revoke_approval` li revoca ancora via API, e 37682c30 rifiuta il loro storno e l'invalidazione della pesata con `intake_approved` («Revoca prima l'approvazione del prezzo.»): la pagina non offre ancora la revoca, quindi la differenza resta. Da 125ea501 e 12d25264 quel rifiuto, in «Assunzioni» e sulla pesata, dice all'ufficio «… un amministratore ne revoca l'approvazione, poi si storna.» e all'amministratore «… revoca prima l'approvazione, poi stornala.»: per un conferimento nessuna pagina lo permette (`IntakesTab.jsx:178`). **Risolta in 35fa79bb, f831e61f e 4fda021c il 30/12/2026**: «Revoca l'approvazione» compare su ogni assunzione approvata, anche un conferimento, e non compare se è in un'autofattura o in un documento del fornitore (R28); revocato, il conferimento torna «Da valorizzare» senza la valorizzazione e il piano lo prende (R29). Il ritorno a «Da valorizzare» è una scelta provvisoria: D8. | Offrire «Revoca l'approvazione» anche per un conferimento approvato, o riportare questi conferimenti a «Da valorizzare» con una migrazione dei dati. |
| X6 | R18, R24 | Trovata nell'aggiornamento del 30/12/2026: un conferimento «Valorizzata» da «Assunzioni» prima di 02303d5, e mai approvato, non ha un'azione che lo riporti a «Da valorizzare». La scheda non offre «Valorizza» (`features/purchases/IntakesTab.jsx:271`, solo `purchase`) né «Revoca l'approvazione» (`:59`, solo `approved`), e f831e61f azzera la valorizzazione solo nella revoca (`services/purchases.py:1256-1261`). Torna «Da valorizzare» solo correggendo kg, data o provenienza della pesata (`on_weighing_edited`, `services/purchases.py:942`, R21) o stornandolo (R19, R20), cosa che non si può fare se la partita è già molita (`_check_voidable`, `:856`). Finché resta così il piano non si approva (R24). Senza dati in produzione riguarda solo installazioni di prova. **Limite noto, lasciato così il 30/12/2026** (integratore): riguarda solo dati di prova di prima di 02303d5; non ci sono installazioni in produzione e non serve una migrazione. | Offrire per un conferimento «Valorizzata» lo stesso ritorno a «Da valorizzare» di R29, oppure riportare questi conferimenti a «Da valorizzare» con una migrazione dei dati. |
