---
id: UC-OLI-03
titolo: Gestire botti e giacenze
area: Olio (ritiro, molenda, botti, autoconsumo)
attori: [Ufficio, Molitura, Amministrazione]
revisori: [Ufficio, Molitura, Titolare]
stato: da revisionare
versione: 4
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-OLI-03 · Gestire botti e giacenze

## In breve
Ogni botte del frantoio contiene olio di uno o più proprietari: i clienti (olio in deposito) e il frantoio (molenda, conto proprio). Il gestionale registra ogni entrata e uscita come **movimento**, sa quanto olio ha ogni proprietario in ogni botte e non lascia mai andare una giacenza sotto zero. I movimenti non si cancellano: un errore si **storna** con un motivo. Da qui escono l'estratto del «Conto deposito» del cliente e le registrazioni SIAN delle botti.

## Chi lo fa e quando
- **Molitura** (tablet): a fine molitura sceglie se l'olio va in deposito e in quale botte, senza vedere i proprietari.
- **Ufficio**: crea le botti, registra ritiri e travasi, consulta giacenze ed estratti.
- **Amministrazione e Titolare**: perdite, giacenze iniziali e storni (oppure anche l'ufficio, se le regole lo permettono); ritirano dall'uso una botte.
- Tutta la campagna; le giacenze iniziali all'avvio del registro.

## Prima di iniziare
- Le botti sono create in «Botti e serbatoi» con codice, capacità in litri e, per il SIAN, il codice del recipiente.
- Per l'olio in deposito: il cliente e la molitura (vedi [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md)).

## Come si svolge
1. **Nuova botte**: in «Botti e serbatoi» si preme «Nuova botte», si scrivono «Codice botte», «Codice SIAN del recipiente», «Nome», «Capacità» (litri), la capacità in kg per il SIAN, «Materiale», «Posizione», «Stato» e si preme «Salva botte».
2. **Olio in deposito**: al completamento della molitura si sceglie «In deposito» e la botte; l'olio entra a nome del cliente.
3. **Ritiro, travaso, perdita, giacenza iniziale**: dai pulsanti «Ritiro», «Travaso», «Perdita», «Giacenza iniziale» della pagina; si scelgono botte, proprietario, kg e motivo. Per la giacenza iniziale si indica anche la «Categoria nel registro».
4. **Dettagli della botte**: giacenza per proprietario, movimenti con il saldo, dieci per pagina, avvisi; nell'elenco ogni botte nomina al massimo tre proprietari, poi «e altri N», e tutti si vedono passandoci sopra o nei dettagli; da qui «Storna» un movimento e «Ritira la botte» / «Rimetti in uso».
5. **Conto deposito del cliente**: nella scheda del cliente, l'estratto della campagna con saldo per botte e totali.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Botte con olio di più clienti | Avviso, oppure blocco secondo le regole (R16). |
| V2 | Olio biologico o DOP/IGP in una botte con olio diverso | Conferma, oppure solo avviso (R17); la botte resta con la sola qualifica comune («Miscela»). |
| V3 | Cambio di botte dopo il completamento | Si cambia la destinazione dalla scheda della partita (R19). |
| V4 | Dati del gestionale precedente con giacenze negative | Restano come sono, con il segno «Giacenza negativa». |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Creano botti l'ufficio, l'Amministrazione e il Titolare. La pagina «Botti e serbatoi» non la vedono Molitura, Mulettista e sola lettura. | Permesso |
| R2 | Dall'interfaccia una botte si crea, si ritira e si rimette in uso. Dopo la creazione si cambia solo la capacità in kg per il SIAN (ufficio e amministratori, dalla tabella delle botti): nome, capacità in litri, stato e codici no. | Blocco |
| R3 | Lo «Stato» della botte («Disponibile», «In uso», «Manutenzione», «Piena») è solo un'indicazione: il sistema non lo aggiorna e accetta carichi anche in una botte «Manutenzione» o «Piena». | Avviso |
| R4 | Un carico che supera lo spazio libero in litri è rifiutato: «La botte non ha posto: liberi N L.» | Blocco |
| R5 | I litri di un movimento sono kg ÷ densità: quella della molitura, altrimenti quella delle «Impostazioni» (0,916 kg/L). | Calcolo |
| R6 | La capacità in kg serve al registro SIAN e al cartello della botte; non viene controllata. | Automatico |
| R7 | Ogni kg in botte ha un proprietario: un cliente o il frantoio. La giacenza di un proprietario in una botte non va mai sotto zero, in nessun momento dalla data del movimento in poi: «Giacenza insufficiente nella botte S1: disponibili N kg.» | Blocco |
| R8 | I movimenti non si modificano né si eliminano: «I movimenti non si modificano né si eliminano: si stornano.» | Blocco |
| R9 | Uno storno aggiunge il movimento opposto con un «Motivo dello storno» da 10 a 200 caratteri; il movimento originale resta, segnato «Stornato». | Registro |
| R10 | Stornano i movimenti le persone di «Possono rettificare» (inizialmente solo Amministrazione e Titolare). | Permesso · configurabile |
| R11 | Non si storna uno storno, né un movimento già stornato. | Blocco |
| R12 | I movimenti nati da un'altra operazione si correggono da quella: carico della molitura → cambio della destinazione; consegna → «Annulla consegna»; correzione dell'olio → nuova correzione; confezionamento → storno del lotto; svuotamento del confezionato → storno dello svuotamento; conto proprio, acquisti e vendite di sfuso → riapertura o annullamento dell'operazione. | Blocco |
| R13 | Travaso: due botti diverse, stesso proprietario, «Motivo» da 10 a 200 caratteri; la data reale è facoltativa, con le regole del ritiro ([UC-OLI-01](UC-OLI-01-consegnare-olio.md) R14-R15). Lo registrano ufficio e amministratori. | Blocco |
| R14 | Lo storno di un travaso storna insieme l'uscita e l'entrata. | Automatico |
| R15 | Un travaso verso una botte ritirata è rifiutato; da una botte ritirata è ammesso. | Blocco |
| R16 | Carico in una botte con olio di un altro proprietario (il frantoio conta come proprietario): con «Avvisa» resta l'avviso «La botte contiene olio di più proprietari.»; con «Blocca» è rifiutato a chi non ha già olio in quella botte. | Avviso · configurabile |
| R17 | Carico di olio di provenienza diversa (biologico, DOP/IGP o convenzionale): con «Chiedi conferma» serve la conferma; con «Avvisa soltanto» basta l'avviso. | Conferma · configurabile |
| R18 | Al completamento della molitura la conferma di R17 non si può dare: si sceglie un'altra botte, oppure si completa con «Restituzione immediata» e si cambia poi la destinazione dalla scheda, dove si conferma. | Blocco |
| R19 | La destinazione si cambia solo per una partita «Pronta» senza consegna e senza correzione dell'olio in attesa. Da restituzione a deposito carica l'olio; da deposito a restituzione lo storna («Destinazione cambiata»); un'altra botte storna e ricarica. La cambiano ufficio, amministratori e Molitura. | Blocco |
| R20 | La destinazione proposta al completamento è «Destinazione predefinita», inizialmente «Restituzione immediata (T0A)». | Automatico · configurabile |
| R21 | Se la molitura si riapre (quando è ancora permesso, vedi [UC-MOL-05](../molitura/UC-MOL-05-correggere-olio.md)), il carico in deposito si storna con il motivo «Molitura riaperta». | Automatico |
| R22 | Una correzione dell'olio di una partita in deposito aggiunge un movimento di correzione della differenza. Se il cliente ha già ritirato troppo, la correzione è rifiutata. | Automatico |
| R23 | Perdita: «Motivo» obbligatorio da 10 a 200 caratteri, data reale facoltativa. La registrano le persone di «Possono rettificare». Nel SIAN è TP1 per l'olio di un cliente, SP per quello del frantoio. | Permesso · configurabile |
| R24 | Giacenza iniziale: proprietario (frantoio o cliente), kg, litri facoltativi, «Motivo» obbligatorio. La registrano le persone di «Possono rettificare». Non entra nelle registrazioni SIAN. | Permesso · configurabile |
| R25 | La giacenza iniziale prende la data e l'ora in cui si registra: non si può indicare una data. La «Categoria nel registro» si sceglie tra «Extra vergine», «Vergine» e «Lampante», quella che il registro SIAN aveva per quell'olio; se non la si indica resta «In attesa di classificazione». | Calcolo · cambiata il 29/12/2026 |
| R26 | «Ritira la botte» (fuori uso) e «Rimetti in uso» li fanno solo Amministrazione e Titolare. Una botte ritirata non riceve olio; quello che contiene si può ritirare o travasare. Il tablet non la vede. | Permesso |
| R27 | Una botte con movimenti non si elimina: «La botte ha movimenti registrati (tracciabilità dell'olio): non si può eliminare, si ritira.» | Blocco |
| R28 | Estratto del «Conto deposito»: per campagna, i movimenti con il saldo della botte dopo ciascuno e i totali «Giacenza iniziale», «Caricato», «Travasi (netto)», «Molenda», «Ritirato», «Confezionato», «Perdite», «Rettifiche», «Saldo». Uno storno conta nel totale del movimento che storna. | Calcolo |
| R29 | I movimenti del conto proprio hanno un nome in italiano: «Carico da molitura conto proprio», «Carico da acquisto di olio», «Scarico per olio ceduto al frantoio», «Scarico per vendita di sfuso». Nei «Movimenti recenti» la molitura conto proprio sta sotto il filtro «Moliture», lo «Svuotamento di confezionato» sotto «Confezionamento», acquisti e vendite sotto «Conto proprio». | Calcolo · cambiata il 29/12/2026 |
| R30 | Una botte si può dedicare all'olio dei clienti, del frantoio o di tutti, ma solo fuori dall'interfaccia. L'unico controllo riguarda l'olio del frantoio che entra in una botte dei clienti: all'acquisto di olio sfuso serve una conferma; alla molitura conto proprio resta solo l'avviso «La botte scelta è riservata all'olio dei clienti.» | Avviso |
| R31 | Ogni movimento entra nel «Registro attività» e, quando serve, prepara la bozza SIAN (ritiro T6, travaso T12 o T16 per i clienti, M1 o M2 per il frantoio, perdita, molenda). | Registro |
| R32 | Nella «Nuova botte» «Codice botte», «Nome» e «Capacità» sono obbligatori: senza, «Salva botte» non registra nulla e sotto il campo vuoto compare «Campo obbligatorio.». Un campo che il sistema rifiuta mostra il motivo sotto quel campo. | Blocco · cambiata il 29/12/2026 |
| R33 | Nei dettagli della botte un movimento nato da un'altra operazione non ha «Storna»: dice come si corregge, per esempio «Si corregge riaprendo la molitura», «Si corregge annullando l'acquisto di olio», «Si corregge annullando la vendita di sfuso» (vedi R12). | Avviso · cambiata il 29/12/2026 |
| R34 | Quando un travaso o un cambio di destinazione chiede di confermare degli avvisi (per esempio la provenienza diversa, R17), gli avvisi vengono portati in vista e il pulsante di conferma, «Conferma e registra» o «Conferma e cambia», si attiva solo un attimo dopo (poco più di mezzo secondo). Il tasto Invio non li conferma: un doppio clic su «Registra il travaso» o su «Cambia destinazione» non basta a confermare avvisi non letti. | Blocco |

## Esempio
Botte S1 da 1.000 L. Il cliente n. 123 ha 500,00 kg; il frantoio 0.

| Operazione | Esito |
|---|---|
| Ritiro di 501,00 kg del cliente n. 123 | rifiutato: «disponibili 500,00 kg» (R7) |
| Ritiro di 10,00 kg | saldo 490,00 kg |
| Storno del ritiro, motivo «quantità errata» (16 caratteri) | saldo di nuovo 500,00 kg (R9) |
| Carico di molitura del cliente n. 456, 450 kg con densità 0,916 | 450 ÷ 0,916 = 491,27 L; i 500 kg presenti occupano 545,85 L e restano 454,15 L liberi: rifiutato, «La botte non ha posto: liberi 454,15 L.» (R4, R5) |
| Carico di molitura del cliente n. 456, 400 kg | 436,68 L: accettato, con l'avviso «La botte contiene olio di più proprietari.» (R16) |

## Che cosa resta registrato
- Ogni movimento: botte, proprietario (numero del cliente), kg, litri, densità, partita, motivo, riferimento del documento, data reale, chi l'ha registrato; lo storno collegato.
- Nel «Registro attività»: botte creata o modificata, movimento registrato, cambio di destinazione, regole cambiate.
- La qualifica della botte dopo una miscela (biologico, DOP/IGP).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Destinazione predefinita» (Regole amministrative › Giacenze) | «Restituzione immediata (T0A)» | R20 |
| «Botti con più proprietari» (Regole amministrative › Giacenze) | «Avvisa» | R16 |
| «Botti con olio di provenienza diversa (BIO, DOP/IGP)» (Regole amministrative › Giacenze) | «Chiedi conferma» | R17, R18 |
| «Possono rettificare» (Regole amministrative › Giacenze) | «Solo gli amministratori» | R10, R23, R24 |
| «Densità dell'olio» (Impostazioni › Molitura e tempi attesi) | 0,916 kg/L | R5 |

## Casi d'uso collegati
- [UC-OLI-01 · Consegnare l'olio al cliente](UC-OLI-01-consegnare-olio.md): consegna e ritiri dal deposito.
- [UC-MOL-04 · Registrare la molitura](../molitura/UC-MOL-04-registrare-molitura.md): la destinazione al completamento.
- [UC-QUA-03 · Lotti e cartello della botte](../qualita/UC-QUA-03-lotti-cartello-botte.md): il cartello e la qualifica della botte.
- [UC-PRO-01 · Confezionare l'olio](../prodotto/UC-PRO-01-confezionamento.md): lo scarico per confezionamento.
- [UC-SIA-01 · Preparare le registrazioni SIAN](../sian/UC-SIA-01-bozze-dagli-eventi.md): le registrazioni delle botti.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Vi serve cambiare capacità in litri, nome o stato di una botte già creata? | Ufficio, Titolare | Oggi dall'interfaccia si cambia solo la capacità in kg per il SIAN (R2). |
| D2 | Una botte «Manutenzione» o «Piena» deve rifiutare i carichi? | Molitura, Titolare | Oggi lo stato è solo un'etichetta (R3). |
| D3 | La giacenza iniziale va datata all'avvio del registro (per esempio il 1/7)? Il programma ora chiede la «Categoria nel registro», che resta «In attesa di classificazione» se non la si indica (R25): va bene? | Amministrazione | Oggi prende la data in cui si scrive (R25); prima la categoria non si chiedeva. |
| D4 | Mettete nella stessa botte l'olio di più clienti? | Titolare, Molitura | Oggi è solo un avviso (R16). |
| D5 | Avete botti riservate all'olio del frantoio o dei clienti? | Titolare | La scelta non è nell'interfaccia e controlla un solo caso (R30). |
| D6 | Chi deve poter stornare movimenti e registrare perdite: solo l'Amministrazione o anche l'ufficio? | Titolare | Oggi solo gli amministratori (R10). |
| D7 | Il pulsante «Ritira la botte» (metterla fuori uso) si confonde con il ritiro dell'olio? | Ufficio | La stessa parola indica due cose diverse. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio unico dei movimenti: `services/stock.py` (`_move` con i controlli in ordine: `tank_retired`, quantità, `stock_negative` con `available_since`, `tank_capacity_exceeded` su `capacity_liters`, `tank_multiple_owners`, `tank_mixed_origin`/`confirmation_required`; `reverse`, `use_source_action` con `SOURCE_ACTIONS`, `transfer`, `record_loss`, `opening_balance` senza `occurred_on`, `change_destination`, `on_milling_completed` con `acknowledge=None`, `statement`, `tank_summaries`).
- Botti: `services/tanks.py` (`create_tank`, `update_tank`, `delete_tank`; audit `tank.created|updated|deleted`); `views/tanks.py` (`StorageTankViewSet` STAFF, tablet in lettura con `TabletTankSerializer`; `retired_at` solo ADMINS con `fields_require`; `TankMovementViewSet` 405 `movement_immutable`, `reverse` con `policy_roles("stock_adjustment_roles")`).
- Viste del deposito: `views/stock.py` (`stock/withdrawals/` e `stock/transfers/` STAFF; `stock/losses/` e `stock/opening-balances/` con `stock_adjustment_roles`; `customers/{id}/stock-statement/`; `milling-batches/{id}/destination/` QUEUE_OPERATORS; `admin-policy/stock/`).
- `StorageTank.status` non è letto da `services/stock.py`; `capacity_kg` solo da `services/quality_tanks.py` e dal registro SIAN; `reserved_for` solo in `services/purchases.py` e `services/bulk_oil.py` (`tank_reserved_mismatch`, solo `RESERVED_THIRD_PARTY`).
- UI: `pages/TanksPage.jsx` (solo creazione, `emptyTankForm` senza `reserved_for`; campi obbligatori e rifiuti per campo, d9048dd), `features/stock/TankDetailFlyout.jsx` (storno con `stock.adjust`, ritiro della botte con `stock.admin`), `StockOperationFlyout.jsx` (giacenza iniziale con `category` tra `OPENING_CATEGORIES`, 8ca60cb; da 4c8d4c74 il 409 `confirmation_required` del travaso passa da `useConfirmation` (`src/ui/useConfirmation.jsx`, `CONFIRM_ARM_MS = 600`): gli avvisi in `ConfirmationNotice` (`stock-transfer-confirmation`) con il focus, il pulsante «Conferma e registra» (`stock.form.save_confirm`) disattivato finché la conferma non è `armed`, e Invio che con una domanda aperta non invia nulla (`guardSubmit`); R34), `DestinationBadge.jsx` (cambio di destinazione dalla scheda della coda, stessa guardia su «Conferma e cambia», `stock.destination.save_confirm`, `stock-destination-confirmation`), `CustomerStockPanel.jsx`, `stockFormat.js` (`KIND_GROUPS` con `own_account`, `own_milling_load` tra `milling`, `emptying_load` tra `bottling`; `kindGroup` → `adjustments` per i tipi non elencati, e266c0a).
- Etichette `stock.kinds.own_milling_load`, `purchase_load`, `sold_to_mill_unload`, `sale_unload` e `stock.source_action.reopen_milling`, `void_oil_purchase`, `void_bulk_sale` in `locales/it/stock.json` (e266c0a); filtro `tanks.chip_own_account`.
- Test: `apps/backend/oilmill/tests/test_stock.py`, `test_tanks_api.py`, `test_destination.py`, `test_stock_policy.py`; E2E `tests/e2e/stock.spec.js`, `tanks.spec.js`.
- Specifica: `docs/specs/amministrazione-sian-pacchetti.md` §4 (F6+ADM-2).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R29 | Mancano le etichette italiane e inglesi di quattro tipi di movimento e di tre azioni di correzione; `KIND_GROUPS` li mette tra le «Rettifiche». **Risolta in e266c0a il 29/12/2026** (R29, R33). | Aggiungere le chiavi e un gruppo «Conto proprio» in `KIND_GROUPS`. |
| X2 | R2, R30 | Il server accetta il PATCH di una botte (nome, capacità, stato, `reserved_for`), ma la UI non ha un modulo di modifica: cambia solo `capacity_kg` (`features/sian/TankCapacityKg.jsx`, `sian.edit`). La capacità in litri si potrebbe abbassare sotto il contenuto: `services/tanks.update_tank` non controlla nulla. | Modulo di modifica con controllo della capacità sul contenuto, secondo D1 e D5. |
| X3 | R3 | Gli stati «Manutenzione» e «Piena» non hanno effetto; la specifica non li cita. | Rifiutare o confermare i carichi su queste botti, secondo D2. |
| X4 | R25 | La giacenza iniziale non ha data né categoria nella UI (il servizio accetta `category`). **In parte risolta in 8ca60cb il 29/12/2026**: il modulo chiede la categoria; resta la data (`opening_balance` senza `occurred_on`). | Data e categoria nel modulo, secondo D3. |
| X5 | R30 | `reserved_for = own` non è mai controllato: l'olio dei clienti entra senza avviso in una botte riservata al frantoio. | Avviso simmetrico in `services/stock._move`. |
| X6 | R18 | Al completamento `_load_batch` passa `acknowledge=None`, quindi con la politica `confirm` il completamento in una botte di provenienza diversa è sempre rifiutato e richiede il giro T0A → cambio di destinazione. | Accettare la conferma nel dialogo «Completa». |
