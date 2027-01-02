---
id: UC-MOL-05
titolo: Correggere l'olio dopo la molitura
area: Coda e molitura
attori: [Amministrazione, Titolare, Ufficio]
revisori: [Amministrazione, Titolare]
stato: da revisionare
versione: 6
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-MOL-05 · Correggere l'olio dopo la molitura

## In breve
Dopo il completamento l'olio di una molitura si blocca (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md)). Se la misura era sbagliata, si fa una **correzione formale**: valore corretto, motivo, storico. Oltre una certa differenza serve la conferma di un secondo utente (i "quattro occhi").

La correzione aggiorna olio, resa, botte, registro SIAN e autoconsumo. Non cambia gli addebiti né una consegna già fatta.

## Chi lo fa e quando
- **Amministrazione** e **Titolare** (oppure anche l'**Ufficio**, se la regola lo consente): chiedono la correzione e danno la seconda conferma.
- Quando ci si accorge di un errore di misura o di battitura, dopo che la partita è pronta o ritirata.

## Prima di iniziare
- La partita è «Pronta» o «Ritirata» e ha l'olio registrato.
- Non c'è già una correzione in attesa sulla stessa molitura.
- Si conosce il valore giusto e il motivo della correzione.

## Come si svolge
1. Sulla card della partita si preme «Correggi olio». Lo stesso accade da «Modifica litri», se l'olio è bloccato e si ha il permesso.
2. Si apre «Correzione dell'olio misurato»: mostra «Olio registrato», «Unità misurata» e «Densità della molitura».
3. Si scelgono l'«Unità del valore corretto» e il «Valore corretto», e si scrive il «Motivo».
4. L'anteprima dice «Dopo la correzione: …, scostamento …» e, oltre la soglia, «servirà la seconda conferma di un altro utente».
5. Si preme «Chiedi la correzione».
6. Sotto la soglia la correzione si applica subito. Oltre, resta «In attesa di seconda conferma» e l'ufficio riceve una notifica.
7. Un altro utente abilitato apre la correzione e sceglie «Conferma» oppure «Respingi» con un motivo.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Chi ha chiesto la correzione ci ripensa | «Annulla la richiesta» (anche un amministratore può farlo). |
| V2 | L'olio della molitura cambia mentre la correzione aspetta | La conferma è rifiutata: si annulla e se ne chiede una nuova (R14). |
| V3 | La partita è già consegnata | La correzione si applica, ma consegna e molenda restano come erano (R21). |
| V4 | L'olio è in deposito ed è già uscito in parte dalla botte | Una correzione in meno che porterebbe la giacenza del cliente sotto zero è rifiutata (R17). |
| V5 | Il cliente non ha il fascicolo e la correzione gli fa superare (o rientrare sotto) la soglia di autoconsumo | Serve sempre la seconda conferma, qualunque sia lo scostamento (R9). |
| V6 | Chi usa il tablet si accorge dell'errore | Il tablet non può correggere: legge «L'olio di questa molitura non si modifica più: serve la correzione dell'olio.» e chiede all'ufficio. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Si corregge solo l'olio di una partita «Pronta» o «Ritirata» con olio registrato. Una partita ritirata senza olio non passa dalla correzione: riceve la prima misura con «Modifica litri» (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) R12). | Blocco · cambiata il 29/12/2026 |
| R2 | Chiedono e confermano le correzioni i ruoli di «Chi corregge»: «Amministratori» (iniziale) oppure «Ufficio», che comprende anche gli amministratori. Tablet, mulettista e sola lettura mai. | Permesso · configurabile |
| R3 | Il valore corretto è in kg o in litri e maggiore di zero; il motivo è obbligatorio, da 10 a 300 caratteri. | Blocco |
| R4 | Un valore uguale a quello registrato è rifiutato: «L'olio indicato è uguale a quello registrato.» | Blocco |
| R5 | La conversione tra litri e kg usa la densità della molitura, non quella in vigore oggi. | Calcolo |
| R6 | Scostamento = differenza tra kg corretti e kg registrati, divisa per i kg registrati, × 100, con due decimali. | Calcolo |
| R7 | Scostamento cumulato = lo stesso calcolo rispetto all'olio misurato al completamento, qualunque correzione ci sia stata in mezzo. | Calcolo |
| R8 | Se lo scostamento o il cumulato supera la «Seconda conferma oltre lo scostamento», la correzione resta in attesa. Campo vuoto: mai; 0: sempre. | Conferma · configurabile |
| R9 | Serve sempre la seconda conferma se la correzione porta oltre o sotto la soglia del fascicolo un produttore che non ce l'ha, o se la soglia di legge non è impostata. | Conferma |
| R10 | Sotto la soglia la correzione si applica subito, senza seconda conferma. | Automatico |
| R11 | La seconda conferma («Conferma» o «Respingi») la dà un utente diverso, con un ruolo di «Chi corregge». Chi l'ha chiesta non può confermarla né respingerla: «La seconda conferma spetta a un altro utente.» | Permesso |
| R12 | Chi ha chiesto la correzione, o un amministratore, può annullare la richiesta. | Permesso |
| R13 | Su una molitura c'è al massimo una correzione in attesa. | Blocco |
| R14 | Se l'olio è cambiato tra richiesta e conferma, la conferma è rifiutata: «L'olio della molitura è cambiato dopo la richiesta: annullala e chiedine una nuova.» | Blocco |
| R15 | Con una correzione in attesa non si modifica l'olio, non si cambia la destinazione, non si consegna e non si conferma la registrazione SIAN della partita. | Blocco |
| R16 | Una correzione in attesa, e una che attraversa la soglia del fascicolo, mandano una notifica all'ufficio. | Automatico |
| R17 | Con l'olio in deposito la correzione aggiunge o toglie la differenza nella botte; se la giacenza del cliente andrebbe sotto zero, è rifiutata: «Giacenza insufficiente nella botte …». | Blocco |
| R18 | La registrazione SIAN della molitura segue il valore corretto; se era già inviata nasce una rettifica con il motivo della correzione (vedi [UC-SIA-04](../sian/UC-SIA-04-invio-esiti-rettifiche.md)). | Automatico |
| R19 | L'autoconsumo del cliente conta l'olio corretto appena la correzione si applica; una correzione in attesa non conta. | Calcolo |
| R20 | Gli addebiti non cambiano: si calcolano sui kg di olive, non sull'olio. | Calcolo |
| R21 | Se la partita era già consegnata, molenda e olio restituito non si ricalcolano, e la pagina non lo segnala. | Automatico |
| R22 | Le correzioni non si cancellano: lo «Storico delle correzioni» mostra prima, dopo, scostamento, cumulato, stato, motivo, chi e quando. Una correzione sbagliata si corregge con un'altra. | Registro |
| R23 | Quando l'olio è bloccato, «Modifica litri» apre la correzione con il valore scritto per chi può correggere; agli altri mostra l'errore. | Automatico |
| R24 | La correzione è l'unica via per cambiare l'olio dopo il completamento, finché vale «Blocco della modifica libera» = «Al completamento della molitura». | Blocco · configurabile · decisa dall'integratore il 30/12/2026 |
| R25 | Il portale del cliente mostra solo l'olio in vigore, senza lo storico delle correzioni. | Automatico |

## Esempio
«Seconda conferma oltre lo scostamento» = 2,00 %, densità della molitura 0,9160 kg/L.

| Passo | Prima | Dopo | Scostamento | Cumulato | Esito |
|---|---|---|---|---|---|
| Correzione A | 41,25 L = 37,79 kg | 39,80 L = 36,46 kg | 1,33 ÷ 37,79 = 3,52 % | 3,52 % | In attesa: serve un secondo utente |
| Correzione B (altra partita, 37,79 kg al completamento) | 37,79 kg | 37,10 kg | 0,69 ÷ 37,79 = 1,83 % | 1,83 % | Applicata subito |
| Correzione C (stessa partita di B) | 37,10 kg | 36,40 kg | 0,70 ÷ 37,10 = 1,89 % | 1,39 ÷ 37,79 = 3,68 % | In attesa: il cumulato supera il 2 % |

Due correzioni piccole non aggirano la seconda conferma (C). Gli addebiti della partita non cambiano in nessuno dei tre casi.

## Che cosa resta registrato
- Ogni correzione: prima e dopo in kg e litri, unità, densità, scostamento, cumulato, se attraversa la soglia del fascicolo, chi l'ha chiesta e chi l'ha decisa, quando, motivi.
- Nel «Registro attività»: richiesta, conferma, rifiuto, annullamento e applicazione, con l'olio prima e dopo.
- Nella botte (olio in deposito): un movimento di rettifica collegato alla correzione.
- Nel registro SIAN: la bozza aggiornata o la rettifica.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Chi corregge» (Regole amministrative › Conformità) | «Amministratori» | R2, R11 |
| «Seconda conferma oltre lo scostamento» (Regole amministrative › Conformità) | 2,00 % | R8 |
| «Blocco della modifica libera» (Regole amministrative › Conformità) | «Al completamento della molitura» | Quando serve la correzione (R24) |

## Casi d'uso collegati
- [UC-MOL-04 · Registrare la molitura e l'olio prodotto](UC-MOL-04-registrare-molitura.md): la misura e il blocco.
- [UC-OLI-01 · Consegnare l'olio al cliente](../olio/UC-OLI-01-consegnare-olio.md) e [UC-OLI-02 · Molenda](../olio/UC-OLI-02-molenda.md): non seguono la correzione (R21).
- [UC-OLI-04 · Controllare l'autoconsumo e il fascicolo](../olio/UC-OLI-04-autoconsumo-fascicolo.md): la soglia di R9.
- [UC-SIA-04 · Inviare, registrare l'esito, rettificare e annullare](../sian/UC-SIA-04-invio-esiti-rettifiche.md): la rettifica.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): la notifica della correzione in attesa.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Chi deve poter correggere l'olio: solo gli amministratori o anche l'ufficio? | Titolare | R2. |
| D2 | Il 2 % è la soglia giusta per chiedere una seconda conferma? | Titolare, Amministrazione | R8. |
| D3 | Quanti utenti con ruolo di amministratore (titolare compreso) avete? | Titolare | Con uno solo, una correzione oltre il 2 % resta in attesa finché non la si annulla o non si dà la correzione anche all'ufficio (R2, R11). |
| D4 | Se correggete l'olio dopo la consegna, molenda e olio restituito vanno ricalcolati? Volete almeno un avviso? | Amministrazione, Titolare | Oggi restano come erano, senza avviso (R21). |
| D5 | Se il tablet scrive un valore sbagliato appena completata la partita, chi deve poterlo correggere: l'operatore stesso o solo l'amministrazione? | Titolare, Molitura | Decisa dall'integratore il 30/12/2026 (scelta 2 del piano di ripresa): il titolare può cambiarla. Oggi passa sempre dalla correzione formale (R24). |
| D6 | Il programma ora fa così: la prima misura di una partita ritirata senza olio si scrive con «Modifica litri», senza motivo né seconda conferma (R1). Va bene, o deve passare dalla correzione? | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 31 del piano di ripresa): il titolare può cambiarla. Prima una partita ritirata senza olio non poteva più averlo. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/compliance.py` (`request_correction`, `approve_correction`, `reject_correction`, `cancel_correction`, `_apply`, `_baseline_kg`, `_threshold_crossing`, `correction_body`, `oil_edit_allowed`; `MIN_REASON` 10, `MAX_REASON` 300).
- Viste: `apps/backend/oilmill/views/compliance.py` (`POST /api/v1/milling-batches/{id}/oil-corrections/`, `GET /api/v1/oil-corrections/`, `…/{id}/approve/`, `…/reject/` con `policy_roles("oil_correction_roles")`; `…/cancel/` STAFF, poi richiedente o ADMINS nel servizio).
- Modello: `OilCorrection` in `models.py` (stati `pending`, `applied`, `rejected`, `cancelled`; `baseline_kg`, `cumulative_deviation_percent`, `crosses_fascicolo_threshold`); `AdminPolicy` sezione `compliance`: `oil_correction_roles` `admins`, `oil_correction_four_eyes_percent` 2.00 (null = mai), `oil_edit_lock` `completion`.
- Effetti: `stock.on_oil_corrected` (movimento `correction`, 409 `stock_negative`), `sian_hooks.on_oil_corrected` (bozza o rettifica), `reconciliation.refresh`, `staff_alerts` (`oil_correction.requested`, `oil_correction.threshold_crossed`, `oil_correction.decided`); controllo SIAN `pending_correction` in `services/sian/checks.py` (da c3ab18ec nomina la correzione in attesa, `correction_id`); consegna bloccata con `correction_pending` in `services/molenda.py`; destinazione con `destination_lock`.
- Concorrenza con i pagamenti (0c0e8f95): una correzione su una partita mentre l'ufficio assegna o toglie un'assegnazione di un pagamento che paga già quella partita, o mentre la consegna di un'altra partita prende l'acconto di quel pagamento, non va più in deadlock: `credits.allocate`, `unallocate` e `_allocate_advances` bloccano anche le partite che il pagamento paga già (`_payment_partite`, nome da 3c85007b; gli acconti con SKIP LOCKED). Test della sezione 7 di `tests/test_lock_order_payments.py` (per esempio `test_an_allocation_of_a_payment_racing_the_oil_correction_of_a_partita_it_already_pays_never_deadlocks`). Da 43116200 un deadlock o un errore di serializzazione che il database annulla risponde 503 `database_conflict` («Un'altra operazione ha appena cambiato gli stessi dati: riprova.», `offline.codes.database_conflict`) con `Retry-After: 1` (`oilmill/errors.py`, `RETRY_SQLSTATES`), non più 500.
- UI: `apps/web-ui/src/features/compliance/OilCorrectionAction.jsx`, `OilCorrectionFlyout.jsx`, `pendingCorrections.js`; apertura da `QueuePage.submitOil` su `oil_locked`; capability `oil.correct` = `{ policy: 'oil_correction_roles' }`.
- Test: `apps/backend/oilmill/tests/test_oil_corrections.py`, `test_compliance.py`, `test_compliance_guards.py`; E2E `tests/e2e/compliance.spec.js`, `staff-notifications.spec.js`.
- Specifiche: `docs/specs/amministrazione-sian.md` §4.1, `docs/specs/amministrazione-sian-pacchetti.md` §3 (ADM-1, ADM1-P14), `docs/specs/amministrazione-revisione-ondata-e.md` A2, A3, A4. Le tolleranze di misura sono una domanda per l'ICQRF (`docs/piano-ripresa.md` §7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R21 | `_apply` restituisce `warnings: [{code: "settlement_unchanged"}]` per una partita consegnata, ma la UI (`OilCorrectionFlyout.jsx`) non lo mostra. | Mostrare l'avviso; il ricalcolo della consegna da decidere con D4. |
| X2 | R11 | Con `oil_correction_roles=admins` (`ADMINS` = superuser e admin, `permissions.py:28`) e un solo utente con uno di questi ruoli, nessun altro può confermare (`approve_correction`, `four_eyes_same_user`, `services/compliance.py:1902`): la correzione resta in attesa finché chi l'ha chiesta non la annulla o «Chi corregge» non passa a «Ufficio». La pagina delle regole non lo segnala. | Segnalarlo nella pagina delle regole quando gli utenti di «Chi corregge» sono meno di due; da decidere con D3. |
| X3 | R1 | La correzione richiede olio registrato (`_has_oil`): una partita ritirata senza olio non può più averlo (vedi [UC-MOL-04](UC-MOL-04-registrare-molitura.md) X1). **Risolta in eb1d519 il 29/12/2026.** Scarto dalla Proposta: la prima misura passa da «Modifica litri» (`oil_edit_allowed` la ammette su una `collected` senza olio né consegna), non dalla correzione formale, quindi senza motivo né seconda conferma. Da confermare con D6. | Ammettere la prima misura con la correzione formale. |
| X4 | R8, R9 | La specifica ADM-1 (§3) chiede la seconda conferma solo per «scostamento > soglia»; il codice usa anche il cumulato e l'attraversamento della soglia del fascicolo (revisione di ondata E, A2 e A3). Il codice segue la revisione. | Aggiornare la specifica ADM-1. |
| X5 | R24 | La specifica ADM-1 dà `oil_edit_lock` db_default `delivery`; il codice `completion` (scelta provvisoria n. 2). | Confermare con D5 e con [UC-MOL-04](UC-MOL-04-registrare-molitura.md) D4. |
