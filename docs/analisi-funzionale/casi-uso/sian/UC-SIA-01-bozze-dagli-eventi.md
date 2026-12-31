---
id: UC-SIA-01
titolo: Preparare le registrazioni SIAN dagli eventi
area: Registro SIAN
attori: [Sistema, Amministrazione, Ufficio]
revisori: [Amministrazione]
stato: da revisionare
versione: 5
aggiornato: 2026-12-30
codice: f64fee8f
---

# UC-SIA-01 · Preparare le registrazioni SIAN dagli eventi

## In breve
Il frantoio deve annotare nel registro telematico degli oli (SIAN) olive, olio e sansa che entrano ed escono, in kg, con il codice dell'operazione giusto. Il gestionale non scrive mai da solo sul SIAN: ogni volta che in frantoio succede un fatto da registrare (una molitura finita, una consegna, un confezionamento, una vendita, un'uscita di sansa) prepara da solo una **bozza** con codice, data, quantità, soggetto, botte o lotto e documento.

Le bozze si trovano nella pagina «Registro SIAN», scheda «Da rivedere». L'amministrazione le rivede e le conferma ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md)), poi le invia ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md)).

## Chi lo fa e quando
- **Il sistema**, nello stesso momento in cui qualcuno registra il fatto (chi completa la molitura, chi consegna l'olio, chi confeziona, chi emette il DDT…).
- **Amministratori e titolare**: con «Ricrea bozze» creano le bozze che mancano, per esempio dopo aver acceso il registro a campagna iniziata.
- Durante tutta la campagna.

## Prima di iniziare
- La data «Inizio del registro» nelle Regole amministrative › Registro SIAN, se il registro non deve partire da tutti i fatti già presenti ([UC-SIA-05](UC-SIA-05-scadenze.md)).
- Le botti con il loro codice SIAN e i clienti con CUAA, codice fiscale o partita IVA: senza, la bozza nasce lo stesso ma non si potrà confermare ([UC-SIA-06](UC-SIA-06-controlli.md)).

## Come si svolge
1. In frantoio si registra un fatto: per esempio l'operatore completa la molitura di una partita con l'olio prodotto.
2. Il sistema crea subito la bozza nel «Registro SIAN» con il codice (per esempio T0A), il giorno, le olive, l'olio e il cliente.
3. Se il fatto cambia (olio corretto, destinazione cambiata, documento aggiunto), la bozza si aggiorna da sola.
4. Se il fatto sparisce (movimento stornato, consegna annullata, lotto stornato, DDT annullato), la bozza si annulla da sola.
5. L'amministrazione trova la bozza tra quelle «Da rivedere», ordinate per scadenza.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | La molitura viene riaperta | Le bozze della partita mai inviate vengono cancellate; quelle già inviate restano e la molitura completata di nuovo le corregge, se serve. |
| V2 | Si cambia la destinazione dell'olio da restituzione immediata a deposito (o il contrario, o un'altra botte) | La bozza della vecchia destinazione si annulla e nasce quella nuova. Se la vecchia era già inviata, nasce il suo annullamento ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md)). |
| V3 | La molitura è completata senza olio | Nessuna bozza. Nasce quando l'olio viene registrato, anche se la partita è già stata ritirata (R40). |
| V4 | Il fatto cambia dopo la conferma | La riga torna in bozza con «Da rivedere» e va confermata di nuovo ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md)). |
| V5 | Il fatto cambia dopo l'invio | Nasce da sola una rettifica collegata, in bozza ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md)). |
| V6 | Una partita non ha nessuna registrazione | Dalla «Riconciliazione» si possono creare le bozze di quella partita ([UC-PAG-06](../pagamenti/UC-PAG-06-riconciliazione.md)). |
| V7 | Un'operazione non ha un codice sicuro (una miscela che cambia la qualifica biologica, una rottura di bottiglie, la sansa del cliente, la sansa smaltita come rifiuto) | La bozza nasce «Codice da scegliere» con un codice suggerito: lo sceglie l'amministrazione. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Nel conto terzi la pesata da sola non crea registrazioni: le olive entrano nella registrazione della molitura. | Automatico |
| R2 | Una molitura conto terzi completata con olio e «Restituzione immediata (T0A)» crea una T0A del cliente, senza botte. | Automatico |
| R3 | La T0A contiene le olive di tutta la partita e **tutto** l'olio prodotto, molenda compresa. | Calcolo |
| R4 | Una molitura conto terzi completata con olio «In deposito (T0B)» crea una T0B del cliente con la botte di destinazione. | Automatico |
| R5 | Se nessuno sceglie la destinazione, vale la «Destinazione predefinita»: restituzione immediata (T0A). | Automatico · configurabile |
| R6 | La data di T0A e T0B è il giorno in cui la molitura è completata. | Calcolo |
| R7 | T0A e T0B nascono con la categoria «Olio in attesa di classificazione». | Automatico |
| R8 | Se l'olio è stato misurato in litri, i kg sono i litri × la densità della molitura (di default 0,916). | Calcolo |
| R9 | Il documento di T0A e T0B è il DDT del cliente scritto nelle pesate della partita; se nessuna pesata ne ha uno, resta vuoto. | Automatico |
| R10 | L'origine dell'olio conto terzi è sempre l'«Origine predefinita» (1, Italia), salvo l'olio DOP/IGP, che prende l'origine 13 «atto a divenire» con la denominazione. | Calcolo · configurabile |
| R11 | La molenda di una T0A messa in una botte del frantoio crea un C4 («Carico olio da molenda») del frantoio in quella botte, con documento «Vedasi note». | Automatico |
| R12 | La molenda va sempre in una botte del frantoio: senza botte la consegna non si registra. | Blocco · configurabile · decisa dall'integratore il 30/12/2026 |
| R13 | Alla consegna di una T0B la molenda crea un T6 dal deposito del cliente e un C4 nella botte del frantoio. | Automatico |
| R14 | Il T6 della molenda porta la nota «Scarico di olio dal conto terzi per acquisto diretto del frantoio (molenda)» e il testo «riferimento alla fattura d'acquisto: da indicare», che l'ufficio deve sostituire. | Automatico |
| R15 | Il ritiro dell'olio sfuso in deposito crea un T6 del cliente; il documento è il DDT dello sfuso, se emesso. | Automatico |
| R16 | Una perdita di olio crea un TP1 se l'olio è di un cliente, un SP se è del frantoio, con il motivo nelle note. | Automatico |
| R17 | Un travaso crea un T12 (olio di un cliente) o un M1 (olio del frantoio). | Automatico |
| R18 | Se il travaso mescola olio DOP/IGP con altro olio, prima del travaso nasce il cambio di origine dell'olio DOP: T11 per un cliente, N per il frantoio. | Automatico |
| R19 | Il confezionamento di un lotto crea un TL se etichettato, un TL1 se senza etichetta; per un lotto del frantoio L o L1. L'etichettatura successiva di un TL1 crea un TL2 (L2 per il frantoio). | Automatico |
| R20 | Un DDT dell'olio confezionato di un cliente crea un T9 per ogni lotto, in litri, con numero e data del DDT. Per un lotto del frantoio crea invece una vendita S1, S2 o S3 in litri. | Automatico |
| R21 | Una classificazione dell'olio crea T10, O0, T11 o O1 ([UC-SIA-03](UC-SIA-03-classificare-olio.md)); una certificazione DOP/IGP crea un C9. | Automatico |
| R22 | Conto proprio: le olive assunte dal frantoio creano un A1, A2 o A3 secondo il paese del fornitore (Italia, Unione europea, fuori), un AP se sono del frantoio ([UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md)). | Automatico |
| R23 | Conto proprio: si crea una riga A1 per ogni pesata. | Automatico · configurabile · decisa dall'integratore il 30/12/2026 |
| R24 | Conto proprio: la molitura crea un B3 (olive e olio insieme), oppure B0 più B2 se così è impostato; l'olio DOP/IGP ha sempre B3 ([UC-PRP-02](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md)). | Automatico · configurabile · decisa dall'integratore il 30/12/2026 |
| R25 | Conto proprio: l'olio sfuso comprato crea C0, C1 o C2; quello venduto S1, S2 o S3 (S5 a un deposito di terzi, S4 a un altro stabilimento); l'olio di un cliente comprato dal frantoio crea un T6 del cliente. | Automatico |
| R26 | Cooperativa: il conferimento di un socio crea un A1 come un acquisto; un socio che usa il servizio di molitura ha T0A o T0B come un cliente ([UC-COO-02](../cooperativa/UC-COO-02-conferimenti-soci.md)). | Automatico |
| R27 | Banco: l'olio confezionato del frantoio venduto al banco crea una S0 per lotto e per settimana, datata la domenica ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)). | Calcolo · configurabile · scelta provvisoria |
| R28 | Prodotto finito del frantoio: un omaggio crea S6, un passaggio a un punto vendita S9, un reso C8, uno svuotamento in botte X; una rottura nasce senza codice ([UC-PRO-04](../prodotto/UC-PRO-04-magazzino-confezionato.md)). | Automatico |
| R29 | Sansa: le uscite creano G3, G4, G5 o G9 secondo la destinazione; le differenze di inventario G6 o G7. La sansa prodotta dalla molitura non ha una riga: il SIAN la calcola dalla percentuale dichiarata ([UC-SOT-02](../sottoprodotti/UC-SOT-02-sansa.md)). | Automatico |
| R30 | Non creano righe: il carico dell'olio in botte alla molitura (è già nella T0B), le correzioni dell'olio, le giacenze di avvio e lo scarico della botte per il confezionamento (è già nel TL). | Automatico |
| R31 | Ogni fatto ha una sola registrazione: se il fatto viene salvato di nuovo, la bozza non si duplica. | Automatico |
| R32 | Quando il fatto cambia, la bozza riprende dal fatto quantità, soggetto, botte, lotto, provenienza e la categoria delle uscite. Documento, note e categoria dei carichi scritti dall'ufficio restano. | Automatico |
| R33 | Un fatto annullato annulla la sua bozza («Fatto annullato»); se era già inviata nasce l'annullamento da inviare ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md)). | Automatico |
| R34 | I fatti precedenti all'«Inizio del registro» non creano bozze. | Automatico · configurabile |
| R35 | Una partita con righe già inviate al SIAN non si può togliere dalla coda: «La partita ha righe già inviate al registro SIAN: non si può rimuovere dalla coda». | Blocco |
| R36 | «Ricrea bozze» crea solo le bozze che mancano, dal giorno indicato o, se vuoto, dall'inizio del registro. Non cambia le bozze esistenti e non ricrea quelle scartate. | Automatico |
| R37 | «Ricrea bozze» lo usano solo amministratori e titolare, anche quando le regole lasciano confermare all'ufficio. | Permesso |
| R38 | Nessuna registrazione parte da sola verso il SIAN. | Automatico |
| R39 | Tutti i codici delle operazioni sono «Da verificare» sulla specifica SIAN in vigore: ogni bozza porta l'avviso «Codice non verificato». | Avviso |
| R40 | Una partita ritirata senza olio accetta ancora la prima misura dell'olio: nasce la sua T0A o T0B. Da quel momento l'olio non si modifica più, come dopo ogni ritiro ([UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md)). | Automatico |

## Esempio
Il cliente n. 123 conferisce 333,50 kg di olive. La molitura finisce il 10/11/2026 con 41,25 litri di olio; l'olio va a casa subito e la molenda (3,80 kg) va nella botte M1 del frantoio.

| Riga | Codice | Data | Olive | Olio | Botte | Scadenza |
|---|---|---|---|---|---|---|
| Produzione | T0A | 10/11/2026 | 333,50 kg | 41,25 × 0,916 = 37,79 kg | — | 16/11/2026 |
| Molenda | C4 | giorno della consegna | — | 3,80 kg | M1 | giorno della consegna + 6 |

La T0A porta tutti i 37,79 kg, molenda compresa (R3): il C4 registra poi che 3,80 kg sono diventati del frantoio.

## Che cosa resta registrato
- Nel «Registro SIAN» ogni bozza con la «Sorgente» (la molitura, il movimento di botte, il lotto, il DDT…) e il link per aprirla; per il lotto di un cliente il link apre la sua richiesta di confezionamento.
- Nel «Registro attività»: la creazione, l'aggiornamento, l'annullamento e la cancellazione di ogni bozza, con chi ha causato il fatto e il motivo; ogni «Ricrea bozze» con i conteggi.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Inizio del registro» (Regole amministrative › Registro SIAN) | vuoto: tutti i fatti | R34, R36 |
| «Origine predefinita» (Regole amministrative › Registro SIAN) | 1 (Italia) | R10 |
| «Destinazione predefinita» (Regole amministrative › Giacenze) | Restituzione immediata (T0A) | R5 |
| «La molenda va sempre in una botte del frantoio» (Regole amministrative › Giacenze) | acceso | R12 |
| «Codici della molitura conto proprio» e «Righe A1» (Regole amministrative › Conto proprio) | B3; una riga per pesata | R23, R24 |
| «Periodo della S0» (Regole amministrative › Banco) | settimanale | R27 |

## Casi d'uso collegati
- [UC-SIA-02 · Rivedere, correggere e confermare](UC-SIA-02-rivedere-confermare.md): il passo successivo.
- [UC-SIA-06 · Controlli delle registrazioni](UC-SIA-06-controlli.md): che cosa serve perché una bozza si possa confermare.
- [UC-MOL-04 · Registrare la molitura e l'olio prodotto](../molitura/UC-MOL-04-registrare-molitura.md) e [UC-MOL-05 · Correggere l'olio](../molitura/UC-MOL-05-correggere-olio.md): da dove vengono olive e olio.
- [UC-OLI-01 · Consegnare l'olio](../olio/UC-OLI-01-consegnare-olio.md), [UC-OLI-02 · Molenda](../olio/UC-OLI-02-molenda.md), [UC-OLI-03 · Botti e giacenze](../olio/UC-OLI-03-botti-giacenze.md).
- [UC-PRO-01 · Confezionamento](../prodotto/UC-PRO-01-confezionamento.md) e [UC-PRO-02 · DDT](../prodotto/UC-PRO-02-ddt.md).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Oggi nella T0A scrivete tutto l'olio prodotto, molenda compresa, e poi il C4 della molenda? | Amministrazione | È quello che fa il programma (R3, R11), come dice la guida SIAN; se l'ufficio fa diversamente i numeri non tornano. |
| D2 | Capita che l'olio «a restituzione immediata» resti in frantoio qualche giorno prima del ritiro? | Amministrazione, Titolare | La T0A nasce alla fine della molitura (R2, R6), anche se il cliente ritira dopo. Se succede spesso serve un'altra registrazione: è una domanda anche per l'ICQRF. |
| D3 | Avete clienti conto terzi con olive raccolte fuori dall'Italia? | Titolare, Ufficio | Oggi l'olio conto terzi ha sempre l'origine 1, Italia (R10). |
| D4 | Nelle pesate scrivete il numero del DDT con cui il cliente porta le olive? | Ufficio | È il documento che finisce nella T0A o T0B (R9); senza, ogni riga ha un avviso. |
| D5 | Confermate che la molenda va sempre in una botte del frantoio? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 3 del piano di ripresa): il titolare può cambiarla. |
| D6 | Per il conto proprio preferite una riga A1 per ogni pesata o una riga al giorno per fornitore? E la molitura con B3 o con B0 più B2? | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 21 del piano di ripresa): il titolare può cambiarla. |
| D7 | Per la vendita al banco va bene una S0 settimanale per lotto? | Titolare, Amministrazione | Scelta provvisoria (R27); si può avere anche giornaliera o per vendita. In pausa con l'ICQRF (piano di ripresa §8.1, n. 39). |

<!-- tecnico -->
## Riferimenti tecnici
- Hook: `apps/backend/oilmill/services/sian_hooks.py` (tabella degli hook e delle chiavi). Tutti chiamano `services/sian/register.sync_keys` dentro la transazione del chiamante.
- Fatti e codici: `services/sian/sources.py`, docstring con la tabella completa chiave → codice; `spec_for(source_key)`. T0A/T0B: `batch_spec` (`olives_kg=ticket.olives_kg`, `oil_kg=batch_oil_kg`, `category=oil_categories.DEFAULT`, documento da `_customer_document`, origine da `_provenance` con `sian_default_origin_code`). Molenda: `movement_spec` (`MOLENDA_T6_NOTE`, `INVOICE_PLACEHOLDER`), `settlement_spec` (C4 senza botte, solo con `molenda_tank_required=False`). Conto proprio: `own_batch_spec`, `intake_spec`, `intake_day_spec`, `purchase_load_spec`, `sold_to_mill_spec`, `sale_spec`. Banco: `retail_spec`. Prodotto finito: `fg_movement_spec` (`FG_CODES`). Sansa: `pomace_spec`, `pomace_inventory_spec`.
- Partita ritirata senza olio (commit eb1d519): `services/compliance.oil_edit_allowed` dà `oil_locked` per una partita `collected` solo se `_has_oil(batch)`; la prima misura (`queue.record_oil`) carica la botte T0B (`stock.on_oil_recorded` anche da `collected`) e chiama `sian_hooks.on_oil_recorded`. Test `test_oil_kg.py::test_a_partita_picked_up_without_oil_still_gets_its_first_measure_and_its_sian_draft`.
- Sorgente nella UI (commit 1b354f2): `SianOperationFlyout.sourcePath` apre `/products?tab=stock` («Prodotto finito» › «Magazzino») per i lotti del frantoio (L, L1, L2) e per i DDT (`source.kind === 'ddt'`, le vendite S1-S3), `/bottling` per i lotti dei clienti (TL, TL1, TL2). Dal commit 3c2492f5 `bodies.source_body` di un lotto ha anche `order_id` (la richiesta di confezionamento, None per un lotto del frantoio); dal commit 80f923be `sourcePath` lo usa: per un lotto con la richiesta «Apri» porta a `/bottling?order=<id>`, che `BottlingPage` apre sulla richiesta (`pages/BottlingPage.jsx:17`).
- Vita delle righe: `services/sian/register.py` (`sync`, `_present`, `_gone`, `apply_spec`: campi derivati vs campi dell'ufficio; `drop_unsent_for_ticket` alla riapertura; `rebuild` e `_fact_keys`). Destinazione: `services/stock.on_milling_completed`, `change_destination`; default `AdminPolicy.default_milling_destination="t0a"`.
- Vista e permessi: `POST /api/v1/sian/operations/rebuild/` `{since?, ticket_id?}` → 202 (`SianRebuildView`, ADMINS); capability `sian.rebuild`. Blocco della coda: `services/queue.py` codice `sian_line_sent`.
- Codici seminati con `verified=False`: migrazioni `0082_adm4_seed_operation_codes`, `0085`, `0091` (sansa), `0111` (conto proprio), `0133`.
- Test: `apps/backend/oilmill/tests/test_sian_drafts.py` (P01, P09, P10, P21, P22), `test_sian_register_rules.py`, `test_sian_tl2_bio.py`, `test_sian_qualifications.py`; E2E `tests/e2e/sian.spec.js` (ADM4-1, ADM4-4b, ADM4-6).
- Specifiche: `docs/specs/amministrazione-parere-ondata-f.md` §2 «Dagli eventi ai codici» (prevale) e §5; `docs/specs/amministrazione-sian-pacchetti.md` §9.3; `docs/specs/parere-ondata-h.md` §1 (conto proprio).
- Domande esterne collegate (piano-ripresa §7, ICQRF): T0A ritirato giorni dopo (D2), tracciato e codici, G o TG per la sansa del conto terzi.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R10 | `batch_spec` usa sempre `_provenance(group)`, cioè `sian_default_origin_code`, per l'olio conto terzi: il paese delle olive del cliente non entra mai, mentre per il conto proprio l'area del fornitore sì (`area_origin`). | Se D3 conferma clienti esteri, derivare l'origine dal paese del cliente o dalle pesate come nel conto proprio. |
| X2 | R37 | `rebuild` è ADMINS fisso, mentre conferma, scarto e invio seguono `sian_confirm_roles`: con la politica `staff` l'ufficio conferma ma non ricrea le bozze. | Da decidere: allineare a `policy_roles("sian_confirm_roles")` oppure dichiararlo voluto. |
| X3 | §9.3 della specifica pacchetti | La specifica pacchetti dava ancora chiavi `settlement:<id>:t6/c4` e `needs_code` per le perdite del frantoio; il codice segue il parere dell'ondata F (chiavi `movement:<id>`, SP). | Nessuna: aggiornare la specifica pacchetti per non confondere. |
