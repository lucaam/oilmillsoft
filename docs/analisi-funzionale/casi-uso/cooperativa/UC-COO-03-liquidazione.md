---
id: UC-COO-03
titolo: Liquidare i soci
area: Cooperativa
attori: [Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 6
aggiornato: 2026-12-30
codice: 8b5bf8ac
---

# UC-COO-03 · Liquidare i soci

## In breve
A fine campagna la cooperativa paga ai soci le olive conferite. L'organo della cooperativa delibera i prezzi; il gestionale li applica in un **piano di liquidazione** diviso in **comparti** (categoria dell'olio, biologico, DOP/IGP) e calcola il valore di ogni conferimento. Durante la campagna si possono dare **acconti**; all'approvazione del piano il sistema calcola il **saldo** di ogni socio.

Ogni versamento al socio è un'operazione fiscale: la cooperativa emette la fattura per conto del socio (serie AS), con l'IVA aggiunta al prezzo deliberato. Il regime IVA della cooperativa è ancora da indicare.

## Chi lo fa e quando
- **Amministrazione, Titolare**: creano e approvano il piano, registrano acconti e pagamenti, creano le fatture per conto del socio.
- Durante la campagna (acconti) e dopo la delibera dei prezzi (piano e saldi).

## Prima di iniziare
- La cooperativa è accesa e i conferimenti della campagna sono registrati ([UC-COO-02](UC-COO-02-conferimenti-soci.md)).
- Per i metodi a resa e a qualità: le partite sono molite e l'olio analizzato ([UC-QUA-01](../qualita/UC-QUA-01-analisi-classificazione.md)).
- Nella scheda «Contabilità» di ogni socio è indicato il «Regime IVA».

## Come si svolge
1. In «Soci» › «Liquidazioni» si crea il «Piano di liquidazione della campagna»: uno o più comparti, ciascuno con categoria, biologico, certificazione, metodo e prezzo deliberato; per «Per qualità» la «Griglia dei coefficienti».
2. «Calcola» mostra in anteprima il valore di ogni conferimento e quelli «non liquidabili». «Modifica i prezzi» cambia i comparti finché il piano è in bozza.
3. Durante la campagna si registra un acconto: socio, «Base» («Forfettario» o «Per kg conferito»), importo o € per kg, poi «Registra l'acconto».
4. «Approva» chiude il piano: il sistema registra il saldo di ogni socio (valore meno acconti).
5. Per ogni acconto o saldo da pagare si preme «Paga»: metodo, «Data del pagamento», riferimento e, per un socio in regime ordinario, l'aliquota del suo prodotto.
6. Al pagamento nasce la bozza della fattura per conto del socio; se manca un dato si crea dopo con «Crea la fattura del …». Con «La emette il socio» si collega invece la fattura del socio con «Collega la fattura del socio (…)».
7. «Prospetto del socio» scarica il PDF con conferimenti, valori, acconti, pagamenti e fatture.
8. Una correzione dopo l'approvazione si fa con «Rettifica»: un piano che contiene solo le differenze.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Prezzo deliberato «IVA compresa» | Il socio riceve il valore; la fattura ne scorpora l'IVA. |
| V2 | Regola «La emette il socio» | Nessuna bozza per conto del socio: il socio fa la sua fattura, che si registra in «Acquisti» › «Documenti» e si collega al pagamento (R29). |
| V3 | Socio privato | Nessuna IVA e nessuna fattura: «Socio privato: nessuna fattura per suo conto.» |
| V4 | Acconti superiori al valore | Il saldo è negativo, «a debito del socio»: non si paga e non ha fattura. |
| V5 | Dato fiscale mancante al pagamento | Il pagamento si registra lo stesso; la fattura aspetta («Pagamento registrato senza la fattura per conto del socio …»). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Un solo piano per campagna: «La campagna ha già il suo piano: una correzione è un piano di rettifica.» | Blocco |
| R2 | Da 1 a 30 comparti; due comparti con la stessa categoria, biologico e certificazione non sono ammessi. | Blocco |
| R3 | Il prezzo lo delibera la cooperativa: il programma lo applica, non lo calcola. | Calcolo |
| R4 | «Per kg di olive»: kg × prezzo. «Per resa»: kg × resa della partita del socio × prezzo per kg di olio. | Calcolo |
| R5 | «Per qualità»: olio come per la resa × prezzo × coefficiente della griglia per l'acidità dell'ultima analisi della partita. | Calcolo |
| R6 | «A punti»: kg × coefficiente della griglia (1 senza griglia) × € per punto. | Calcolo |
| R7 | Resa e qualità richiedono la partita molita di un solo socio: altrimenti «Manca la resa…» o «La partita è cumulativa: la resa del socio non esiste.» | Blocco |
| R8 | Il conferimento va nel comparto del suo biologico e della sua certificazione, con la categoria dell'analisi o un comparto di «Qualsiasi» categoria. | Calcolo |
| R9 | Un conferimento che finisce in un comparto di biologico o certificazione diversa chiede una conferma all'approvazione. | Conferma |
| R10 | Un conferimento senza un comparto adatto impedisce l'approvazione dell'intero piano. | Blocco |
| R11 | All'approvazione il piano non cambia più: «Il piano è approvato: non si modifica, si rettifica.» | Blocco |
| R12 | Saldo del socio = valore approvato − acconti non stornati; un socio con acconti e nessun conferimento nel piano ha un saldo negativo. | Calcolo |
| R13 | Un saldo negativo dà l'avviso «Saldo a debito del socio …» e non si paga né si fattura. | Avviso |
| R14 | Il saldo scade il giorno dell'approvazione: dal giorno dopo, non pagato, è «Scaduto». | Calcolo |
| R15 | Una rettifica contiene solo le differenze rispetto ai piani approvati; una sola rettifica in bozza alla volta. | Calcolo |
| R16 | Un acconto richiede conferimenti del socio nella campagna e un piano non ancora approvato. | Blocco |
| R17 | Gli acconti oltre il «Rapporto massimo degli acconti» del valore stimato dal piano in bozza chiedono una conferma con motivo. | Conferma · configurabile |
| R18 | Senza piano o senza conferimenti valutabili l'acconto chiede una conferma: «Nessuna stima del valore dei conferimenti…» | Conferma |
| R19 | Un acconto si storna solo se non pagato e prima dell'approvazione del piano. | Blocco |
| R20 | Prezzo deliberato «Imponibile, IVA in aggiunta»: al socio spetta valore × (1 + aliquota). | Calcolo · configurabile · scelta provvisoria |
| R21 | Le liquidazioni di uno stesso socio nella campagna usano lo stesso modo dell'IVA: «Il socio ha liquidazioni con l'altro modo dell'IVA del prezzo…» | Blocco |
| R22 | Aliquota del socio: esonerato sempre la percentuale di compensazione; regime speciale la stessa, salvo cooperativa in regime ordinario; ordinario l'aliquota del prodotto scritta al pagamento. | Calcolo · configurabile |
| R23 | Con il «Regime IVA della cooperativa» «Non indicato» si applica la compensazione al socio in regime speciale, con un avviso. | Avviso · configurabile · scelta provvisoria |
| R24 | Socio forfettario: la fattura per suo conto non si emette. Socio con «Regime IVA» «Non indicato»: la fattura aspetta il dato («Indica il regime IVA del socio (anagrafica cliente).»). | Blocco |
| R25 | L'aliquota si fissa al primo pagamento che la risolve; prima l'importo dovuto è senza IVA («IVA da determinare»). | Calcolo |
| R26 | Ogni pagamento a un socio, con «La cooperativa per conto del socio», crea la bozza TD01 serie AS: totale = pagamento, IVA scorporata. La fattura per conto del socio si numera solo nella serie AS: se la serie AS non è attiva (R39) il pagamento si registra senza fattura e lo dice: «Pagamento registrato senza la fattura per conto del socio: La serie dei soci (AS) non è attiva: va attivata tra le serie delle fatture elettroniche. Creala dopo dalla liquidazione.» (R27); «Crea la fattura del …» è rifiutato con «La serie dei soci (AS) non è attiva: va attivata tra le serie delle fatture elettroniche.» | Automatico · configurabile · scelta provvisoria · cambiata il 30/12/2026 |
| R27 | Un dato mancante non blocca mai il pagamento: la fattura si crea dopo. All'installazione le percentuali di compensazione mancano: finché un amministratore non le inserisce in «Soglie di legge» ([UC-CTR-04](../controllo/UC-CTR-04-regole-soglie.md) R24), la fattura di un socio esonerato aspetta, e quella di un socio in regime speciale aspetta finché il «Regime IVA della cooperativa» non è «Regime ordinario». Il pagamento lo dice: «… Manca la percentuale di compensazione delle olive: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge). Creala dopo dalla liquidazione.» | Avviso · cambiata il 29/12/2026 |
| R28 | Dopo 12 giorni dal pagamento senza fattura: «Manca la fattura del socio per il pagamento del …». | Avviso |
| R29 | Con «La emette il socio» ogni pagamento, tranne quelli di un ristorno sui servizi o di un socio privato, ha «Collega la fattura del socio (…)»: si sceglie il «Documento del socio» tra quelli registrati in «Acquisti» › «Documenti», non annullati e non già collegati a un altro pagamento della campagna (il primo è già scelto), e si preme «Collega la fattura». Il pagamento mostra «Fattura del socio collegata» e l'avviso di R28 si chiude. Senza documenti da proporre: «Nessun documento del socio: registralo in Acquisti, scheda Documenti.» Il documento deve rispettare R37. | Avviso · cambiata il 30/12/2026 |
| R30 | Un acconto o un saldo che scade oltre 30 giorni dal primo conferimento della campagna dà un avviso informativo (D.Lgs. 198/2021, da verificare). | Avviso |
| R31 | Valgono le regole dei pagamenti ai fornitori: limite del contante, metodo, imputazione ([UC-PRP-05](../conto-proprio/UC-PRP-05-pagare-fornitori.md)). | Blocco |
| R32 | Lo storno di un pagamento cancella la bozza; con la fattura già generata è rifiutato: «Il pagamento è in una fattura già generata: prima la nota di credito.» | Blocco |
| R33 | Piani, acconti, pagamenti e prospetti sono solo di amministratori e titolare; le scadenze dei soci non compaiono nei pagamenti dell'ufficio. | Permesso |
| R34 | Le fatture per conto dei soci (quelle nate dai pagamenti ai soci) si vedono, si creano e si generano in «Fatture elettroniche» solo da amministratori e titolare: per l'ufficio non compaiono, né compaiono i loro documenti fiscali; tra le serie l'ufficio non trova la serie AS, e i filtri non gli offrono né la serie AS né l'origine «Per conto del socio». | Permesso · cambiata il 29/12/2026 |
| R35 | Un conferimento già valorizzato da «Assunzioni» non si liquida con il piano e ne impedisce l'approvazione: «Socio n. …: il conferimento #… è già valorizzato come acquisto (Valorizzata).» ([UC-COO-02](UC-COO-02-conferimenti-soci.md) R24). | Blocco · cambiata il 29/12/2026 |
| R36 | Se «Approva» trova conferimenti che il piano non può liquidare (per esempio senza un comparto adatto, R10, o già valorizzati da «Assunzioni», R35), il piano non si approva e la pagina li elenca tutti sotto «Il piano non si approva: questi conferimenti non si possono liquidare.» | Blocco · cambiata il 29/12/2026 |
| R37 | Con «Collega la fattura del socio (…)» un documento già collegato a un altro pagamento è rifiutato («Il documento è già collegato a un altro pagamento: scegline un altro.»), e così un documento con un totale diverso dal pagamento («Il totale del documento (… €) non è quello del pagamento (… €).», con i due importi). Il totale si confronta con quanto il pagamento ha versato per quella liquidazione. | Blocco · scelta provvisoria · cambiata il 30/12/2026 |
| R38 | La serie AS numera solo le fatture per conto dei soci: un'altra fattura o autofattura (per esempio della molenda o degli acquisti) con la serie AS è rifiutata con «La serie dei soci numera solo le fatture per conto dei soci.», e la serie AS non è mai quella proposta per le altre fatture. | Blocco · cambiata il 29/12/2026 |
| R39 | All'installazione la serie AS è attiva. La spengono e la riaccendono solo amministratori e titolare, con un motivo da 10 a 200 caratteri, e il «Registro attività» conserva chi l'ha cambiata, quando e il motivo. Oggi nessuna pagina del gestionale offre questa scelta. | Permesso |

## Esempio
Comparto extra vergine «Per qualità» a 8,0000 €/kg di olio; griglia: acidità fino a 0,50 → 1,00; fino a 0,80 → 0,95. Il socio n. 12 conferisce 2.000 kg, resa della sua partita 17,50 %: 350 kg di olio.
- Acidità 0,30: 350 × 8,00 × 1,00 = 2.800,00 €. Con acidità 0,60: 2.660,00 €.
- Limite degli acconti: 2.800,00 × 0,80 = 2.240,00 €. Acconto di 1.500,00 €: passa. Altro acconto di 800,00 €: chiede conferma (2.300,00 > 2.240,00).
- Saldo all'approvazione: 2.800,00 − 2.300,00 = 500,00 €.
- Con un'aliquota di esempio del 6,40 % (la vera la indica il commercialista): pagando l'acconto di 1.500,00 il socio riceve 1.596,00 €, fattura AS di 1.596,00 (imponibile 1.500,00, IVA 96,00). Con «IVA compresa» riceve 1.500,00, fattura con imponibile 1.409,77 e IVA 90,23.

## Che cosa resta registrato
- Piano con comparti, righe per conferimento (kg, resa, olio, categoria, coefficiente, prezzo, valore), conferme e approvazione.
- Acconti, saldi e ristorni da pagare, con aliquota, imponibile e dovuto fissati al primo pagamento.
- Pagamenti con le bozze o fatture per conto del socio; il prospetto PDF del socio.
- Nel «Registro attività»: numero di socio e importi, mai il nome. Le voci di piani, acconti, pagamenti ai soci e fatture per conto dei soci le leggono solo amministratori e titolare ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) R27). Anche l'accensione e lo spegnimento della serie AS, con il motivo (R39), che la pagina del registro mostra con il suo codice tecnico.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Rapporto massimo degli acconti» (Regole amministrative › Cooperativa) | 0,80 | R17 |
| «IVA del prezzo deliberato» (Regole amministrative › Cooperativa) | «Imponibile, IVA in aggiunta» | R20, V1 |
| «Regime IVA della cooperativa» (Regole amministrative › Cooperativa) | «Non indicato» | R22, R23 |
| «Fattura del conferimento» (Regole amministrative › Cooperativa) | «La cooperativa per conto del socio» | R26, V2 |
| «Olive deperibili» (Regole amministrative › Conto proprio) | «Sì» (30 giorni) | R30 |

## Casi d'uso collegati
- [UC-COO-02 · Conferimenti dei soci](UC-COO-02-conferimenti-soci.md): che cosa si liquida.
- [UC-COO-04 · Ristorni e prevalenza](UC-COO-04-ristorni-prevalenza.md): il ristorno si paga allo stesso modo.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): la bozza AS si genera e si invia da lì.
- [UC-PRP-05 · Pagare i fornitori e le autofatture](../conto-proprio/UC-PRP-05-pagare-fornitori.md): regole comuni dei pagamenti.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Come liquidate i soci: per kg di olive, per resa, per qualità, a punti? Con quali comparti? | Titolare | R4-R8. |
| D2 | Date acconti durante la campagna? Fino a che parte del valore stimato? | Titolare, Amministrazione | Oggi l'80 % (R17). |
| D3 | Il prezzo deliberato dall'assemblea è IVA esclusa o compresa? | Titolare | Oggi IVA esclusa (R20), scelta provvisoria. |
| D4 | Chi emette la fattura del conferimento: la cooperativa per conto del socio o il socio? | Amministrazione | R26, R29. |
| D5 | Entro quando pagate il saldo dopo l'approvazione? | Amministrazione | Oggi il saldo risulta «Scaduto» dal giorno dopo (R14). |
| D6 | Il programma ora mostra le fatture per conto dei soci solo ad amministratori e titolare, come libro soci e liquidazioni (R34): va bene? | Titolare | Prima le vedeva e le creava anche l'ufficio in «Fatture elettroniche». |
| D7 | Che cosa fate quando gli acconti superano il valore (saldo a debito)? | Titolare, Amministrazione | R13: oggi il sistema lo segnala soltanto. |
| D8 | Il programma ora fa così: con «La emette il socio» ogni pagamento ha la sua fattura del socio, con lo stesso totale del pagamento, e un documento già collegato o con un altro totale è rifiutato (R37). Va bene, o una fattura del socio può valere per più pagamenti? | Amministrazione | È una scelta provvisoria: prima il sistema non controllava nulla, e un solo documento chiudeva l'avviso di più pagamenti. |
| D9 | Finché il «Regime IVA della cooperativa» resta «Non indicato», va bene applicare la compensazione al socio in regime speciale con un avviso (R23)? | Titolare, Amministrazione | È la scelta provvisoria 24; il regime della cooperativa va chiesto al commercialista. |
| D10 | Il programma ora fa così: senza la serie AS attiva la fattura per conto del socio non si crea e il pagamento resta senza fattura (R26); la serie è attiva all'installazione e la spengono solo amministratori e titolare (R39). Va bene? | Amministrazione | Prima la fattura finiva nella serie delle autofatture (AF), e l'ufficio ne vedeva il documento fiscale. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `services/cooperative_settlement.py` `parse_pools` (`MAX_POOLS=30`, `grid_required`, `duplicate_pool`), `_pool_for` (`pool_mismatch`, `pool_category_mismatch`, `pool_missing`), `_line`, `compute` (`contribution_priced_as_purchase` per un conferimento con `price_status` diverso da `open`), `create_plan` (409 `plan_exists`), `update_plan`, `compute_plan`, `approve_plan` (409 `plan_empty`, `plan_members_changed`; saldi `due_on=today`), `create_adjustment` (`adjustment_open`, `plan_not_approved`), `delete_plan` (`plan_in_use`), `create_advance` (`advance_exceeds_estimate`, `advance_without_estimate`, `estimate_partial`, `no_contributions`), `void_settlement`, `member_rate`, `vat_terms`, `freeze_vat`, `member_payable` (stati `debit`, `settled`, `overdue`, `open`: mai `due_soon`), `invoices_missing`, `_terms_warning`, `pay_settlement`, `on_member_payment` (`member_invoice_not_created`), `create_payment_invoice`, `member_invoice_lines` (ALI-COMP per `agri_special`), `link_member_invoice` (da 7d65e93c 409 `member_invoice_in_use` `{document_id, supplier_payment_ids}` e `member_invoice_total_mismatch` `{document_id, total_amount, expected_amount}`, dove `expected_amount` è la somma delle `SupplierPaymentAllocation` collegate di quella liquidazione), `on_payment_voided` (409 `payment_invoiced`, 403 senza `cooperative.settlement`), `statement`, `statement_pdf`. Serie `MEMBER_SERIES="AS"` (migrazione `0122`; da b67d5a1f in `services/einvoicing/common.py`). Da cc065eeb `_invoice_body` dà 409 `member_series_missing` `{series: "AS"}` senza la serie AS attiva (prima la bozza andava nella serie di default, AF), e `on_member_payment` lo riporta nell'avviso `member_invoice_not_created` con `reason` e `series`; da e3f4054f il testo del server è «… un amministratore la attiva tra le serie delle fatture elettroniche.» (la pagina mostra la sua traduzione), e `PATCH /api/v1/einvoices/series/AS/ {is_active, reason}` (`views/einvoicing.SeriesDetailView`, capability `cooperative.settlement`; `drafts.set_series_active` con `select_for_update`: 409 `series_not_editable` per ogni altra serie, 400 `invalid_value` e `reason_required`/`reason_too_long` da `einvoicing.common.reason_text`, 10-200; audit `cooperative.member_series_changed` con `before`/`after`) accende o spegne la serie, ma nessuna pagina lo chiama; `EInvoiceSeries.is_active` ha `default=True`; da b67d5a1f `drafts.series_for(..., member=)` rifiuta 400 `member_series_reserved` (`field: series`) la serie AS fuori da `source=member_settlement` e la esclude dai default.
- Viste: `views/cooperative.py` `cooperative/plans/…`, `advances/`, `settlements/…`, `payments/{id}/member-invoice/`, `members/{id}/statement/` (`cooperative.settlement`, `no-store`). Fatture (da e72d7a4, da cc065eeb con un solo predicato `einvoicing.common.sees_member_invoices` anche per `views/credits.visible_documents`, che prima escludeva i documenti per la serie AS e ora per `einvoice__source=member_settlement`, e per le sostituzioni `drafts._hidden`/`_replaced`): `views/einvoicing.visible(user)` esclude `source=member_settlement` senza `cooperative.settlement` in lista, dettaglio, azioni, XML, trasmissioni, ricevute e ZIP; `EInvoicesView` ha `fields_require(CAPABILITIES["cooperative.settlement"], "supplier_payment_id")`; `drafts.publish` manda `einvoice.updated` di una fattura AS solo ai gruppi utente dei titolari della capability. Da 3facdec7 e 7bd69222 `features/einvoicing/EInvoicesList.jsx` offre la serie `MEMBER_SERIES` e l'origine `member_settlement` nei filtri solo con `cooperative.settlement`; da 1b899d34 `NewEInvoiceFlyout.jsx` non propone una fattura AS scartata tra quelle che un'autofattura della molenda o degli acquisti sostituisce. Da 6ea73e46 `GET /einvoices/series/` non elenca la serie AS a chi non ha `cooperative.settlement` (e ha `member_settlement: true` per gli altri, b67d5a1f); da 5f42aa1c per loro un documento di una fattura AS è come inesistente (incassi, vendite di sottoprodotti, collegamenti: 400 `document_not_found` o 404 `not_found`) e `GET /numbering/start/?series=AS` dà 400 `invalid_series`. Audit: da d54ca920 `services/audit.visible_events` nasconde senza `cooperative.settlement` gli eventi della fattura AS, del suo documento e dei pagamenti ai soci ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md)).
- Politiche: `advance_max_ratio=0.80`, `member_price_vat_mode=net`, `cooperative_vat_regime=unknown`, `member_invoice_mode=cooperative_issues`.
- UI: `features/cooperative/SettlementsTab.jsx` (da a865e00 `LinkInvoiceModal`: `loadDocuments({supplier_id})` del socio, poi `linkMemberInvoice` con `document_id` e `supplier_payment_id`; da 111174a tiene solo i documenti senza `voided_at`, preseleziona il primo di questi e, senza, mostra `cooperative-link-invoice-none`; da cebcc83 `cooperative.errors.permission_denied` non c'è più, il 403 dei soci è `member_settlement_admins_only`; da 763ba61 `cooperative.errors.compensation_rate_missing` rimanda a «Soglie di legge»; da a3ec193 il 409 di `approve` con `errors` si elenca con `planErrorText` sotto `cooperative.plans.approve_excluded`; da 21df1790 `cooperative.errors.member_series_missing`, `member_invoice_in_use` e `member_invoice_total_mismatch` hanno un testo, `codeValues` passa anche `expected_amount`, e `LinkInvoiceModal` riceve `linkedIds`, i `member_document_id` dei pagamenti non stornati delle liquidazioni caricate, e non li propone); `payable_states.due_soon` tradotto ma mai restituito per i soci.
- Test: `test_cooperative.py` (C-02, C-03, C-04, C-07), `test_cooperative.py` (B-1 uguaglianza fatture e versamenti, A-1, M-2, M-3, M-5), `test_cooperative.py` (`test_a_contribution_valued_as_a_purchase_is_never_settled_by_a_plan_too`; caratterizzazione di R33 in e63fd37: `test_with_the_void_open_to_the_staff_the_office_still_never_voids_a_members_payment`, l'ufficio riceve 403 anche con `supplier_payment_void_roles=staff`); E2E `tests/e2e/cooperative.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §2.2 punti 4-5, C-02…C-07; `revisione-dominio-ondata-h.md` WH-C B-1, A-1, M-1…M-6, B-2…B-4. Scelta provvisoria 24. Domande al commercialista (piano-ripresa §7): regime IVA della cooperativa, prezzo netto o lordo, serie AS unica o per socio, effettuazione per il socio ordinario, soci forfettari, saldo negativo; consulente D.Lgs. 198/2021 sui termini.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R14 | `approve_plan` crea i saldi con `due_on=today`: il giorno dopo `member_payable` li mostra `overdue`. | Una scadenza del saldo configurabile; da decidere con D5. |
| X2 | R29 | Con `member_issues` la fattura del socio si collega solo con `POST settlements/{id}/member-invoice/`, che la pagina non chiama: `MEMBER_INVOICE_MISSING` non si chiude mai dall'interfaccia. **Risolta in a865e00 il 29/12/2026**: ogni pagamento senza la fattura del socio ha «Collega la fattura del socio (…)», che collega un documento del socio registrato tra i documenti dei fornitori a quel pagamento; `invoices_missing` non lo conta più (R29). | Aggiungere il collegamento al documento del socio nella pagina. |
| X3 | R27 | Senza percentuali di compensazione (non seminate né inseribili, [UC-PRP-05](../conto-proprio/UC-PRP-05-pagare-fornitori.md) X1) nessuna fattura per conto di soci esonerati si crea, e nemmeno per i soci in regime speciale finché il «Regime IVA della cooperativa» non è «Regime ordinario» (`member_rate`, `services/cooperative_settlement.py:800-834`): con il valore iniziale «Non indicato» restano tutte in attesa. **In parte risolta in ac19302 il 29/12/2026**: il servizio delle soglie accetta ora la prima versione di `AGRI_COMPENSATION_OLIVES` e `AGRI_COMPENSATION_OLIVE_OIL` (ADMINS, titolo e indirizzo della fonte obbligatori, valore maggiore di 0 e al massimo 100); resta che la pagina «Soglie di legge» non le propone in «Nuova versione» ([UC-PRP-05](../conto-proprio/UC-PRP-05-pagare-fornitori.md) X1), quindi per chi usa l'interfaccia R27 non cambia. **Risolta in 0669142 e 763ba61 il 29/12/2026**: le due percentuali sono «Da impostare» in «Soglie di legge», con «Imposta il valore», e il pagamento senza fattura dice dove inserirle (R27); resta l'attesa per il regime speciale con il «Regime IVA della cooperativa» «Non indicato» (R23). | Risolvere con UC-PRP-05 X1. |
| X4 | R34 | Libro soci e liquidazioni sono ADMINS, ma le fatture `member_settlement` (nome, importi, aliquota del socio) si leggono da STAFF in «Fatture elettroniche» (`views/einvoicing.py:331-334`, nessun filtro su `source`), e l'ufficio può anche crearle e generarle (`einvoice.issue` STAFF; `member_settlement` è tra le `DRAFT_SOURCES` di `services/einvoicing/drafts.py:118-124`). **Risolta in e72d7a4 il 29/12/2026**: senza `cooperative.settlement` le fatture `member_settlement` non si leggono né si toccano, una bozza con `supplier_payment_id` è rifiutata (403) e i loro eventi vanno solo ai titolari della capability (R34). Da confermare con D6. | Limitare lettura e generazione delle fatture AS a `cooperative.settlement`; da decidere con D6. |
| X5 | Stati | Lo stato «In scadenza» esiste nelle traduzioni ma `member_payable` non lo restituisce mai, a differenza delle scadenze dei fornitori. | Usare `supplier_payment_due_warning_days` anche per i soci. |
| X6 | R29, R37 | `link_member_invoice` (`services/cooperative_settlement.py:907-937`, ora chiamato dalla pagina) accetta ogni documento vivo del socio (`:921`): non guarda se è già collegato a un altro pagamento né se il totale corrisponde al pagamento, quindi un solo documento chiude `MEMBER_INVOICE_MISSING` di più pagamenti. Il 29/12/2026 111174a ha corretto solo la proposta della finestra (preseleziona un documento non annullato, che il servizio accetta, invece del primo anche annullato, rifiutato con 400 `invalid_document`); `services/cooperative_settlement.py` non è cambiato, quindi la differenza resta. **Risolta in 7d65e93c il 29/12/2026.** Scarto: il sistema non avvisa, rifiuta (`member_invoice_in_use`, `member_invoice_total_mismatch`, R37); da confermare con D8. | Avvisare quando il documento è già collegato o il totale non torna; da decidere con D8. |
| X7 | R26, R27 | Con la serie AS disattivata l'avviso del pagamento ha `reason: member_series_missing` (cc065eeb), ma `cooperative.errors.member_series_missing` non esiste: `codeValues` di `features/cooperative/cooperativeModel.js:64-71` mette il codice com'è in `reason_text`, e il pagamento mostra «Pagamento registrato senza la fattura per conto del socio: member_series_missing. Creala dopo dalla liquidazione.». Mancano anche `member_invoice_in_use` e `member_invoice_total_mismatch` (7d65e93c) in `locales/*/cooperative.json`: in italiano e in inglese si legge il testo italiano del server. **Risolta in 21df1790 il 30/12/2026**: i tre codici hanno il testo in italiano e in inglese (R26, R37), e la finestra non propone più i documenti già collegati (R29). Il testo di `member_series_missing` rimanda però a una scelta che nessuna pagina offre: X8. | Aggiungere i tre codici in italiano e in inglese in `cooperative.errors`. |
| X8 | R26, R39 | Da e3f4054f la serie AS si accende e si spegne con `PATCH /api/v1/einvoices/series/AS/`, ma nessuna pagina lo chiama (`features/einvoicing/` legge le serie e non le cambia), mentre il testo di `member_series_missing` (`locales/it/cooperative.json:475`) dice «va attivata tra le serie delle fatture elettroniche». L'evento `cooperative.member_series_changed` non ha un nome nel registro attività ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) X12). Con la serie attiva all'installazione il caso nasce solo se qualcuno la spegne fuori dalle pagine. | Un interruttore della serie AS con il motivo tra le serie delle fatture elettroniche, solo per `cooperative.settlement`; finché manca, un testo che non rimandi a una pagina. |
| X9 | R37 | Gli importi dei testi della cooperativa arrivano come li manda il server, con il punto: `codeValues` (`features/cooperative/cooperativeModel.js:43-56`) non formatta `total_amount`, `expected_amount`, `limit`, `estimate`, `advances` e simili, e il test di 21df1790 (`__tests__/cooperative.test.jsx`) fissa «Il totale del documento (480.00 €) non è quello del pagamento (500.00 €).». | Formattare gli importi con `formatEuro` in `codeValues` (`readableDates` formatta solo le date). |
