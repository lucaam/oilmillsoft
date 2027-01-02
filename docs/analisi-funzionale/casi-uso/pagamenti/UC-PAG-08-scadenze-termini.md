---
id: UC-PAG-08
titolo: Gestire scadenze e termini di pagamento
area: Prezzi, addebiti e pagamenti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Ufficio, Amministrazione, Titolare]
stato: da revisionare
versione: 4
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PAG-08 · Gestire scadenze e termini di pagamento

## In breve
Ogni credito di una partita ha una **scadenza**: il giorno entro cui il cliente deve pagare. Il sistema la calcola da sola, con regole diverse per privati, imprese e soci, e con i giorni che l'ufficio può fissare per un singolo cliente. Un amministratore può concordare una scadenza diversa per una partita. Passata la scadenza il credito è **scaduto** e conta i giorni di ritardo.

Questo caso d'uso completa [UC-PAG-03](UC-PAG-03-incassi-crediti.md), dove nascono crediti e incassi.

## Chi lo fa e quando
- **Ufficio** (e amministratori): imposta i giorni di pagamento di un cliente e l'eventuale accordo scritto, quando registra o aggiorna il cliente.
- **Amministratori** (Amministrazione e Titolare): concordano la scadenza di una partita; impostano le regole generali, di solito prima della campagna.
- Tablet, mulettista e sola lettura non vedono crediti né scadenze.

## Prima di iniziare
- Il cliente in anagrafica, con partita IVA o tipo «impresa» se è un'impresa.
- Le regole generali in Regole amministrative › Crediti e incassi › «Termini di pagamento».

## Come si svolge
1. Il credito nasce alla consegna o al ritiro e il sistema calcola subito la scadenza.
2. Per un cliente con condizioni particolari l'ufficio apre la scheda «Contabilità» del cliente, riquadro «Termini di pagamento e regime IVA», e compila «Giorni di pagamento» e, per le imprese oltre 60 giorni, «Riferimento all'accordo scritto». Poi «Salva i termini».
3. Per una singola partita un amministratore preme «Concorda scadenza», sceglie la data e scrive la «Nota dell'accordo».
4. In «Crediti aperti» i clienti con crediti scaduti compaiono in cima, con «Scaduto da N gg»; il filtro «Solo scaduti» li isola.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Cliente impresa con fattura collegata al credito | I giorni si contano dalla data della prima fattura collegata invece che dalla consegna. |
| V2 | Socio | All'inizio paga a fine campagna (30 giugno). |
| V3 | Credito di una campagna passata | Resta aperto e visibile: il debito non scade con la campagna. |
| V4 | Cliente che diventa impresa dopo aver avuto più di 60 giorni senza accordo | I suoi giorni non valgono più e si usano le regole generali (R7). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | I giorni si contano dalla consegna dell'olio; senza consegna, dal giorno in cui è nato il credito (il ritiro). | Calcolo |
| R2 | Per un'impresa i giorni si contano dalla data della prima fattura non stornata collegata al credito, se c'è. | Calcolo |
| R3 | È impresa il cliente con partita IVA o di tipo «impresa»; tutti gli altri sono privati. | Calcolo |
| R4 | Per scegliere i giorni il sistema guarda, nell'ordine: i giorni del cliente, la regola dei soci, poi i giorni per le imprese o per i privati. | Calcolo |
| R5 | «Giorni di pagamento» del cliente: da 0 a 365; vuoto vuol dire «le regole generali». | Blocco |
| R6 | Un'impresa con più di 60 giorni deve avere il «Riferimento all'accordo scritto»: «Oltre 60 giorni tra imprese serve il riferimento all'accordo scritto.» | Blocco |
| R7 | Se un'impresa ha più di 60 giorni senza accordo (per esempio perché la partita IVA è stata aggiunta dopo), i suoi giorni vengono ignorati senza avviso. | Calcolo |
| R8 | Con «Scadenza dei soci» su «A fine campagna» (iniziale) un socio paga entro l'ultimo giorno della campagna del credito, il 30 giugno. | Calcolo · configurabile |
| R9 | Con «Dopo N giorni» un socio ha i «Giorni per i soci»; senza giorni la regola non si salva: «Indica i giorni dei soci.» | Blocco · configurabile |
| R10 | Con «Come gli altri clienti» un socio segue la regola di imprese o privati. | Calcolo · configurabile |
| R11 | «Giorni per le imprese»: 30 all'inizio, al massimo 60. | Calcolo · configurabile |
| R12 | «Giorni per i privati»: 0 all'inizio, quindi il credito scade il giorno stesso della consegna. | Calcolo · configurabile |
| R13 | Un credito è scaduto se è aperto e la scadenza è prima di oggi; i giorni di ritardo sono i giorni passati dalla scadenza. | Calcolo |
| R14 | I giorni di ritardo di un cliente sono quelli della sua scadenza aperta più vecchia. | Calcolo |
| R15 | Collegare, togliere o stornare una fattura ricalcola la scadenza dei crediti di un'impresa. | Automatico |
| R16 | Cambiare i giorni di un cliente o le regole generali vale per i crediti che nascono o cambiano dopo: le scadenze dei crediti già aperti non si ricalcolano. | Automatico |
| R17 | Solo gli amministratori concordano una scadenza («Concorda scadenza»), con una «Nota dell'accordo» di almeno 3 caratteri. | Permesso |
| R18 | La scadenza concordata può essere anche nel passato; non si concorda su un credito annullato: «Il credito non è aperto.» | Blocco |
| R19 | Una scadenza concordata non si ricalcola più, anche se cambiano importo, fatture o regole. | Automatico |
| R20 | I giorni del singolo cliente li imposta anche l'ufficio; le regole generali solo gli amministratori («Solo gli amministratori modificano queste regole.»). | Permesso |
| R21 | Ogni mattina alle 7:30, con il «Riepilogo del mattino» attivo, l'ufficio riceve il numero dei crediti diventati scaduti, una volta sola per credito; una scadenza concordata dopo lo rende di nuovo segnalabile. | Automatico · configurabile |
| R22 | Nelle pagine «Pesate» e «Coda» e nella scheda del cliente, l'ufficio vede accanto a un cliente con un residuo «Scaduto da N gg» oppure «Aperto»; passandoci sopra, «Residuo da incassare: …». Tablet, mulettista e sola lettura no. | Permesso |
| R23 | Nel registro attività restano il cambio dei termini del cliente (giorni, presenza dell'accordo, regime IVA), ogni scadenza concordata con il prima e il dopo, e ogni cambio delle regole. | Registro |
| R24 | «Concorda scadenza» senza data non si conferma: sotto la data compare «Indica la nuova scadenza.» | Blocco · cambiata il 29/12/2026 |

## Esempio
| Cliente | Consegna | Regola | Scadenza | Scaduto da |
|---|---|---|---|---|
| Privato «Rossi Mario» | 12/11/2026 | privati, 0 giorni | 12/11/2026 | 13/11/2026 («Scaduto da 1 gg») |
| Impresa, fattura collegata del 12/11/2026 | 10/11/2026 | imprese, 30 giorni dalla fattura | 12/12/2026 | 13/12/2026 |
| Socio | 20/11/2026 | a fine campagna | 30/06/2027 | 01/07/2027 |
| Privato con 45 giorni in anagrafica | 12/11/2026 | giorni del cliente | 27/12/2026 | 28/12/2026 |

## Che cosa resta registrato
- Per ogni credito: scadenza, giorni usati e da quale regola vengono (cliente, socio, impresa, privato, accordo), nota dell'accordo.
- Nel «Registro attività» le operazioni di R23.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Giorni per le imprese» (Regole amministrative › Crediti e incassi) | 30 (da 0 a 60) | R11 |
| «Giorni per i privati» (Regole amministrative › Crediti e incassi) | 0 (da 0 a 365) | R12 |
| «Scadenza dei soci» (Regole amministrative › Crediti e incassi) | A fine campagna | R8, R9, R10 |
| «Giorni per i soci» (Regole amministrative › Crediti e incassi) | vuoto | R9 |
| Oltre quanti giorni tra imprese serve l'accordo (Regole amministrative › Conformità › Soglie di legge) | 60 giorni | R6, R7, R11 |
| «Riepilogo del mattino (7:30)» (Regole amministrative › Notifiche) | acceso | R21 |

## Casi d'uso collegati
- [UC-PAG-03 · Registrare incassi e crediti](UC-PAG-03-incassi-crediti.md): nascita del credito e incassi.
- [UC-PAG-05 · Registrare i documenti fiscali](UC-PAG-05-documenti-fiscali.md): la fattura collegata sposta la scadenza delle imprese.
- [UC-PAG-04 · Sollecitare i pagamenti](UC-PAG-04-solleciti.md): il riepilogo al cliente.
- [UC-COO-03 · Liquidare i soci](../cooperativa/UC-COO-03-liquidazione.md): dove si regolano i debiti dei soci a fine campagna.
- [UC-CTR-04 · Regole amministrative e soglie di legge](../controllo/UC-CTR-04-regole-soglie.md).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | I privati pagano davvero al ritiro? È giusto che il giorno dopo risultino scaduti? | Ufficio | Con 0 giorni (R12) ogni credito non pagato è scaduto dal giorno dopo. |
| D2 | I soci pagano a fine campagna (30 giugno), dopo un numero di giorni, o come gli altri? | Titolare | Oggi pagano al 30 giugno (R8), anche se la cooperativa non è attiva. |
| D3 | L'ufficio deve poter dare a un cliente fino a 365 giorni, mentre spostare la scadenza di una sola partita richiede un amministratore? | Titolare | Oggi è così (R5, R17, R20). |
| D4 | Quando cambiate i giorni di un cliente, devono cambiare anche le scadenze dei crediti già aperti? | Amministrazione | Oggi no (R16). |
| D5 | 30 giorni per le imprese va bene? Contate dalla data della fattura? | Amministrazione | È il valore iniziale (R11) e la regola di R2. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/credits.py` (`is_b2b`, `_base_date`, `terms_for`, `_refresh_due`, `change_due_date`, `set_payment_terms`, `terms_payload`, `overdue_days`, `summaries`). `change_due_date` accetta una data passata o futura (`parse_day(..., allow_future=True)`), dà 409 `credit_not_open` per un credito annullato (R18) e blocca la partita prima del credito (`locked_credits`, 8dd0c3c3, pubblica da 3c85007b; ordine dei lock in UC-PAG-03). Soglia `B2B_TERMS_AGREEMENT_OVER` 60 giorni (`migrations/0061_e0_seed_thresholds.py`).
- Viste: `views/credits.py` (`CreditDetailView` PATCH ADMINS con `idempotent`, `CustomerPaymentTermsView` STAFF, `CreditsPolicyView` con `_validate_policy`: `payment_terms_b2b_days` 0…60, `payment_terms_private_days` 0…365, `member_payment_terms_days` 0…365).
- Politica `AdminPolicy` sezione `credits`: `payment_terms_b2b_days` 30, `payment_terms_private_days` 0, `member_due_rule` `campaign_end`, `member_payment_terms_days` null. `PartitaCredit.terms_basis`, `agreement_note`, `overdue_notified_at`.
- Riepilogo del mattino: `services/staff_alerts.daily_digest` (07:30, `credit.overdue`), `AdminPolicy.staff_digest_enabled`.
- UI: `apps/web-ui/src/features/credits/CustomerAccountPanel.jsx` (termini e «Concorda scadenza» in `AgreeDueModal` su `ui/ReasonModal`, `minLength` `VOID_REASON_MIN`, `maxLength` 200, `canConfirm` con la data e `credits.account.due_date_required`, a1a9bede e ffd45e96), `CreditsPolicyPanel.jsx`, `CreditBadge.jsx`; capability `credits.agree_due` e `credits.policy` (ADMINS).
- Test: `apps/backend/oilmill/tests/test_credits.py` (AC-27 scadenze), `test_credit_serializers.py`.
- Specifiche: `docs/specs/fase-2-pagamenti-e-limiti.md` §2.4 e R11; `docs/specs/amministrazione-sian-pacchetti.md` §5.3 (base B2B dalla prima fattura). D.Lgs. 231/2002 da verificare col commercialista (piano-ripresa §7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R5, R17, R20 | I termini del cliente (fino a 365 giorni) li cambia l'ufficio, mentre la scadenza di un solo credito la cambiano solo gli amministratori: il permesso più forte è sull'operazione più piccola. | Portare i termini del cliente agli amministratori, oppure la scadenza concordata all'ufficio; da decidere con D3. |
| X2 | R7 | `terms_for` ignora in silenzio i giorni di un'impresa oltre 60 senza accordo; `set_payment_terms` lo vieta solo quando si salvano i termini, non quando il cliente diventa impresa dall'anagrafica. | Avviso in anagrafica quando un cliente diventa impresa con giorni oltre la soglia. |
| X3 | R16 | Cambiare termini o regole non ricalcola le scadenze dei crediti aperti (come la modalità IVA, piano-ripresa §6). | Ricalcolare le scadenze non concordate dei crediti aperti, se D4 lo chiede. |
