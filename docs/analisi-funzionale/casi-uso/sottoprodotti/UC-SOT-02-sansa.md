---
id: UC-SOT-02
titolo: Tenere il registro della sansa
area: Sottoprodotti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 11
aggiornato: 2027-01-01
codice: 26fd266a
---

# UC-SOT-02 · Tenere il registro della sansa

## In breve
Ogni molitura produce sansa. Il gestionale la calcola con la percentuale dichiarata al SIAN, tiene la giacenza teorica, registra le uscite (sansificio, biogas, altri stabilimenti, rifiuto), la sansa che il cliente si porta via, gli inventari e i DDT. Uscite e inventari preparano le bozze del registro SIAN, che l'amministratore rivede e conferma.

## Chi lo fa e quando
- **Sistema**: registra la produzione teorica al completamento di ogni molitura.
- **Ufficio** (anche amministratori e titolare): registra uscite, ritiri dei clienti, inventari, sceglie chi tiene la sansa di una partita ed emette i DDT, dalla pagina «Sottoprodotti», scheda «Sansa».
- **Chi può rettificare** (all'inizio solo gli amministratori): giacenza iniziale, storni, annullamento degli inventari, sansa delle moliture rimaste senza.
- Durante la campagna; l'inventario quando si conta la sansa nel piazzale.

## Prima di iniziare
- Un amministratore ha indicato la «Percentuale di sansa dichiarata al SIAN» (Regole amministrative › Sottoprodotti), copiandola dall'anagrafica SIAN dello stabilimento. Senza, la scheda mostra «Manca la percentuale di sansa dichiarata al SIAN».
- Il sansificio o la ditta che ritira è in anagrafica clienti, con partita IVA e codice soggetto SIAN.
- I dati del frantoio (mittente dei DDT) sono completi nelle impostazioni (vedi [UC-ACC-04](../accesso/UC-ACC-04-dati-frantoio.md)).

## Come si svolge
1. Una molitura viene completata: nella scheda «Sansa» compare la «Produzione teorica» della partita.
2. Quando la sansa esce, l'ufficio preme «Nuova uscita», sceglie la «Destinazione», scrive i kg, la data e la «Controparte».
3. Il sistema mostra il codice SIAN proposto e registra l'uscita; nel registro SIAN nasce la bozza.
4. Dall'uscita l'ufficio preme «Emetti DDT», controlla destinatario, causale e trasporto, e stampa il DDT.
5. Quando si conta la sansa, l'ufficio registra l'«Inventario» con la giacenza fisica e, se c'è, il verbale.
6. La differenza con la giacenza teorica diventa un calo o un supero, con la sua bozza SIAN.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il cliente si porta via la sansa della sua partita | «Ritiro del cliente»: si sceglie la partita e i kg. Vale solo se la sansa di quella partita è del cliente, per la regola generale o per la scelta della partita (V8). |
| V2 | Sansa smaltita come rifiuto | Destinazione «Rifiuto»: servono codice EER, numero del FIR e il FIR. Nessun DDT: il documento è il FIR. |
| V3 | Sansa portata in un altro stabilimento del frantoio o reimpiegata in azienda | Destinazioni «Altro stabilimento proprio» (G5) o «Reimpiego nell'impresa» (G9): senza controparte il DDT va alla sede propria. |
| V4 | Prima campagna con il gestionale | Chi può rettificare registra la «Giacenza iniziale» con il motivo. |
| V5 | Uscita sbagliata | Chi può rettificare la storna con il motivo; prima va annullato il DDT, se emesso. |
| V6 | Sansa umida sparsa su un terreno | Si registra anche lo spandimento e lo si collega alla sua uscita (vedi [UC-SOT-04](UC-SOT-04-spandimento.md)). |
| V7 | Molitura completata prima che ci fosse la percentuale | La scheda «Sansa» la elenca tra le «moliture senza la loro sansa»: chi può rettificare sceglie «Registra la sansa» e scrive il motivo (R38, R39). |
| V8 | Un cliente tiene la sansa della sua partita anche se la regola dice frantoio, o il contrario | Nell'elenco «Chi tiene la sansa delle partite» si sceglie «Cambia» sulla partita, poi «Al cliente», «Al frantoio» o «Come la regola (…)» (R9, R40). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Al completamento della molitura la produzione teorica = kg di olive della partita × «Percentuale di sansa dichiarata al SIAN» / 100, arrotondata al centesimo. | Calcolo · configurabile |
| R2 | La produzione teorica ha la data del completamento e non crea righe nel registro SIAN: il SIAN calcola la sansa dalla percentuale dello stabilimento. | Automatico |
| R3 | Se la percentuale manca al completamento, la molitura non registra sansa e non la recupera da sola quando la percentuale viene indicata dopo: resta nell'elenco delle moliture senza sansa (R38). | Automatico · cambiata il 29/12/2026 |
| R4 | Senza percentuale, uscite, ritiri dei clienti e inventari sono rifiutati. | Blocco |
| R5 | Cambiare la percentuale non ricalcola le moliture già completate. | Calcolo |
| R6 | Riaprire una molitura toglie la sua produzione teorica; al nuovo completamento si registra di nuovo. | Automatico |
| R7 | La sansa del conto terzi è del frantoio o del cliente secondo «A chi resta la sansa del conto terzi» (all'inizio: frantoio). | Automatico · configurabile |
| R8 | La sansa delle partite del conto proprio è sempre del frantoio. | Automatico |
| R9 | Per una singola partita l'ufficio sceglie chi tiene la sansa nell'elenco «Chi tiene la sansa delle partite» della scheda «Sansa»: con «Cambia» indica «Al cliente», «Al frantoio» o «Come la regola (…)». Prima di salvare il sistema avvisa: «La sansa già prodotta passa al nuovo proprietario.» | Conferma · cambiata il 29/12/2026 |
| R10 | Se il proprietario della sansa di una partita cambia dopo il completamento, la produzione si storna e si registra di nuovo con il nuovo proprietario, con la data originale. | Calcolo |
| R11 | Il proprietario non si cambia più se il cliente ha già ritirato sansa di quella partita. | Blocco |
| R12 | Giacenza teorica = entrate − uscite, separata per il frantoio e per ogni cliente con sansa. La giacenza fisica si conosce solo con l'inventario. | Calcolo |
| R13 | Codice SIAN proposto per destinazione: sansificio o ditta italiana G3, ditta estera G4, altro stabilimento proprio G5, biogas o compost di un'altra impresa G3, reimpiego nell'impresa G9, spandimento su terreni di terzi G3, rifiuto senza codice (lo sceglie l'amministratore). | Calcolo |
| R14 | Le uscite G3 e G4 richiedono la controparte, scelta tra i clienti in anagrafica. | Blocco |
| R15 | Partita IVA e codice soggetto SIAN della controparte non si controllano all'uscita ma alla conferma della bozza nel registro SIAN. | Blocco |
| R16 | Un'uscita come rifiuto richiede codice EER (6 cifre, con l'asterisco se pericoloso), numero del FIR (fino a 40 caratteri) e il file del FIR, che resta nell'archivio protetto. | Blocco |
| R17 | Le quantità sono in kg con due decimali e maggiori di zero, scritte a mano. La data può essere passata, mai futura. | Blocco |
| R18 | Un'uscita oltre la giacenza teorica di quel momento si registra con un avviso; il registro SIAN blocca però la sua bozza finché non si conferma un supero (G7) da inventario. | Avviso |
| R19 | Ogni uscita e ogni ritiro del cliente crea una bozza nel registro SIAN, da rivedere e confermare: mai inviata da sola. | Automatico |
| R20 | Il ritiro del cliente vale solo per una partita la cui sansa è del cliente e già prodotta. La pagina propone tutte le partite della campagna in corso la cui sansa resta al cliente, e solo quelle. | Blocco · cambiata il 29/12/2026 |
| R21 | La bozza della sansa del cliente nasce senza codice (TG3 o TG9 suggeriti): il codice lo sceglie l'amministratore prima di confermarla. | Automatico · scelta provvisoria |
| R22 | Un ritiro oltre la sansa del cliente si registra con l'avviso. | Avviso |
| R23 | La «Giacenza iniziale» della sansa la registra solo chi può rettificare, con un motivo da 10 a 200 caratteri; non crea righe SIAN. | Permesso · configurabile |
| R24 | L'inventario confronta la giacenza fisica con quella teorica del frantoio alla fine del giorno della conta (adesso, se la conta è di oggi). Riguarda solo la sansa del frantoio. | Calcolo |
| R25 | Fisica minore della teorica: un «Calo (inventario)» con bozza G6. Maggiore: un «Supero (inventario)» con bozza G7. Uguale: nessuna bozza. | Calcolo |
| R26 | Annullare un inventario (chi può rettificare, con motivo) storna la differenza e annulla la sua bozza, o la rettifica se già inviata. | Permesso · configurabile |
| R27 | Si stornano, una volta e con un motivo da 10 a 200 caratteri, solo uscite, ritiri e giacenze iniziali, e solo da chi può rettificare. La produzione si toglie riaprendo la molitura, calo e supero annullando l'inventario. | Blocco |
| R28 | Un'uscita con un DDT emesso si storna solo dopo aver annullato il DDT. | Blocco |
| R29 | Lo storno di un'uscita o di un ritiro annulla la sua bozza SIAN, o la rettifica se già inviata. | Automatico |
| R30 | Il DDT si emette per uscite e ritiri non stornati, mai per un rifiuto; un'uscita ha un solo DDT emesso. | Blocco |
| R31 | La data del DDT è oggi o passata fino a un anno; una data passata chiede un motivo. Non precede il giorno dell'uscita né l'ultimo DDT dell'anno. | Blocco |
| R32 | Il destinatario è la controparte (il cliente, per un ritiro). G5 e G9 senza controparte vanno alla sede propria del frantoio; lo stabilimento di arrivo si scrive nelle note. | Calcolo |
| R33 | Causale proposta, modificabile: «Vendita sansa vergine di oliva» (sansificio, ditta estera), «Cessione sansa vergine di oliva» (biogas o compost, spandimento di terzi), «Trasferimento sansa vergine di oliva tra sedi» (G5), «… per il reimpiego nell'impresa» (G9), «Restituzione sansa vergine di oliva della molitura conto terzi» (ritiro). | Calcolo |
| R34 | I DDT della sansa usano la stessa numerazione annuale dei DDT dell'olio. | Calcolo |
| R35 | Il DDT richiede i dati del frantoio come mittente e un nominativo del destinatario. | Blocco |
| R36 | Con il «Valore della sansa» (€/t) indicato, se il valore della sansa lasciata al frantoio supera il 5 % del corrispettivo in denaro della partita, l'elenco «Chi tiene la sansa delle partite» lo segnala accanto al proprietario: «Sansa lasciata al frantoio per …: oltre il 5 % del corrispettivo (…).» Conta la sansa della partita ancora del frantoio: dopo un cambio di proprietario avanti e indietro la sansa conta una volta sola. È solo un'informazione, mai un blocco. | Avviso · configurabile · cambiata il 29/12/2026 |
| R37 | Lavorano sulla sansa ufficio, amministratori e titolare; tablet della molitura, mulettista e sola lettura no. | Permesso |
| R38 | La scheda «Sansa» elenca le moliture completate della campagna in corso che non hanno sansa («… moliture senza la loro sansa»), con le olive e la «Sansa teorica» calcolata con la percentuale di oggi. Senza moliture da recuperare l'elenco non compare; quelle delle campagne passate non compaiono mai. | Calcolo |
| R39 | «Registra la sansa» lo usa solo chi può rettificare, con un motivo da 10 a 200 caratteri, e solo con la percentuale indicata. La produzione prende la data del completamento, la percentuale di oggi e il proprietario che la partita ha in quel momento (R7). Vale solo per una molitura della campagna in corso: una di un'altra campagna è rifiutata (per esempio «La molitura è della campagna 2025/26: la sansa si registra solo per le moliture della campagna 2026/27.»), perché cambierebbe il registro di una campagna chiusa. | Permesso · configurabile · cambiata il 30/12/2026 |
| R40 | L'elenco «Chi tiene la sansa delle partite» mostra le partite della campagna in corso con sansa prodotta: «Prodotta», «Ritirata» e «Sansa a» (cliente o frantoio, con «come da regola» quando vale la regola generale). Una partita conto proprio non ha la scelta: la sua sansa resta al frantoio. | Calcolo |
| R41 | L'elenco «Chi tiene la sansa delle partite» è diviso in pagine: si sfogliano tutte le partite della campagna in corso, anche le più vecchie, per cambiare chi tiene la sansa e vedere l'avviso del 5 %. Si cerca anche per «Numero di partita o di cliente»: il numero intero, non una sua parte. | Calcolo · cambiata il 30/12/2026 |
| R42 | Il FIR di un'uscita come rifiuto e il verbale di un inventario si riscaricano dalla scheda «Sansa», con «Scarica il FIR» e «Scarica il verbale». | Registro |
| R43 | Un'uscita collegata a uno spandimento si storna solo dopo aver annullato lo spandimento: «In uno spandimento (n. …): si storna dopo averlo annullato.» | Blocco |

## Esempio
Percentuale dichiarata 40,00 %.

| Fatto | Calcolo | Risultato |
|---|---|---|
| Partita di 1.000,00 kg completata | 1.000 × 40 / 100 | +400,00 kg di produzione teorica, nessuna bozza |
| Inventario: teorica 5.000,00, fisica 4.700,00 | 4.700 − 5.000 | calo di 300,00 kg, bozza G6 |
| Inventario: teorica 5.000,00, fisica 5.200,00 | 5.200 − 5.000 | supero di 200,00 kg, bozza G7 |
| Valore 10,00 €/t, sansa 400 kg, corrispettivo 50,00 € | 0,4 t × 10 = 4,00 €; 5 % di 50 = 2,50 € | 4,00 > 2,50: avviso informativo accanto alla partita |
| Partita di 1.000,00 kg completata il 10/11 senza percentuale; il 20/11 si indica 40,00 % e si sceglie «Registra la sansa» | 1.000 × 40 / 100 | +400,00 kg di produzione teorica con la data del 10/11 |

## Che cosa resta registrato
- Ogni movimento con tipo, kg, data, proprietario, destinazione, controparte, EER e FIR, DDT, motivo, utente; gli storni collegati.
- Gli inventari con la giacenza teorica e fisica, il verbale nell'archivio protetto e l'eventuale annullamento.
- I DDT della sansa, con la loro numerazione e la copia congelata del documento.
- Nel «Registro attività»: produzioni, uscite, ritiri, inventari, cambi di proprietà, storni (senza i nomi di controparti e trasportatori).
- Nel registro SIAN: le bozze di uscite, ritiri e inventari.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Percentuale di sansa dichiarata al SIAN» (Regole amministrative › Sottoprodotti) | nessuno | Produzione teorica (R1); senza, tutto è fermo (R3, R4) |
| «A chi resta la sansa del conto terzi» (Regole amministrative › Sottoprodotti) | frantoio | Proprietario della sansa (R7) |
| «Valore della sansa» (Regole amministrative › Sottoprodotti) | nessuno | Avviso del 5 % (R36) |
| «Possono rettificare» (Regole amministrative › Giacenze) | «Solo gli amministratori» | Giacenza iniziale, storni, annullamento inventari, sansa delle moliture senza (R23, R26, R27, R39) |

## Casi d'uso collegati
- [UC-MOL-04 · Registrare la molitura e l'olio prodotto](../molitura/UC-MOL-04-registrare-molitura.md): il completamento che produce la sansa.
- [UC-SIA-01 · Preparare le registrazioni SIAN dagli eventi](../sian/UC-SIA-01-bozze-dagli-eventi.md) e [UC-SIA-02](../sian/UC-SIA-02-rivedere-confermare.md): le bozze G3…G9.
- [UC-PRO-02 · Emettere un DDT](../prodotto/UC-PRO-02-ddt.md): numerazione e annullamento dei DDT.
- [UC-SOT-01 · Produrre e vendere il nocciolino](UC-SOT-01-nocciolino.md), [UC-SOT-03 · Gestire le acque di vegetazione](UC-SOT-03-acque-vegetazione.md), [UC-SOT-04 · Pianificare e comunicare lo spandimento](UC-SOT-04-spandimento.md).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Qual è la percentuale di sansa dichiarata nell'anagrafica SIAN dello stabilimento? | Amministrazione | Senza, la sansa non si registra (R3, R4). |
| D2 | Il programma ora fa così (R9, R40): chi tiene la sansa di una singola partita si sceglie nella scheda «Sansa», e la sansa già prodotta passa al nuovo proprietario. Va bene? Di chi è di solito la sansa del conto terzi, e quali clienti la tengono? | Titolare | La regola generale la lascia al frantoio (R7). |
| D3 | Capita che un cliente si porti via la sansa giorni dopo, magari dopo la fine della campagna? | Ufficio | Oggi la pagina propone solo le partite della campagna in corso (R20). |
| D4 | Dove va di solito la sansa: sansificio, biogas, altri stabilimenti, terreni? | Titolare | Per controllare i codici proposti (R13). |
| D5 | Finché l'ICQRF non risponde, va bene che la sansa del cliente nasca senza codice e la scelga l'amministratore? | Amministrazione | È la scelta provvisoria 17 (R21). In pausa con l'ICQRF (piano di ripresa §8.1, n. 36). |
| D6 | Pesate la sansa in uscita sulla bilancia? Volete collegare la pesata all'uscita? | Pesatore, Ufficio | Oggi i kg si scrivono a mano (R17). |
| D7 | La ricevuta di conferimento deve dire al cliente a chi resta la sansa? | Titolare | La specifica lo prevedeva, la ricevuta oggi non lo dice. |
| D8 | Il programma ora fa così (R36): con il valore della sansa indicato, l'elenco delle partite segnala quando la sansa lasciata al frantoio supera il 5 % del corrispettivo. Va bene? Volete indicare il valore della sansa? | Titolare, Amministrazione | Senza il valore l'avviso non compare. |
| D9 | Il programma ora fa così (R38, R39): elenca le moliture della campagna in corso rimaste senza sansa, e chi può rettificare la registra con la percentuale di oggi alla data della molitura. Va bene? Vi servono anche quelle delle campagne passate? | Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 60 del piano di ripresa): il titolare può cambiarla. Le moliture delle campagne passate non compaiono nell'elenco (R38). |
| D10 | La giacenza iniziale di sansa e acque va lasciata solo a chi può rettificare, o anche all'ufficio? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 60 del piano di ripresa): il titolare può cambiarla. Oggi tutte e due le registra solo chi può rettificare, all'inizio solo gli amministratori (R23 e UC-SOT-03 R26). |
| D11 | Il programma ora fa così (R20, R41): l'elenco delle partite si sfoglia per pagine e si cerca per numero di partita o di cliente, e il ritiro del cliente propone tutte le partite della campagna. Va bene? Vi basta cercare il numero intero? | Ufficio | Prima mostravano al massimo le 100 partite più recenti, e l'elenco non si cercava. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/pomace.py` (`on_milling_completed` → `completion_warnings`, `_record_production`, `on_milling_reopened`, `set_ownership`, `customer_keeps`, `record_exit`, `record_customer_return`, `record_opening_balance`, `reverse_movement`, `record_inventory`, `void_inventory`, `issue_ddt`, `summary`, `value_warning`, `missing_productions` riga 409, `record_missing_production` riga 418 con 409 `milling_other_campaign {milling_batch_id, campaign, current_campaign}` per una molitura di un'altra campagna, 92cd73d9; `summary` riga 785 e `value_warning` riga 817 sommano solo le produzioni con `reversed_by__isnull=True`, 09899c17). Codici di uscita in `DESTINATION_SUFFIX`, tutti `verified=False`.
- DDT: `services/delivery_notes.py` `issue_pomace` (`POMACE_REASONS`, `OWN_SITE_DESTINATIONS`, `issue_day` con `MAX_BACK_DAYS`, serie `ddt:<anno>`).
- Viste: `apps/backend/oilmill/views/pomace.py` (`pomace/summary/`, `pomace/exits/`, `pomace/customer-returns/`, `pomace/opening-balance/` con `[POMACE, ADJUST]` alla riga 224, `pomace/missing-productions/` con `[POMACE, ADJUST_WRITES]` alla riga 433 (GET STAFF, paginato; POST `{milling_batch_id, reason}` `stock_adjustment_roles`), `pomace/movements/{id}/reverse/`, `.../ddt/`, `pomace/inventories/`, `pomace/partite/` (`PartiteView`, riga 385: campagna corrente, paginato, `?search=` uguale al numero di coda o di cliente, cf66917d, usato dalla pagina da 7aad5b3b), `pomace/partite/{ticket_id}/` PATCH `customer_keeps_pomace` (`PartitaView`, riga 408), `partita_payload` con `value_warning` (riga 361). `pomace/movements/` accetta `?spreadable=1` (aa2e0058, vedi UC-SOT-04). Permessi `capability("byproducts.pomace")` (STAFF) e `policy_roles("stock_adjustment_roles")`.
- Codici: 400 `counterparty_required` (manca nella richiesta), `invalid_milling`, `fir_required`, `invalid_eer_code`, `kg_weighing_mismatch`, `date_in_future` (una data futura, dal commit 6e8c1216, prima `invalid_date`, che resta per una data malformata o, per il DDT, più vecchia di un anno), `ddt_before_exit`; 409 `milling_other_campaign` (tradotto in `pomace.errors.milling_other_campaign` da 7aad5b3b; la pagina non propone moliture di altre campagne), `pomace_percent_missing`, `pomace_not_customer`, `partita_not_milled`, `pomace_already_moved`, `production_exists`, `production_empty`, `use_source_action`, `delivery_note_issued`, `movement_in_event`, `weighing_in_partita` (dal commit 6e8c1216, prima 400), `ddt_not_applicable`, `movement_in_ddt`, `movement_without_counterparty` (il DDT di un'uscita salvata senza controparte, `delivery_notes.issue_pomace`, dal commit 40d71018; prima 409 `counterparty_required`; in italiano la pagina mostra il testo del server, nelle altre lingue `offline.codes.movement_without_counterparty`), `ddt_date_before_previous`, `mill_data_missing`, `recipient_data_missing`; avvisi `pomace_theoretical_negative`, `pomace_value_over_5pct`.
- Impostazioni: `AdminPolicy.sian_pomace_percent` (null), `pomace_ownership_default` (`mill`), `pomace_value_per_tonne` (null); `QueueTicket.customer_keeps_pomace`.
- UI: `apps/web-ui/src/features/pomace/PomaceTab.jsx` (982ab80f: «Scarica il FIR», «Scarica il verbale»; dal commit 5b20c4ce il riepilogo scrive la «Percentuale dichiarata» con `formatNumber` a due decimali, «40,00 %», e l'«Ultimo inventario» con `formatDate`, «25/11/26», non più come li dà il server, test `pomace.test.jsx`), `PomaceExitFlyout.jsx` (non invia `weighing_id` né `owner_id`), `PomaceForms.jsx` (riga 101: `fetchAll` di `partite?customer_keeps=true`, a93e944d), `PomacePolicyPanel.jsx`, `PomaceMissing.jsx` (d2344754: elenco e «Registra la sansa» con `stock.adjust`), `PomacePartite.jsx` (e7aa648e: elenco e PATCH con `byproducts.pomace`; a93e944d ed ec0b74c7: `fetchPage` alla riga 39 con il pager della `DataTable`, una lettura per volta; 7aad5b3b: la ricerca della `DataTable` (`pomace-partite-search`, riga 143) diventa `?search=`; d5c38425: `pomace.warnings.pomace_value_over_5pct` accanto al proprietario).
- Test: `apps/backend/oilmill/tests/test_pomace.py`; E2E `tests/e2e/pomace.spec.js` (WGS-1…3, WGS-6).
- Specifiche: `docs/specs/parere-ondata-g.md` §2.2, §2.4-§2.7 (S-01…S-06, S-15, S-16). Domande esterne: Q-ICQRF-6…10 (codici TG, rifiuto, recipiente), commercialista (aliquota e DDT della sansa, soglia del 5 %).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R3 | Una molitura completata senza percentuale non avrà mai la sua produzione teorica: nessun ricalcolo quando la percentuale arriva. Resta solo riaprire la molitura o un supero G7. **In parte risolta in cf7e322 il 29/12/2026** (interfaccia d2344754): R38, R39. Resta che le moliture delle campagne passate non compaiono (`missing_productions` filtra `ticket__campaign=Campaign.current()`, `services/pomace.py:424`; il POST invece non controlla la campagna). Da confermare con D9. **Risolta in 92cd73d9 il 29/12/2026**: anche il salvataggio rifiuta una molitura di un'altra campagna (R39). Le campagne passate restano escluse, da confermare con D9. | Un'azione «Registra la sansa mancante» per le moliture completate senza produzione; da decidere con D9. |
| X2 | R9 | Il servizio `set_ownership` e la PATCH `pomace/partite/{id}/` esistono, ma nessuna pagina li usa: con il default `mill` il «Ritiro del cliente» non propone mai partite. **Risolta in e7aa648e il 29/12/2026**: R9, R40, V8 (`PomacePartite.jsx`, nella scheda «Sansa»). Da confermare con D2. | Aggiungere la scelta per partita (scheda Sansa o dettaglio della partita); da decidere con D2. |
| X3 | R36 | L'avviso `pomace_value_over_5pct` è calcolato solo in `partita_payload`, chiamato dalla UI con `customer_keeps=true`, dove non si applica mai; la UI non ha la traduzione. Inoltre `value_warning` somma anche le produzioni stornate (proprietà cambiata due volte). **In parte risolta in d5c38425 il 29/12/2026**: l'elenco «Chi tiene la sansa delle partite» mostra l'avviso con la sua traduzione (R36), e la lista non filtra più `customer_keeps=true`. Resta che `value_warning` somma anche le produzioni stornate (`services/pomace.py:836`, senza `reversed_by__isnull=True`): dal frantoio al cliente e di nuovo al frantoio, la sansa conta il doppio. Il limite di R41 (X8) è risolto in a93e944d. Da confermare con D8. **Risolta in 09899c17 il 29/12/2026**: `value_warning` e il totale prodotto della campagna di `summary` contano solo le produzioni non stornate (R36). | Mostrarlo nella scheda Sansa o negli addebiti della partita; escludere le produzioni stornate (`reversed_by__isnull=True`). |
| X4 | D7 | La specifica §2.2 punto 3 dice che la ricevuta di conferimento stampa la clausola sulla sansa: `services/receipts.py` non la stampa. | Aggiungerla alla ricevuta se D7 lo conferma. |
| X5 | R17 | Il servizio accetta la pesata di uscita (`weighing_id`, S-02), la UI no; la pesata sarebbe comunque una pesata di olive senza partita. | Decidere con D6 se servono pesate di uscita distinte da quelle delle olive. |
| X6 | R20 | `PartiteView` restituisce solo la campagna corrente: un ritiro dopo il 30/6 non è proponibile dalla UI. | Includere le partite con sansa del cliente ancora in giacenza; da decidere con D3. |
| X7 | R23 | La giacenza iniziale della sansa chiede `stock_adjustment_roles`; quella delle acque (`vegetation-water/movements/`, `kind=opening_balance`) solo `byproducts.pomace` (STAFF). **Risolta in acbc65d il 29/12/2026** (interfaccia 9db3df19): anche la giacenza iniziale delle acque chiede `stock_adjustment_roles` (`views/pomace.py:41`, `:538`). La domanda D10, quale delle due regole tenere, resta aperta. | Allineare le due regole; da decidere con D10. |
| X8 | R20, R41 | L'elenco «Chi tiene la sansa delle partite» chiede una sola pagina di 100 partite (`PomacePartite.jsx:32`, `?page_size=100`, senza paginazione né ricerca): in una campagna con più di 100 partite molite le più vecchie non compaiono, e per loro non si cambia il proprietario né si vede l'avviso del 5 %. Nato con e7aa648e. Lo stesso limite vale per il «Ritiro del cliente» (`PomaceForms.jsx:101`), che a 3d385a0 leggeva le prime 25. **Risolta in a93e944d il 29/12/2026** (con ec0b74c7): l'elenco si sfoglia per pagine, il ritiro legge tutte le partite (R20, R41). La ricerca per numero non c'è; da confermare con D11. Il server la offre da cf66917d (`?search=`), la pagina no (`PomacePartite.jsx:139`, `searchable={false}`). **Risolta in 7aad5b3b il 30/12/2026**: l'elenco si cerca per numero di partita o di cliente, con la ricerca del server (`PomacePartite.jsx:38-39`, `:143-144`; R41), da confermare con D11. | Paginare l'elenco, o cercare la partita per numero; da decidere con D11. |
| X9 | — | Trovata nell'aggiornamento del 31/12/2026. Il codice `movement_without_counterparty` (409, 40d71018) non ha un testo in `pomace.errors`: in italiano si legge il testo del server, nelle altre lingue `offline.codes.movement_without_counterparty`. Il caso è quasi irraggiungibile, perché G3 e G4 chiedono la controparte quando si salva l'uscita. **Decisa il 31/12/2026**: correzione in corso nella sessione dell'interfaccia. **Risolta in a7c7fd67 il 01/01/2027**: `pomace.errors.movement_without_counterparty` («L'uscita non ha la controparte: il DDT non si emette.»), in italiano e in inglese. | Aggiungere il testo in `pomace.errors`, in italiano e in inglese. |
