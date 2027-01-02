---
id: UC-CTR-01
titolo: La dashboard
area: Controllo e regole
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 9
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CTR-01 · La dashboard

## In breve
La «Dashboard» è la prima pagina che l'ufficio vede dopo l'accesso. Riassume la giornata e la campagna (di default quella in corso): clienti, pesate, coda, olio, botti, lo stato della bilancia e del muletto, le scadenze SIAN e le previsioni della coda (quando inizierà e finirà la molitura di ogni partita).

Si aggiorna da sola: serve a capire a colpo d'occhio come va il lavoro e se un dispositivo ha smesso di comunicare.

## Chi lo fa e quando
- **Ufficio, Amministrazione, Titolare**: la tengono aperta durante la giornata.
- Gli altri ruoli non la vedono: il tablet della molitura apre la «Coda», il mulettista la «Vista tablet», chi è in sola lettura le «Impostazioni».

## Prima di iniziare
- Per lo stato dei dispositivi: bilancia e muletto devono essere registrati come dispositivi (vedi [UC-ACC-05](../accesso/UC-ACC-05-dispositivi.md)).
- Per previsioni sensate: i tempi attesi in «Impostazioni › Molitura e tempi attesi» devono essere giusti.

## Come si svolge
1. Dopo l'accesso si apre la dashboard. Sotto il titolo dice la campagna e l'ora dell'ultimo aggiornamento: «Campagna 2026/27, in corso · aggiornata alle …».
2. Con «Campagna» si sceglie un'altra campagna; «Giorno», «Settimana» o «Mese» scelgono il periodo del grafico (passo 6).
3. In alto i numeri: «Clienti della campagna» (con «su N in anagrafica»), «Pesate della campagna», «Olio prodotto nella campagna» (in kg, con i litri e la parte del conto terzi e del conto proprio), «In coda ora», «Olive pesate oggi», «Olio in botte ora» con le «botti attive».
4. Il riquadro «Dispositivi» mostra ogni dispositivo con il suo nome («Bilancia», «Muletto», «Sonde di temperatura», «Impianto»; un dispositivo con un altro nome compare come è stato registrato) e «ultimo contatto N min fa», «nessun contatto» o «Revocato».
5. Sotto, le scadenze SIAN (in scadenza e scadute), con il collegamento al «Registro SIAN».
6. Il grafico delle pesate del periodo scelto, con «Totale», «Massimo», «Minimo», «Conteggio».
7. «Coda per stato» conta le partite in ogni stato («Le partite in corso adesso; pronte e ritirate nella campagna …»).
8. «Previsioni operative» dice da dove vengono le stime, mostra i tempi medi e, per le partite in molitura e poi per quelle in coda (8 righe in tutto), l'attesa stimata, l'inizio e la fine stimati.
9. «Riempimento botti» elenca le botti con litri e percentuale di riempimento.

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | La dashboard la vedono solo titolare, amministratori e ufficio, ed è la loro prima pagina dopo l'accesso. | Permesso |
| R2 | «Clienti della campagna» conta i clienti con almeno una pesata validata nella campagna (dal 1° luglio al 30 giugno), non tutta l'anagrafica, che si legge sotto: «su N in anagrafica». | Calcolo · cambiata il 29/12/2026 |
| R3 | «Pesate della campagna» conta le pesate validate con data nella campagna. | Calcolo · cambiata il 29/12/2026 |
| R4 | «In coda ora» conta le partite che sono «In coda» adesso. | Calcolo · cambiata il 29/12/2026 |
| R5 | «Olive pesate oggi» somma i kg netti delle pesate validate di oggi (giorno italiano), di ogni conto: terzi, conto proprio, soci. | Calcolo · cambiata il 29/12/2026 |
| R6 | «Olio prodotto nella campagna» somma i kg di olio delle moliture completate in un giorno della campagna, come le statistiche ([UC-CTR-02](UC-CTR-02-statistiche-campagna.md) R8). Sotto mostra i litri e i kg del conto terzi e del conto proprio (le partite del frantoio, compresi i conferimenti dei soci). | Calcolo · cambiata il 29/12/2026 |
| R7 | «Olio in botte ora» somma i litri presenti ora in tutte le botti; «botti attive» sono quelle con olio. | Calcolo · cambiata il 29/12/2026 |
| R8 | «Dispositivi»: un dispositivo attivo è segnato in rosso se non si fa sentire da più di 12 minuti o non si è mai fatto sentire. Un dispositivo con l'accesso revocato resta nell'elenco, in grigio, con «Revocato». | Avviso · cambiata il 29/12/2026 |
| R9 | Un dispositivo che smette di comunicare si vede solo qui: nessuna notifica avvisa l'ufficio. | Avviso |
| R10 | Le scadenze SIAN si vedono solo a chi può leggere il «Registro SIAN» (ufficio, amministratori, titolare). | Permesso |
| R11 | Il grafico delle pesate somma i kg delle pesate validate: per ora con «Giorno», per giorno negli ultimi 7 giorni con «Settimana» (all'apertura) e negli ultimi 30 con «Mese», oggi compreso. | Calcolo |
| R12 | «Massimo» e «Minimo» sono la pesata singola più pesante e più leggera del periodo; senza pesate restano vuoti. | Calcolo |
| R13 | «Coda per stato» conta le partite «Registrate», «Accettate», «In coda» e «In molitura» che sono in quello stato adesso, e le «Pronte» e «Ritirate» con la molitura completata nella campagna; la pagina lo dice: «Le partite in corso adesso; pronte e ritirate nella campagna …». | Calcolo · cambiata il 29/12/2026 |
| R14 | Per ognuno dei tre tempi («Pesata → Coda», «Coda → Inizio molitura», «Durata molitura») le previsioni usano la media delle ultime 20 operazioni misurate, quando ce ne sono almeno 3. Finché non ci sono, usano i tempi di «Impostazioni › Molitura e tempi attesi» («Pesata → coda» 15 minuti, «Coda → molitura» 25, «Durata di una molitura» 50). Questi tempi sono di almeno 1 minuto: un valore più basso non si salva. Un tempo rimasto a 0 da prima di questo limite vale come non indicato: le previsioni usano 15, 25 o 50 minuti, e l'aggiornamento del programma ha già riportato a questi valori i tempi salvati a 0. | Calcolo · configurabile · cambiata il 30/12/2026 |
| R15 | La previsione c'è per le partite «In molitura» e «In coda». In ordine di coda, ogni partita in coda prende la prima linea che si libera e la tiene per la durata stimata di una molitura (R14), qualunque sia il peso delle olive. Le linee sono le «Moliture contemporanee» (1). | Calcolo · configurabile · cambiata il 29/12/2026 |
| R16 | Una partita in molitura ha attesa 0, come inizio il suo inizio reale e come fine l'inizio più la durata stimata (R14), mai prima di adesso; a quella fine libera la sua linea. | Calcolo · cambiata il 29/12/2026 |
| R17 | «Prossimo avvio molitura previsto tra N minuti» vale 0 quando c'è una linea libera e almeno una partita in coda. | Calcolo |
| R18 | «Ciclo completo medio» (dalla prima pesata alla fine della molitura) e «Produttività media» (litri all'ora) si calcolano sulle moliture registrate di tutte le campagne. | Calcolo |
| R19 | La tabella delle previsioni mostra il nome completo del cliente: per questo la dashboard è solo dell'ufficio. | Permesso |
| R20 | «Riempimento botti» elenca tutte le botti, anche quelle dismesse, e il totale «N botti» le conta. | Calcolo |
| R21 | La dashboard si aggiorna da sola un secondo dopo ogni pesata, cambio della coda o di un cliente, e comunque ogni minuto. | Automatico |
| R22 | Se un aggiornamento non riesce, i numeri restano con la scritta «Dati delle HH:MM, non aggiornati.» | Avviso |
| R23 | «Kg moliti all'ora» e «Kg moliti al giorno» di «Impostazioni › Molitura e tempi attesi» non cambiano nessun numero né previsione della dashboard: si leggono soltanto in «Statistiche» › «Operatività», accanto ai valori reali ([UC-CTR-02](UC-CTR-02-statistiche-campagna.md) R22). | Calcolo · cambiata il 29/12/2026 |
| R24 | La dashboard conta di default la campagna in corso e la nomina sotto il titolo («Campagna 2026/27, in corso»). Con «Campagna» se ne sceglie un'altra («Campagna 2025/26»): cambiano «Clienti della campagna», «Pesate della campagna», «Olio prodotto nella campagna» e le «Pronte» e «Ritirate» di «Coda per stato». «In coda ora», «Olive pesate oggi», «Olio in botte ora», il grafico delle pesate, le previsioni e le botti restano di adesso. La campagna scelta resta riaprendo la pagina dallo stesso indirizzo. | Calcolo · cambiata il 29/12/2026 |
| R25 | Sotto «Previsioni operative» la pagina dice da dove vengono le stime (R14): «Stime dalla media delle ultime operazioni registrate.», oppure «Stime dai tempi attesi delle Impostazioni, finché non ci sono almeno 3 operazioni registrate.». Se i tre tempi hanno origini diverse dice «Stime dalla media delle ultime operazioni dove ce ne sono almeno 3, altrimenti dai tempi attesi delle Impostazioni.» e sotto ogni tempo «media misurata» o «dalle Impostazioni». | Avviso · cambiata il 29/12/2026 |
| R26 | Nella tabella delle previsioni una partita in molitura ha «—» come «Attesa stimata» e «In molitura dalle HH:MM» come «Inizio stimato». | Calcolo · cambiata il 29/12/2026 |
| R27 | Se la campagna in corso non ha ancora pesate validate e ce n'è una precedente, la pagina dice «Nessuna pesata ancora nella campagna 2026/27.» e offre «Mostra la campagna 2025/26». | Avviso · cambiata il 29/12/2026 |
| R28 | Se la lettura della dashboard non riesce, al posto delle card compare l'errore con «Riprova»: la pagina non mostra mai card a 0, né i numeri di un altro periodo o di un'altra campagna. Sul telefono le card sono due per riga e il prossimo avvio è detto a parole, per esempio «La prossima partita in coda può entrare in molitura subito.» o «Nessuna partita in coda da avviare.». | Automatico · cambiata il 01/01/2027 |

## Esempio
Una linea («Moliture contemporanee» 1), «Durata di una molitura» 50 minuti, meno di 3 moliture misurate. Alle 10:00 la partita 13 è in molitura dalle 9:40; in coda ci sono le partite 14, 15 e 16.

| Partita | Attesa stimata | Inizio stimato | Fine stimata |
|---|---|---|---|
| 13 (in molitura) | — | In molitura dalle 09:40 | 10:30 |
| 14 | 30 min (50 − 20) | 10:30 | 11:20 |
| 15 | 80 min | 11:20 | 12:10 |
| 16 | 130 min | 12:10 | 13:00 |

La partita 15 da 2.000 kg e la 16 da 200 kg hanno la stessa durata stimata (R15). «Prossimo avvio molitura previsto tra 30,0 minuti». Con almeno 3 moliture misurate, per esempio di 40, 45 e 50 minuti, la durata stimata diventa 45 minuti e la partita 13 finisce alle 10:25 (R14, R16).

## Che cosa resta registrato
- Niente: la dashboard legge soltanto.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Moliture contemporanee» (Impostazioni › Molitura e tempi attesi) | 1 | Quante partite si prevedono in molitura insieme (R15). |
| «Durata di una molitura» (Impostazioni › Molitura e tempi attesi) | 50 minuti (almeno 1) | Durata di ogni partita nelle previsioni, finché non ci sono 3 moliture misurate (R14, R15). |
| «Pesata → coda» (Impostazioni › Molitura e tempi attesi) | 15 minuti (almeno 1) | Tempo medio mostrato, finché non ci sono 3 operazioni misurate (R14). |
| «Coda → molitura» (Impostazioni › Molitura e tempi attesi) | 25 minuti (almeno 1) | Tempo medio mostrato, finché non ci sono 3 operazioni misurate (R14). |
| «Kg moliti all'ora», «Kg moliti al giorno» (Impostazioni › Molitura e tempi attesi) | 0 | Nessuno sulla dashboard: si mostrano in «Statistiche» › «Operatività» (R23). |

## Casi d'uso collegati
- [UC-ACC-05 · Collegare e controllare i dispositivi](../accesso/UC-ACC-05-dispositivi.md): lo stato di bilancia e muletto.
- [UC-MOL-02 · Gestire la coda di molitura](../molitura/UC-MOL-02-gestire-coda.md) e [UC-MOL-03 · Mostrare la coda ai clienti](../molitura/UC-MOL-03-coda-pubblica.md): le stesse previsioni vanno sulla TV e sul QR.
- [UC-SIA-05 · Tenere sotto controllo le scadenze SIAN](../sian/UC-SIA-05-scadenze.md): il riquadro delle scadenze.
- [UC-CTR-02 · Statistiche della campagna](UC-CTR-02-statistiche-campagna.md): i numeri per campagna.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): l'altro posto dove vedere cosa c'è da fare.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Il programma ora fa così: clienti, pesate, olio prodotto e le partite «Pronte» e «Ritirate» sono della campagna, di default quella in corso, che la pagina nomina e permette di cambiare; a luglio, finché la nuova campagna non ha pesate, propone la precedente (R2, R3, R6, R13, R24, R27). Va bene? | Titolare | Prima erano totali da sempre; poi della campagna in corso, senza dirlo né poterla cambiare. |
| D2 | Il programma ora fa così: le previsioni usano la media delle ultime 20 operazioni misurate, quando ce ne sono almeno 3, invece dei 50 minuti impostati (R14), e la pagina dice da dove vengono (R25). Va bene? | Titolare, Molitura | Decisa dall'integratore il 30/12/2026 (scelta 32 del piano di ripresa): il titolare può cambiarla. Prima i tempi misurati non si usavano e la pagina diceva sempre «Stime calcolate dai tempi attesi delle Impostazioni.». |
| D3 | Le previsioni devono tenere conto dei kg della partita? | Titolare, Molitura | Decisa dall'integratore il 30/12/2026 (scelta 32 del piano di ripresa): il titolare può cambiarla. Oggi una partita da 2.000 kg e una da 200 kg durano uguale (R15). |
| D4 | Quante partite molite insieme, cioè quante linee lavorano in parallelo? | Titolare | Oggi il valore è 1 (R15). |
| D5 | Se la bilancia o il muletto smettono di comunicare, chi deve saperlo e come? | Pesatore, Mulettista, Ufficio | Oggi si vede solo sulla dashboard (R9). |
| D6 | «Olive pesate oggi» deve contare anche le olive comprate dal frantoio e i conferimenti dei soci? | Titolare | Oggi conta ogni pesata validata (R5). |
| D7 | Il programma ora mostra «Kg moliti all'ora» e «Kg moliti al giorno» accanto ai valori reali in «Statistiche» › «Operatività», ma non li usa per le previsioni (R23): va bene, o devono servire a stimare la durata delle moliture (D3)? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 32 del piano di ripresa): il titolare può cambiarla. Prima non si vedevano da nessuna parte; le previsioni usano ancora solo «Durata di una molitura». |

<!-- tecnico -->
## Riferimenti tecnici
- Vista: `dashboard_summary` in `apps/backend/oilmill/views/settings_dashboard.py` (`GET /api/v1/dashboard/summary/?period=day|week|month&campaign=`): da 1ac2ddc `_campaign_from` (id o etichetta `2025/26`, 404 `not_found` con `field`; senza, `Campaign.current()`), `_campaign_totals` (pesate validate per `occurred_at` nella campagna, `customers` distinti, `MillingBatch` per `completed_at`: `oil_kg_total`, `oil_kg_third_party`, `oil_kg_own`, `oil_liters_total`; `completed` e `collected` della campagna), `ACTIVE_STATUSES` contati adesso, `customers_total` (tutta l'anagrafica), `campaign`, `previous_campaign`; `StorageTank.objects.all()` (anche con `retired_at`). Da 29be4b7b `pages/Dashboard.jsx` invia `campaign` (scelta `dashboard-campaign` da `GET /campaigns/`, altrimenti `campaign` e `previous_campaign` del riepilogo; da bc33fccd nell'indirizzo, `?campaign=`), nomina la campagna (`dashboard.campaign_current`/`campaign_past`, `dashboard-campaign-label`), mostra `customers_total`, `oil_kg_total` con `oil_liters_total`, `oil_kg_third_party` e `oil_kg_own` (`dashboard.metrics.oil_split`) e, con la campagna in corso senza pesate e una precedente, `dashboard-campaign-empty` con `dashboard-previous-campaign`; `dashboard.welcome` non c'è più; `device_status` con `DEVICE_STALE_AFTER=12 min` (`device_auth.HEARTBEAT_EVERY=1 min`); serie per giorno da `services/analytics.kg_by_day`; da 6e8c1216 `charts` ha `period_weights` e `queue_by_status`, senza il doppione `daily_weights`.
- Permessi: da fc2f72e `dashboard_summary` ha `roles_required(*STAFF)` e `operations_insights` `roles_required(*QUEUE_OPERATORS)` (stessi ruoli di prima; il 403 è quello di DRF con `code` `permission_denied`). UI: route `dashboard` con `roles: STAFF` e `redirectIfDenied`; `landingPathFor` in `routes.jsx`.
- Previsioni: `services/insights.build_operations_insights`: da d3b10a1 `_estimate` (`MEASURED_MIN=3`, `MEASURED_RECENT=20`: la media delle ultime misure, altrimenti `config.expected_*_minutes or default`) e `kpis.estimates_source` (`measured`|`configured`), che da 29be4b7b `Dashboard.jsx` legge (`estimatesSource`: `measured`, `configured` o `mixed`; testo `dashboard.prediction_desc_<source>`, `dashboard-estimates-source`; nel caso misto `dashboard.estimate_<source>` sotto ogni tempo); da ee895ff3 le medie `*_actual` e `measured_counts` (f8999afa, con `window`) leggono le stesse ultime 20 misure della stima, e un tempo configurato vale com'è (niente `or 50`): il default solo se manca; da 3d1f73f3 anche un tempo configurato `<= 0` vale come mancante (`services/insights.py:56-57`), e la migrazione dei dati `0152_expected_durations_zero_default` (indietro nessun effetto: quali erano 0 non si sa più) riporta a 15, 25 e 50 i tempi salvati `<= 0`; `AppConfigurationSerializer` rifiuta sotto 1 minuto (`min_value: 1`, 400 sul campo) `expected_weighing_to_queue_minutes`, `expected_queue_to_milling_minutes` ed `expected_milling_minutes`; da 5ae6bcc una previsione anche per ogni `STATUS_MILLING` (`estimated_start_at` = `batch.started_at`, `estimated_end_at` = inizio + durata stimata, mai prima di adesso, `estimated_wait_minutes` 0), e ogni previsione ha `status`; `milling_capacity` minimo 1; `avg_total_cycle_minutes` e la produttività su tutti i `MillingBatch`. `expected_kg_per_hour` e `expected_kg_per_day` sono restituiti nei `kpis` e nessun calcolo li usa; dal commit 89aedbd li mostra `pages/StatsPage.jsx` nella scheda Operatività (`stats.expected_throughput`, `stats.expected_unset` quando sono 0), non la dashboard.
- UI: `apps/web-ui/src/pages/Dashboard.jsx` (`REFRESH_EVENTS = weighing., queue., customer.`, `REFRESH_DELAY_MS=1000`, `FALLBACK_REFRESH_MS=60000`; la tabella delle previsioni mostra `predictions.slice(0, 8)`, e per `status === 'milling'` «—» e `dashboard.table.milling_since`; da 8e6f2e0f un dispositivo con `is_active` falso ha `dashboard.devices.revoked`, `dashboard-device-revoked`; da fde74027 `dashboard.devices.last_seen` dice «ultimo contatto {{minutes}} min fa» e `never_seen` «nessun contatto», prima «visto … min fa» e «mai visto»; da 4194b81b il nome del token di `ensure_device_tokens` si legge con `dashboard.devices.kinds.<name>` (`scale`, `forklift`, `temperature`, `plant`), un altro nome resta com'è; da 082204d3 `dashboard.metrics.active_tanks` e `dashboard.storage_tanks` hanno le forme `_one` e `_other`; da aa5eb195 `StatTile` e `Figures` vengono da `src/ui`), `features/sian/SianDeadlinesPanel.jsx` (`GET /sian/deadlines/`, capability `sian.read`).
- Test: `apps/backend/oilmill/tests/test_dashboard_summary.py`; E2E `tests/e2e/dashboard.spec.js`.
- ROADMAP: l'ETA sui kg/ora è rinviata dalla Fase 1 (piano-ripresa §6).
- Da a91c8e4a (#131) `Dashboard.jsx` non mostra card con una lettura fallita e una risposta vecchia non sovrascrive quella nuova (R28); il prossimo avvio a parole è `dashboard.next_start_now` / `next_start_none` (`Dashboard.jsx:175`).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R14, D2 | `insights.py` usa `config.expected_*_minutes or actual`: con i default 15/25/50 i tempi misurati non si usano mai, mentre `dashboard.prediction_desc` dice «sulla base delle operazioni recenti». **In parte risolta in 24b01e21**: il testo ora dice «Stime calcolate dai tempi attesi delle Impostazioni.», coerente con il calcolo (la seconda proposta); resta da decidere con D2 se le previsioni debbano usare i tempi misurati. **Risolta in d3b10a1 e 5ae6bcc il 29/12/2026**: con almeno 3 operazioni misurate vale la media delle ultime 20, e anche le partite in molitura hanno la loro fine stimata (R14-R16); da confermare con D2. Il testo di 24b01e21 ora non torna più: X7. Da ee895ff3 le medie mostrate e la stima usano la stessa finestra delle ultime 20 misure. | Usare la media misurata quando ci sono abbastanza moliture, o cambiare il testo; da decidere con D2. |
| X2 | R3, R6, R13, D1 | Totali senza filtro di campagna (`views/settings_dashboard.py`, righe dei `totals` e di `queue_counts`). **Risolta in 1ac2ddc il 29/12/2026**: la campagna in corso di default (R2, R3, R6, R13); da confermare con D1. La pagina non mostra la campagna e non permette di sceglierla: X8. | Filtrare per `Campaign.current()` secondo D1. |
| X3 | R23 | `expected_kg_per_hour` ed `expected_kg_per_day` si impostano in Impostazioni ma nessun calcolo né pagina li usa. **In parte risolta in 89aedbd il 29/12/2026**: la scheda Operatività delle statistiche li mostra accanto ai «Kg / ora (reale)» («Attesi: …/h, … al giorno», oppure «Valori attesi non impostati nelle Impostazioni»). Scarto: non servono all'ETA sui kg e restano nella pagina delle Impostazioni; nessun calcolo li usa ancora (R23). Da confermare con D7. | Usarli per l'ETA sui kg (D3) o toglierli dalla pagina. |
| X4 | R20 | Il riempimento delle botti include le botti dismesse (`retired_at`). | Escluderle, come fanno i carichi. |
| X5 | R1 | Controllo del ruolo dentro il metodo con `IsAuthenticated`, invece di `roles_required(*STAFF)` (e `roles_required(*QUEUE_OPERATORS)` per `operations_insights`). **Risolta in fc2f72e il 29/12/2026**: i controlli sono nelle `permission_classes`, con gli stessi ruoli (R1). | Portare i controlli in `permission_classes`. |
| X6 | R9, D5 | Nessun evento all'ufficio per un dispositivo che non si fa sentire. | Un evento del gruppo `staff` (per esempio `device.stale`), secondo D5. |
| X7 | R14, R25 | Da d3b10a1 le stime usano i tempi misurati appena ce ne sono 3, ma `dashboard.prediction_desc` (`locales/it/dashboard.json:30`, mostrato da `pages/Dashboard.jsx:235`) dice ancora «Stime calcolate dai tempi attesi delle Impostazioni.» e la pagina non legge `kpis.estimates_source`. **Risolta in 29be4b7b il 29/12/2026**: il testo segue `estimates_source`, con un terzo caso misto (R25). | Scegliere il testo da `estimates_source`, per esempio «Stime dalle ultime operazioni misurate.» oppure quello di oggi. |
| X8 | R24, D1 | `pages/Dashboard.jsx:45` chiama `/dashboard/summary/?period=` senza `campaign` e ignora `campaign`, `previous_campaign`, `customers_total` e `oil_kg_*` (1ac2ddc): la pagina non dice che i numeri sono della campagna in corso, a luglio mostra zeri senza spiegazione e «Olio prodotto» resta in litri. Le righe in molitura delle previsioni (5ae6bcc) non hanno lo stato (R26). **Risolta in 29be4b7b e bc33fccd il 29/12/2026**: la campagna si nomina e si sceglie (anche nell'indirizzo), la campagna in corso vuota propone la precedente, l'olio è in kg con i litri e la divisione per conto, e le partite in molitura dicono «In molitura dalle …» (R6, R24, R26, R27); da confermare con D1. | Mostrare l'etichetta della campagna con la scelta della campagna e il rimando alla precedente quando quella in corso è vuota; olio in kg; stato nella tabella delle previsioni. Da decidere con D1. |
| X9 | R14 | Da ee895ff3 `_estimate` usa il tempo configurato anche quando è 0 (`configured if configured is not None else default`, `services/insights.py:56`), mentre prima lo 0 tornava a 15, 25 o 50. I campi non sono nulli (`models.py:1179-1181`) e non c'è una migrazione dei dati: un'installazione che aveva salvato 0 prima del minimo di 1 minuto ha previsioni a 0 minuti finché qualcuno non salva un valore. Senza dati in produzione riguarda solo installazioni di prova. **Risolta in 3d1f73f3 il 30/12/2026**: `_estimate` tratta come assente un tempo `<= 0` e la migrazione dei dati 0152 riporta gli 0 salvati a 15, 25 e 50 minuti (R14): le due proposte insieme. | Una migrazione dei dati che riporti gli 0 ai valori iniziali, o lo 0 trattato come assente in `_estimate`. |
