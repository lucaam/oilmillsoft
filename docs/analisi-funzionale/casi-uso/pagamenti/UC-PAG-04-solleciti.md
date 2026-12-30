---
id: UC-PAG-04
titolo: Sollecitare i pagamenti
area: Prezzi, addebiti e pagamenti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Amministrazione, Titolare, Ufficio]
stato: da revisionare
versione: 5
aggiornato: 2026-12-30
codice: 1c1ff7ee
---

# UC-PAG-04 · Sollecitare i pagamenti

## In breve
Quando un cliente non ha ancora pagato, l'ufficio può mandargli un **«Riepilogo di pagamento»** per email o SMS: l'importo della partita, la scadenza, il totale ancora da saldare e i modi per pagare. Il riepilogo parte **solo a mano**, mai da solo, ha un oggetto neutro e va solo al recapito del cliente.

Il sistema impedisce di inviarne troppi, di scriverlo subito dopo un pagamento, di mandarlo a chi si è opposto e di mandarlo quando gli acconti del cliente coprono già il debito.

## Chi lo fa e quando
- **Ufficio** (e amministratori): invia i riepiloghi, di solito dopo la scadenza ([UC-PAG-08](UC-PAG-08-scadenze-termini.md)); registra l'opposizione del cliente.
- **Amministratori** (Amministrazione e Titolare): impostano l'intervallo minimo e il consenso; modificano i testi dei modelli.
- Tablet, mulettista e sola lettura non vedono crediti né riepiloghi.

## Prima di iniziare
- Il credito aperto della partita, con un residuo.
- Il recapito del cliente: email o cellulare.
- Il canale attivo e configurato nella pagina «Configurazione».
- Un modello attivo dell'evento «Riepilogo di pagamento» in «Modelli di notifica» (quelli iniziali ci sono già, in italiano e in inglese).

## Come si svolge
1. In «Crediti aperti» l'ufficio preme «Invia riepilogo» sulla riga del cliente, oppure seleziona più clienti, preme «Prepara il riepilogo» e poi «Invia riepilogo ai selezionati (N)». «Invia riepilogo» è anche nella scheda «Contabilità» del cliente.
2. Sceglie i «Canali» (email, SMS).
3. Guarda l'«Anteprima»: il testo, l'«Ultimo incasso registrato» e gli avvisi «Da verificare prima di inviare».
4. Preme «Invia». Il sistema mostra quanti riepiloghi sono partiti e perché gli altri non sono partiti.
5. Nella scheda «Contabilità» del cliente, «Riepiloghi inviati» su ogni credito mostra i riepiloghi di quella partita con l'esito di ogni invio.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Più crediti aperti dello stesso cliente (la sua riga, la sua scheda «Contabilità» o una selezione) | Parte un solo messaggio, per il credito più scaduto, con il totale da saldare; gli altri crediti risultano «Riepilogo già inviato al cliente di recente». Sulla riga e nella scheda del cliente il pulsante resta «Invia riepilogo». |
| V2 | Il cliente si oppone ai riepiloghi | Nella scheda del cliente, riquadro «Riepiloghi di pagamento», si spunta «Il cliente si oppone ai riepiloghi di pagamento»; da allora non riceve riepiloghi su nessun canale. |
| V3 | Il cliente parla inglese | Il riepilogo usa il modello nella sua lingua; se manca, quello italiano. |
| V4 | Il totale da saldare arriva a 5.000 € | Il testo non propone il contante. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | I riepiloghi partono solo quando l'ufficio li chiede; il sistema non ne invia mai da solo. | Automatico |
| R2 | Si invia solo per un credito aperto con un residuo: «Nessun importo da saldare» | Blocco |
| R3 | Si può inviare anche per un credito non ancora scaduto. | Permesso |
| R4 | A un cliente che si è opposto non si invia nulla. L'esito dice «Il cliente si è opposto ai riepiloghi di pagamento», anche quando tutti i crediti scelti sono di clienti opposti. | Blocco · cambiata il 29/12/2026 |
| R5 | Tra due riepiloghi allo stesso cliente devono passare almeno 7 giorni, qualunque sia la partita: «Riepilogo già inviato al cliente di recente» | Blocco · configurabile |
| R6 | Un riepilogo non partito (per esempio per mancanza di recapito) non conta per l'intervallo: si può riprovare subito. | Calcolo |
| R7 | Se nelle ultime 24 ore è stato registrato un incasso del cliente, il riepilogo è rifiutato: «Incasso registrato nelle ultime 24 ore: verificare prima di inviare» Conta l'ora in cui l'incasso è stato registrato, non la sua data. | Blocco |
| R8 | Il riepilogo riporta il residuo della partita, la sua scadenza, il totale da saldare del cliente e il numero delle sue partite aperte, IVA inclusa. | Calcolo |
| R9 | Il totale da saldare è la somma dei residui dei crediti aperti del cliente meno i suoi acconti non ancora imputati, mai sotto zero. | Calcolo · cambiata il 29/12/2026 |
| R10 | I modi di pagamento proposti sono «in contanti, con carta (POS) o con bonifico»; se il totale da saldare arriva a 5.000 €, «con carta (POS) o con bonifico». | Calcolo |
| R11 | Un modello modificato che nomina il contante non parte quando il totale arriva a 5.000 €: «Il testo propone il contante oltre la soglia di legge». | Blocco |
| R12 | L'oggetto è neutro, «Riepilogo partita n. … – nome del frantoio»: mai «sollecito» né «recupero crediti». | Automatico |
| R13 | Il riepilogo va solo al recapito del cliente, senza copie ad altri. | Automatico |
| R14 | Con «Richiedi il consenso del cliente per i riepiloghi di pagamento» spento (iniziale) il riepilogo parte anche senza consenso; acceso, solo sui canali per cui il cliente ha dato il consenso. | Calcolo · configurabile |
| R15 | Senza modello attivo, senza recapito o con il canale non attivo, quel canale viene saltato e l'esito ne dice il motivo. | Avviso |
| R16 | L'anteprima avvisa se un SMS supera 480 caratteri: verrà diviso in più messaggi. | Avviso |
| R17 | Un invio rimasto in attesa più di 15 minuti è segnato «non riuscito» e non parte più in ritardo. | Automatico |
| R18 | In una volta si possono selezionare al massimo 200 crediti. | Blocco |
| R19 | Inviano i riepiloghi e registrano l'opposizione l'ufficio e gli amministratori; le regole le cambiano solo gli amministratori. | Permesso |
| R20 | Tablet, mulettista e sola lettura non vengono mai a sapere che una partita deve essere pagata. | Permesso |
| R21 | Per ogni credito e canale restano chi ha chiesto il riepilogo, quando e con quale esito, mai il testo né il recapito; resta anche ogni cambio dell'opposizione del cliente. | Registro |
| R22 | Se gli acconti non imputati coprono tutto il totale da saldare del cliente, il riepilogo non parte. L'anteprima lo avvisa e l'esito lo dice come gli altri rifiuti: «Gli acconti del cliente coprono il debito: imputali alle partite invece di inviare il riepilogo». | Blocco · cambiata il 29/12/2026 |
| R23 | «Riepiloghi inviati» mostra per ogni invio della partita quando, il canale, l'esito con il motivo di un mancato invio (per esempio «Manca il recapito del cliente per questo canale») e chi l'ha inviato; mai il testo né il recapito. Senza invii: «Nessun riepilogo inviato per questa partita.» | Registro · cambiata il 29/12/2026 |

## Esempio
Cliente «Rossi Mario» (cliente n. 123), partita n. 12 con residuo 178,52 € scaduta il 12/11/2026; un'altra partita aperta da 40,00 €. Email in italiano dopo il 19/11 (nessun riepilogo negli ultimi 7 giorni, nessun incasso nelle ultime 24 ore):

> Oggetto: Riepilogo partita n. 12 – Frantoio
> … importo 178,52 € IVA inclusa, con scadenza il 12/11/2026. In totale risultano da saldare 218,52 € IVA inclusa (partite aperte: 2). Può saldare presso Frantoio in contanti, con carta (POS) o con bonifico.

Se il cliente avesse un acconto non imputato di 50,00 €, il totale da saldare sarebbe 218,52 − 50,00 = 168,52 € (R9). Con acconti non imputati di 218,52 € o più il riepilogo non partirebbe (R22).

## Che cosa resta registrato
- Lo storico dei riepiloghi di ogni partita: canale, lingua, esito, data, chi l'ha chiesto.
- Nel «Registro attività»: ogni richiesta con credito, canale ed esito; i cambi dell'opposizione e delle regole.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Intervallo minimo tra due riepiloghi allo stesso cliente» (Regole amministrative › Notifiche) | 7 giorni (da 1 a 365) | R5 |
| «Richiedi il consenso del cliente per i riepiloghi di pagamento» (Regole amministrative › Notifiche) | spento | R14 |
| Testi dell'evento «Riepilogo di pagamento» («Modelli di notifica») | 4 modelli: email e SMS, italiano e inglese | R8, R10, R11, R12 |
| Canali email e SMS («Configurazione») | spenti | R15 |
| Limite del contante (Regole amministrative › Conformità › Soglie di legge) | 5.000 € | R10, R11 |

## Casi d'uso collegati
- [UC-PAG-03 · Registrare incassi e crediti](UC-PAG-03-incassi-crediti.md) e [UC-PAG-08 · Scadenze](UC-PAG-08-scadenze-termini.md): crediti e scadenze da sollecitare.
- [UC-COM-02 · Avvisare il cliente](../comunicazione/UC-COM-02-avvisi-cliente.md): stessi modelli e canali dell'avviso «olio pronto».
- [UC-CLI-04 · Consensi e dati personali del cliente](../clienti/UC-CLI-04-consensi-privacy.md): consenso e opposizione.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): il conteggio dei crediti scaduti del mattino.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Mandate riepiloghi ai clienti che non hanno pagato? Per email, per SMS o in altro modo? | Ufficio | Per sapere se la funzione serve e quali canali attivare. |
| D2 | 7 giorni tra un riepilogo e l'altro allo stesso cliente vanno bene? | Titolare | È il valore iniziale (R5). |
| D3 | Il riepilogo deve partire solo dopo la scadenza? | Titolare | Oggi si può inviare anche prima (R3). |
| D4 | Il programma ora fa così: il totale da saldare toglie gli acconti non ancora imputati (R9), e se gli acconti coprono tutto il riepilogo non parte e l'ufficio li imputa (R22). Va bene? | Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 42 del piano di ripresa): il titolare può cambiarla. Prima non li toglieva e il cliente poteva ricevere un importo più alto del dovuto. |
| D5 | Il testo dei riepiloghi iniziali va bene? Cosa vorreste cambiare? | Titolare, Amministrazione | È il testo che legge il cliente (vedi l'esempio). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/notices.py` (`request_reminders`, `_remind_one`, `reminder_refusal`, `last_reminder`, `_notified_q`, `has_recent_payment` con `RECENT_PAYMENT_WINDOW` 24 h, `reminder_values`, `reminder_check`, `cash_allowed`, `_cash_violation`, `preview_reminder`, `reminder_history`, `set_reminders_opt_out`, `QUEUED_EXPIRY` 15 min, `SMS_WARNING_LENGTH` 480). I residui vengono da `services/notices.open_residuals` (non da `credits.open_residuals`); `notices.open_total` toglie `credits.customer_advances` (minimo zero) per `reminder_values`, `_cash_violation` e `preview_reminder`; `reminder_refusal` dà `advances_cover_the_debt` se `open_total` è zero (cee83a4).
- Viste: `apps/backend/oilmill/views/reminders.py` (`CreditRemindView` con `MAX_CREDITS = 200` e 409 se tutti rifiutati per lo stesso motivo, `REFUSALS` con `advances_cover_the_debt` e il suo detail in `REFUSAL_DETAILS`, `CreditRemindPreviewView`, `CreditRemindersView`, `NotificationsPolicyView` con `INTERVAL_RANGE` 1-365, `CustomerRemindersOptOutView`).
- Politica sezione `notifications`: `reminder_min_interval_days` 7, `reminder_requires_consent` False (base giuridica da confermare col consulente privacy, P-6 in piano-ripresa §7).
- Modelli: `migrations/0067_not_seed_reminders.py`, `0078_fiscal_review_reminder_templates.py` (`{payment_methods}`, «IVA inclusa»).
- UI: `apps/web-ui/src/features/notifications/PaymentReminderAction.jsx` (montato in `CreditsPage` e `CustomerAccountPanel`; senza `bulk` è un invio in blocco solo con crediti di più clienti, 8dd82ef0; `REFUSALS` con `advances_cover_the_debt` e testo `notices.reason.advances_cover_the_debt`, 1e8d6f72), `features/credits/ReminderHistoryModal.jsx` (`GET credits/{id}/reminders/`, 791f4f71), `RemindersOptOutPanel.jsx`, `StaffAlertsPolicyPanel.jsx`; capability `credits.remind`, `reminders.opt_out`.
- Test: `apps/backend/oilmill/tests/test_reminders.py`; E2E `tests/e2e/notices.spec.js`.
- Specifiche: `docs/specs/fase-2-pagamenti-e-limiti.md` §2.6; `docs/specs/amministrazione-sian-pacchetti.md` §7.3-§7.5; revisione D1 in `docs/specs/amministrazione-revisione-ondata-e.md`.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R9 | Il totale del riepilogo ignora gli acconti non imputati, mentre l'avviso del ritiro li toglie (`credits.pickup_warnings`): lo stesso cliente può leggere al ritiro un saldo e nel riepilogo un importo più alto. Con UC-PAG-03/X1 (acconti non imputati da soli) il caso è frequente. **Risolta in cee83a4 il 29/12/2026.** Scarto dalla Proposta: fa le due cose insieme, il totale è al netto degli acconti (R9) e un riepilogo che gli acconti coprono del tutto è rifiutato (R22). Da confermare con D4. X3, rimasta aperta, è risolta in 1e8d6f72. | Togliere gli acconti dal totale, o rifiutare il riepilogo con acconti da imputare; da decidere con D4. |
| X2 | R4 | Il pulsante gestisce come esito i rifiuti «nessun credito», «già inviato» e «incasso recente», ma non l'opposizione (`REFUSALS` in `PaymentReminderAction.jsx` senza `reminders_opt_out`): se tutti i crediti sono di clienti opposti, l'ufficio vede un errore d'invio e la pagina non si aggiorna. **Risolta in 94dec24a il 29/12/2026** (`PaymentReminderAction.jsx:15`). | Aggiungere `reminders_opt_out` a `REFUSALS`. |
| X3 | R22 | Trovata nell'aggiornamento del 29/12/2026. La pagina non conosce `advances_cover_the_debt`: non è tra i `REFUSALS` di `PaymentReminderAction.jsx:15` né tra i testi `notices.reason` (`locales/it/notices.json`). Con un solo cliente coperto dagli acconti l'ufficio vede un errore d'invio invece dell'esito; nell'anteprima e nell'esito di più crediti compare «Invio non riuscito (advances_cover_the_debt)». **Risolta in 1e8d6f72 il 29/12/2026** (R22). | Aggiungere il codice a `REFUSALS` e un testo in `notices.reason`. |
