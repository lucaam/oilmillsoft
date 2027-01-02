---
id: UC-OLI-01
titolo: Consegnare l'olio al cliente
area: Olio (ritiro, molenda, botti, autoconsumo)
attori: [Ufficio, Molitura, Amministrazione]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-OLI-01 · Consegnare l'olio al cliente

## In breve
Finita la molitura, l'olio del cliente o si restituisce subito («Restituzione immediata») o resta in una botte del frantoio («In deposito»). La **consegna** registra come il cliente paga la molitura (in denaro o in olio, vedi [UC-OLI-02](UC-OLI-02-molenda.md)), quanto olio porta via e quanto lascia in deposito; chiude gli addebiti e fa diventare la partita «Ritirato».

L'olio lasciato in deposito si ritira dopo, anche a più riprese, con il **ritiro dal deposito**. Esiste anche il semplice «Segna ritirata» della coda, che cambia lo stato della partita senza registrare la consegna.

## Chi lo fa e quando
- **Ufficio** (anche Amministrazione e Titolare): registra la consegna e i ritiri dal deposito, annulla una consegna sbagliata.
- **Molitura** (tablet della coda): può solo «Segna ritirata»; non vede la consegna né gli importi.
- Quando il cliente viene a prendere l'olio, dalla fine della molitura in poi.

## Prima di iniziare
- La partita è «Pronta», oppure già «Ritirato» ma senza consegna registrata.
- Per pagare in olio: l'olio prodotto è registrato e il listino della partita ha la molenda.
- Per l'olio in deposito: la botte e il cliente sono quelli della molitura (vedi [UC-OLI-03](UC-OLI-03-botti-giacenze.md)).
- C'è la rete: senza rete «Consegna» e «Annulla consegna» non sono disponibili.

## Come si svolge

**Consegna della partita**
1. In «Coda», sulla scheda della partita, l'ufficio preme «Consegna».
2. La finestra «Consegna della partita n. N» mostra «Olio prodotto (kg)», «Olio prodotto (L)», «Resa» e la «Molenda del listino». Per l'olio in deposito compare «Olio in deposito nella botte S1».
3. L'ufficio sceglie il «Pagamento della molitura»: «In denaro» oppure «In olio (molenda)».
4. Per l'olio in deposito indica l'«Olio ritirato ora»: il resto rimane in deposito («0 se il cliente non ritira nulla»).
5. Se registra la consegna in un giorno successivo, indica la «Data della consegna».
6. Il sistema mostra «Molenda», «Olio da restituire» (o «Olio ritirato»), «In deposito» e «Da pagare in denaro».
7. L'ufficio preme «Registra la consegna». Se il sistema chiede di confermare degli avvisi, li mostra sotto il titolo «Conferma questi avvisi per registrare la consegna»: l'ufficio li legge, scrive il motivo dove serve e preme «Conferma e registra» (R42).
8. La partita diventa «Ritirato» e la scheda mostra «Consegnata» oppure «Molenda N kg».

**Ritiro dal deposito**
1. Da «Botti» («Ritiro») o dalla scheda «Conto deposito» del cliente («Registra un ritiro»).
2. Si scelgono cliente, botte e quantità (kg oppure litri); facoltativi «Data del ritiro», «Ora del ritiro», «Riferimento del documento» (per esempio il numero del DDT) e note.
3. «Registra il ritiro»: il sistema mostra «Ritiro di N kg registrato: saldo …».

**Annullare una consegna**
1. Sulla scheda della partita «Ritirato» l'ufficio preme «Annulla consegna» e conferma: la conferma dice che cosa succede agli addebiti e se la partita torna «Pronta» o resta «Ritirato» (R38, R41).
2. I movimenti delle botti della consegna vengono stornati; gli addebiti si riaprono se li aveva chiusi la consegna.
3. Il sistema conferma l'annullamento e dice se gli addebiti sono di nuovo aperti o restano chiusi (R40).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Restituzione immediata | Tutto l'olio meno la molenda si considera restituito alla consegna. Nessun movimento di botte per il cliente. |
| V2 | Olio in deposito, ritiro parziale o nullo | Il resto rimane nella botte a nome del cliente; si ritira dopo con il ritiro dal deposito. |
| V3 | La partita è già stata segnata «Ritirata» senza consegna | La consegna si registra lo stesso; la partita resta «Ritirato». Se l'olio non era ancora registrato, la molitura ne accetta ancora la prima registrazione, con il carico nella botte se è in deposito (vedi [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md)); dopo, l'olio non si cambia più. |
| V4 | Consegna o ritiro registrati giorni dopo | Si indica la data reale; oltre il termine SIAN serve il motivo (R15). |
| V5 | Ritiro con DDT di restituzione | Il DDT si prepara dal confezionamento citando il ritiro (vedi [UC-PRO-02](../prodotto/UC-PRO-02-ddt.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | La consegna si registra solo per una partita «Pronta» o «Ritirato» senza consegna. Altrimenti: «La consegna non è ammessa nello stato attuale della partita.» | Blocco |
| R2 | Una partita ha una sola consegna: «La consegna di questa partita è già registrata.» | Blocco |
| R3 | Solo le partite conto terzi hanno una consegna; quelle del conto proprio no. | Blocco |
| R4 | Registrano e annullano la consegna l'ufficio, l'Amministrazione e il Titolare. Molitura, Mulettista e sola lettura no. | Permesso |
| R5 | Se l'olio della partita ha una correzione in attesa della seconda conferma, la consegna è rifiutata finché la correzione non è confermata o annullata. | Blocco |
| R6 | Se il cliente ha punti di riconciliazione aperti di un tipo impostato su «Blocca la consegna», la consegna è rifiutata. Contano i punti di **tutte** le partite del cliente, non solo di questa. Oggi nessun tipo blocca. | Blocco · configurabile |
| R7 | Restituzione immediata: olio da restituire = olio prodotto − molenda. | Calcolo |
| R8 | In deposito: «Olio ritirato ora» proposto = olio prodotto − molenda; «In deposito» = olio prodotto − molenda − olio ritirato. | Calcolo |
| R9 | In deposito: molenda + olio ritirato non possono superare l'olio prodotto: «Il ritiro supera l'olio che resta dopo la molenda.» | Blocco |
| R10 | In deposito: molenda e ritiro escono dalla giacenza del cliente in quella botte, che deve bastare anche contando l'olio di altre sue partite: «Giacenza del cliente insufficiente nella botte: disponibili N.» | Blocco |
| R11 | La consegna chiude gli addebiti: dopo non cambiano più (vedi [UC-PAG-02](../pagamenti/UC-PAG-02-addebiti-partita.md)). | Automatico |
| R12 | Una partita «Pronta» diventa «Ritirato» con la consegna. | Automatico |
| R13 | «Da pagare in denaro» diventa il credito del cliente per la partita; con 0 non nasce un credito (vedi [UC-PAG-03](../pagamenti/UC-PAG-03-incassi-crediti.md)). | Automatico |
| R14 | «Data della consegna» vuota vuol dire adesso. La data non può essere futura, né prima della fine della molitura, né più vecchia di un anno. Lo stesso giorno della molitura, l'ora non va mai prima della fine della molitura. | Blocco |
| R15 | Una consegna o un ritiro datati oltre il termine SIAN (6 giorni; 7 con «Frantoio in zona senza banda larga») sono una registrazione tardiva: serve un motivo da 10 a 200 caratteri e resta l'avviso «Registrazione tardiva». | Conferma · configurabile |
| R16 | Con l'olio in deposito la consegna registra un ritiro dalla botte (T6 nel SIAN) e, con la molenda, lo scarico della molenda (T6) e il carico nella botte del frantoio (C4). Sono bozze da rivedere (vedi [UC-SIA-01](../sian/UC-SIA-01-bozze-dagli-eventi.md)). | Automatico |
| R17 | Alla restituzione immediata il sistema non prepara un DDT. | Automatico · decisa dall'integratore il 30/12/2026 |
| R18 | Una partita con consegna non torna «Pronta» con «Annulla ritiro»: «La partita ha una consegna registrata: annulla la consegna per riportarla a pronta.» | Blocco |
| R19 | «Annulla consegna» è rifiutato se al credito della consegna sono imputati incassi, anche acconti («Alla partita sono imputati 50,00 € di incassi, anche acconti: togli le imputazioni dal conto del cliente, poi annulla la consegna.»), se il frantoio ha già usato l'olio della molenda (giacenza insufficiente) o se una fattura elettronica comprende gli addebiti. | Blocco · cambiata il 29/12/2026 |
| R20 | «Annulla consegna» non cancella i movimenti delle botti: aggiunge movimenti opposti con il motivo «Annullamento consegna», riapre gli addebiti se li aveva chiusi la consegna (R22) e riporta la partita «Pronta». La registrazione della consegna invece si elimina: i suoi dati restano solo nel «Registro attività». | Automatico · cambiata il 29/12/2026 |
| R21 | Se la partita era stata segnata «Ritirata» prima della consegna, dopo l'annullamento resta «Ritirato» e torna il credito provvisorio del ritiro. | Automatico |
| R22 | L'annullamento riapre gli addebiti solo se li aveva chiusi la consegna. Se erano già chiusi prima, con «Chiudi addebiti», restano chiusi e li riapre solo un amministratore con «Riapri addebiti». | Automatico · cambiata il 29/12/2026 |
| R23 | «Segna ritirata» (dal tablet o dall'ufficio) cambia solo lo stato: non muove olio. Con l'olio in deposito l'olio resta nella botte a nome del cliente. | Automatico |
| R24 | «Segna ritirata» crea un credito provvisorio pari al totale degli addebiti della partita. | Automatico |
| R25 | Ritiro con saldo aperto, ufficio: prima di «Segna ritirata» vede quanto resta da incassare (questa partita, altre partite, acconti) e conferma con «Ritira comunque». Non è mai bloccato. | Conferma |
| R26 | Ritiro con saldo aperto, tablet: vede «Partita N: saldo da regolare in ufficio.» senza importi e l'ufficio riceve la notifica «Ritiro con saldo aperto». | Avviso · configurabile |
| R27 | Con «Ritiro con saldo aperto» su «Blocca il tablet», il tablet non può segnare ritirata: «Saldo da regolare in ufficio prima del ritiro.» | Blocco · configurabile |
| R28 | Il saldo aperto è quanto il cliente deve su tutte le sue partite, meno gli acconti non ancora imputati. | Calcolo |
| R29 | Ritiro dal deposito: si indicano i kg oppure i litri, non entrambi. I litri diventano kg con la «Densità dell'olio» delle «Impostazioni» (0,916 kg/L). | Calcolo |
| R30 | Ritiro dal deposito: non può superare la giacenza del cliente nella botte, né quel giorno né in qualunque momento successivo già registrato: «Giacenza insufficiente nella botte S1: disponibili N kg.» | Blocco |
| R31 | Ritiro dal deposito: un giorno passato senza ora si registra alle 23:59 di quel giorno; valgono i limiti di data di R14 e R15. | Calcolo |
| R32 | Il ritiro dal deposito lo registrano l'ufficio, l'Amministrazione e il Titolare. | Permesso |
| R33 | Un ritiro sbagliato si storna con un motivo (vedi [UC-OLI-03](UC-OLI-03-botti-giacenze.md)); il ritiro fatto con la consegna si corregge solo annullando la consegna. | Blocco |
| R34 | Un ritiro citato in un DDT emesso non si storna: «Il ritiro è in un DDT emesso: annulla prima il DDT.» | Blocco |
| R35 | Si può ritirare olio anche da una botte ritirata (fuori uso). | Automatico |
| R36 | Se il ritiro fatto con la consegna è in un DDT emesso, «Annulla consegna» è rifiutato con il numero e la data del DDT: «Il ritiro è nel DDT 12/2026 del 29/12/26: annulla prima il DDT in Confezionamento, poi la consegna.» Se il DDT non si riesce a leggere: «Il ritiro è in un DDT emesso: annulla prima il DDT.» | Blocco · cambiata il 29/12/2026 |
| R37 | Alla consegna gli acconti del cliente si imputano da soli al credito della partita (vedi [UC-PAG-03](../pagamenti/UC-PAG-03-incassi-crediti.md) R12). Per annullare quella consegna l'ufficio prima toglie l'imputazione con «Togli l'imputazione» nella scheda «Contabilità» del cliente; l'acconto torna disponibile. | Blocco · cambiata il 29/12/2026 |
| R38 | La conferma di «Annulla consegna» dice se gli addebiti si riaprono (R22). Per una partita consegnata quando era «Pronta», se li aveva chiusi la consegna: «I movimenti di botte della consegna vengono stornati, gli addebiti riaperti e la partita torna "pronta".» Se erano già chiusi prima: «I movimenti di botte della consegna vengono stornati e la partita torna "pronta"; gli addebiti, chiusi prima della consegna, restano chiusi.» Per una partita già ritirata prima della consegna vale R41. | Conferma · cambiata il 30/12/2026 |
| R39 | Una consegna o un ritiro dal deposito oltre il termine SIAN senza un motivo valido sono rifiutati con il termine in vigore: per la consegna «Registrazione oltre il termine di 6 giorni: indica il motivo (da 10 a 200 caratteri).», per il ritiro «Per una data di oltre 6 giorni fa serve il motivo (da 10 a 200 caratteri).». Con «Frantoio in zona senza banda larga» i giorni sono 7. | Blocco · configurabile · cambiata il 29/12/2026 |
| R40 | Dopo l'annullamento il sistema conferma «Consegna della partita n. 12 annullata» e dice che cosa è successo agli addebiti: «Gli addebiti chiusi dalla consegna sono di nuovo aperti.» oppure «Gli addebiti, chiusi prima della consegna, restano chiusi.» (R22). Se la partita resta ritirata (R21) la conferma è «Consegna della partita n. 12 annullata: la partita era già ritirata e resta ritirata». | Avviso · cambiata il 30/12/2026 |
| R41 | Se la partita era stata segnata «Ritirata» prima della consegna (R21), la conferma di «Annulla consegna» dice che resta ritirata. Se gli addebiti li aveva chiusi la consegna: «I movimenti di botte della consegna vengono stornati e gli addebiti riaperti; la partita, ritirata prima della consegna, resta ritirata.» Se erano già chiusi prima: «I movimenti di botte della consegna vengono stornati e la partita, ritirata prima della consegna, resta ritirata; gli addebiti, chiusi prima della consegna, restano chiusi.» | Conferma |
| R42 | Quando la consegna chiede di confermare degli avvisi, la pagina porta gli avvisi in vista, e «Conferma e registra» si attiva solo un attimo dopo (poco più di mezzo secondo): un doppio clic su «Registra la consegna» non basta a confermare avvisi non letti. | Blocco |

## Esempio
Olio prodotto 37,79 kg in deposito nella botte S1, molenda al 10 %.

| Voce | Calcolo | Risultato |
|---|---|---|
| Molenda | 37,79 × 10 % | 3,78 kg |
| «Olio ritirato ora» proposto | 37,79 − 3,78 | 34,01 kg |
| Il cliente ritira solo 10 kg | 37,79 − 3,78 − 10,00 | 24,01 kg «In deposito» |
| Ritiro di 40 kg | 3,78 + 40 > 37,79 | rifiutato (R9) |

## Che cosa resta registrato
- La consegna: modo di pagamento, olio prodotto, molenda calcolata e applicata, olio restituito, olio in deposito, importi, data, chi l'ha registrata, motivo di un ritardo. Se la consegna si annulla, questi dati restano solo nel «Registro attività» (R20).
- I movimenti delle botti (ritiro, molenda), mai cancellati: un annullamento aggiunge i movimenti opposti.
- Nel «Registro attività»: «Consegna dell'olio registrata» e «Consegna dell'olio annullata», con avvisi confermati e motivi.
- L'estratto del «Conto deposito» del cliente.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Ritiro con saldo aperto» (Regole amministrative › Crediti e incassi) | «Solo avviso» | R26, R27 |
| Punti di riconciliazione su «Blocca la consegna» (Regole amministrative › Crediti e incassi) | nessuno | R6 |
| «Frantoio in zona senza banda larga» (Regole amministrative › Giacenze) | No | Termine di 6 o 7 giorni (R15) |
| «La molenda va sempre in una botte del frantoio» (Regole amministrative › Giacenze) | Sì | Vedi [UC-OLI-02](UC-OLI-02-molenda.md) |

## Casi d'uso collegati
- [UC-OLI-02 · Pagare la molitura in olio](UC-OLI-02-molenda.md): il pagamento in olio alla consegna.
- [UC-OLI-03 · Gestire botti e giacenze](UC-OLI-03-botti-giacenze.md): deposito, storni, estratto.
- [UC-MOL-04 · Registrare la molitura](../molitura/UC-MOL-04-registrare-molitura.md): la destinazione dell'olio si sceglie lì.
- [UC-PAG-03 · Registrare incassi e crediti](../pagamenti/UC-PAG-03-incassi-crediti.md): il credito nato dalla consegna.
- [UC-PRO-02 · Emettere un DDT](../prodotto/UC-PRO-02-ddt.md): DDT dei ritiri dal deposito.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quando il cliente porta via l'olio, l'ufficio registra sempre la «Consegna», o capita che si usi solo «Segna ritirata»? | Ufficio, Molitura | Con «Segna ritirata» l'olio in deposito resta nella botte a nome del cliente e la partita risulta ritirata (R23). |
| D2 | Un punto di riconciliazione aperto deve bloccare tutte le consegne del cliente o solo quella della partita a cui si riferisce? | Titolare, Amministrazione | Oggi blocca tutte le partite del cliente (R6), mentre il messaggio parla di «questa partita». |
| D3 | Il programma ora fa così: annullando una consegna, gli addebiti chiusi a mano prima della consegna restano chiusi e li riapre solo un amministratore (R22). Va bene? | Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 40 del piano di ripresa): il titolare può cambiarla. Prima si riaprivano sempre. Per le consegne registrate prima di questa modifica il sistema non sa chi aveva chiuso gli addebiti e non li riapre. |
| D4 | Una consegna o un ritiro registrati fino a un anno dopo, con un motivo, vanno bene, o volete un limite più stretto? | Titolare, Amministrazione | Oggi il limite è un anno (R14, R15). |
| D5 | Per le restituzioni immediate vi serve un DDT? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 8 del piano di ripresa): il titolare può cambiarla. Oggi non si prepara (R17). |
| D6 | I ritiri dal deposito li pesate in kg o li misurate in litri? | Ufficio | I litri si convertono con 0,916 kg/L (R29): i kg sono l'unità del SIAN. |
| D7 | «Annulla consegna» deve poterlo fare tutto l'ufficio, o solo l'Amministrazione? | Titolare | Oggi lo fa tutto l'ufficio (R4). |
| D8 | Va bene che, per annullare una consegna con un acconto imputato, si debba prima togliere l'imputazione? | Ufficio, Amministrazione | Gli acconti ora si imputano da soli alla consegna (R37); il messaggio di rifiuto ora dice di togliere le imputazioni dal conto del cliente (R19). |

<!-- tecnico -->
## Riferimenti tecnici
- Consegna e annullamento: `services/molenda.py` (`plan`, `preview`, `record`, `undo` che restituisce anche se ha riaperto gli addebiti, `status_after_undo` che `undo` segue per lo stato di arrivo, `delivery_moment`, `_check_deliverable`, `_movements`; `undo` chiama `stock.refuse_in_ddt` su ogni `return_bulk` prima di `stock.reverse_all`, e `pricing.reopen` solo con `OilSettlement.charges_closed_by_delivery`, migrazione `0140_delivery_closed_the_charges`, `db_default=False`); viste `views/molenda.py` (`GET queue-tickets/{id}/delivery/preview/`, `POST queue-tickets/{id}/delivery/`, `POST .../delivery/undo/` con `charges_reopened` e `charges_closed`, cioè `charges_closed_at` della partita riletta dopo la riapertura, 20881c21; `settlement_data` con `charges_closed_by_delivery`, 7d9e3289; `QueueTicketSerializer.get_settlement` con `charges_closed_by_delivery`, e279c879, e `status_after_undo`, 02b59f10, `serializers.py:500-503`), solo STAFF. Codici: `delivery_not_allowed`, `already_delivered`, `own_partita_not_supported`, `correction_pending`, `reconciliation_open`, `invalid_withdrawal`, `stock_negative`, `late_reason_required`, `invalid_date` (data malformata, oltre un anno o prima della fine della molitura), `date_in_future` (data futura, da 6e8c1216; prima `invalid_date`), `credit_has_payments`, `charges_invoiced`.
- Blocchi di riconciliazione: `services/reconciliation.delivery_blockers` filtra per `customer_id`, non per partita; politica `AdminPolicy.reconciliation_item_policies` (default `{}`).
- Date: `services/stock.registration_moment` (`MAX_BACK_DAYS = 365`, `LATE_DAYS = 6` come ripiego; 400 `date_in_future` per il futuro, `invalid_date` oltre un anno o prima di `not_before`), tradotti in `molenda.errors` e `stock.errors` (`date_in_future` da 6e8c1216); termine da `registration_days` (soglie `SIAN_REG_DAYS`, `SIAN_REG_DAYS_NO_BROADBAND`, politica `sian_no_broadband`).
- Ritiro con saldo aperto: `services/credits.pickup_check`, `pickup_warnings` (politica `pickup_open_balance_policy`, `block_tablet` → 409 `open_balance` per i non STAFF), chiamato da `views/queue.py` set-status; UI `features/credits/usePickupGuard.jsx`. Credito provvisorio: `credits.on_collected`; definitivo: `credits.on_delivered`.
- Ritiro dal deposito: `services/stock.withdraw` (`return_bulk`), vista `POST /api/v1/stock/withdrawals/` (STAFF); DDT: `refuse_in_ddt` (409 `movement_in_ddt` con `movement_id`, `note_id`), anche su `delivery/undo`.
- Acconti alla consegna (R37): `services/credits.on_delivered` → `_allocate_advances`; l'annullamento passa da `credits.on_delivery_undone` (409 `credit_has_payments` con `credit_id` e `allocated`); imputazione tolta da `CustomerAccountPanel.jsx` (`DELETE /payments/{id}/allocations/{id}/`).
- Rifiuti dell'annullamento (R19, R36, ecb09323): `DeliveryButton.jsx` `undoRefusalText`: `credit_has_payments` → `molenda.undo_refused.credit_has_payments` con `allocated`; `movement_in_ddt` con `note_id` → legge `GET /delivery-notes/{id}/` e mostra `molenda.undo_refused.movement_in_ddt` (`label`, `issued_on`), altrimenti `stock.errors.movement_in_ddt`. La chiave `molenda.errors.credit_has_payments` non esiste più.
- Conferma dell'annullamento (R38, R41; 0a2735ca, d94742ae, 935b2452, fd1076de): `DeliveryButton.jsx` `undoConfirmKey(settlement)` (righe 20-25) sceglie `molenda.undo_confirm_reopen` o `undo_confirm_keep` (`locales/it/molenda.json:106-107`) secondo `settlement.charges_closed_by_delivery`, con il suffisso `_collected` (`:110-112`) quando `settlement.status_after_undo` è `collected` (R41). `molenda.undo_confirm` (`:66`) e `undo_confirm_collected` restano per una partita senza `charges_closed_by_delivery`. `undo_confirm_open` non c'è più (fd1076de): con una consegna registrata gli addebiti sono sempre chiusi, perché `pricing.reopen` rifiuta 409 `has_delivery`.
- Messaggio dopo l'annullamento (R40; d94742ae, 66f367e0, 85fa86fc, fd1076de): `undoneChargesKey(answer)` (`DeliveryButton.jsx:29-33`) legge solo la risposta di `delivery/undo/`: `charges_reopened` vero → `molenda.undone_charges_reopened`; falso → `molenda.undone_charges_kept`, tranne con `charges_closed` falso (nessuna frase). Il titolo è `molenda.undone` o `molenda.undone_collected` secondo lo `status` della risposta.
- Prima registrazione dell'olio dopo il ritiro (V3, eb1d5197): `compliance.oil_edit_allowed` rifiuta `oil_locked` su una partita `collected` solo se l'olio c'è già (`_has_oil`); `queue.record_oil` chiama `stock.on_oil_recorded` anche per `collected`.
- Guardia `collected → completed` con consegna: `services/queue.transition` e `allowed_transitions`.
- SIAN: `sian_hooks.on_delivery`, `on_delivery_undone`; codici in `services/sian/sources.py` (`return_bulk` e `molenda_unload` → T6, `molenda_load` → C4, molenda senza botte → C4 con `settlement_key`).
- UI: `features/molenda/DeliveryButton.jsx` (conferma di R38 e R41), `DeliveryModal.jsx` (namespace `molenda`; da 4c8d4c74 il 409 `confirmation_required` passa da `useConfirmation` (`src/ui/useConfirmation.jsx`, `CONFIRM_ARM_MS = 600`): `confirmation.ask` mostra gli avvisi in `ConfirmationNotice` (`delivery-confirmation`), che prende il focus e si porta in vista, e `delivery-confirm` («Conferma e registra», `molenda.confirm_anyway`) resta disattivato finché la conferma non è `armed` (R42); `deliveryErrorText` usa `molenda.errors.late_reason_required_term` se il rifiuto porta `term_days`, come fa da 7d9e3289: `stock.clean_reason` aggiunge `days` e `term_days` al 400 `late_reason_required` di `registration_moment`); `features/stock/StockOperationFlyout.jsx` (termine SIAN da `useSianTerm`), `CustomerStockPanel.jsx`; testo del ritardo `stock.errors.late_reason_required` con `{{term}}`, che `stockFormat.codeValues` prende da `term_days` del corpo d'errore e altrimenti da `LATE_DAYS = 6`.
- Test: `apps/backend/oilmill/tests/test_molenda.py`, `test_stock.py`, `test_stock_policy.py`; E2E `tests/e2e/molenda.spec.js`, `stock.spec.js`.
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §4.3 (F6+ADM-2), `docs/specs/fase-2-funzioni-competitor.md` F6, `docs/specs/fase-2-pagamenti-e-limiti.md` §2.8. DDT delle restituzioni T0A: scelta provvisoria 8 di `docs/piano-ripresa.md` §4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R14, R15, R31, R39 | La specifica §4.3 ammette un ritiro al massimo 6 giorni indietro (400 `invalid_date`); il codice arriva a un anno con un motivo (decisione del 19/11/2026). Il messaggio `stock.errors.late_reason_required` dice sempre «oltre 6 giorni», anche quando il termine è 7 (`sian_no_broadband`). **In parte risolta in d9048dd il 29/12/2026**: il modulo chiede il motivo con il termine in vigore (`useSianTerm`) e il messaggio ha `{{term}}`, ma il rifiuto del server non porta `term_days` (`clean_reason`, `services/stock.py:163-170`), quindi se compare dice ancora «oltre 6 giorni». Resta anche la specifica. Verificata a b5c45255: il server non porta ancora `term_days`, quindi anche il testo con il termine della consegna (`molenda.errors.late_reason_required_term`, 0a2735ca) non compare mai. **In parte risolta in 7d9e3289 il 29/12/2026**: il rifiuto porta `days` e `term_days`, e i messaggi della consegna e del ritiro dicono il termine in vigore (R39); resta la specifica §4.3 (6 giorni, 400 `invalid_date`). | Aggiornare la specifica; usare `{{days}}` nel messaggio, come già fa `stock.form.late_help`. D4. |
| X2 | R6 | `delivery_blockers` blocca per cliente; il messaggio `molenda.errors.reconciliation_open` dice «su questa partita». | Filtrare per partita oppure correggere il messaggio, secondo D2. |
| X3 | R22 | Punto aperto di `piano-ripresa.md` §6: `undo` chiama `pricing.reopen` se `charges_closed_at` è valorizzato, anche se gli addebiti erano chiusi prima della consegna; quel momento non è tracciato. **Risolta in 8fa3114 il 29/12/2026** (`charges_closed_by_delivery`). Le consegne registrate prima della migrazione 0140 hanno il campo a `false`: il loro annullamento non riapre gli addebiti. | Salvare nella consegna se gli addebiti erano già chiusi e riaprirli solo se li ha chiusi la consegna. D3. |
| X4 | R21 | La conferma `molenda.undo_confirm` dice sempre che la partita «torna "pronta"», anche quando resta «Ritirato» (`collected_before`). La specifica F6 prevede sempre il ritorno a `completed`. Verificata a 57dd78b2: anche i due testi di R38 (`undo_confirm_reopen`, `undo_confirm_keep`) dicono «la partita torna "pronta"». **In parte risolta in 02b59f10 il 30/12/2026**: la partita porta `settlement.status_after_undo` (`collected` o `completed`, con la regola che segue l'annullamento), ma la conferma non lo legge (`undoConfirmKey`, `DeliveryButton.jsx:19-24`): i suoi tre testi dicono ancora «la partita torna "pronta"». Dopo l'annullamento il messaggio dice invece che la partita resta ritirata (R40). **Risolta in 935b2452 il 30/12/2026** (R41): la conferma legge `status_after_undo` e, per una partita ritirata prima della consegna, dice che resta ritirata (`undo_confirm_reopen_collected`, `undo_confirm_keep_collected`). Verificata nell'interfaccia a e6775296 (`DeliveryButton.jsx:20-25`). Resta da aggiornare la specifica F6, che dice ancora che la partita torna sempre «pronta» (`docs/specs/fase-2-funzioni-competitor.md:619`, `:702`). | Testo della conferma condizionato a `collected_before`. |
| X5 | R23 | `Segna ritirata` su una partita T0B non avvisa che l'olio resta in deposito e non propone la consegna. | Avviso o proposta della consegna per le partite T0B, secondo D1. |
| X6 | R36, R34 | Trovata nella verifica del 28/12/2026. `molenda.undo` storna i movimenti con `stock.reverse_all` (`services/molenda.py:642`), che non chiama `_refuse_in_ddt` (lo fa solo `stock.reverse`, `services/stock.py:751-752`); `delivery_notes.bulk_candidates` (`services/delivery_notes.py:656-663`) offre al DDT anche il `return_bulk` di una consegna. Un DDT emesso resta così valido per olio tornato in deposito. **Risolta in cc653df il 29/12/2026.** | Rifiutare l'annullamento con 409 `movement_in_ddt` se un `return_bulk` della consegna è in un DDT emesso, come per lo storno di un ritiro. |
| X7 | R37, R19 | Trovata nell'aggiornamento del 29/12/2026. Con un acconto imputato da solo alla consegna (cee83a4) l'annullamento risponde 409 `credit_has_payments` e la pagina mostra `molenda.errors.credit_has_payments` («… annullali prima»): l'ufficio legge di stornare gli incassi, mentre basta togliere l'imputazione. **Risolta in ecb09323 il 29/12/2026** (R19): il rifiuto dice l'importo imputato e di togliere le imputazioni dal conto del cliente. | Un testo che proponga «Togli l'imputazione» quando le imputazioni sono acconti, secondo D8. |
| X8 | R20, R22 | Trovata nell'aggiornamento del 29/12/2026. La conferma di «Annulla consegna» (`molenda.undo_confirm`, `locales/it/molenda.json:66`) dice sempre che «gli addebiti» vengono «riaperti», mentre da 8fa3114 si riaprono solo se li aveva chiusi la consegna (R22): l'ufficio legge che potrà correggere addebiti che invece restano chiusi. **Risolta in ecb09323 e 0a2735ca il 29/12/2026** (R38): la conferma parla solo degli addebiti chiusi da questa consegna. I due testi condizionati che 0a2735ca aggiunge non compaiono mai, perché il server non manda `charges_closed_by_delivery` (`DeliveryButton.jsx:118`). **Risolta in 7d9e3289 e e279c879 il 29/12/2026** anche per i due testi: la consegna e la partita portano `charges_closed_by_delivery`, e la conferma dice se gli addebiti si riaprono (R38). | Testo della conferma che non prometta la riapertura, o condizionato a `charges_closed_by_delivery` (oggi non esposto dalla vista della consegna). |
