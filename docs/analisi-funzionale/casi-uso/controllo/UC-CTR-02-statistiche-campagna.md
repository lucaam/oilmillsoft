---
id: UC-CTR-02
titolo: Statistiche della campagna
area: Controllo e regole
attori: [Titolare, Amministrazione, Ufficio]
revisori: [Titolare]
stato: da revisionare
versione: 6
aggiornato: 2026-12-31
codice: a7df9405
---

# UC-CTR-02 · Statistiche della campagna

## In breve
La pagina «Statistiche» confronta una campagna con un'altra, anche **a pari data** («a metà novembre, rispetto a metà novembre dell'anno scorso»): kg conferiti, partite molite, olio, resa, molenda, clienti e ricavi. Mostra l'andamento giorno per giorno e le tabelle per cliente, per zona e per cultivar, esportabili in un foglio di calcolo.

Una seconda scheda, «Operatività», riassume la produttività della molitura, accanto a quella attesa delle Impostazioni, e gli ultimi 14 giorni.

## Chi lo fa e quando
- **Titolare**: durante e dopo la campagna, per capire come va rispetto all'anno prima.
- **Ufficio, Amministrazione**: per vedere quali clienti hanno conferito meno, o la resa per zona e cultivar.

## Prima di iniziare
- Le pesate devono essere validate e le moliture completate: le altre non contano.

## Come si svolge
1. Si apre «Statistiche» e si sceglie la scheda «Campagne».
2. All'apertura si vede la campagna in corso confrontata con la precedente, con «A pari data (fino al gg/mm)» acceso.
3. Si possono cambiare la «Campagna» e «Confronta con», o scegliere «Nessun confronto».
4. Ogni indicatore mostra il valore, il valore della campagna di confronto e la differenza in percentuale.
5. Il grafico «Andamento cumulato per giorno di campagna» sovrappone le due campagne; con «Grandezza del grafico» si sceglie «Conferiti», «Moliti» o «Olio».
6. Sotto, le tabelle «Clienti», «Zone» (con «Tipo di zona») e «Cultivar»; ognuna ha «Esporta CSV».

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | La pagina la vedono solo titolare, amministratori e ufficio. | Permesso |
| R2 | Una campagna va dal 1° luglio al 30 giugno, ora italiana: una pesata alle 23:30 del 30 giugno è della campagna che si chiude, una alle 00:30 del 1° luglio della nuova. | Calcolo |
| R3 | All'apertura si vede la campagna in corso confrontata con la precedente, «A pari data» acceso. | Automatico |
| R4 | «A pari data» ferma tutte e due le campagne al giorno e mese di oggi, ciascuna nel suo anno; il 29 febbraio diventa il 28 negli anni non bisestili. Vale anche confrontando due campagne passate. | Calcolo |
| R5 | «A pari data» si può accendere solo con una campagna di confronto. | Blocco |
| R6 | «Kg conferiti», «Conferimenti», «Clienti» e «Quota soci (kg)» contano le pesate validate con data nella campagna, di ogni conto: conto terzi, olive comprate dal frantoio, conferimenti dei soci. | Calcolo |
| R7 | «Quota soci (kg)» è la parte dei kg conferiti da clienti segnati come soci. | Calcolo |
| R8 | «Partite molite», «Kg moliti», «Olio (kg)», «Olio (L)» e «Molenda (kg)» contano le partite con la molitura completata in un giorno della campagna, non la campagna in cui la partita è stata aperta. | Calcolo |
| R9 | «Resa ponderata» = somma dei kg di olio ÷ somma dei kg di olive, × 100, con due decimali, solo sulle partite con l'olio registrato in kg. | Calcolo |
| R10 | «Kg medi per partita» = «Kg moliti» ÷ «Partite molite». | Calcolo |
| R11 | «Ricavi» sono gli stessi importi della pagina «Ricavi di oggi» sui giorni della campagna: la molitura delle pesate del conto terzi più le altre righe delle partite. Le olive comprate dal frantoio non sono ricavi. | Calcolo |
| R12 | La differenza è (valore − valore di confronto) ÷ valore di confronto × 100; se il valore di confronto è 0 o manca si legge «n.d.». | Calcolo |
| R13 | Il grafico mette sull'asse i «Giorni dal 1° luglio», per sovrapporre le campagne; mostra solo i giorni con attività. | Calcolo |
| R14 | La tabella «Clienti» mostra kg conferiti, kg della campagna di confronto, differenza in kg e in % e resa; «Partite» e «Olio (kg)» si aggiungono da «Colonne», e «Esporta CSV» li contiene sempre. Elenca anche chi ha conferito solo nella campagna di confronto, con 0. | Calcolo · cambiata il 29/12/2026 |
| R15 | Chi ha venduto olive al frantoio compare nella tabella «Clienti» con i suoi kg conferiti, ma senza partite né olio. | Calcolo |
| R16 | Le zone sono «Comune del cliente», «Provincia del cliente» o «Comune di provenienza» (il comune del primo terreno indicato sulla pesata); senza il dato la riga è «Non indicato». | Calcolo |
| R17 | Per zona e per cultivar, partite, olio e resa contano solo le partite in cui tutte le pesate hanno la stessa zona o la stessa cultivar. Le partite di più cultivar vanno nella riga «Miscela»; quelle di più zone non compaiono. | Calcolo |
| R18 | «Esporta CSV» scarica tutte le righe della tabella, con il «;» come separatore e la virgola nei decimali, pronto per Excel; il file dei clienti contiene il loro nome. | Calcolo |
| R19 | Nella scheda «Operatività», «Kg / ora (reale)» e «Litri / ora (reale)» si calcolano su tutte le moliture registrate, di tutte le campagne. «Tempo medio molitura (min)» è sempre la media delle ultime 20 moliture misurate, anche se sono solo una o due, e sotto dice su quante: «Su 2 moliture misurate», «Su una molitura misurata». Senza nessuna molitura misurata mostra «—». | Calcolo · cambiata il 30/12/2026 |
| R20 | Nella scheda «Operatività», «Andamento degli ultimi 14 giorni» mostra per giorno i kg pesati (pesate validate), i kg moliti e i litri prodotti (moliture completate quel giorno). | Calcolo |
| R21 | Le statistiche si leggono soltanto: nessun numero della pagina si modifica da qui. | Permesso |
| R22 | Nella scheda «Operatività», sotto «Kg / ora (reale)», la pagina mostra i valori attesi delle Impostazioni: «Attesi: …/h, … al giorno»; se «Kg moliti all'ora» e «Kg moliti al giorno» sono tutti e due 0, «Valori attesi non impostati nelle Impostazioni». | Calcolo · configurabile · cambiata il 29/12/2026 |
| R23 | Finché le moliture misurate sono meno di 3, sotto «Tempo medio molitura (min)» la pagina dice anche quanti minuti usano le stime della coda ([UC-CTR-01](UC-CTR-01-dashboard.md) R14): la «Durata di una molitura» delle Impostazioni, per esempio «Le stime della coda usano 50 min dalle Impostazioni, fino a 3 moliture completate». | Avviso · configurabile |
| R24 | Il grafico dice la sua unità, che segue «Grandezza del grafico»: «kg conferiti (cumulati)», «kg moliti (cumulati)» o «kg di olio (cumulati)». Si legge per intero, senza sovrapporsi al titolo del grafico. | Calcolo · cambiata il 30/12/2026 |

## Esempio
Resa ponderata con due partite: 100 kg di olive danno 15 kg di olio, 300 kg danno 36 kg.

(15 + 36) ÷ (100 + 300) × 100 = 51 ÷ 400 × 100 = **12,75 %**, mentre la media semplice delle due rese (15 % e 12 %) sarebbe 13,5 %.

Operatività con due moliture misurate, di 60 e 65 minuti, e la «Durata di una molitura» a 50: «Tempo medio molitura (min)» 62,5, «Su 2 moliture misurate», «Le stime della coda usano 50 min dalle Impostazioni, fino a 3 moliture completate» (R19, R23). Alla terza molitura misurata la riga delle Impostazioni sparisce.

A pari data il 15 novembre 2026: la campagna 2026/27 conta dal 1/7/2026 al 15/11/2026, la 2025/26 dal 1/7/2025 al 15/11/2025. Se i kg conferiti sono 180.000 contro 150.000, la differenza è +20,00 %.

## Che cosa resta registrato
- Niente: la pagina legge soltanto. I file esportati restano dove li salva chi li scarica.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Kg moliti all'ora», «Kg moliti al giorno» (Impostazioni › Molitura e tempi attesi) | 0 | Mostrati accanto ai valori reali nella scheda «Operatività» (R22). |
| «Durata di una molitura» (Impostazioni › Molitura e tempi attesi) | 50 minuti | I minuti delle stime della coda mostrati sotto «Tempo medio molitura (min)», finché non ci sono 3 moliture misurate (R23). Non è più il valore di «Tempo medio molitura (min)». |

## Casi d'uso collegati
- [UC-CTR-01 · La dashboard](UC-CTR-01-dashboard.md): i numeri della giornata.
- [UC-PAG-07 · Controllare i ricavi del giorno](../pagamenti/UC-PAG-07-ricavi-giorno.md): la stessa regola dei ricavi.
- [UC-MOL-06 · Campagna e numerazione](../molitura/UC-MOL-06-campagna-numerazione.md): come si definisce la campagna.
- [UC-CON-03 · Indicare la provenienza delle olive](../conferimento/UC-CON-03-provenienza.md): cultivar e terreni usati per zone e cultivar.
- [UC-PRP-01 · Comprare olive](../conto-proprio/UC-PRP-01-acquistare-olive.md) e [UC-COO-02 · Conferimenti dei soci](../cooperativa/UC-COO-02-conferimenti-soci.md): pesate che entrano nei kg conferiti.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | «Kg conferiti» e «Clienti» devono comprendere le olive comprate dal frantoio e i conferimenti dei soci, o solo il conto terzi? | Titolare | Oggi comprendono tutto (R6), mentre i ricavi solo il conto terzi (R11): un «ricavo per kg» calcolato a mano viene falsato. |
| D2 | Una partita pesata il 30 giugno e molita il 2 luglio ha i kg conferiti in una campagna e l'olio nell'altra: va bene così? | Titolare, Amministrazione | Le olive contano per data di pesata (R6), l'olio per data di fine molitura (R8). |
| D3 | La resa per zona deve comprendere anche le partite con olive di più comuni? | Titolare | Oggi quelle partite non compaiono nella resa per zona (R17). |
| D4 | Vi serve qualche altro indicatore (ricavi per tipo di servizio, sottoprodotti, tempi per linea)? | Titolare | Oggi gli indicatori sono quelli di R6-R11. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/campaign_stats.py` (`window`, `kpis`, `compare`, `daily`, `customers`, `zones`, `cultivars`, `ensure_campaigns`; `MAX_CAMPAIGNS=2`, `MAX_LIMIT=500`): pesate per intervallo di `occurred_at` (mai `__date`), moliture per `MillingBatch.completed_at`, nessun filtro sul conto (`Weighing.account`); ricavi da `services/analytics.revenue_by_customer` (solo `ACCOUNT_THIRD_PARTY`; da c00e98e7 un prezzo di listino di 0 € vale 0, non il prezzo della configurazione).
- Viste: `views/campaign_stats.py` (`/campaigns/`, `/stats/campaigns/?ids=&as_of=MM-GG`, `/stats/campaigns/{id}/daily|customers|zones|cultivars/`), tutte `roles_required(*STAFF)`; 400 `invalid_as_of`, `invalid_order`, `invalid_zone`, 404 `not_found`. Da c6a6025a `StatsError` è un `DomainError` (400 con `field`) e lo risponde il gestore comune degli errori, senza i `try` delle viste. `GET /campaigns/` crea le righe `Campaign` mancanti dalla prima pesata (`ensure_campaigns`).
- Scheda Operatività: `GET /operations/insights/` (`services/insights.py`, vedi UC-CTR-01); da 2f7fba00 `pages/StatsPage.jsx` mostrava in «Tempo medio molitura (min)» `kpis.avg_milling_minutes` con `stats.milling_from_settings` quando `estimates_source.milling` era `configured`, altrimenti `avg_milling_minutes_actual`, che da f8999afa è nullo senza misure (prima 50 fisso) e da ee895ff3 è la media delle ultime `MEASURED_RECENT` (20). Da ed72b6a8 il valore è sempre `avg_milling_minutes_actual` (nullo: «—»), con `stats.milling_measured` (`_one`/`_other`, `measured_counts.milling`, `stats-avg-milling-count`) quando c'è almeno una misura e, con `estimates_source.milling` `configured`, `stats.milling_from_settings` con i minuti di `kpis.avg_milling_minutes` (`stats-avg-milling-source`); da aa5eb195 `StatTile` e `Figures` stanno in `src/ui`; da 89aedbd `pages/StatsPage.jsx` mostra `kpis.expected_kg_per_hour` ed `expected_kg_per_day` sotto il riquadro dei kg/ora (`stats.expected_throughput`, `stats.expected_unset` se sono entrambi 0).
- UI: `apps/web-ui/src/pages/StatsPage.jsx`, `features/campaign-stats/CampaignStatsTab.jsx` (da 40050ac1 l'unità `campaign_stats.metric_axis.<metric>` è un testo sopra il grafico, `cstats-chart-axis`, non più lo `yAxisLabel` ruotato che finiva sul titolo, R24; test `__tests__/CampaignStatsTab.test.jsx`; `fetchCustomers` pagina da 500 fino al totale; nella tabella dei clienti `partite` e `oil_kg` hanno `defaultHidden` da 24b01e2, il CSV le contiene; `toCsv` in `lib/format.js`: BOM, `;`, virgola decimale; da 0ebc50ce il file si scarica con `saveBlob` di `lib/download.js` e il «Riprova» di un errore è quello di `ErrorAlert`, `cstats-retry`), `campaignStats.js`. La riga `mixed` delle zone arriva dal servizio ma la pagina non la mostra.
- Test: `apps/backend/oilmill/tests/test_campaign_stats.py`; E2E `tests/e2e/campaign-stats.spec.js`.
- Specifica: `docs/specs/fase-2-funzioni-competitor.md` F7; data di molitura per campagna da `docs/specs/amministrazione-sian.md` §6.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R8 | La specifica F7 filtra le partite per `QueueTicket.campaign`; il codice usa `MillingBatch.completed_at`, per scelta documentata (amministrazione-sian §6). | Aggiornare la specifica F7. |
| X2 | R6, R11, D1 | Kg, conferimenti e clienti includono pesate `own` (acquisti e conferimenti dei soci), i ricavi no. | Filtrare per conto, o mostrare i kg divisi per conto, secondo D1. |
| X3 | R15 | Il venditore di olive (cliente di una pesata `own`) compare in tabella con kg ma senza partite: le partite `own` non hanno cliente (`ticket__customer_id` nullo) e non si agganciano a lui. | Escludere le pesate `own` dalla tabella o aggiungere una colonna del conto. |
| X4 | R17 | Per le zone le partite miste finiscono nella riga `mixed`, che la pagina non mostra: la somma delle partite per zona non torna con «Partite molite». | Mostrare una riga «Più zone», come «Miscela» per le cultivar. |
| X5 | R19 | Gli indicatori della scheda «Operatività» sono calcolati su tutta la storia, non sulla campagna scelta. Il 29/12/2026 ee895ff3 ha portato il solo tempo medio alle ultime 20 moliture: kg e litri all'ora restano su tutta la storia, e nessuno segue la campagna, quindi la differenza resta. | Limitarli alla campagna, insieme a UC-CTR-01 D1. |
