---
id: UC-PRP-05
titolo: Pagare i fornitori e le autofatture
area: Conto proprio
attori: [Amministrazione, Ufficio, Titolare]
revisori: [Amministrazione]
stato: da revisionare
versione: 8
aggiornato: 2026-12-31
codice: a7df9405
---

# UC-PRP-05 · Pagare i fornitori e le autofatture

## In breve
Dopo l'acquisto di olive o di olio il frantoio deve avere il documento fiscale e pagare il fornitore nei termini di legge (30 giorni per le olive, 60 per l'olio). Per il **produttore agricolo esonerato** la fattura la emette il frantoio (autofattura); per gli altri si registra la fattura ricevuta.

Il sistema calcola le scadenze, segnala quelle vicine e scadute, controlla il limite del contante e segnala le consegne ancora senza documento.

## Chi lo fa e quando
- **Ufficio** e **Amministrazione**: registrano documenti e pagamenti.
- **Amministrazione, Titolare**: stornano i pagamenti (regola configurabile).
- Dopo l'approvazione del prezzo ([UC-PRP-01](UC-PRP-01-acquistare-olive.md)) o l'acquisto di olio ([UC-PRP-03](UC-PRP-03-acquistare-olio-sfuso.md)).

## Prima di iniziare
- L'assunzione di olive ha il prezzo approvato; l'acquisto di olio ha l'importo.
- Nella scheda «Contabilità» del fornitore il «Regime IVA» è indicato: decide autofattura e documenti attesi.

## Come si svolge
**Il documento**
1. Fornitore in regime ordinario, speciale o forfettario: «Acquisti» › «Documenti» › «Nuovo documento». Si indicano tipo, numero, data, «Ricevuto il», imponibile, IVA, totale, le assunzioni e gli acquisti che la fattura copre e, se c'è, il file.
2. Produttore esonerato: in «Fatture elettroniche» si crea una fattura con origine «Autofattura acquisti» e si scelgono le assunzioni approvate e gli acquisti di olio ([UC-FIS-01](../fatture/UC-FIS-01-fattura-elettronica.md)).
3. Il riquadro «Consegne senza documento» elenca le consegne ancora scoperte.

**Il pagamento**
4. «Acquisti» › «Pagamenti»: l'elenco «Scadenze dei fornitori» mostra scadenza, importo, residuo e stato; il pagato e la consegna si aggiungono da «Colonne».
5. «Nuovo pagamento»: fornitore, importo, metodo, «Pagato il», riferimento.
6. «Imputazione»: «Automatica» (alle scadenze del fornitore, dalla più vicina) o «A mano» (quanto per ogni scadenza).
7. Salva. Un pagamento sbagliato si storna indicando perché e con un motivo.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Fornitore privato (olive del giardino di famiglia) | Nessun documento IVA atteso e nessuna autofattura. |
| V2 | Pagamento più alto delle scadenze | La parte non imputata resta come anticipo («Pagamento non imputato per …: resta come anticipo.»). |
| V3 | Pagamento a un socio della cooperativa | Lo fanno solo gli amministratori, dalla pagina «Soci» o da «Acquisti» › «Pagamenti», dove gli amministratori trovano anche le liquidazioni dei soci tra le scadenze ([UC-COO-03](../cooperativa/UC-COO-03-liquidazione.md) R40). |
| V4 | Documento del fornitore sbagliato | Si annulla con un motivo: i suoi collegamenti smettono di contare. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Si pagano solo le assunzioni di olive acquistate con il prezzo approvato e gli acquisti di olio con l'importo: «Si paga o si autofattura un'assunzione con il prezzo approvato.» Conferimenti dei soci e olive proprie non sono scadenze dei fornitori e un pagamento non si imputa a loro: «Si valorizzano e si pagano solo le olive acquistate.» | Blocco · cambiata il 29/12/2026 |
| R2 | Scadenza = la più tarda tra consegna e «Importo stabilito il», più 30 giorni per le olive deperibili o 60 per l'olio. | Calcolo · configurabile |
| R3 | Se il contratto ha meno giorni di pagamento di quelli di legge, valgono quelli del contratto. | Calcolo |
| R4 | «In scadenza» dai 5 giorni prima della scadenza. | Avviso · configurabile |
| R5 | Dopo la scadenza: «Scaduto il 05/12/26, 3 gg di ritardo: interessi di mora maggiorati di 4,00 punti.» Se alla scadenza non c'è la soglia della maggiorazione, la frase si ferma al ritardo: «Scaduto il 05/12/26, 3 gg di ritardo.» Gli interessi si indicano soltanto, non si calcolano. | Avviso · cambiata il 30/12/2026 |
| R6 | Metodi: contanti, POS, bonifico, assegno, altro. Mai in olio. | Blocco |
| R7 | Un pagamento in contanti da 5.000,00 € in su è rifiutato: «Pagamento in contanti non ammesso da 5.000,00 € in su.» | Blocco |
| R8 | Anche i contanti già pagati sulla stessa assunzione o sullo stesso acquisto, sommati, non raggiungono 5.000,00 €. | Blocco |
| R9 | «Pagato il» non può essere nel futuro. | Blocco |
| R10 | Ogni imputazione sta nel residuo della sua scadenza; la somma delle imputazioni non supera il pagamento. | Blocco |
| R11 | L'imputazione automatica va alle scadenze del fornitore dalla più vicina. | Automatico |
| R12 | Registrano i pagamenti ufficio e amministratori. | Permesso |
| R13 | Lo storno di un pagamento chiede il tipo («Errore di inserimento» o «Annullamento fiscale») e un motivo da 3 a 200 caratteri; lo fanno gli amministratori. | Permesso · configurabile |
| R14 | Il pagamento di una liquidazione di un socio lo vedono, registrano e stornano solo gli amministratori, qualunque sia la regola di R13. | Permesso |
| R15 | Documento del fornitore: il totale deve essere imponibile più IVA: «Il totale è imponibile più IVA.» | Blocco |
| R16 | Lo stesso numero e data dello stesso fornitore non si registra due volte: «Il documento del fornitore è già registrato.» | Blocco |
| R17 | Un documento copre solo assunzioni e acquisti di quel fornitore, non stornati. | Blocco |
| R18 | Un documento registrato per un produttore esonerato lo segnala: «Il fornitore è un produttore esonerato: l'autofattura la emette il frantoio (Fatture elettroniche).» | Avviso |
| R19 | «Consegne senza documento»: dal 16 del mese dopo la consegna più 7 giorni, per i fornitori in regime ordinario, speciale o forfettario. | Avviso · configurabile |
| R20 | Nessun documento si aspetta da esonerati, privati, fornitori con «Regime IVA» «Non indicato», olive proprie e conferimenti dei soci. | Automatico |
| R21 | L'autofattura vale solo per un produttore esonerato: «L'autofattura vale solo per un produttore agricolo esonerato.» | Blocco · cambiata il 31/12/2026 |
| R22 | Un'autofattura è di un solo produttore: TD01 nella serie AF, con le percentuali di compensazione di olive e olio. | Calcolo |
| R23 | Senza la percentuale di compensazione l'autofattura è rifiutata: «Percentuale di compensazione da impostare: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge).» All'installazione le percentuali non ci sono: la tabella «Soglie di legge» le mostra per prime come «Da impostare», e un amministratore le inserisce con «Imposta il valore», con le regole R27 e R28. | Blocco · cambiata il 29/12/2026 |
| R24 | Un'autofattura oltre 12 giorni dalla consegna (o dal pagamento, se prima) dà l'avviso «Autofattura in ritardo». | Avviso |
| R25 | Un'assunzione o un acquisto già in un'autofattura viva non entra in un'altra. | Blocco |
| R26 | «Autofattura differita mensile» resta su «No» e non si cambia: la pagina la mostra disattivata con «Non ancora disponibile.» e il sistema rifiuta «Sì». L'autofattura è sempre una TD01 per consegna. | Blocco · cambiata il 29/12/2026 |
| R27 | Una percentuale di compensazione si registra solo con la fonte: «Titolo della fonte» e «Indirizzo della fonte» sono obbligatori. | Blocco · cambiata il 29/12/2026 |
| R28 | Una percentuale di compensazione deve essere maggiore di 0 e al massimo 100: altrimenti «Una percentuale maggiore di 0 e al massimo 100.» | Blocco · cambiata il 29/12/2026 |
| R29 | Nell'autofattura «Autofattura acquisti» il sistema propone solo le olive acquistate con il prezzo approvato e gli acquisti di olio del produttore: mai i conferimenti dei soci né le olive proprie. | Automatico · cambiata il 29/12/2026 |

## Esempio
Olive consegnate il 3/11, prezzo a resa, molitura del 5/11: «Importo stabilito il» 5/11.
- Scadenza: 5/11 + 30 giorni = 5/12. «In scadenza» dal 30/11; «Scaduto» dal 6/12.
- Con un contratto che dice 20 giorni: scadenza 25/11.
- Pagamento in contanti di 4.999,99 €: accettato. Di 5.000,00 €: rifiutato.
- Fornitore in regime ordinario, consegna del 3/11: «Consegne senza documento» dal 23/12 (16/12 + 7 giorni).

## Che cosa resta registrato
- Documenti del fornitore con file nell'archivio protetto, collegamenti e annullamenti.
- Pagamenti con imputazioni, metodo, riferimento e storni con tipo e motivo.
- Nel «Registro attività»: documenti, pagamenti e storni, con importi e senza il nome del fornitore.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Olive deperibili» (Regole amministrative › Conto proprio) | «Sì» (30 giorni) | R2 |
| «Avviso di scadenza (giorni prima)» (Regole amministrative › Conto proprio) | 5 (da 1 a 60) | R4 |
| «Chi storna un pagamento a un fornitore» (Regole amministrative › Conto proprio) | «Amministratori» («Predefinito: amministratori. Vale per i fornitori: i pagamenti ai soci li storna solo un amministratore.») | R13; non i pagamenti ai soci (R14) |
| «Giorni prima di «documento senza riscontro»» (Regole amministrative › Crediti e incassi) | 7 | R19 |
| «Autofattura differita mensile» (Regole amministrative › Conto proprio) | «No», non modificabile («Non ancora disponibile.») | nessuno (R26) |
| Limite del contante, termini di pagamento e d'autofattura (soglie di legge) | 5.000 €; 30/60 giorni; 12 giorni | R2, R7, R24 |
| Percentuali di compensazione di olive e olio (soglie di legge) | nessun valore («Da impostare») | R22, R23, R27, R28 |

## Casi d'uso collegati
- [UC-PRP-01 · Comprare olive (contratti e assunzioni)](UC-PRP-01-acquistare-olive.md): valorizzazione e «Importo stabilito il».
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): l'autofattura AF.
- [UC-PAG-06 · Riconciliare molitura, incassi, documenti e SIAN](../pagamenti/UC-PAG-06-riconciliazione.md): i documenti mancanti.
- [UC-CTR-04 · Regole amministrative e soglie di legge](../controllo/UC-CTR-04-regole-soglie.md): dove stanno le soglie.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Comprate olive o olio da produttori agricoli esonerati, per cui il frantoio deve fare l'autofattura? Chi vi dà le percentuali di compensazione da inserire? | Titolare, Amministrazione | Finché un amministratore non le inserisce in «Soglie di legge», l'autofattura resta bloccata (R23). |
| D2 | Entro quanto pagate di solito le olive? 30 giorni dalla consegna vi sembra giusto? | Titolare | Le olive sono considerate deperibili (R2), in attesa del consulente. |
| D3 | Pagate mai i fornitori in contanti? | Amministrazione | R7, R8. |
| D4 | Chi deve poter stornare un pagamento: solo gli amministratori o anche l'ufficio? | Titolare | R13. |
| D5 | Avete il regime IVA di ogni fornitore? Con «Non indicato» il sistema non segnala le fatture mancanti e non permette l'autofattura. | Ufficio | R20, R21. |
| D6 | Il programma ora fa così: l'autofattura è sempre una per consegna e la scelta mensile è disattivata, «Non ancora disponibile.» (R26). Va bene, o vi serve un'autofattura al mese? | Amministrazione | Prima la regola mensile si salvava ma non cambiava nulla. |
| D7 | L'ufficio non vede i pagamenti ai soci: va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 46 del piano di ripresa): il titolare può cambiarla. R14. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `services/purchases.py` `record_purchase_document` (400 `amounts_mismatch`, `invalid_intake`, `invalid_oil_purchase`; 409 `document_exists`), `void_purchase_document` (motivo minimo 3), `document_due_day`, `needs_purchase_document` (solo `ordinary`, `agri_special`, `flat_rate`), `missing_documents`, `legal_terms_days`, `payable_of` e `payables` (da 02303d5 solo `kind=purchase`), `_plan` (da 02303d5 `_purchase` sull'assunzione indicata, 409 `intake_not_purchase`; da df3a5b6 403 `member_settlement_admins_only` per una liquidazione di un socio senza `cooperative.settlement`), `record_supplier_payment` (409 `intake_not_approved`, `threshold_missing`; 400 `invalid_method`, `allocation_exceeds_residual`, `allocation_exceeds_payment` e, da 6e8c1216, `cash_limit`, prima 409; un «Pagato il» futuro 400 `date_in_future`), `void_supplier_payment` (`void_kind_required`).
- Autofattura: `services/einvoicing/drafts.py` `_purchase_candidates` (da 31eb1180 solo `kind=purchase` tra le assunzioni approvate; `_purchase_lines` non guarda il tipo, ma da 02303d5 un conferimento non si approva più), `_purchase_lines`, `compensation_rate` (409 `compensation_rate_missing`), `SELF_INVOICE_SERIES = "AF"`; da 40c741c5 `einvoicing.codes.self_invoice_not_exempt` (R21), come il testo del server, non cita più l'art. 34; avviso `self_invoice_late` in `services/einvoicing/issue.py` (`purchase_term_start`).
- Percentuali: `AGRI_COMPENSATION_OLIVE_OIL` e `AGRI_COMPENSATION_OLIVES` non seminate (migrazioni `0093`, `0101`, `0112`); da ac19302 `services/thresholds.UNSEEDED` dà loro unità `PERCENT` e periodo `operation`, e `services/compliance.create_threshold` (`POST /regulatory-thresholds/`, ADMINS) ne accetta la prima versione con `source_title` e `source_url` obbligatori e valore in (0, 100]; `thresholds_to_set` le elenca in `to_set` del `GET` finché non hanno versioni. Da 0669142 `features/compliance/ThresholdsPanel.jsx` legge `to_set`: righe `thresholds-row-<code>` con lo stato `compliance.thresholds.to_set`, azione `thresholds-set-<code>` (`thresholds.create`) che apre `NewVersionFlyout` con quel codice e `source_title`/`source_url` obbligatori. Da 763ba61 `einvoicing.codes.compensation_rate_missing` e `cooperative.errors.compensation_rate_missing` dicono dove inserirle. Bloccano anche l'autofattura della molenda ([UC-OLI-02](../olio/UC-OLI-02-molenda.md)) e le fatture per conto dei soci esonerati o in regime speciale.
- Viste: `views/purchases.py` `purchases/documents/…`, `supplier-payments/…` (`supplier_payments.write`, storno `policy_roles("supplier_payment_void_roles")`); pagamenti ai soci filtrati da `_payments(user)` e `payables(include_members=…)`; `cooperative_settlement.on_payment_voided` chiede sempre `cooperative.settlement`.
- Politiche: `perishable_olives` (true), `supplier_payment_due_warning_days` (5), `supplier_payment_void_roles` (`admins`), `self_invoice_deferred` (da 5b5361a solo `off`: `choices=[(OFF, "Off")]` in `0141`, data migration `0142` da `on` a `off`; PATCH con `on` → 400 `invalid_policy`; letta da nessun servizio), `document_unmatched_grace_days` (7). Soglie `CASH_LIMIT`=5000 (`0061`), `AGRI_PAYMENT_DAYS_*` 30/60, `AGRI_LATE_PAYMENT_EXTRA_POINTS`=4, `INVOICE_ISSUE_DAYS`=12.
- Avviso di ritardo (R5): `payable_of` scrive `supplier_payment_overdue` con `days_late` e `late_interest_extra_points` (nullo con `ThresholdMissing`); `purchasesApi.js` `warningText` usa `purchases.warnings.supplier_payment_overdue` («…, {{days_late}} gg di ritardo: …», da 286ba925, prima «da {{days_late}} giorni») e, senza i punti, `supplier_payment_overdue_no_points` (0b69df63); da 5b20c4ce i punti passano da `POINT_FIELDS` (`formatNumber`, «4,00», prima «4.00»).
- UI: `features/purchases/DocumentsTab.jsx`, `PaymentsTab.jsx` (da 2a1e9b4 `delivered_on` e `paid` delle scadenze hanno `defaultHidden`); `OwnAccountPolicyPanel.jsx` (da 55e1608 `FIXED = {self_invoice_deferred: 'off'}`: campo disattivato con `purchases.policy.not_available`, mai inviato; `POLICY_CHOICES.self_invoice_deferred = ['off']`); aiuto `purchases.policy.help.supplier_payment_void_roles` da e42aa5a; da 3e46031f `purchases.errors.permission_denied` non c'è più (il 403 dei soci è `member_settlement_admins_only`, da 634c5970 «Le liquidazioni dei soci si pagano dalla pagina Soci (amministratori).», ogni altro 403 mostra il testo del server); da 634c5970 l'avviso `member_invoice_not_created` di un pagamento a un socio dice «creala dalla pagina Soci» e, con `reason: member_series_missing`, ha il testo `purchases.warnings.member_invoice_not_created_member_series_missing` e, per `cooperative.settlement`, il collegamento alla serie AS (`payment-warnings-member-series`, [UC-COO-03](../cooperativa/UC-COO-03-liquidazione.md) R40); da e7979156 l'aiuto di `supplier_payment_void_roles` dice «Predefinito: amministratori. …»; regime IVA in `features/credits/CustomerAccountPanel.jsx` (aiuto `credits.terms.vat_regime_help`). La pagina «Regole amministrative» è solo ADMINS (`routes.jsx`), mentre `GET /admin-policy/own_account/` è STAFF.
- Test: `test_purchases.py` (P-10, P-11, P-12, `test_a_purchase_document_links_the_intakes_and_the_missing_one_opens_after_the_16th`, `test_a_supplier_payment_is_voided_by_the_policys_roles`), `test_own_account_edits_bulk_sales.py`, `test_self_use_api.py` (`test_the_admins_set_a_compensation_rate_without_a_seed_only_with_its_source`), `test_cooperative.py` (`test_with_the_void_open_to_the_staff_the_office_still_never_voids_a_members_payment`); E2E `tests/e2e/purchases.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §1.2 punti 8 e 10, P-10…P-12; `revisione-dominio-ondata-h.md` M-6. Domande esterne (piano-ripresa §7): percentuali di compensazione, autofattura per consegna o mensile, prezzo fissato dopo la consegna, deperibilità delle olive.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R23 | Le percentuali di compensazione non hanno versioni, l'endpoint delle soglie non le crea e l'admin non le mostra: ogni autofattura (acquisti e molenda) resta bloccata finché uno sviluppatore non carica i valori nel database. **In parte risolta in ac19302 il 29/12/2026**: il servizio delle soglie accetta la prima versione delle due percentuali (ADMINS, fonte obbligatoria, valore maggiore di 0 e al massimo 100: R27, R28) e le elenca in `to_set`; resta la pagina «Soglie di legge», che non le propone in «Nuova versione» (`features/compliance/ThresholdsPanel.jsx:165-166` legge solo `results`, `:176` ricava i codici dalle righe esistenti), quindi dall'interfaccia non si inseriscono ancora (R23). **Risolta in 0669142 e 763ba61 il 29/12/2026**: la tabella elenca le due percentuali «Da impostare» con «Imposta il valore» e la fonte obbligatoria; il rifiuto dell'autofattura dice dove inserirle (R23). | Seminare una versione vuota da completare, o permettere la prima versione da «Soglie di legge»; da decidere con D1. |
| X2 | R26 | `self_invoice_deferred` si salva ma nessun servizio la legge (rinvio accettato nella revisione di dominio). L'impostazione fa credere a un comportamento che non c'è. **Risolta in 5b5361a il 29/12/2026** (la pagina in 55e1608). Scarto: l'impostazione non è nascosta né realizzata; resta visibile, ferma su «No» con «Non ancora disponibile.», e il sistema rifiuta «Sì» (R26). Da confermare con D6. | Nasconderla finché non c'è il percorso, o implementarlo; da decidere con D6. |
| X3 | R20, R21 | Con il «Regime IVA» predefinito «Non indicato» un fornitore non ha né autofattura né avviso di documento mancante; l'aiuto del campo dice «Solo un attributo: nessun calcolo dell'IVA», ma ormai decide autofattura, documenti attesi e IVA dei soci. | Avvisare quando si valorizza un'assunzione di un fornitore con regime «Non indicato» e aggiornare l'aiuto. |
| X4 | R14 | `supplier_payment_void_roles=staff` non vale per i pagamenti ai soci: `on_payment_voided` chiede sempre `cooperative.settlement` (ADMINS). È coerente con la riservatezza, ma la regola non lo dice. Il 29/12/2026 e63fd37 ha aggiunto solo un test di caratterizzazione (con `staff` l'ufficio riceve ancora 403 sullo storno di un pagamento a un socio): R14 non cambia, e l'aiuto della regola dice ancora «Amministratori di default.», quindi la proposta resta aperta. **Risolta in e42aa5a il 29/12/2026**: l'aiuto dice «Amministratori di default. Vale per i fornitori: i pagamenti ai soci li storna solo un amministratore.» Da e7979156 (30/12/2026) comincia con «Predefinito: amministratori.». | Scriverlo nell'aiuto della regola. |
| X5 | Impostazioni | L'ufficio legge le regole via API (`GET` STAFF), ma la pagina «Regole amministrative» è solo degli amministratori: il messaggio «Solo gli amministratori modificano queste regole» non si vede mai. | Mostrare le regole in sola lettura all'ufficio, o togliere la lettura STAFF. |
