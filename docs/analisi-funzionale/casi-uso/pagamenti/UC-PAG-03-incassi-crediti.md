---
id: UC-PAG-03
titolo: Registrare incassi e crediti
area: Prezzi, addebiti e pagamenti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Ufficio, Amministrazione, Titolare]
stato: da revisionare
versione: 11
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PAG-03 · Registrare incassi e crediti

## In breve
Per ogni partita il gestionale tiene quanto il cliente deve: il **credito**. Ogni pagamento ricevuto è un **incasso**, con metodo, data e documento fiscale; l'incasso si **imputa** a uno o più crediti, e quello che avanza resta come **acconto**. Il contante rispetta il limite di legge di 5.000 €.

Scadenze e termini di pagamento sono in [UC-PAG-08](UC-PAG-08-scadenze-termini.md); i documenti fiscali in [UC-PAG-05](UC-PAG-05-documenti-fiscali.md).

## Chi lo fa e quando
- **Ufficio** (e amministratori): registra gli incassi, imputa gli acconti, collega i documenti. Alla consegna dell'olio, al ritiro, o quando arriva un bonifico.
- **Amministratori** (Amministrazione e Titolare): stornano un incasso sbagliato.
- Tablet, mulettista e sola lettura non vedono mai importi né crediti.

## Prima di iniziare
- Il cliente in anagrafica.
- Il credito nasce da solo alla consegna o al ritiro dell'olio; un incasso prima (un acconto) si può registrare comunque.
- Il documento fiscale emesso (scontrino, fattura), oppure il motivo per cui non c'è ancora.

## Come si svolge
1. L'ufficio apre «Crediti aperti»: una riga per cliente, con residuo, scaduto, acconti e avvisi. Si può filtrare per «Stato», soci, tipo, «Ritardo ≥ giorni», «Residuo minimo», «Senza documento fiscale».
2. Preme «Registra incasso» (anche dalla scheda della partita ritirata in «Coda», o dalla scheda «Contabilità» del cliente).
3. Sceglie «Metodo» (Contanti, POS, Bonifico, Assegno, Altro), «Data dell'incasso», «Importo» e, per bonifici, POS e assegni, il «Riferimento».
4. Sceglie l'«Imputazione»: «Automatica, dai crediti più vecchi» oppure «Per partita».
5. Indica il «Documento fiscale»: «Documento commerciale», «Fattura», «Collega documento esistente» oppure «Documento da emettere» con il motivo.
6. Preme «Registra». Se il sistema chiede una conferma per il contante, scrive una nota e preme «Confermo e salvo».
7. Alla consegna dell'olio gli acconti si imputano da soli al credito della partita. Prima, per un'altra partita o per una vendita di olio sfuso, si imputano dalla scheda «Contabilità» del cliente con «Imputa acconto»; un'imputazione sbagliata si toglie con «Togli l'imputazione».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Acconto alla consegna delle olive | Senza crediti aperti l'incasso resta acconto; alla consegna dell'olio si imputa da solo al credito della partita (R12). |
| V2 | Olio ritirato senza consegna registrata | Nasce un credito «provvisorio» dagli addebiti ancora aperti; la consegna lo rende definitivo. |
| V3 | Consegna o ritiro annullati | Il credito si annulla; se ha incassi imputati, anche solo un acconto, il sistema non permette l'annullamento finché non si stornano gli incassi o non si toglie l'imputazione. |
| V4 | Il cliente paga in olio | Non è un incasso: è la molenda, alla consegna ([UC-OLI-02](../olio/UC-OLI-02-molenda.md)). |
| V5 | Vendita di olio sfuso a un cliente | Il pagamento resta acconto e si imputa alla vendita con «Imputa acconto» nella scheda «Contabilità» del cliente (R35; [UC-PRP-04](../conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)). |
| V6 | Incasso registrato per errore | Un amministratore lo storna; non si cancella mai. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Alla consegna registrata nasce il credito della partita: la parte da pagare in denaro (totale degli addebiti meno quanto pagato in olio), IVA inclusa. Con importo zero non nasce nessun credito. | Automatico |
| R2 | Al ritiro senza consegna nasce un credito «provvisorio» pari al totale degli addebiti, IVA inclusa; la consegna lo aggiorna e lo rende definitivo. | Automatico |
| R3 | Annullare consegna o ritiro annulla il credito, ma non se ha incassi imputati. Per la consegna: «Alla partita sono imputati 50,00 € di incassi, anche acconti: togli le imputazioni dal conto del cliente, poi annulla la consegna.»; per il ritiro: «La partita ha incassi imputati: stornali o spostali prima di annullare il ritiro.» | Blocco · cambiata il 29/12/2026 |
| R4 | Residuo = importo del credito − incassi imputati non stornati. A residuo zero il credito è «Saldato». | Calcolo |
| R5 | Se l'importo di un credito scende sotto quanto già imputato, l'eccedenza torna agli incassi come acconto, cominciando dall'imputazione più recente. | Automatico |
| R6 | L'importo di un incasso è maggiore di zero, con al massimo due decimali. | Blocco |
| R7 | La data dell'incasso non può essere futura; nel passato non c'è limite. L'incasso appartiene alla campagna della sua data. | Blocco |
| R8 | Il metodo «Olio» non si usa: «Il pagamento in olio si registra con la molenda alla consegna.» | Blocco |
| R9 | Il metodo proposto quando si apre «Registra incasso» è «Contanti». | Automatico |
| R10 | Con l'imputazione automatica l'incasso copre i crediti aperti del cliente, di tutte le campagne, dalla scadenza più vecchia; il resto è acconto. | Calcolo |
| R11 | Con l'imputazione per partita ogni importo non supera il residuo di quel credito e la somma non supera l'incasso: «Le imputazioni superano l'importo dell'incasso.» | Blocco |
| R12 | Alla consegna dell'olio gli acconti del cliente (la parte non imputata dei suoi incassi non stornati, di qualunque campagna) si imputano da soli al credito della partita, dal più vecchio, fino a coprirlo; quello che avanza resta acconto. | Automatico · cambiata il 29/12/2026 |
| R13 | «Imputa acconto», nella scheda «Contabilità» del cliente, imputa la parte non imputata di un incasso alla partita scelta (è proposta quella con la scadenza più vecchia), per un importo che non supera né l'acconto né il residuo della partita. | Calcolo · cambiata il 29/12/2026 |
| R14 | Un incasso in contanti da 5.000,00 € in su è rifiutato: «Contanti non ammessi da 5.000,00 € in su: usa il POS o il bonifico.» | Blocco |
| R15 | È rifiutato anche se i contanti imputati alla stessa partita arriverebbero a 5.000,00 €. | Blocco |
| R16 | Se i contanti dello stesso cliente nei 7 giorni prima e nei 7 giorni dopo la data dell'incasso (incassi, vendite di sottoprodotti, banco) arrivano a 5.000,00 €, il sistema chiede una conferma con una nota e dice le date contate: «Contanti dello stesso cliente dal 05/11/26 al 19/11/26: 5400,00 €, la soglia è 5000,00 €. Un pagamento frazionato ad arte resta vietato.» | Conferma · configurabile · cambiata il 29/12/2026 |
| R17 | Vale il limite del contante in vigore alla data dell'incasso. | Calcolo |
| R18 | Con «Documento fiscale dell'incasso» su «Obbligatorio» (iniziale) l'incasso non si salva senza un documento o senza il motivo (almeno 10 caratteri): «Indica il documento fiscale dell'incasso, oppure il motivo per cui è ancora da emettere.» | Blocco · configurabile |
| R19 | Con «Avviso» l'incasso si salva anche senza documento né motivo. | Avviso · configurabile |
| R20 | Ogni incasso senza documento che certifica apre il punto «Incasso senza documento» della riconciliazione ([UC-PAG-06](UC-PAG-06-riconciliazione.md)) e lo mostra «senza documento» in «Crediti aperti». | Avviso |
| R21 | Al ritiro di una partita con saldo aperto, tolti gli acconti, l'ufficio vede «Da incassare» e può premere «Ritira comunque»: il saldo non blocca il ritiro. | Avviso |
| R22 | Con «Ritiro con saldo aperto» su «Blocca il tablet», il tablet non può ritirare: «Saldo da regolare in ufficio prima del ritiro.» Con «Solo avviso» (iniziale) può, senza vedere importi, e l'ufficio riceve una notifica. | Blocco · configurabile |
| R23 | Solo gli amministratori stornano un incasso («Storna»), scegliendo «Errore di inserimento» o «Annullamento fiscale» e scrivendo un motivo di almeno 3 caratteri. | Permesso |
| R24 | Per un «Annullamento fiscale» servono numero e data del documento rettificativo, non prima della data dell'incasso e non futura: altrimenti «Il documento rettificativo non può precedere quello annullato.». | Blocco · cambiata il 01/01/2027 |
| R25 | Lo storno libera le imputazioni e riapre i crediti; l'incasso resta visibile come «stornato». | Automatico |
| R26 | Un incasso non si modifica e non si cancella: si storna e se ne registra uno nuovo. | Blocco |
| R27 | «Crediti aperti» ordina i clienti dal ritardo più lungo e poi dal residuo più alto; «Esporta CSV» scarica la stessa lista. | Calcolo |
| R28 | «Incassi di oggi» somma gli incassi del giorno non stornati, con numero e importo per metodo, e l'importo «senza documento». | Calcolo |
| R29 | Registrano e imputano ufficio e amministratori; tablet, mulettista e sola lettura no, e senza rete non si registra. | Permesso |
| R30 | Nel registro attività restano ogni incasso, imputazione, rilascio, storno con il tipo e il documento rettificativo, la nascita e i cambi di ogni credito, e ogni esportazione. | Registro |
| R31 | Al ritiro senza consegna gli acconti non si imputano da soli al credito provvisorio: si imputano alla consegna, oppure a mano con «Imputa acconto». | Automatico · cambiata il 29/12/2026 |
| R32 | Alla consegna un acconto in contanti non si imputa da solo se porterebbe i contanti della partita a 5.000,00 € o più: resta acconto. | Automatico · cambiata il 29/12/2026 |
| R33 | «Togli l'imputazione», sulla riga dell'incasso, chiede la conferma «Togliere … dalla partita …?»; l'importo torna all'incasso come acconto, da imputare di nuovo. | Conferma · cambiata il 29/12/2026 |
| R34 | Aperta da un collegamento, per esempio dalla notifica dei crediti scaduti, la pagina «Crediti aperti» parte con i filtri del collegamento («Solo scaduti»); la ricerca per nome non fa parte del collegamento. | Automatico · cambiata il 29/12/2026 |
| R35 | «Imputa acconto» offre anche le vendite di olio sfuso del cliente ancora da incassare («Partita o vendita di sfuso»), con il loro residuo; senza partite aperte propone la prima vendita. L'importo non supera né l'acconto né il residuo della vendita: «Al massimo …: quanto resta dell'incasso e del residuo della vendita.» | Calcolo · cambiata il 29/12/2026 |
| R36 | «Imputa acconto» compare su ogni incasso con una parte non imputata, anche senza partite aperte. Se non ci sono né partite aperte né vendite di sfuso da incassare, dice «Nessuna partita aperta e nessuna vendita di sfuso da incassare.» e non imputa. | Blocco · cambiata il 29/12/2026 |
| R37 | «Togli l'imputazione» di un'imputazione a una vendita di sfuso chiede «Togliere 50,00 € dalla vendita di sfuso n. 7?». | Conferma · cambiata il 29/12/2026 |
| R38 | La stessa finestra dei contanti frazionati (R16) vale alla vendita al banco e alla vendita di sottoprodotti, e i loro avvisi dicono le date contate, come quello dell'incasso: al banco «I contanti dello stesso cliente dal 05/11/26 al 19/11/26 raggiungono la soglia (5400,00 € su 5000,00 €): conferma con una nota.»; per i sottoprodotti «I contanti dello stesso cliente dal 05/11/26 al 19/11/26 raggiungono la soglia (5400,00 € su 5000,00 €): possibile frazionamento, conferma con una nota.» | Conferma · configurabile · cambiata il 30/12/2026 |
| R39 | Se «Crediti aperti» non riesce a leggere gli incassi di oggi o le campagne, lo dice: «Impossibile leggere gli incassi di oggi.» oppure «Impossibile leggere le campagne: il filtro mostra solo «Tutte le campagne».», con «Riprova». L'elenco dei crediti si carica lo stesso. | Avviso · cambiata il 31/12/2026 |

## Esempio
Cliente privato «Rossi Mario» (cliente n. 123), limite del contante 5.000 €.

| Data | Operazione | Esito |
|---|---|---|
| 03/11 | Acconto 50,00 € con POS, nessun credito aperto | Resta acconto di 50,00 € |
| 07/11 | Consegna della partita n. 12: credito 228,52 €; l'acconto si imputa da solo (R12) | Residuo 178,52 € |
| 08/11 | Contanti 3.000,00 € sulla partita n. 15 (credito 5.200,00 €) | Registrato |
| 12/11 | Contanti 2.400,00 € sulla partita n. 18 | 3.000 + 2.400 = 5.400 € tra il 05/11 e il 19/11: conferma con nota (R16) |
| 12/11 | Contanti 2.100,00 € sulla partita n. 15 | 3.000 + 2.100 = 5.100 € sulla stessa partita: rifiutato (R15) |

## Che cosa resta registrato
- Ogni incasso con chi l'ha registrato, metodo, riferimento, documento o motivo, imputazioni, ed eventuale storno con motivo.
- Ogni credito con importo, stato («Aperto», «Saldato», «Annullato»), se provvisorio, e storia degli importi.
- Nel «Registro attività» tutte le operazioni di R30, senza nomi di clienti.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Documento fiscale dell'incasso» (Regole amministrative › Crediti e incassi) | Obbligatorio | R18, R19 |
| «Finestra dei contanti frazionati (giorni)» (Regole amministrative › Crediti e incassi) | 7 giorni (da 1 a 60) | R16, R38 |
| «Ritiro con saldo aperto» (Regole amministrative › Crediti e incassi) | Solo avviso | R22 |
| Limite del contante (Regole amministrative › Conformità › Soglie di legge) | 5.000 € dal 01/01/2023 | R14, R15, R16 |

## Casi d'uso collegati
- [UC-PAG-02 · Calcolare gli addebiti della partita](UC-PAG-02-addebiti-partita.md): da lì viene l'importo del credito.
- [UC-PAG-05 · Registrare i documenti fiscali](UC-PAG-05-documenti-fiscali.md): il documento di ogni incasso.
- [UC-PAG-08 · Gestire scadenze e termini di pagamento](UC-PAG-08-scadenze-termini.md): quando un credito scade.
- [UC-PAG-04 · Sollecitare i pagamenti](UC-PAG-04-solleciti.md): il riepilogo al cliente.
- [UC-OLI-01 · Consegnare l'olio al cliente](../olio/UC-OLI-01-consegnare-olio.md): consegna e ritiro fanno nascere il credito.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Il programma ora fa così: alla consegna l'acconto si imputa da solo al credito della partita (R12), ma non al credito provvisorio di un ritiro senza consegna (R31), né se porterebbe i contanti della partita alla soglia (R32). Va bene? | Ufficio, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 42 del piano di ripresa): il titolare può cambiarla. Prima restava acconto finché qualcuno non premeva «Imputa acconto», e intanto il credito risultava aperto, anche scaduto. |
| D2 | Il metodo proposto deve restare «Contanti»? | Ufficio | È il valore che compare aprendo il modulo (R9). |
| D3 | Va bene che un incasso si possa registrare con una data passata qualsiasi? | Amministrazione | Oggi non c'è un limite all'indietro (R7). |
| D4 | La finestra di 7 giorni per i contanti frazionati va bene? Deve guardare anche i giorni dopo l'incasso? | Titolare | Oggi guarda 7 giorni prima e 7 dopo (R16), anche al banco e per i sottoprodotti (R38). |
| D5 | Il tablet deve poter ritirare una partita con saldo aperto? | Titolare | Decisa dal titolare a novembre 2026 (piano di ripresa §4.1): il ritiro con saldo aperto è solo un avviso, anche dal tablet (R22). Può sempre cambiarla. |
| D6 | Il programma ora fa così: con «Imputa acconto» si sceglie la partita e l'importo (R13), e con «Togli l'imputazione» si toglie un'imputazione sbagliata senza stornare l'incasso (R33). Vi basta? | Ufficio | Prima «Imputa acconto» sceglieva da solo i crediti più vecchi e non si annullava. |
| D7 | Il programma ora fa così: il pagamento di una vendita di olio sfuso si registra come acconto e si imputa alla vendita con «Imputa acconto» (R35, R36). Vi basta? | Ufficio, Amministrazione | Prima nessuna pagina imputava un incasso a una vendita di sfuso. |

<!-- tecnico -->
## Riferimenti tecnici
- Acconti alla consegna (R12, R31, R32): `credits.on_delivered` → `_allocate_advances` (incassi non stornati del cliente con una parte non imputata, `select_for_update(skip_locked=True)`, ordine `received_on`, `id`; contanti saltati se `_cash_on_credit + share >= _cash_limit`; audit `payment.allocated` con `cause: advance`); `on_collected` non imputa. Imputazione per partita e sua rimozione: `features/credits/AllocateModal.jsx` (`POST /payments/{id}/allocations/` con `{credit_id, amount}`, 2fa82edd; con `{bulk_sale_id, amount}` sulle vendite di `loadBulkSales({buyer_id})` filtrate da `openSale`, 40c6d594; `credits.allocate.nothing` e conferma disattivata senza bersagli, a71fd190), `CustomerAccountPanel.jsx` (`DELETE /payments/{id}/allocations/{id}/`, 99066265; «Imputa acconto» senza la condizione `openCredits.length > 0` e titolo `unallocate_sale_title`, a71fd190). Lato server `credits._plan_bulk_sale` (`sale_voided`, `not_a_sale`, `amount_missing`, residuo e limite del contante della vendita).
- Servizio: `apps/backend/oilmill/services/credits.py` (`on_delivered`, `on_collected`, `on_amount_changed`, `on_delivery_undone`, `on_pickup_undone`, `_upsert_credit`, `_release_excess`, `record_payment`, `_plan_allocations`, `_check_cash`, `cash_in_window`, `allocate`, `unallocate`, `void_payment`, `void_fields`, `pickup_check`, `pickup_warnings`, `cash_summary`, `unallocated_by_customer`).
- Viste: `apps/backend/oilmill/views/credits.py` (`CreditsView`, `CreditsExportView`, `CashSummaryView`, `PickupCheckView`, `CustomerAccountView`, `PaymentsView`, `PaymentVoidView` ADMINS, `PaymentAllocationsView`, `PaymentAllocationDetailView`, `CreditsPolicyView`); errori `cash_limit` 400, `confirmation_required` 409 (`cash_split_suspect`), `note_required` 400, `fiscal_document_required` 400, `payment_method_disabled` 409, `credit_has_payments` 409, `open_balance` 409; `credit_not_open` è 409 (da 400 in 6e8c1216). Una data futura dell'incasso (R7) è 400 `date_in_future`, una data malformata 400 `invalid_date` (6e8c1216): `credits.parse_day` è `partial(common.parse_day, …)` (445ca836), e `common.acknowledged` legge i codici confermati (445ca836).
- Ordine dei lock (§1.4 di `docs/specs/amministrazione-sian-pacchetti.md`): clienti `FOR NO KEY UPDATE`, vendita al banco, incassi, partite dei crediti e dei collegamenti (`credits._lock_partite_of`, `FOR NO KEY UPDATE` per id), crediti per id (`locked_credits`, pubblica da 3c85007b), documento, voci della riconciliazione (`common.refresh_reconciliation`, 445ca836). Le partite prima dei crediti in `record_payment`, `allocate`, `link_credit`, `create_document` (b216f664) e in `unlink_credit`, `void_payment`, `unallocate`, `link_payment_document` (che blocca prima il cliente), `change_due_date`, `void_document` (8dd0c3c3); `void_document` blocca per primi i clienti del documento e dei suoi incassi (`document_customers`, c757ad46; da 3c85007b con `credits.lock_customers`, che ordina da sé gli id ed è lo stesso blocco del banco, del registratore e della cooperativa). In una corsa un lato aspetta e riceve il suo rifiuto, mai un 500 per deadlock. Da 0c0e8f95 (#141) `allocate`, `unallocate` e `_allocate_advances` bloccano anche le partite dei crediti che l'incasso paga già (`_payment_partite`: `document_partite` del suo documento più `_payments_partite`, 3c85007b), perché il ricalcolo della riconciliazione scrive anche le loro voci: prima una correzione dell'olio su una di quelle partite, insieme a un'imputazione, alla sua rimozione o all'acconto preso alla consegna, andava in deadlock. Da 43116200 (#143) un deadlock o un errore di serializzazione che il database annulla comunque è 503 `database_conflict` con `Retry-After: 1` («Un'altra operazione ha appena cambiato gli stessi dati: riprova.», testo `offline.codes.database_conflict`; `oilmill/errors.exception_handler`, `RETRY_SQLSTATES`), non più 500; l'outbox lo ripete.
- Contanti frazionati al banco e sui sottoprodotti (R38): un solo costruttore dell'avviso, `credits.cash_split_warning` (`window_days`, `window_from`, `window_to`), usato da `credits._check_cash`, `retail.create_sale` e `byproducts.record_sale` (72e5a278); i testi `retail.warnings.cash_split_suspect` (`window_from`, `window_to`, letti da `retailWarningText`) e `byproducts.warnings.cash_split_suspect` (`from`, `to` da `SaleFlyout.jsx`) dicono le date della finestra (2df7fafa), come `credits.warnings.cash_split_suspect` di `PaymentFlyout.jsx`.
- Politica sezione `credits` di `AdminPolicy`: `payment_document_policy` (`require`), `cash_split_window_days` (7, 1-60), `pickup_open_balance_policy` (`warn`). Soglia `CASH_LIMIT` 5000 dal 2023-01-01 (`migrations/0061_e0_seed_thresholds.py`).
- UI: `apps/web-ui/src/pages/CreditsPage.jsx` (R39: `useCashToday` e `loadCampaigns` mostrano un `ErrorAlert` con riprova, `credits-cash-error` e `credits-campaigns-error`, testi `credits.page.cash_failed` e `credits.page.campaigns_failed`, ddb4f1aa; filtri letti dall'indirizzo e riscritti quando cambiano, `filtersFromParams` e `writeFilters`, 9306e3fb; gli avvisi della riga passano da `creditsApi.warningText`, che legge `credits.warnings.<code>` e poi `compliance.codes.<code>`, e un codice sconosciuto è «Avviso da verificare», 24ac8cce; collegamento `/credits?status=overdue` di `features/notifications/staffEvents.js`), `features/credits/PaymentFlyout.jsx` (`useState('cash')`, `DOCUMENT_MODES`; `cash_split_suspect` con `window_from` e `window_to`, 115021ef; un avviso di conferma che la pagina non conosce è `credits.warning_other` «Avviso da verificare» con il codice nel suggerimento, 24ac8cce; un documento esistente che l'utente non vede, R31 di UC-PAG-05, è 400 `document_not_found` da `credits._existing_document`, 5f42aa1c), `RecordPaymentButton.jsx`, `CustomerAccountPanel.jsx` (monta `AllocateModal.jsx`), `usePickupGuard.jsx`, `VoidModal.jsx` (`VOID_REASON_MIN = 3`, da `creditsApi.js`); capability `credits.read`, `payments.write`, `payments.void`.
- Da 21d0c88d (#101) le scelte di `PaymentFlyout` e dei collegamenti di documenti e pagamenti mostrano una lettura fallita con «Riprova» invece di una scelta vuota (`creditsApi.js`, `CreditsPage.jsx`); le conferme dicono l'azione con verbo e oggetto.
- Test: `apps/backend/oilmill/tests/test_credits.py` (AC-20…AC-27, `test_ac24_an_advance_before_the_delivery_is_allocated_automatically` usa l'imputazione esplicita `{auto: true}`), `test_payments.py`, `test_credit_serializers.py`; E2E `tests/e2e/credits.spec.js`.
- Specifiche: `docs/specs/fase-2-pagamenti-e-limiti.md` §2.2-§2.5, §2.8; `docs/specs/amministrazione-sian-pacchetti.md` §5.3. La finestra del contante e il limite sono da confermare col commercialista (piano-ripresa §7).
- Permesso di `PATCH /credits/{id}/`: la specifica §2.9 dà ADMINS alla scadenza concordata (come il codice); la parte STAFF «per il documento» è stata sostituita dai documenti fiscali (amministrazione-sian-pacchetti §5.3). Nessuna differenza.
- Da 26fd266a (#114) i percorsi degli incassi (`record_payment` con un documento esistente, `allocate`, `unallocate`, `void_payment`) bloccano le partite che citano nell'ordine del §1.4; `_allocate_advances` prende le partite con SKIP LOCKED e lascia l'anticipo se sono tenute; da 0c0e8f95 anche quelle dei crediti che l'incasso paga già.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12, D1 | Un acconto versato prima della consegna non si imputa al credito che nasce dopo (`_upsert_credit` non chiama `allocate`): il credito appare aperto e può diventare scaduto e sollecitabile anche se l'acconto lo copre. Il test AC-24 imputa a mano. **Risolta in cee83a4 il 29/12/2026.** Scarto dalla Proposta: gli acconti si imputano solo al credito della consegna, mai a quello provvisorio del ritiro (altrimenti il tablet non annullerebbe più un ritiro sbagliato), e i contanti si fermano sotto la soglia della partita (R31, R32). Effetto: «Annulla consegna» con un acconto imputato risponde 409 `credit_has_payments` finché non si toglie l'imputazione ([UC-OLI-01](../olio/UC-OLI-01-consegnare-olio.md) R37, X7). Da confermare con D1. | Imputare gli acconti del cliente alla nascita del credito, se D1 lo conferma. |
| X2 | R13, D6 | La specifica (pagamenti §2.8) prevede l'imputazione manuale di un incasso con il suo annullamento (DELETE dell'imputazione); la UI offre solo «Imputa acconto» automatico e non usa mai il DELETE. **Risolta in 99066265 e 2fa82edd il 29/12/2026** (R13, R33). | Aggiungere l'imputazione per partita e il suo annullamento nella scheda del cliente. |
| X3 | V5 | L'imputazione a una vendita di olio sfuso (`bulk_sale_id`) esiste solo nel server: nessuna pagina la offre. **Risolta in 40c6d594 e a71fd190 il 29/12/2026** (R35-R37), nella scheda del cliente. Da confermare con D7. | Aggiungerla alla scheda del cliente o alle vendite di sfuso. |
| X4 | R27 | `CreditsPage.jsx` parte sempre da «Con residuo» e ignora i parametri dell'indirizzo: il collegamento «Crediti scaduti» delle notifiche (`/credits?status=overdue`) non filtra gli scaduti. **Risolta in 9306e3fb il 29/12/2026** (R34). | Leggere `status` (e gli altri filtri) dall'indirizzo. |
| X5 | R16 | L'avviso dice «Contanti dello stesso cliente negli ultimi 7 giorni», ma il conteggio comprende anche i 7 giorni dopo la data dell'incasso. **In parte risolta in bc1a8ff il 29/12/2026**: resta il testo della pagina (X7). **Risolta in 115021ef il 29/12/2026** (R16). | Allineare il testo o la regola dopo D4. |
| X6 | R20 | Il documento «Altro documento» non è tra le scelte di «Registra incasso» (`DOCUMENT_MODES` senza `other`; la chiave `credits.payment.document_modes_other` non è usata): un incasso con autofattura o operazione esonerata si registra solo come «Documento da emettere» e poi si collega. | Aggiungere la scelta «Altro documento» con sottotipo e nota. |
| X7 | R16, D4 | L'avviso `credits.warnings.cash_split_suspect` (`locales/it`) dice «negli ultimi {{days}} giorni», ma `cash_in_window` (`services/credits.py:670`) somma i contanti dei {{days}} giorni prima e dopo il giorno dell'incasso. Segnalato dalla verifica del 28/12/2026. **In parte risolta in bc1a8ff il 29/12/2026**: l'avviso del server ha `window_from` e `window_to` e il suo messaggio dice «nei N giorni prima e dopo». Resta il testo della pagina: `PaymentFlyout.jsx:330` usa `credits.warnings.cash_split_suspect` (`locales/it/credits.json:51`), che dice ancora «negli ultimi {{days}} giorni». **Risolta in 115021ef il 29/12/2026** (R16): il testo dice le date della finestra («dal … al …»). | Correggere il testo: «nei {{days}} giorni prima e dopo». |
| X8 | R7 | Trovata nell'aggiornamento del 31/12/2026. Da 6e8c1216 una data futura dell'incasso ha il suo codice, `date_in_future` («La data non può essere futura.»), e `invalid_date` resta per una data mancante o malformata (`common.parse_day`) e per un documento rettificativo che precede l'incasso (`void_fields`, `services/credits.py:1064`; la finestra dello storno lo ferma già prima con `credits.void.corrective_too_early`). Il testo che la pagina mostra per `invalid_date` (`credits.errors.invalid_date`, `locales/it/credits.json:368`) dice però ancora «Data non valida o futura.». **Decisa il 31/12/2026**: il testo diventa «Data non valida.», anche in `byproducts.errors.invalid_date`; correzione in corso nella sessione dell'interfaccia. **Risolta in 86a19553 il 01/01/2027**: `credits.errors.invalid_date` e `byproducts.errors.invalid_date` dicono «Data non valida.»; da 231fe52c un documento rettificativo datato prima dell'incasso ha un codice suo, `corrective_before_voided` (400, R24). | Scrivere «Data non valida.», come `cooperative.errors.invalid_date` e `purchases.errors.invalid_date`. |
