---
id: UC-COO-02
titolo: Conferimenti dei soci
area: Cooperativa
attori: [Ufficio, Pesatore, Amministrazione, Titolare]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 1
aggiornato: 2026-12-28
codice: 3d385a0
---

# UC-COO-02 · Conferimenti dei soci

## In breve
Con la cooperativa accesa, quando un socio porta le olive la consegna può essere:
- un **conferimento**: le olive diventano della cooperativa, che le molisce come sue e paga il socio con la liquidazione ([UC-COO-03](UC-COO-03-liquidazione.md));
- un **servizio**: molitura conto terzi al prezzo da socio, come per ogni cliente.

Il sistema decide alla validazione della pesata, con la regola della cooperativa o l'impegno del socio. Il conferimento ha la sua riga SIAN A1 con il socio come controparte, e poi il B3 della partita del frantoio.

## Chi lo fa e quando
- **Pesatore**: pesa come sempre ([UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md)).
- **Ufficio**: assegna il socio alla pesata, la valida, forma le partite dei conferimenti, registra un conferimento da una pesata già validata.
- **Amministrazione, Titolare**: fissano la regola e gli impegni; vedono i valori liquidati.
- A ogni consegna di un socio, durante la campagna.

## Prima di iniziare
- La cooperativa è accesa e il socio è nel libro soci, attivo alla data della consegna ([UC-COO-01](UC-COO-01-libro-soci.md)).
- Il socio ha il fascicolo aziendale valido nella campagna.

## Come si svolge
1. La pesata del socio si registra e gli si assegna il cliente.
2. Prima della validazione, nel «Conto della consegna» della pesata, l'ufficio legge che cosa diventerà: per esempio «Socio n. 12: alla convalida sarà un conferimento (A1).» e da dove viene la scelta («Dall'impegno del socio per la campagna.» oppure «Dalla regola della cooperativa: cambia il codice SIAN.»).
3. Alla validazione, se è un conferimento, la pesata diventa conto proprio e nasce l'assunzione «Conferimento del socio» con la bozza A1.
4. L'ufficio conferma gli avvisi dell'assunzione, se ce ne sono ([UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md)).
5. L'ufficio mette i conferimenti in una partita del frantoio, una per socio ([UC-PRP-02](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md)), che si molisce dalla coda.
6. In «Soci» › «Conferimenti» si vedono i conferimenti della campagna: consegna, socio, olive, ricevuta, partita («Da molire» se non ancora molita), avvisi e, per gli amministratori, il valore «Liquidato».
7. Una pesata validata conto proprio di un socio si trasforma in conferimento con «Pesata conto proprio» e «Registra il conferimento».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Impegno del socio con consegna «Servizio» | Le sue pesate della campagna restano conto terzi, a prezzo da socio. |
| V2 | Regola «Consegna del socio di default» su «Servizio» | Tutte le consegne dei soci restano conto terzi, salvo impegno «Conferimento». |
| V3 | Socio non ancora ammesso o già uscito alla data della pesata | Nessun conferimento automatico: la pesata resta del conto scelto. |
| V4 | Acquisto di un socio già registrato, non ancora valorizzato | Con «Registra il conferimento» l'acquisto diventa conferimento. |
| V5 | Socio sovventore | Il conferimento passa, con un avviso. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Con la cooperativa accesa, alla validazione la consegna di un socio attivo diventa un conferimento se l'impegno della campagna o la regola dicono «Conferimento». | Automatico · configurabile |
| R2 | L'impegno del socio per la campagna vale prima della regola della cooperativa. | Automatico |
| R3 | La scheda della pesata mostra in sola lettura che cosa diventerà la consegna; non si può scegliere «Servizio» per la singola pesata. | Avviso |
| R4 | Salvare «Conto terzi» in «Le olive sono» non ferma il conferimento: alla validazione la regola o l'impegno trasformano la pesata in conto proprio. | Automatico |
| R5 | Una pesata già in una partita prima della validazione non viene trasformata. | Automatico |
| R6 | Il socio è attivo dal giorno dell'ammissione al giorno prima dell'uscita; fuori da questo periodo niente conferimento automatico. | Calcolo |
| R7 | Un conferimento chiesto esplicitamente per un non socio è rifiutato: «Non è un socio: la consegna si registra come acquisto.» | Blocco |
| R8 | Un conferimento chiesto per un socio non attivo è rifiutato: «Il socio non è attivo alla data.» | Blocco |
| R9 | Il conferimento è un'assunzione «Conferimento del socio»: kg e data della pesata, il socio come controparte. | Automatico |
| R10 | Riga SIAN: A1 (A2 o A3 per un socio estero) con il socio come controparte; con la regola, una riga per pesata o una al giorno per socio. | Automatico · configurabile |
| R11 | Per un conferimento non si cerca il contratto e non c'è l'avviso di contratto mancante. | Automatico |
| R12 | Un socio senza fascicolo valido nella campagna chiede una conferma con motivo: «Fascicolo aziendale del socio da verificare.» Non blocca la liquidazione. | Conferma |
| R13 | Socio sovventore: «Il socio n. … è sovventore: il conferimento è da verificare.» | Avviso |
| R14 | Per un socio commerciante di olive vale il controllo delle 6 ore. | Avviso |
| R15 | Il conferimento non ha prezzo di molitura, consegna, molenda, portale né ricevuta con PIN per il socio. | Blocco |
| R16 | «Registra il conferimento» vale per una pesata validata conto proprio di un socio attivo; per una pesata senza cliente il sistema mostra «Non è un socio: la consegna si registra come acquisto.» | Blocco |
| R17 | Un acquisto si trasforma in conferimento solo se non è valorizzato, pagato, fatturato o collegato a un documento: «L'acquisto è già valorizzato, pagato o fatturato.» | Blocco |
| R18 | Il valore del conferimento lo dà solo il piano di liquidazione; la scheda dell'assunzione offre comunque «Valorizza» e «Approva il prezzo». | Calcolo |
| R19 | Un conferimento in un piano approvato non si storna né si invalida la sua pesata: «Il conferimento è già liquidato o il socio ha acconti nella campagna…» | Blocco |
| R20 | Se il socio ha anche un solo acconto non stornato nella campagna, nessun suo conferimento della campagna si storna. | Blocco |
| R21 | Un amministratore può ancora correggere i kg della pesata di un conferimento già liquidato, se la partita non è in molitura: la differenza si recupera solo con un piano di rettifica. | Automatico |
| R22 | La scheda «Conferimenti» la vede l'ufficio; il valore «Liquidato», gli impegni e la prevalenza solo gli amministratori. | Permesso |
| R23 | Con la cooperativa spenta nessuna pesata diventa conferimento: il socio è un cliente con il prezzo da socio. | Automatico |

## Esempio
Cooperativa accesa, regola «Conferimento». Il socio n. 12 consegna 2.000 kg il 5/11; il socio n. 15 ha l'impegno «Servizio».
- Socio n. 12: alla validazione conferimento, riga A1 di 2.000 kg con il socio n. 12 come controparte.
- Socio n. 15: resta conto terzi, prezzo da socio, T0A o T0B alla molitura.
- Socio n. 18 uscito il 1/11, pesata del 5/11: nessun conferimento automatico; un conferimento chiesto esplicitamente è rifiutato.

## Che cosa resta registrato
- L'assunzione di tipo conferimento, con la ricevuta numerata e la bozza A1.
- Il conto della pesata e, nel registro attività (pagina «Movimenti»), quando l'ha deciso la regola o l'impegno invece dell'ufficio.
- Nel registro attività (pagina «Movimenti»): numero di socio, kg e identificativi, mai il nome.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Funzioni della cooperativa» (Regole amministrative › Cooperativa) | «Spente» | R23 |
| «Consegna del socio di default» (Regole amministrative › Cooperativa) | «Conferimento» | R1, V2 |
| «Consegna» dell'impegno (Soci › Conferimenti › Impegni di conferimento) | «Come le regole» | R2, V1 |
| «Righe A1» (Regole amministrative › Conto proprio) | «Un A1 per pesata» | R10 |

## Casi d'uso collegati
- [UC-COO-01 · Libro soci e quote](UC-COO-01-libro-soci.md): socio attivo e impegni.
- [UC-COO-03 · Liquidare i soci](UC-COO-03-liquidazione.md): il valore dei conferimenti.
- [UC-PRP-02 · Molire le olive del frantoio](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md): la partita dei conferimenti e il B3.
- [UC-CON-02 · Validare, correggere o eliminare una pesata](../conferimento/UC-CON-02-validare-correggere-pesata.md): il momento della scelta.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | I vostri soci conferiscono le olive alla cooperativa, o le fanno molire e si riprendono l'olio? | Titolare | Decide la regola di R1. |
| D2 | Lo stesso socio a volte conferisce e a volte chiede il servizio? Come lo decidete, consegna per consegna? | Titolare, Ufficio | Oggi si cambia solo per tutta la campagna con l'impegno (R2, R3). |
| D3 | Se un conferimento è stato validato per errore al posto di un servizio, come volete correggerlo? | Ufficio, Amministrazione | Rifatta la validazione, la regola lo rende di nuovo conferimento (R4); dopo un acconto non si storna (R20). |
| D4 | Il socio che conferisce vuole seguire la sua consegna dal portale con il PIN? | Titolare | Oggi non è possibile (R15). |
| D5 | Dopo l'approvazione della liquidazione, i kg di un conferimento si possono ancora correggere? | Amministrazione | Oggi sì, se la partita non è in molitura (R21). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `services/cooperative.py` `on_weighing_validating` (chiamato da `services/weighings.validate`), `intake_kind`, `delivery_default`, `delivery_preview`, `set_weighing_delivery` (endpoint `POST cooperative/weighings/{id}/delivery/`), `check_contributor`, `contribution_warnings`, `record_contribution`, `_check_convertible` (409 `intake_not_convertible`), `contributions`.
- Assunzione: `services/purchases.py` `record_intake(kind=contribution)`, `_check_voidable` → `cooperative_settlement.check_intake_voidable` (409 `intake_settled`); `check_intake_editable` non guarda i piani di liquidazione (R21); `on_weighing_edited` non ricalcola `investor_contribution`.
- UI: `features/purchases/WeighingAccountPanel.jsx` (anteprima `member_delivery`, chiave `purchases.weighing.member_delivery_*`), `features/cooperative/ContributionsTab.jsx`; `setWeighingDelivery` di `cooperativeApi.js` non è usato da nessuna pagina.
- Viste: `views/cooperative.py` `cooperative/contributions/` (`purchases.write`; `settled_value` solo con `cooperative.settlement`); `views/purchases.py` `purchases/weighings/{id}/checks/` (`member_delivery`).
- SIAN: `services/sian/sources.py` `_intake_line` (A1/A2/A3 per `kind=contribution`, AP solo per `own_harvest`).
- Test: `test_wave_h_cooperative.py` (C-01, C-09), `test_wave_h_cooperative_fix.py` (anteprima, sovventore), `test_wave_h_cooperative_races.py`; E2E `tests/e2e/cooperative.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §2.2 punti 1 e 8, C-01, C-09; `revisione-dominio-ondata-h.md` WH-C («la scelta tra conferimento e servizio solo via API, purché la UI mostri prima della validazione … la modalità che risulterà»). Domande esterne: A1 con prezzo da determinare, correzione da A1 a T0A (ICQRF).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R18 | `price_intake` e `approve_intake` non guardano il tipo (`services/purchases.py:1248`, `:1329`): l'ufficio valorizza un conferimento da «Assunzioni» e un amministratore lo approva. Diventa una scadenza del fornitore (`payables`, `:1727`, nessun filtro sul tipo) che l'ufficio può pagare (`_plan`, `:1852`), oltre alla liquidazione del piano, che lo valorizza comunque (`cooperative_settlement.compute`, `:364`): rischio di doppio pagamento. L'autofattura di un socio esonerato oggi è ferma solo perché mancano le percentuali di compensazione ([UC-PRP-05](../conto-proprio/UC-PRP-05-pagare-fornitori.md) X1). | Rifiutare valorizzazione e approvazione per `kind=contribution` e nasconderle nella pagina. |
| X2 | R3, R4 | L'aiuto di «Consegna del socio di default» dice «Si cambia sulla singola pesata o nell'impegno di campagna», ma la pagina non offre la scelta per pesata e salvare «Conto terzi» non registra `member_delivery`, quindi `on_weighing_validating` riporta la pesata a `own`. | Aggiungere la scelta conferimento/servizio nella scheda della pesata, o correggere l'aiuto; da decidere con D2. |
| X3 | R20 | `check_intake_voidable` blocca lo storno di ogni conferimento del socio appena esiste un acconto vivo nella campagna, anche non legato a quel conferimento. | Limitare il blocco ai conferimenti che l'acconto stima; da decidere con D3. |
| X4 | R21 | Il piano-ripresa (§6) dice che un conferimento in un piano approvato non si corregge più; la correzione dei pesi della pesata invece passa e risincronizza l'assunzione. | Rifiutare la modifica con `intake_settled`, o accettarla e chiederne la rettifica; da decidere con D5. |
