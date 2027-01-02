---
id: UC-PAG-06
titolo: Riconciliare molitura, incassi, documenti e SIAN
area: Prezzi, addebiti e pagamenti
attori: [Amministrazione, Titolare, Ufficio]
revisori: [Amministrazione, Titolare]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PAG-06 · Riconciliare molitura, incassi, documenti e SIAN

## In breve
La pagina «Riconciliazione» confronta, partita per partita, olive, olio, registro SIAN, dovuto, incassato e certificato, e raccoglie i **punti aperti**: le cose che non tornano, come un incasso senza documento o una molitura senza registrazione SIAN.

Un punto si chiude **da solo** quando la causa sparisce (si collega il documento, si crea la bozza SIAN…), oppure **a mano** con un motivo; l'«Incasso senza documento» si chiude solo risolvendolo. Il frantoio può decidere che certi punti blocchino la consegna dell'olio. Per scelta del titolare, **nessuna regola lega il SIAN agli scontrini**.

## Chi lo fa e quando
- **Amministratori** (Amministrazione e Titolare): controllano i punti, li risolvono o li chiudono con un motivo, impostano le regole. Ogni giorno durante la campagna e prima delle scadenze.
- **Ufficio**: vede la pagina e risolve i punti con le azioni proposte (collegare un documento, registrarlo); li chiude solo se le regole lo permettono.

## Prima di iniziare
- Moliture completate, consegne, incassi e documenti registrati ([UC-PAG-03](UC-PAG-03-incassi-crediti.md), [UC-PAG-05](UC-PAG-05-documenti-fiscali.md)).
- Le bozze SIAN delle moliture ([UC-SIA-01](../sian/UC-SIA-01-bozze-dagli-eventi.md)).

## Come si svolge
1. Si apre «Riconciliazione». La scheda «Per partita» mostra le partite con molitura completata nella campagna scelta: «Olio», «SIAN», «Dovuto», «Incassato», «Certificato» (con quanto manca), «Punti aperti». «Molitura», «Olive», «Da certificare» (con la «Molenda») e «Ritardo (gg)» si aggiungono con «Colonne»; la scelta resta sul dispositivo.
2. La scheda «Punti aperti» elenca i punti con «Punto», «Oggetto», «Da» (giorni) e le «Azioni» permesse; «Stato» si aggiunge con «Colonne».
3. Si risolve un punto con l'azione proposta: «Collega documento», «Registra documento», «Documento della partita», «Crea bozza SIAN», «Apri riga SIAN», «Conferma documento», «Storna incasso»…
4. Un punto che non richiede azioni si chiude con «Chiudi» e un motivo; l'«Incasso senza documento» non ha «Chiudi».
5. Un amministratore può premere «Ricalcola ora»; «Esporta CSV» scarica la vista per partita.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Uno scontrino dimenticato | Si registra lo scontrino e si collega: il punto «Incasso senza documento» si chiude da solo. |
| V2 | Un punto è impostato su «Blocca la consegna» | Finché il cliente ha un punto aperto di quel tipo, la consegna dell'olio è rifiutata (R19). |
| V3 | Partita in conto proprio | Non compare: non ha crediti né documenti. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | «Incasso senza documento» si apre per un incasso non stornato senza documento, con il documento stornato, o con un «altro» ancora da confermare. | Automatico |
| R2 | Un incasso con POS senza documento ha la gravità «Alta»: il registratore vede i pagamenti con carta. | Calcolo |
| R3 | «Documento con importo diverso dagli incassi» si apre quando gli incassi e le vendite collegati a un documento superano il suo importo; un documento più alto degli incassi non lo apre. | Automatico |
| R4 | «Documento senza riscontro» si apre per un documento senza incassi, vendite né partite collegati dopo 7 giorni dalla sua data. | Automatico · configurabile |
| R5 | «Documento senza riscontro» si apre subito se il documento è collegato solo a crediti annullati, o gli restano solo vendite stornate. | Automatico |
| R6 | «Molitura non certificata» si apre dal giorno dopo la consegna se il certificato è meno di quanto pagato in olio e in denaro con documento ([UC-PAG-05](UC-PAG-05-documenti-fiscali.md) R25). | Automatico · configurabile |
| R7 | «Molitura senza registrazione SIAN» si apre per una molitura completata con olio che non ha nessuna riga SIAN non annullata; non riguarda le moliture prima dell'inizio del registro. | Automatico |
| R8 | Basta una bozza SIAN, anche non confermata, perché «Molitura senza registrazione SIAN» non si apra. | Calcolo |
| R9 | «SIAN diverso dall'olio misurato» si apre quando, dopo un invio, i kg registrati al SIAN sono diversi dai kg della molitura. | Automatico |
| R10 | La pagina mostra anche i punti di altre attività (vendite senza documento, acque stoccate oltre 30 giorni, registratore e banco): sono descritti nei loro casi d'uso. Tra questi la «Vendita al banco non riscossa», che compare anche nel filtro per punto e nelle regole della riconciliazione, con l'oggetto «Vendita al banco n. 31 del 18/11/26, non riscossi 5,00 €»; «Apri le vendite del banco» apre le vendite del giorno della vendita. | Automatico · cambiata il 30/12/2026 |
| R11 | Nessun punto confronta il SIAN con gli scontrini o i documenti fiscali, e nessuna regola blocca il SIAN per i documenti o viceversa. | Automatico |
| R12 | Un punto si risolve da solo quando la sua causa sparisce; se la causa torna dopo, si apre un punto nuovo. | Automatico |
| R13 | I punti si ricalcolano a ogni operazione collegata e ogni mattina alle 6:45, per la campagna corrente e la precedente. | Automatico |
| R14 | «Ricalcola ora» lo usano solo gli amministratori. | Permesso |
| R15 | «Chiudi» chiede un motivo di almeno 10 caratteri: «Scrivi un motivo di almeno 10 caratteri.» | Conferma |
| R16 | Chiudono i punti gli amministratori (iniziale) oppure anche l'ufficio, secondo «Chi chiude i punti». | Permesso · configurabile |
| R17 | Un punto chiuso a mano non si riapre più per lo stesso oggetto, nemmeno se la causa sparisce e poi torna. Non vale per l'«Incasso senza documento» (R18, R29). | Automatico · cambiata il 29/12/2026 |
| R18 | «Incasso senza documento» non si chiude a mano: la pagina non offre «Chiudi» e il punto resta aperto finché non si collega o registra il documento, si conferma il documento «altro» o si storna l'incasso. Se una lista vecchia offre ancora «Chiudi», il rifiuto dice «Questo punto si chiude solo risolvendolo: collega o registra il documento dell'incasso, oppure storna l'incasso.» e la lista si ricarica. | Blocco · cambiata il 29/12/2026 |
| R19 | Per ogni tipo di punto si sceglie «Avviso» (iniziale) o «Blocca la consegna». Con il blocco la consegna di **qualunque** partita del cliente è rifiutata finché il cliente ha un punto aperto di quel tipo: «Ci sono punti di riconciliazione aperti su questa partita: chiudili prima della consegna.» Il messaggio dice «questa partita» anche quando il punto è di un'altra partita. | Blocco · configurabile |
| R20 | I punti che non riguardano un cliente (acque di vegetazione, chiusure del registratore) non bloccano nulla, anche se impostati su «Blocca la consegna». | Calcolo |
| R21 | Ogni mattina alle 7:30, con il «Riepilogo del mattino» attivo, l'ufficio riceve il numero dei punti aperti da più di 3 giorni. | Automatico · configurabile |
| R22 | Le azioni mostrate sono solo quelle permesse: gli storni e la conferma dei documenti agli amministratori, le azioni SIAN secondo i permessi del registro. | Permesso |
| R23 | «Dovuto» è il credito della partita; senza credito è una stima dagli addebiti («stima»); una consegna pagata tutta in olio ha dovuto zero. | Calcolo |
| R24 | «SIAN» mostra i kg accettati, altrimenti quelli inviati, poi confermati, poi della bozza. | Calcolo |
| R25 | Una partita compare nella campagna in cui la sua molitura è finita; il filtro «Solo con punti aperti» comprende anche i punti dei suoi incassi e documenti. | Calcolo |
| R26 | «Esporta CSV» scarica al massimo 5.000 partite. | Blocco |
| R27 | Leggono la pagina ufficio e amministratori; tablet, mulettista e sola lettura no. | Permesso |
| R28 | Nel registro attività restano l'apertura, la risoluzione e la chiusura di ogni punto (con il motivo), ogni ricalcolo a mano e ogni esportazione. | Registro |
| R29 | Un «Incasso senza documento» chiuso a mano prima del 29/12/2026 torna tra i punti aperti al ricalcolo successivo (a ogni operazione collegata e ogni mattina alle 6:45), se l'incasso è ancora senza documento. | Automatico · cambiata il 29/12/2026 |
| R30 | Il «Documento» aperto da un punto elenca, oltre a incassi, vendite di sottoprodotti e crediti, le «Vendite al banco» che paga, ciascuna con numero, data e importo («Vendita n. 7 · … · 20,00 €») e lo stato se non è confermata. | Registro · cambiata il 29/12/2026 |

## Che cosa propone ogni punto
| Punto | Azioni |
|---|---|
| Incasso senza documento | «Collega documento», «Registra documento», «Storna incasso»; per un «altro» da confermare «Conferma documento». Mai «Chiudi» |
| Documento con importo diverso dagli incassi | «Apri documento», «Storna documento», «Chiudi» |
| Documento senza riscontro | «Collega a una partita», «Collega a un incasso», «Storna documento», «Chiudi» |
| Molitura non certificata | «Documento della partita», «Chiudi» |
| Molitura senza registrazione SIAN, SIAN diverso dall'olio misurato | «Crea bozza SIAN», «Apri riga SIAN», «Registrata a mano», «Chiudi» |

## Esempio
Partita n. 20 consegnata il 10/11 con 40,00 € di molenda e 20,00 € in contanti, scontrino di 20,00 € (vedi [UC-PAG-05](UC-PAG-05-documenti-fiscali.md)).
- 10/11: nessun punto («Molitura non certificata» aspetta 1 giorno).
- 11/11 alle 6:45: si apre «Molitura non certificata», «manca 40,00 €».
- 14/11 alle 7:30: il punto è aperto da più di 3 giorni e entra nel riepilogo del mattino.
- 15/11: l'ufficio collega con «Documento della partita» un documento di 40,00 €: il punto si risolve da solo.

## Che cosa resta registrato
- Ogni punto con tipo, oggetto, gravità, quando è nato, quando si è risolto o chi l'ha chiuso e perché.
- Nel «Registro attività» le operazioni di R28.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Chi chiude i punti» (Regole amministrative › Crediti e incassi › Riconciliazione) | Amministratori | R16 |
| Un «Avviso» o «Blocca la consegna» per ogni tipo di punto (stessa sezione) | Avviso per tutti | R19, R20 |
| «Promemoria dei punti aperti (giorni)» (stessa sezione) | 3 | R21 |
| «Giorni prima di «documento senza riscontro»» (stessa sezione) | 7 | R4 |
| «Giorni dopo la consegna prima di segnalare una molitura non certificata» (stessa sezione) | 1 (0 = subito) | R6 |
| «Riepilogo del mattino (7:30)» (Regole amministrative › Notifiche) | acceso | R21 |

## Casi d'uso collegati
- [UC-PAG-03 · Incassi e crediti](UC-PAG-03-incassi-crediti.md) e [UC-PAG-05 · Documenti fiscali](UC-PAG-05-documenti-fiscali.md): le cause dei punti fiscali.
- [UC-SIA-01 · Bozze SIAN](../sian/UC-SIA-01-bozze-dagli-eventi.md) e [UC-SIA-05 · Scadenze SIAN](../sian/UC-SIA-05-scadenze.md): i punti SIAN e le bozze non confermate.
- [UC-OLI-01 · Consegnare l'olio](../olio/UC-OLI-01-consegnare-olio.md): dove agisce il blocco della consegna.
- [UC-SOT-03 · Acque di vegetazione](../sottoprodotti/UC-SOT-03-acque-vegetazione.md), [UC-PRO-05 · Banco](../prodotto/UC-PRO-05-vendita-banco.md): gli altri punti.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Il programma ora fa così: un incasso senza documento resta un punto aperto finché non è risolto, non si chiude a mano (R18), e quelli chiusi prima tornano aperti (R29). È quello che avevate deciso? | Titolare | Decisa dal titolare il 12/11/2026 (piano di ripresa §4.1): può sempre cambiarla. Prima si potevano chiudere con un motivo e non si riaprivano più. |
| D2 | Chi deve poter chiudere i punti: solo gli amministratori o anche l'ufficio? | Titolare | Oggi solo gli amministratori (R16). |
| D3 | Volete bloccare la consegna dell'olio per qualche tipo di punto? Per quale? | Titolare | Oggi nessun punto blocca (R19). |
| D4 | Il blocco deve fermare solo la partita che ha il punto o tutte le partite del cliente? | Titolare | Oggi ferma tutte le partite del cliente (R19). |
| D5 | 7 giorni per «Documento senza riscontro», 1 giorno per «Molitura non certificata», 3 giorni per il promemoria: vanno bene? | Amministrazione | Sono i valori iniziali (R4, R6, R21). |
| D6 | Basta la bozza SIAN o il punto deve restare aperto finché la registrazione non è confermata? | Amministrazione | Oggi basta la bozza (R8); le bozze ferme si vedono nelle scadenze SIAN. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/reconciliation.py` (`CODES`, `ACTIONS`, `ADMIN_ACTIONS`, `severity_for`, `detect_payments`, `detect_documents`, `detect_milling`, `_sync` con `if pair in closed: continue`, `refresh`, `delivery_blockers` filtrato per `customer_id`, `open_items_older_than`, `apply_policy_severity`, `scan`, `nightly_scan` 06:45, `close_item` con `CLOSE_REASON_MIN_LENGTH = 10` e 409 `item_not_closable` (con `item_code`) per i codici di `NOT_CLOSABLE` = `PAYMENT_WITHOUT_DOCUMENT`, che `ACTIONS` e `actions_for` non offrono più e che `_sync` riapre dopo una chiusura (9772334), `actions_for`, `partite_queryset`, `partite_rows`); `services/reconciliation_sian.py` (`detect`: `MILLING_WITHOUT_SIAN` se nessuna riga non `cancelled`, la data di inizio del registro da `AdminPolicy.read_current()`, fac4e8ad; `SIAN_OIL_MISMATCH` solo con righe inviate; `oil_registered`).
- Ricalcolo dalle operazioni: i servizi chiamano `reconciliation.refresh` attraverso `services/common.refresh_reconciliation` (445ca836), dopo i lock delle loro righe nell'ordine del §1.4 (clienti, incassi, partite, crediti, documento, poi le voci; UC-PAG-03). L'import di una ricevuta dello SdI che cambia lo stato della fattura (per esempio una NS: `einvoicing/issue._refresh_after`) prende quei lock prima delle voci, come `void_document`: prima andava in deadlock con l'imputazione di un incasso dello stesso documento (b5680022); da 3c85007b lo fa con `credits.lock_customers` e `rt.locked_original`, le stesse righe. Il ricalcolo di un incasso scrive le voci delle partite di tutti i crediti che paga: da 0c0e8f95 (#141) imputazione, rimozione dell'imputazione e acconto alla consegna bloccano anche quelle partite, e una correzione dell'olio su una di esse non va più in deadlock. Da 43116200 (#143) un deadlock che il database annulla comunque è 503 `database_conflict`, da ripetere, non 500.
- Altri rilevatori: `services/byproducts.detect_items`, `services/spreading.detect_items` (`customer_id: None`), `services/retail` (`RETAIL_WITHOUT_RT_DOCUMENT`, `RT_DAILY_TOTAL_MISMATCH`; `RETAIL_NOT_COLLECTED` da `detect_sale_items` per `amount_not_collected > 0`, azioni `open_retail_sale` e `close`, tra i `RETAIL_CODES`, aca2b5b5).
- Viste: `apps/backend/oilmill/views/reconciliation.py` (`PartiteView`, `PartiteExportView` con `EXPORT_MAX_ROWS = 5000`, `ItemsView`, `ItemCloseView` con `policy_roles("reconciliation_close_roles")`, `ScanView` ADMINS). Politica in `views/credits.py` (`_validate_policy`: `reconciliation_item_policies` accetta ogni codice di `CODES`).
- Blocco alla consegna: `services/molenda.record` (409 `reconciliation_open`). Promemoria: `services/staff_alerts.daily_digest` (07:30, `reconciliation.digest`).
- UI: `apps/web-ui/src/pages/ReconciliationPage.jsx`, `features/credits/CreditsPolicyPanel.jsx` (elenca tutti gli `item_codes`); capability `reconciliation.read`, `reconciliation.close` (politica), `reconciliation.scan`. Una lettura non riuscita delle partite, dei punti o del documento di un punto è un errore con «Riprova», non una lista vuota (c3216bc8, d69d8088): chiude il punto aperto di piano-ripresa §6. Le due liste passano da `fetchPage` (pagina oltre la fine → prima pagina); 409 `item_not_closable` ha il testo `reconciliation.errors.item_not_closable` («storna l'incasso», 25bbad6f) e ricarica la lista; il `DocumentFlyout` elenca `retail_sales` (3414a520). `RETAIL_NOT_COLLECTED` (6b910a9b, 98a64e27): testo in `reconciliation.codes`, codice in `RECON_CODES` (`creditsApi.js:24`), oggetto `reconciliation.subject.retail_sale_not_collected` con `details.amount` (`ReconciliationPage.jsx:414-415`), aiuto della chiusura `reconciliation.close_helps.RETAIL_NOT_COLLECTED`; `open_retail_sale` apre `/retail?tab=sales&date=<sold_on>` (`ReconciliationPage.jsx:463`). Date degli oggetti, degli incassi e delle vendite con `formatDate` (e1c817bb). Le due liste hanno `tableId` (`reconciliation-partite`, `reconciliation-items`) e partono senza `milling_date`, `olives_kg`, `amount_to_certify`, `certification_delay_days` e, nei punti, `status` (`defaultHidden`, 61de9950).
- Test: `apps/backend/oilmill/tests/test_reconciliation.py`, `test_sian_reconciliation.py`; E2E `tests/e2e/reconciliation.spec.js`.
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §5.3 (tabella dei codici, gravità solo `block`/`warning`: il codice aggiunge `high`, revisione C6); decisione del titolare in `docs/piano-ripresa.md` §4 «Amministrazione e SIAN».
- Da a1103680 (#106) la politica si legge con `AdminPolicy.read_current()`, che non crea la riga, al posto delle due `current_policy()` di compliance e del pacchetto sian.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R17, R18 | Il titolare ha deciso che gli incassi senza documento «restano punti aperti finché non vengono risolti» (piano-ripresa §4); il codice permette di chiuderli a mano e `_sync` non li riapre più per quell'incasso, anche se un documento collegato dopo viene stornato. **Risolta in 9772334 il 29/12/2026.** Scarto dalla Proposta: fa le due cose, toglie «Chiudi» e riapre anche i punti chiusi prima (R18, R29), secondo la decisione del §4. Da confermare con D1. | Togliere «Chiudi» da `PAYMENT_WITHOUT_DOCUMENT`, o riaprire il punto quando la causa torna dopo una chiusura; da decidere con D1. |
| X2 | R20 | La pagina delle regole offre «Blocca la consegna» per ogni codice, anche per quelli senza cliente (acque, chiusure del registratore), che così non bloccano nulla. | Offrire il blocco solo per i codici con un cliente. |
| X3 | R8 | Una bozza SIAN mai confermata chiude «Molitura senza registrazione SIAN»; la riconciliazione non distingue bozza e registrazione confermata. | Valutare con D6 se contare solo le righe confermate o inviate. |
| X4 | R10 | Trovata nell'aggiornamento del 29/12/2026. Il punto `RETAIL_NOT_COLLECTED` (aca2b5b5) non ha un testo nella pagina: `reconciliation.codes` (`locales/it/reconciliation.json:12-24`) non lo contiene, quindi la scheda «Punti aperti» (`ReconciliationPage.jsx:484`) e le regole della riconciliazione (`CreditsPolicyPanel.jsx:149`, che elenca tutti gli `item_codes`) mostrano «reconciliation.codes.RETAIL_NOT_COLLECTED»; il filtro per punto non lo offre (`RECON_CODES`, `creditsApi.js:21-25`); l'«Oggetto» mostra il totale della vendita (`ReconciliationPage.jsx:415`), non l'importo non incassato (`details.amount`). **Risolta in 6b910a9b e 98a64e27 il 29/12/2026** (R10). | Aggiungere il testo (it, en) e il codice a `RECON_CODES`; nell'oggetto l'importo non incassato. |
