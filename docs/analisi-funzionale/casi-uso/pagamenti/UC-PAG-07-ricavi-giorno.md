---
id: UC-PAG-07
titolo: Controllare i ricavi del giorno
area: Prezzi, addebiti e pagamenti
attori: [Titolare, Ufficio, Amministrazione]
revisori: [Titolare, Ufficio, Amministrazione]
stato: da revisionare
versione: 6
aggiornato: 2026-12-31
codice: a7df9405
---

# UC-PAG-07 · Controllare i ricavi del giorno

## In breve
La pagina «Ricavi di oggi» mostra, per ogni cliente, i **ricavi stimati** di un periodo: le pesate validate (netto × prezzo al kg) più le altre righe delle sue partite (integrazione al minimo, servizi, righe a mano). Non sono incassi né fatture: per quelli ci sono [UC-PAG-03](UC-PAG-03-incassi-crediti.md) e [UC-PAG-05](UC-PAG-05-documenti-fiscali.md).

Un amministratore può cambiare da qui il prezzo al kg di tutte le pesate di un cliente nel periodo.

## Chi lo fa e quando
- **Ufficio** e **Titolare**: guardano i ricavi a fine giornata o di un periodo, esportano il CSV.
- **Amministratori** (Amministrazione e Titolare): correggono il prezzo al kg di un cliente.
- Tablet, mulettista e sola lettura non vedono la pagina.

## Prima di iniziare
- Pesate validate con il loro prezzo ([UC-CON-02](../conferimento/UC-CON-02-validare-correggere-pesata.md)).
- Il listino, per le righe di partita e per le pesate senza prezzo ([UC-PAG-01](UC-PAG-01-listino.md)).

## Come si svolge
1. Si apre «Ricavi di oggi»: sotto il titolo compare «Ricavi stimati — data», con il numero dei clienti e i kg del periodo.
2. Si sceglie il «Periodo»: «Oggi», «Ieri», «Settimana», oppure «Dal» e «Al».
3. In alto: «Totale stimato», «Olive pesate (validate)», «Clienti con prezzo», «Prezzo medio».
4. La tabella ha una riga per cliente: «Totale kg», «Prezzo/kg» (o «Prezzi diversi»), «Importo». «Dettagli» mostra le pesate, con l'«Ora pesata» per un solo giorno e la «Data e ora» per un periodo più lungo, e le «Righe di partita».
5. Si può cercare un cliente e filtrare «Senza prezzo/kg» o «Con pesate»; «Esporta CSV» scarica la tabella.
6. Un amministratore preme «Modifica prezzo», scrive il nuovo prezzo al kg, vede «Nuovo importo delle pesate» e preme «Applica il prezzo».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Pesate dello stesso cliente con prezzi diversi | «Prezzo/kg» mostra «Prezzi diversi». |
| V2 | Partita con kg scritti a mano, senza pesate | Compare tra le «Righe di partita» anche la molitura («partita senza pesate»). |
| V3 | Un cliente ha solo righe di partita nel periodo | Ha comunque la sua riga, senza pesate. |
| V4 | Una partita del periodo ha gli addebiti chiusi | «Modifica prezzo» non cambia nulla e mostra le partite da riaprire. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Contano solo le pesate validate in conto terzi, con la data della pesata (ora italiana) nel periodo; le olive comprate dal frantoio no. | Calcolo |
| R2 | Ogni pesata vale netto × prezzo al kg, arrotondato al centesimo pesata per pesata; il totale è la somma delle righe. | Calcolo |
| R3 | Una pesata senza prezzo prende, come negli addebiti, il prezzo di molitura del listino in vigore nel giorno della pesata, da socio o da non socio, anche quando la voce costa 0,00 €: allora la pesata vale 0,00 €. Solo senza listino o senza voce di molitura attiva prende il «Prezzo socio» o «Prezzo non socio» di «Impostazioni» › «Prezzi». | Calcolo · cambiata il 29/12/2026 |
| R4 | Le «Righe di partita» sono integrazione al minimo, servizi automatici e righe a mano delle partite con la prima pesata nel periodo; la riga di molitura no, perché è già nelle pesate. | Calcolo |
| R5 | Per una partita senza pesate conta la data di creazione, e compare anche la riga di molitura se è maggiore di zero. | Calcolo |
| R6 | Per le partite con addebiti aperti, anche ancora in coda, le righe di partita sono calcolate al momento: possono cambiare fino alla chiusura. | Calcolo |
| R7 | Gli importi sono quelli del listino: con i prezzi IVA esclusa non comprendono l'IVA, mentre crediti e incassi sì. | Calcolo |
| R8 | «Prezzo/kg» di un cliente è il prezzo comune a tutte le sue pesate del periodo; se sono diversi compare «Prezzi diversi». | Calcolo |
| R9 | «Prezzo medio» è la media semplice dei prezzi dei clienti con un prezzo unico maggiore di zero: non tiene conto dei kg. | Calcolo |
| R10 | «Senza prezzo/kg» trova i clienti le cui pesate hanno tutte prezzo zero o mancante. | Calcolo |
| R11 | «Settimana» sono gli ultimi 7 giorni compreso oggi; con «Dal» e «Al» la data iniziale non può seguire la finale e il periodo è al massimo di 366 giorni. | Blocco |
| R12 | I clienti sono in ordine di importo, dal più alto. | Calcolo |
| R13 | Solo gli amministratori usano «Modifica prezzo». | Permesso |
| R14 | Il nuovo prezzo al kg ha al massimo 4 decimali e non è negativo (13,50 € al quintale = 0,135 €/kg); vale per tutte le pesate validate del cliente nel periodo, anche quelle non ancora in una partita. | Calcolo |
| R15 | È tutto o niente: se una pesata è in una partita con addebiti chiusi, nessuna cambia prezzo: «Prezzo non cambiato: alcune partite hanno gli addebiti chiusi». | Blocco |
| R16 | Il nuovo prezzo cambia subito la riga di molitura delle partite con addebiti aperti, ma non il debito provvisorio di una partita già ritirata ([UC-PAG-02](UC-PAG-02-addebiti-partita.md) R27). | Calcolo |
| R17 | «Modifica prezzo» non funziona senza rete: «Modifica del prezzo non disponibile offline». | Blocco |
| R18 | Il CSV ha codice cliente, cliente, kg, prezzo €/kg e importo €, con la virgola decimale e tutti i decimali, senza separatore delle migliaia (1200,000 kg; 150,00 €). Con «Prezzi diversi» la colonna del prezzo è vuota. | Calcolo · cambiata il 29/12/2026 |
| R19 | Vedono la pagina ufficio e amministratori; tablet, mulettista e sola lettura no. | Permesso |
| R20 | Ogni cambio di prezzo resta nel registro attività, pesata per pesata con il prima e il dopo, più un riepilogo con cliente, prezzo, periodo e pesate. | Registro |

## Esempio
Cliente «Rossi Mario», non socio a 0,15 €/kg, due pesate validate oggi.

| Pesata | Calcolo | Importo |
|---|---|---|
| 1.000,000 kg | 1.000 × 0,15 | 150,00 € |
| 523,457 kg | 523,457 × 0,15 = 78,51855 | 78,52 € |
| **Totale** | somma delle righe arrotondate | **228,52 €** |

«Prezzo medio» (R9): cliente A a 0,15 €/kg con 10.000 kg e cliente B a 0,12 €/kg con 100 kg danno 0,135 €/kg; tenendo conto dei kg sarebbe circa 0,1497 €/kg.

## Che cosa resta registrato
- La pagina non salva nulla: legge pesate e addebiti.
- «Modifica prezzo» cambia il prezzo delle pesate e lo scrive nel «Registro attività», R20.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Prezzo socio», «Prezzo non socio» (Impostazioni › Prezzi) | 0,00 €/kg | R3, solo senza listino o senza voce di molitura |
| «Prezzi del listino» (Regole amministrative › Crediti e incassi) | IVA inclusa | R7 |

## Casi d'uso collegati
- [UC-PAG-01 · Gestire il listino](UC-PAG-01-listino.md) e [UC-PAG-02 · Addebiti della partita](UC-PAG-02-addebiti-partita.md): prezzi e righe di partita.
- [UC-CON-02 · Validare, correggere o eliminare una pesata](../conferimento/UC-CON-02-validare-correggere-pesata.md): solo le pesate validate contano.
- [UC-CTR-01 · La dashboard](../controllo/UC-CTR-01-dashboard.md) e [UC-CTR-02 · Statistiche della campagna](../controllo/UC-CTR-02-statistiche-campagna.md): usano gli stessi conti.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Per che cosa usate questa pagina: controllo della giornata, prezzi da correggere, cassa? | Titolare, Ufficio | Mostra ricavi stimati, non incassi: vogliamo sapere se è quello che vi serve. |
| D2 | Il «Prezzo medio» deve tenere conto dei kg? | Titolare | Oggi è una media semplice tra i clienti (R9). |
| D3 | Con prezzi IVA esclusa, i ricavi devono essere mostrati senza IVA o con IVA? | Titolare, Amministrazione | Oggi seguono il listino (R7), mentre i crediti sono sempre IVA inclusa. |
| D4 | Quando cambiate il prezzo di un cliente per un periodo, deve cambiare anche quanto deve per le partite già ritirate? | Amministrazione | Oggi il debito provvisorio non cambia (R16). |
| D5 | Le righe di una partita ancora in coda (per esempio l'integrazione al minimo) devono già comparire nei ricavi? | Ufficio | Oggi compaiono e cambiano fino alla chiusura (R6). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/analytics.py` (`validated_weighings`, `default_price` da `AppConfiguration`, `revenue_by_customer`, `_listed_price` con `PriceCatalog.on(price_day(weighing))` e `pricing.price_per_kg`, 7d3e33c, e il ripiego `default_price` solo se `_listed_price` è `None`, c00e98e7, `totals`, `reprice`); righe di partita da `services/pricing.revenue_partita_lines` e `PriceCatalog`. Ogni pesata del cliente porta `amount`: il doppione `estimated_price` è tolto (6e8c1216).
- Viste: `apps/backend/oilmill/views/settings_dashboard.py` (`todays_customer_charges` STAFF, `TodaysCustomerChargeDetailView` PATCH ADMINS, `_revenue_range` con `MAX_RANGE_DAYS = 366`, prezzo `PRICE_STEP` 4 decimali, 0…999999,9999).
- UI: `apps/web-ui/src/pages/RevenueTodayPage.jsx` (titolo `nav.revenue_today` e descrizione `revenue_today.description`, c3fae6ec; `revenueRow` con `mixed_prices` e `price_per_kg` del server, senza il ripiego per un server vecchio, 0ebc50ce; `averageDecimal` non pesata; `exportCsv` con `decimalCell` sulle stringhe dell'API, 509b5bf6, scaricato con `saveBlob`; riquadri `StatTile` e periodi con `addDays`, 0ebc50ce; nei dettagli `revenue_today.weighing_time` con `formatTime` per un giorno, `revenue_today.weighing_moment` con `formatDateTime` per più giorni, 01c71bd9), `features/pricing/RevenuePartitaLines.jsx`; capability `revenue.reprice` (ADMINS).
- Test: `apps/backend/oilmill/tests/test_revenue_range.py`, `test_revenue_local_date.py`, `test_charges.py`; E2E `tests/e2e/revenue-today.spec.js`.
- Specifiche: `docs/specs/fase-2-funzioni-competitor.md` F3 («Ricavi», AC LIST-4); `docs/specs/fase-2-pagamenti-e-limiti.md` AC-21.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R3 | Per una pesata senza prezzo i ricavi usano il prezzo delle Impostazioni (`analytics.default_price`), mentre gli addebiti usano il listino del giorno (`pricing._weighing_price`): la stessa pesata può valere due importi diversi. **In parte risolta in 7d3e33c il 29/12/2026** (R3): resta una voce di molitura con prezzo 0, che gli addebiti usano e i ricavi sostituiscono con il prezzo delle Impostazioni (`_listed_price(...) or fallback`, `services/analytics.py:53`: uno zero `Decimal` è falso). **Risolta in c00e98e7 il 29/12/2026** (R3): il prezzo delle Impostazioni vale solo senza una voce di molitura. | Usare `pricing.default_milling_price` anche nei ricavi. |
| X2 | R7, D3 | Con prezzi IVA esclusa i ricavi sono netti senza dirlo, mentre crediti, incassi e portale sono lordi. | Indicare IVA inclusa o esclusa nella pagina, o mostrare il lordo; D3. |
| X3 | R9 | «Prezzo medio» è una media semplice tra clienti: pochi kg pesano quanto molti. | Media pesata sui kg, se D2 la conferma. |
| X4 | R16 | La riprezzatura non aggiorna il credito provvisorio delle partite ritirate con addebiti aperti (vedi UC-PAG-02/X4). | Come UC-PAG-02/X4. |
| X5 | R18 | Il CSV converte gli importi in numeri del browser (`toNumber`) invece di usare le stringhe decimali dell'API, contro l'invariante dei decimali; oggi gli importi escono senza zeri finali («150» invece di «150,00»). **Risolta in 509b5bf6 il 29/12/2026** (R18). | Scrivere nel CSV le stringhe dell'API con la virgola. |
| X6 | R14 | `analytics.reprice` filtra le pesate per cliente senza escludere il conto proprio: un fornitore che è anche cliente conto terzi vede riprezzate anche le pesate delle olive vendute al frantoio, che la pagina non mostra. Da verificare con un test. | Filtrare `account=third_party` come `revenue_by_customer`. |
