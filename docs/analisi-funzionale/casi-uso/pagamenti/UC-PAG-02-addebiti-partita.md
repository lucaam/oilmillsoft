---
id: UC-PAG-02
titolo: Calcolare gli addebiti della partita
area: Prezzi, addebiti e pagamenti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Ufficio, Amministrazione, Titolare]
stato: da revisionare
versione: 6
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PAG-02 · Calcolare gli addebiti della partita

## In breve
Gli addebiti sono le voci che il cliente paga per una partita: la molitura (la somma delle sue pesate), l'eventuale integrazione al minimo, i servizi automatici e le righe aggiunte a mano (latte, stoccaggio, ore di lavoro…).

Finché gli addebiti sono **aperti** il sistema li ricalcola. Quando si **chiudono** vengono fissati: prezzi, descrizioni e IVA non cambiano più. Si chiudono a mano oppure da soli alla consegna dell'olio. Dagli addebiti nasce quanto il cliente deve ([UC-PAG-03](UC-PAG-03-incassi-crediti.md)).

## Chi lo fa e quando
- **Ufficio** (e amministratori): guarda gli addebiti, aggiunge e toglie righe, li chiude. Dalla molitura in poi.
- **Amministratori** (Amministrazione e Titolare): riaprono addebiti chiusi per correggerli.
- Tablet della molitura, mulettista e sola lettura non vedono gli addebiti.

## Prima di iniziare
- Il listino con le voci (vedi [UC-PAG-01](UC-PAG-01-listino.md)).
- La partita deve essere «in molitura», «completata» o «ritirata».
- Serve la rete: gli addebiti non si cambiano senza collegamento.

## Come si svolge
1. Nella «Coda», sulla scheda della partita, l'ufficio preme «Addebiti» (o «Addebiti (chiusi)»).
2. Vede il listino della partita, le righe con i segni «auto», «minimo» e «olio», il totale e l'IVA compresa.
3. Per aggiungere una riga sceglie la «Voce», scrive la «Quantità» e, se vuole, una «Nota (facoltativa)», poi preme «Aggiungi». L'ultima aggiunta si può annullare.
4. Una riga aggiunta per errore si toglie con «Elimina riga».
5. Con «Chiudi addebiti» e la conferma «Chiudere gli addebiti?» le righe vengono fissate.
6. Se l'olio viene consegnato con gli addebiti ancora aperti, la consegna li chiude da sola ([UC-OLI-01](../olio/UC-OLI-01-consegnare-olio.md)).
7. Per correggere addebiti chiusi un amministratore preme «Riapri addebiti».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Partita senza pesate (kg scritti a mano) | La riga di molitura è kg della partita × prezzo del listino. |
| V2 | Pesate della stessa partita con prezzi diversi | La molitura ha una riga per ogni prezzo. |
| V3 | Partita tornata in coda da una molitura senza olio | Il pulsante «Addebiti» resta se ci sono righe: vanno eliminate prima di togliere la partita dalla coda. |
| V4 | Partita in conto proprio | Non ha addebiti: il frantoio non addebita a sé stesso. |
| V5 | Ritiro dell'olio senza consegna registrata | Gli addebiti restano aperti; il cliente ha un debito provvisorio che li segue (R26). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Righe e chiusura sono possibili solo con la partita «in molitura», «completata» o «ritirata»: «Si aggiungono addebiti solo da molitura in poi.» | Blocco |
| R2 | Finché gli addebiti sono aperti, le righe automatiche si ricalcolano ogni volta: seguono pesate, kg e listino della partita. | Automatico |
| R3 | La riga di molitura è la somma delle pesate: per ogni pesata netto × prezzo al kg della pesata, arrotondato al centesimo. | Calcolo |
| R4 | Se i kg di olive sono sotto la «Quantità minima» della molitura, si aggiunge «Integrazione al minimo» = (minimo − kg) × prezzo al kg del listino per quel cliente. | Calcolo · configurabile |
| R5 | Se l'importo della molitura è sotto l'«Importo minimo», si aggiunge un'integrazione pari alla differenza. | Calcolo · configurabile |
| R6 | Con entrambi i minimi si applica una sola integrazione, la più alta. | Calcolo |
| R7 | L'integrazione in quantità usa il prezzo del listino per il cliente, anche quando le sue pesate hanno un prezzo diverso. | Calcolo |
| R8 | Ogni voce «Automatica su ogni partita» diventa una riga sui kg di olive: al kg, al quintale (kg ÷ 100) oppure una volta sola se forfettaria. | Calcolo |
| R9 | A mano si aggiungono solo voci attive del listino della partita, esclusi molitura, sottoprodotti e prodotto finito: «Voce non valida per il listino della partita.» | Blocco |
| R10 | Una riga a mano vale quantità × prezzo (socio o non socio) nell'unità della voce, arrotondato al centesimo. | Calcolo |
| R11 | La quantità deve essere maggiore di zero: «La quantità deve essere maggiore di zero.» Si arrotonda al terzo decimale. | Blocco |
| R12 | La nota si aggiunge tra parentesi alla descrizione della riga; al massimo 80 caratteri. | Blocco |
| R13 | Una voce già automatica si può aggiungere anche a mano, senza avviso: in quel caso compare due volte. | Calcolo |
| R14 | Si eliminano solo le righe aggiunte a mano, e solo con gli addebiti aperti: «Le righe automatiche non si eliminano.» | Blocco |
| R15 | «Chiudi addebiti» (ufficio e amministratori) fissa le righe automatiche con prezzi, descrizioni e IVA di quel momento; da allora nessuna riga cambia: «Gli addebiti della partita sono chiusi.» | Automatico |
| R16 | Registrando la consegna dell'olio gli addebiti si chiudono da soli. | Automatico |
| R17 | Alla chiusura si fissa anche l'IVA di ogni riga: un cambio successivo di aliquota o di modalità IVA non tocca la partita. | Calcolo |
| R18 | Con gli addebiti chiusi non si possono aggiungere pesate alla partita, né cambiare peso, prezzo o cliente delle sue pesate, né kg o cliente della partita, né rimetterla in coda, né cambiarne il prezzo dai ricavi: «Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.» | Blocco |
| R19 | Solo gli amministratori riaprono gli addebiti con «Riapri addebiti». | Permesso |
| R20 | La riapertura cancella le righe automatiche, che si ricalcolano dal listino, e tiene quelle aggiunte a mano. | Automatico |
| R21 | Con una consegna registrata non si riapre: «La partita ha una consegna registrata: annulla la consegna prima.» | Blocco |
| R22 | Se gli addebiti sono in una fattura elettronica, anche solo in bozza, non si riaprono: «Gli addebiti della partita sono in una fattura elettronica (…): elimina la bozza, o storna la fattura con una nota di credito, poi riprova.», con il collegamento alla fattura. | Blocco |
| R23 | Annullare la consegna riapre gli addebiti solo se li aveva chiusi la consegna. Se erano già chiusi prima, con «Chiudi addebiti», restano chiusi: li riapre solo un amministratore con «Riapri addebiti». La consegna la può annullare anche l'ufficio. | Automatico · cambiata il 29/12/2026 |
| R24 | Una partita con righe di addebito non si toglie dalla coda: «La partita ha addebiti registrati: eliminali (con gli addebiti aperti) prima di toglierla dalla coda.» | Blocco · cambiata il 02/01/2027 |
| R25 | Le partite in conto proprio non hanno addebiti: il sistema rifiuta l'operazione spiegando che addebiti, crediti e consegna esistono solo per il conto terzi. | Blocco |
| R26 | Per una partita ritirata senza consegna, il debito provvisorio del cliente segue gli addebiti quando si aggiunge o toglie una riga e quando si chiudono o riaprono. | Automatico |
| R27 | Se cambia il prezzo di una pesata (a mano o con «Modifica prezzo» dei ricavi) di una partita ritirata con addebiti aperti, il debito provvisorio non si aggiorna. | Calcolo |
| R28 | Ufficio e amministratori vedono gli addebiti; tablet, mulettista e sola lettura no. | Permesso |
| R29 | Nel registro attività restano aggiunta ed eliminazione di ogni riga, la chiusura con righe e totali prima e dopo, e la riapertura. | Registro |

## Esempio
Cliente non socio, listino dell'esempio di [UC-PAG-01](UC-PAG-01-listino.md): molitura 15,00 €/q.le (0,1500 €/kg) con minimo 2 q.li e 20,00 €, lavaggio automatico 1,00 €/q.le, latta 4,00 €. Due pesate da 80 kg e 70 kg; l'ufficio aggiunge 3 latte.

| Riga | Calcolo | Importo |
|---|---|---|
| Molitura 150 kg | 80 × 0,15 = 12,00; 70 × 0,15 = 10,50 | 22,50 € |
| Integrazione al minimo | in quantità (200 − 150) × 0,15 = 7,50; in importo 20,00 − 22,50 = niente; vale la più alta | 7,50 € |
| Lavaggio (auto) | 1,5 q.li × 1,00 | 1,50 € |
| Latta 5 L (a mano) | 3 × 4,00 | 12,00 € |
| **Totale** | IVA inclusa; IVA compresa al 4 %: 0,87 + 0,29 + 0,06 + 0,46 | **43,50 €** (IVA 1,68 €) |

## Che cosa resta registrato
- Le righe di ogni partita, con chi le ha aggiunte; dopo la chiusura, la copia fissa di righe, prezzi e IVA, con data e autore della chiusura («Chiusi il … da …»).
- Nel «Registro attività»: aggiunte, eliminazioni, chiusure e riaperture con il prima e il dopo.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Quantità minima», «Importo minimo» della voce di molitura (Listino) | vuoti | R4, R5, R6 |
| «Automatica su ogni partita» di una voce (Listino) | spenta | R8 |
| «Prezzi del listino» (Regole amministrative › Crediti e incassi) | IVA inclusa | IVA delle righe (R17) |

## Casi d'uso collegati
- [UC-PAG-01 · Gestire il listino](UC-PAG-01-listino.md): da dove vengono voci e prezzi.
- [UC-MOL-04 · Registrare la molitura](../molitura/UC-MOL-04-registrare-molitura.md): dalla molitura in poi si aggiungono righe.
- [UC-OLI-01 · Consegnare l'olio al cliente](../olio/UC-OLI-01-consegnare-olio.md) e [UC-OLI-02 · Molenda](../olio/UC-OLI-02-molenda.md): la consegna chiude gli addebiti e decide cosa si paga in olio.
- [UC-PAG-03 · Registrare incassi e crediti](UC-PAG-03-incassi-crediti.md): il credito nasce dagli addebiti.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): una fattura blocca la riapertura.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Chiudete gli addebiti prima della consegna, o basta che si chiudano alla consegna dell'olio? | Ufficio | Decide quando i prezzi diventano definitivi (R15, R16). |
| D2 | Il programma ora fa così: l'ufficio che annulla una consegna riapre solo gli addebiti che la consegna aveva chiuso; quelli chiusi prima restano chiusi e li riapre un amministratore (R19, R23). Va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 40 del piano di ripresa): il titolare può cambiarla. Prima annullare la consegna riapriva sempre gli addebiti, anche all'ufficio. |
| D3 | Il programma ora fa così: annullando una consegna, gli addebiti chiusi a mano prima della consegna restano chiusi (R23). Va bene? | Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 40 del piano di ripresa): il titolare può cambiarla. Prima si riaprivano comunque. Per le consegne registrate prima di questa modifica il sistema non sa chi li aveva chiusi e non li riapre. |
| D4 | L'integrazione al minimo deve usare il prezzo delle pesate della partita o quello del listino? | Titolare | Oggi usa il listino (R7): i due prezzi sono diversi quando la pesata ha un prezzo scritto a mano o, con la cooperativa attiva, quando il cliente è entrato o uscito dal libro soci dopo la pesata. |
| D5 | Il sistema deve impedire di aggiungere a mano una voce che è già automatica? | Ufficio | Oggi la stessa voce può comparire due volte (R13). |
| D6 | Se si corregge il prezzo di una pesata di una partita già ritirata, deve cambiare anche quanto deve il cliente? | Amministrazione | Oggi il debito provvisorio non si aggiorna (R27). |
| D7 | Quali servizi fate pagare a parte, e quali vanno su ogni partita (lavaggio, defogliazione, latte, stoccaggio, ore)? | Ufficio, Titolare | Per impostare le voci automatiche e quelle a mano (R8, R9). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/pricing.py` (`_automatic_lines`, `_lines`, `summary`, `add_line`, `remove_line`, `close`, `reopen`, `_ticket_price_list`, `partita_day`, `CHARGEABLE_STATUSES`, `available_items`, `_amount_changed` → `credits.on_amount_changed`).
- Viste: `apps/backend/oilmill/views/pricing.py` (`TicketChargesView` GET/POST, `TicketChargeLineView` DELETE, `TicketChargesCloseView` STAFF, `TicketChargesReopenView` ADMINS; nota massimo 80 caratteri, `invalid_note`).
- Chiusura alla consegna e riapertura all'annullamento: `services/molenda.record` (`pricing.close`; `charges_closed_by_delivery` vero se `close` non era `already_applied`) e `services/molenda.undo` (`pricing.reopen` solo con `charges_closed_by_delivery` e `charges_closed_at`); campo `OilSettlement.charges_closed_by_delivery`, migrazione `0140_delivery_closed_the_charges` (`db_default=False`: le consegne di prima non riaprono); `DeliveryUndoView` in `views/molenda.py` è `roles_required(*STAFF)`.
- Guardie con addebiti chiusi: `services/weighings._charges_open` e `CHARGED_FIELDS`, `services/partita.attach_weighings`, `views/queue.py` (customer/olives_kg), `services/queue.py` (ritorno in coda, rimozione: 409 `not_removable` con gli addebiti, testo del server mostrato com'è; da 29445948 i testi della coda dicono «togliere» come il pulsante «Togli dalla coda», R24), `services/analytics.reprice`.
- Fattura elettronica: `services/einvoicing/drafts.invoiced_line` (409 `charges_invoiced` con `einvoice_id`); testo `einvoicing.errors.charges_invoiced` in `ChargesFlyout.jsx`, con `EInvoiceLink`.
- Conto proprio: `services/partita.require_third_party` (409 `own_partita_not_supported`).
- UI: `apps/web-ui/src/features/pricing/ChargesButton.jsx`, `ChargesFlyout.jsx` (testo `price_list.charges.close_confirm`), capability `charges.edit` (STAFF) e `charges.reopen` (ADMINS).
- Test: `apps/backend/oilmill/tests/test_charges.py`, `test_pricing.py`; E2E `tests/e2e/charges.spec.js`.
- Specifica: `docs/specs/fase-2-funzioni-competitor.md` F3 (regole e criteri di accettazione, esempio 150 kg a 12 €/q.le); punto aperto in `docs/piano-ripresa.md` §6 («Annullamento della consegna»).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R19, R23 | La riapertura è solo degli amministratori, ma l'annullamento della consegna (permesso all'ufficio) riapre gli addebiti: l'ufficio può così modificare righe di addebiti che erano chiusi. **Risolta in 8fa3114 il 29/12/2026** con la Proposta di X2: gli addebiti chiusi prima della consegna restano chiusi, senza chiedere un amministratore per ogni annullamento. Da confermare con D2. | Chiedere un amministratore per annullare una consegna con addebiti chiusi, o lasciarli chiusi; da decidere con D2. |
| X2 | R23 | L'annullamento della consegna riapre anche addebiti chiusi a mano prima della consegna, e quel momento non è tracciato (piano-ripresa §6). **Risolta in 8fa3114 il 29/12/2026** (`charges_closed_by_delivery`). | Memorizzare se la chiusura è venuta dalla consegna e riaprire solo in quel caso; D3. |
| X3 | R15 | La conferma della chiusura dice «Le righe automatiche si salvano con i prezzi di oggi», ma i prezzi sono quelli delle pesate e del listino in vigore alla prima pesata, non quelli del listino di oggi. | Cambiare il testo in «con i prezzi attuali della partita». |
| X4 | R27 | `pricing._amount_changed` è chiamato da righe, chiusura e riapertura, non dalle modifiche di prezzo delle pesate (`weighings.edit`, `analytics.reprice`): il credito provvisorio di una partita ritirata resta quello vecchio. | Chiamare `credits.on_amount_changed` dopo una modifica di prezzo di una pesata in partita; D6. |
| X5 | R7 | Il minimo usa `price_per_kg(mill, customer)` mentre la molitura usa il prezzo di ogni pesata: con le pesate da bilancia di un socio (UC-CON-01 R20) i due prezzi differiscono. **In parte risolta in dd708f7d il 29/12/2026**: la pesata da bilancia prende, all'assegnazione del cliente e alla validazione, il prezzo del listino per quel cliente, quindi un socio ha il prezzo da socio anche nelle pesate. Restano un prezzo scritto a mano (`price_source = manual`) e, con la cooperativa attiva, il libro soci del giorno della pesata (`weighings._priced_as`) contro lo stato di socio di oggi usato dal minimo (`price_per_kg(mill, customer)`). | Allineare dopo la decisione su D4 e su UC-CON-01 D8. |
| X6 | R13 | `available_items` offre anche le voci `auto_apply`: la stessa voce può essere addebitata due volte. | Escludere le voci automatiche dalle righe a mano, se D5 lo conferma. |
