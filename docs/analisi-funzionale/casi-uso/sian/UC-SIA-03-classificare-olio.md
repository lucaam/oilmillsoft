---
id: UC-SIA-03
titolo: Classificare l'olio per il SIAN
area: Registro SIAN
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Amministrazione, Titolare]
stato: da revisionare
versione: 6
aggiornato: 2026-12-30
codice: 8b5bf8ac
---

# UC-SIA-03 · Classificare l'olio per il SIAN

## In breve
L'olio appena molito entra nel registro come «Olio in attesa di classificazione». Dopo l'analisi l'ufficio registra la categoria dell'olio di un proprietario in una botte: extra vergine, vergine o lampante. Il gestionale prepara la registrazione: **T10** per l'olio di un cliente, **O0** per quello del frantoio; se l'olio aveva già una categoria e cambia, **T11** o **O1**. Da quel momento le uscite di quella botte (ritiri, confezionamenti) prendono la nuova categoria.

Per l'olio DOP/IGP del frantoio c'è anche la **certificazione** dell'organismo di controllo, che diventa un **C9**.

## Chi lo fa e quando
- **Ufficio, amministratori e titolare**: registrano la classificazione quando arriva il rapporto di prova, prima di confezionare o vendere l'olio.
- **Amministratori e titolare**: stornano una classificazione sbagliata.

## Prima di iniziare
- L'olio è in una botte (T0B, molenda o olio del frantoio).
- Per extra vergine e vergine: l'analisi registrata nella pagina «Qualità» ([UC-QUA-01](../qualita/UC-QUA-01-analisi-classificazione.md)).

## Come si svolge
1. Si apre «Registro SIAN» › «Classificazioni» (o, dalla botte, «Classificazioni SIAN») e si preme «Classifica olio».
2. Si sceglie la botte e il «Proprietario»: l'elenco mostra chi ha olio in quella botte, con i kg; si può scegliere anche il frantoio o «Un altro cliente…».
3. Si indicano la «Data della classificazione», la «Categoria dopo l'analisi», l'analisi su cui si basa e il «Motivo».
4. «Categoria di partenza» resta di solito «Quella del registro».
5. Si preme «Registra la classificazione»: compare «Classificazione registrata: N kg, bozza T10 nel registro».
6. La bozza T10 (o O0, T11, O1) si rivede e si conferma come le altre ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md)).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | La classificazione era sbagliata | Un amministratore la «Storna» con un motivo e se ne registra una nuova. |
| V2 | L'olio era già classificato e va declassato (per esempio da extra vergine a lampante) | Stessa procedura: nasce un T11 (cliente) o un O1 (frantoio). |
| V3 | La classificazione è già stata scritta a mano sul portale SIAN | Si registra con «Registra a mano» › «Senza un fatto del gestionale» ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md)). |
| V4 | Olio DOP/IGP del frantoio certificato | «Certificazioni DOP/IGP» › «Registra certificazione» crea un C9 (R23-R27). |
| V5 | Una parte dell'olio è già stata confezionata quando era «in attesa» | I lotti prendono da soli la categoria della classificazione (R29) e la riperdono se la classificazione si storna (R30). Quelli confezionati prima dell'ultimo carico della botte restano «in attesa» (R31). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Si classifica l'olio di un solo proprietario (un cliente o il frantoio) in una sola botte. | Calcolo |
| R2 | Le categorie possibili sono «Olio extra vergine di oliva», «Olio di oliva vergine» e «Olio di oliva lampante». | Blocco |
| R3 | Dall'olio «in attesa di classificazione» nasce un T10 (cliente) o un O0 (frantoio); da un'altra categoria un T11 o un O1. | Automatico |
| R4 | La «Categoria di partenza» è quella che il registro dà a quell'olio quel giorno; se il registro non la conosce, «in attesa». | Calcolo |
| R5 | Se la categoria nuova è uguale a quella di partenza: «La categoria è già quella indicata». | Blocco |
| R6 | I kg sono tutta la giacenza del proprietario in quella botte alla fine del giorno della classificazione, compreso l'olio arrivato più tardi quel giorno. | Calcolo |
| R7 | Se il proprietario non ha olio in botte quel giorno: «Il proprietario non ha olio in questa botte in quella data». | Blocco |
| R8 | La data è di default oggi; non può essere futura, più vecchia di un anno né prima dell'«Inizio del registro». | Blocco |
| R9 | Serve un motivo da 10 a 300 caratteri. | Conferma |
| R10 | Extra vergine e vergine senza un'analisi registrata in «Qualità» non si classificano; il solo «Riferimento dell'analisi» scritto a mano non basta. | Blocco · configurabile |
| R11 | Lampante senza analisi: si classifica con una conferma e un motivo. | Conferma · configurabile |
| R12 | Gli altri controlli dell'analisi (campione prima di un carico, parametri mancanti, campione non rappresentativo) sono in [UC-QUA-01](../qualita/UC-QUA-01-analisi-classificazione.md). | Blocco · configurabile |
| R13 | Con un'analisi, il rapporto di prova diventa il documento della riga T10; le note riportano categoria e rapporto. | Automatico |
| R14 | Registrano la classificazione ufficio, amministratori e titolare. | Permesso |
| R15 | Dopo la classificazione, le righe non ancora inviate della stessa botte e dello stesso proprietario prendono la nuova categoria; quelle confermate tornano in bozza «Da rivedere». | Automatico |
| R16 | Un'uscita dello stesso giorno della classificazione prende la categoria che in botte ha più kg quel giorno, contando anche la classificazione, anche se l'uscita è avvenuta prima. | Calcolo |
| R17 | Un confezionamento di extra vergine da olio ancora «in attesa» non si conferma: «Lo scarico non ha la categoria della giacenza che scarica» ([UC-SIA-06](UC-SIA-06-controlli.md)). | Blocco |
| R18 | L'olio «in attesa di classificazione» non si vende: né sfuso, né al banco, né con un DDT di vendita, né come omaggio. Per un lotto del frantoio il sistema risponde «Il lotto … è in attesa di classificazione: non si vende né si regala finché non è classificato.» | Blocco · scelta provvisoria · cambiata il 29/12/2026 |
| R19 | Confezionare olio «in attesa di classificazione» chiede una conferma ([UC-PRO-01](../prodotto/UC-PRO-01-confezionamento.md)). | Conferma · scelta provvisoria |
| R20 | Una classificazione non si modifica: si storna e se ne registra un'altra. | Blocco |
| R21 | «Storna» lo fanno solo amministratori e titolare, con un motivo; la classificazione resta nell'elenco come «Stornata». | Permesso |
| R22 | Stornando, la bozza si annulla; se la riga era già inviata nasce l'annullamento da confermare. Le righe non inviate della botte riprendono la categoria di prima; quelle già inviate con la nuova categoria non cambiano. | Automatico |
| R23 | «Registra certificazione» (ufficio, amministratori, titolare): botte con olio DOP/IGP del frantoio «atto a divenire», di una sola provenienza; kg non oltre l'olio del frantoio in botte; numero e data del certificato, organismo di controllo. | Blocco |
| R24 | La data della certificazione non precede il certificato e non è futura. | Blocco |
| R25 | La certificazione crea un C9 che porta l'origine da 13 («atto a divenire») a 12 (DOP/IGP); il certificato è il documento della riga. | Automatico |
| R26 | La certificazione vale fino al prossimo carico della botte: dopo, la botte torna «Botte ricaricata» e l'olio «atto a divenire». | Automatico |
| R27 | Annullano una certificazione solo amministratori e titolare, e non se un lotto è stato confezionato come certificato: «storna prima il lotto». | Blocco |
| R28 | Un lotto del frantoio «in attesa» si può comunque passare a un punto vendita, rompere, svuotare in botte o ricevere come reso: nel «Magazzino» sono le sole uscite offerte. | Permesso · scelta provvisoria |
| R29 | Registrando una classificazione da «in attesa», i lotti confezionati da quella botte per lo stesso proprietario quando l'olio era «in attesa» prendono la nuova categoria. Valgono i lotti non stornati, confezionati dopo l'ultimo carico della botte (di qualsiasi proprietario) e non oltre il giorno della classificazione. | Automatico |
| R30 | Stornando la classificazione, i lotti che ne avevano preso la categoria (R29) tornano «in attesa», anche se una parte delle confezioni è già uscita; un lotto stornato non cambia. Le righe TL di quei lotti non ancora inviate seguono, quelle già inviate restano. | Automatico · scelta provvisoria · cambiata il 29/12/2026 |
| R31 | Registrando una classificazione da «in attesa», il sistema avvisa dei lotti dello stesso proprietario ancora «in attesa» confezionati da quella botte prima del suo ultimo carico, che R29 non raggiunge. La pagina «Classificazioni» mostra «Classificazione registrata: …» come avviso, con «Un lotto imbottigliato prima dell'ultimo carico della botte resta in attesa di classificazione.» o «N lotti imbottigliati prima dell'ultimo carico della botte restano in attesa di classificazione.». Dice quanti sono, non quali. | Avviso · scelta provvisoria · cambiata il 30/12/2026 |
| R32 | Se un lotto «in attesa» ha preso tutto l'olio del proprietario nella botte, la classificazione è rifiutata con «Il proprietario non ha olio in questa botte in quella data.» (R7) e il lotto resta «in attesa». Il rifiuto conta tutti i lotti «in attesa» del proprietario in quella botte fino al giorno della classificazione, anche quelli confezionati dopo l'ultimo carico, e la pagina aggiunge «Un lotto imbottigliato prima dell'ultimo carico della botte resta in attesa di classificazione.» (o «N lotti …»), anche per un lotto confezionato dopo l'ultimo carico. | Blocco · scelta provvisoria · cambiata il 30/12/2026 |
| R33 | Un lotto che dalla classificazione prende «Olio di oliva lampante» (R29) non si vende, non si regala e non va al banco: «Il lotto … è olio lampante: non si vende né si regala.» ([UC-PRO-02](../prodotto/UC-PRO-02-ddt.md), [UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)). | Blocco · scelta provvisoria |
| R34 | Anche i lotti riclassificati con una versione del programma precedente al 29/12/2026, che non ricordava da quale classificazione prendevano la categoria, tornano «in attesa» con lo storno (R30), se il «Registro attività» dice con certezza quale classificazione li ha riclassificati: stessa botte, stesso giorno, stesse categorie, e una sola classificazione valida registrata prima. Gli altri tengono la categoria anche dopo lo storno. | Automatico |

## Esempio
Botte B4, cliente n. 123: T0B di 1.000,00 kg del 3/11/2026, «in attesa». Il 10/11 alle 9:00 il cliente ritira 200,00 kg sfusi (T6). Alle 17:00 l'ufficio classifica extra vergine.

| Riga | Kg | Categoria |
|---|---|---|
| T10 | 800,00 (la giacenza a fine giornata, R6) | da «in attesa» a extra vergine |
| T6 del mattino | 200,00 | extra vergine: quel giorno la botte ha 800 kg extra vergine e 200 kg «in attesa» (R16) |

Il T6 si conferma solo dopo il T10. Alla fine il registro mostra 600,00 kg extra vergine e 200,00 kg «in attesa», mentre in botte ci sono 800,00 kg extra vergine. Se il ritiro fosse stato di 600,00 kg, il T6 sarebbe rimasto «in attesa» (600 kg contro 400 kg).

**Lotti confezionati «in attesa»**: nella botte B6 del frantoio l'olio «in attesa» è caricato il 3/11. Il 5/11 si confeziona il lotto A; il 7/11 si carica altro olio nella botte; l'8/11 si confeziona il lotto B. Il 10/11 l'ufficio classifica extra vergine: il lotto B diventa extra vergine e si può vendere; il lotto A resta «in attesa», perché è stato confezionato prima dell'ultimo carico (R29), e non si vende (R18). Dopo la registrazione la pagina avvisa: «Un lotto imbottigliato prima dell'ultimo carico della botte resta in attesa di classificazione.» (R31). Se l'11/11 l'amministratore storna la classificazione, il lotto B torna «in attesa» (R30).

## Che cosa resta registrato
- Nell'elenco «Classificazioni»: botte, proprietario, data, categoria di partenza e finale, kg, analisi, motivo, chi l'ha registrata; per uno storno chi, quando e perché. Non si cancella mai.
- Nell'elenco «Certificazioni DOP/IGP»: certificato, organismo, kg, stato («In vigore», «Botte ricaricata», «Annullata»).
- Le righe T10, O0, T11, O1 e C9 nel «Registro SIAN» con la loro «Sorgente».
- Nel «Registro attività», come «Lotto confezionato riclassificato», ogni lotto che prende la categoria della classificazione e ogni lotto che torna «in attesa» con lo storno, con il codice del lotto e le due categorie.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Extra vergine e vergine senza analisi» (Regole amministrative › Qualità) | blocco | R10 |
| «Lampante senza analisi» (stessa sezione) | conferma con motivo | R11 |
| «Inizio del registro» (Regole amministrative › Registro SIAN) | vuoto | R8 |

## Casi d'uso collegati
- [UC-QUA-01 · Campioni, analisi e classificazione](../qualita/UC-QUA-01-analisi-classificazione.md): l'analisi su cui si basa.
- [UC-SIA-02 · Rivedere, correggere e confermare](UC-SIA-02-rivedere-confermare.md): la conferma del T10.
- [UC-PRO-01 · Confezionamento](../prodotto/UC-PRO-01-confezionamento.md), [UC-PRP-04 · Vendere olio sfuso](../conto-proprio/UC-PRP-04-vendere-olio-sfuso.md), [UC-PRO-05 · Vendere al banco](../prodotto/UC-PRO-05-vendita-banco.md): chi usa la categoria.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Chi classifica l'olio da voi, e quando: appena arriva il rapporto di prova, o prima di ogni confezionamento? | Titolare | Oggi può farlo anche l'ufficio (R14); lo storno solo l'amministrazione (R21). |
| D2 | Capita di ritirare o confezionare olio dalla botte lo stesso giorno in cui lo classificate? | Ufficio, Amministrazione | In quel caso il registro può dare all'uscita la categoria sbagliata (R16, esempio). |
| D3 | Va bene che la classificazione prenda tutto l'olio del cliente nella botte a fine giornata, anche quello caricato dopo l'analisi? | Titolare | R6: il controllo del campione prima di un carico aiuta, ma solo se l'analisi è collegata. |
| D4 | Il programma ora non vende l'olio «in attesa» in nessun modo, nemmeno con un DDT o come omaggio (R18), ma lo lascia passare a un punto vendita (R28); confezionarlo chiede solo una conferma (R19). Va bene? | Titolare | Sono scelte provvisorie; il passaggio a un punto vendita resta ammesso, mentre la correzione proposta lo bloccava. |
| D5 | Avete olio DOP/IGP certificato da un organismo di controllo? | Titolare | Decide se servono certificazioni e C9 (R23-R27). |
| D6 | Il programma ora fa così (R30): stornando una classificazione sbagliata, i lotti che ne avevano preso la categoria tornano «in attesa», anche se una parte delle confezioni è già uscita; le confezioni rimaste non si vendono finché l'olio non si classifica di nuovo. Va bene? | Titolare, Amministrazione | La modifica ha risposto alla domanda precedente: prima i lotti tenevano la categoria e si potevano vendere. È una scelta provvisoria. |
| D7 | Capita di confezionare olio «in attesa» e poi caricare altro olio nella stessa botte prima dell'analisi? | Ufficio, Titolare | Quei lotti restano «in attesa» e non si vendono (R29, esempio): oggi non c'è modo di classificarli. |
| D8 | Il programma ora fa così (R31, R32): i lotti «in attesa» confezionati prima dell'ultimo carico della botte restano «in attesa», e la pagina dice quanti sono, non quali; un lotto che ha preso tutto l'olio del proprietario resta «in attesa», perché la classificazione è rifiutata, e il rifiuto lo conta. Come vanno classificati questi lotti: con un'analisi propria, con la categoria della botte di allora, o in un altro modo? | Titolare, Amministrazione | È una scelta provvisoria delle correzioni del programma: oggi questi lotti restano «in attesa» e non si vendono (R18). |
| D9 | Stessa scelta di [UC-PRO-04](../prodotto/UC-PRO-04-magazzino-confezionato.md) D3 (lotti «in attesa» o diventati lampanti; qui R33): rispondete lì. | Titolare | Una sola domanda per scelta, per non avere risposte diverse sulla stessa cosa. |
| D10 | Con la correzione in arrivo, stornando una classificazione il programma avviserà per i lotti che la migrazione del 29/12 non ha potuto ricollegare alla classificazione, senza cambiarli da solo: restano con la categoria che hanno. Va bene, o vanno riportati «in attesa» anche loro? | Titolare, Amministrazione | Scelta provvisoria della correzione in arrivo (correzioni del programma ancora in corso). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizi: `apps/backend/oilmill/services/sian/classifications.py` (`record`, `reverse`, `_sync` delle chiavi dipendenti in stato `draft`, `awaiting_second`, `confirmed`; kg da `stock.balance(tank, owner, on=day)`), `sources.classification_spec` (T10/O0/T11/O1, `category_mode="fixed"`, documento `lab_report`), `ledger.derived_category` (righe con `operation_date <= on`, categoria con più kg), `services/quality.classification_check`. Lotti confezionati in attesa: `record`, per una classificazione da `pending`, chiama `bottling.reclassify_pending_lots(tank, category_to, actor=, classified_at=, owner=item.owner)` (`classifications.py:125`; la chiamata dal commit 9620730, `owner` dal merge 2e32c3c) sotto il lock della botte e prima delle righe SIAN. La funzione (`services/bottling.py:1181`, commit 38d0e73; i lotti da `_pending_lots`, `:1157`) prende i lotti `category=pending` non stornati dello stesso `owner`, con `performed_at` prima della fine del giorno e dopo l'ultimo `TankMovement` di `stock.LOAD_KINDS` non stornato della botte (qualsiasi proprietario); lock della botte e poi dei lotti per id (`finished_goods.lock_runs`); audit `bottling.lot_reclassified` per lotto, `bottling.updated` con gli id. Storno e lotti esclusi (commit d55acaa3; il rapporto dei seguiti cita 13a5b42a, che non è nel rilascio): `reclassify_pending_lots(..., classification=item)` (`bottling.py:1202`) scrive `BottlingRun.reclassified_by` (FK nullable verso `OilClassification`, migrazione `0150_bottling_run_reclassified_by`). I lotti riclassificati prima della 0150 li collega la data migration `0154_bottling_run_reclassified_by_data` (commit aba19252, c92552d3): per un lotto non stornato senza `reclassified_by`, con categoria diversa da `pending`, l'ultimo `bottling.lot_reclassified` deve andare da `pending` alla sua categoria e avere `tank_id` e `classified_on`; si collega solo se una sola `OilClassification` non stornata ha botte, proprietario, giorno e categorie uguali, `created_at` non dopo l'evento (e, se l'evento lo ha, il suo `classification_id`); indietro non cambia nulla (R34). `reverse` (`classifications.py:135`) chiama `bottling.restore_pending_lots(item)` (`classifications.py:158`, `bottling.py:1215`: i lotti con `reclassified_by=item`, non stornati e con `category=item.category_to`, senza guardare le uscite) prima di `_sync`, che risincronizza le righe `draft`, `awaiting_second` e `confirmed` della botte e del proprietario. `bottling.lots_left_pending(..., oil_left=True)` (`bottling.py:1170`: i lotti `pending` non stornati del proprietario confezionati fino al giorno, con `performed_at <= last_load`; con `oil_left=False`, commit 1f145b79, tutti) dà l'avviso `pending_lots_not_reclassified` `{run_ids}` in `item.quality_warnings` (`classifications.py:127-131`, nella risposta come `warnings`) e, con `oil_left=False`, la chiave `pending_lots_not_reclassified` nel 409 `no_stock` (`classifications.py:108-113`). UI (commit 80f923be): `sianApi.pendingLotsLeft` (`sianApi.js:254`, `sian.classifications.pending_lots_left_one` e `_other`) nel toast `notify.warning` di `SianClassificationsTab.jsx:225` e dopo il testo del rifiuto in `SianClassifyFlyout.jsx:121`: solo il numero dei lotti, sempre «prima dell'ultimo carico» (X8, X10). Test `test_bottling.py::test_the_classification_of_a_tank_gives_its_category_to_the_lots_bottled_from_its_oil`, `test_bottling_lock_order.py`, `test_sian_classifications.py` (`test_the_reversal_of_a_classification_puts_its_lots_back_in_attesa`, `test_a_classification_without_oil_names_every_lot_left_in_attesa_also_the_one_after_the_last_load`, `test_the_migration_gives_the_lots_reclassified_before_the_field_their_classification`, `test_the_migration_leaves_a_lot_unlinked_where_its_classification_is_not_certain`); vitest `sianFixRound.test.jsx` («says which lots of the tank stay awaiting classification…»). Vocabolario: `apps/backend/oilmill/oil_categories.py` (`PENDING` default, `PACKAGEABLE`, `WITH_ORIGIN`). Certificazioni: `services/sian/certifications.py`, `sources.dop_cert_spec`.
- Viste: `GET/POST /api/v1/sian/classifications/` (STAFF), `POST …/{id}/reverse/` (ADMINS); `GET/POST /api/v1/sian/certifications/` (STAFF), `POST …/{id}/void/` (ADMINS). Errori: `category_unchanged`, `no_stock`, `before_registry_start`, `invalid_date`, `already_reversed`, `analysis_required`, `certification_not_dop`, `tank_mixed_origin`, `certification_exceeds_stock`, `certification_in_use`, `already_voided`. Capability `sian.edit`, `sian.classify_reverse`.
- UI: `apps/web-ui/src/features/sian/SianClassificationsTab.jsx`, `SianClassifyFlyout.jsx`, `SianCertificationsTab.jsx`, `SianTankClassificationsLink.jsx`.
- Politica: `AdminPolicy.classification_analysis_required="block"`, `classification_analysis_required_lampante="confirm"`. Vendite: `services/bulk_oil.py` (`category_unclassified_sale`), `services/retail.py` (`_check_lot` → `finished_goods.require_classified`); prodotto finito (commit 15fc5ff) `finished_goods.require_classified` (`finished_goods.py:185`, 409 `category_unclassified_sale {run_id, lot_code, category}`) da `record_movement` per `SALE_KINDS` (wholesale, gift, retail_sale) e da `delivery_notes.issue_product_sale` (`delivery_notes.py:388`, prima di prendere il numero), test `test_finished_goods.py::test_the_oil_in_attesa_di_classificazione_never_leaves_to_a_third_party`; UI `features/labels/StockTab.jsx` (commit 26b8a2b): al lotto in attesa solo passaggio, svuotamento, rottura e reso. Lampante (commit 9cf4f37c): `require_classified` (`finished_goods.py:185`) dà anche 409 `category_lampante_sale` `{run_id, lot_code, category}`; il banco la usa dal commit d65e3842 (`retail._check_lot`). Nessuna traduzione di `category_lampante_sale` nella UI: in italiano si legge il testo del server. Confezionamento `services/bottling.py` (`tl_unclassified`).
- Test: `apps/backend/oilmill/tests/test_sian_register_rules.py`, `test_sian_qualifications.py`; E2E `tests/e2e/sian.spec.js` ADM4-7, HFD-1.
- Specifiche: `docs/specs/amministrazione-parere-ondata-f.md` §5 «Classificazione dell'olio»; `docs/specs/parere-ondata-g.md` §1.2-1.4; punto aperto in `docs/piano-ripresa.md` §6 «Ondata F, registro SIAN». Domande ICQRF collegate: O0 o T10 per l'olio di terzi.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16 | `ledger.derived_category` considera tutte le righe del giorno (`until=on`) senza l'ora: un T6 avvenuto prima della classificazione prende la nuova categoria se ha più kg, e il registro finisce con kg «in attesa» che in botte non ci sono più (esempio). Punto aperto noto (piano-ripresa §6); il consiglio di confermare prima T10 e poi T6 evita il blocco ma non l'errore. | Ordinare per momento del fatto (`moment` dello spec) dentro il giorno, o calcolare i kg del T10 al momento della classificazione. Da decidere con D2. |
| X2 | R22 | `classifications._sync` risincronizza solo le righe aperte: stornando una classificazione, le uscite già inviate con la categoria nuova restano, e il registro diventa incoerente senza nessun avviso. | Segnalare all'amministratore le righe inviate che vanno rettificate. |
| X3 | R18 | La scelta provvisoria 22 («l'olio in attesa non si vende mai») è applicata a sfuso (`bulk_oil`) e banco (`retail`), ma non alla vendita con DDT del confezionato del frantoio (`delivery_notes.issue_product_sale`, riga 391) né a omaggi e passaggi ai punti vendita (`finished_goods.record_movement`, riga 308). **Risolta in 15fc5ff il 29/12/2026**: un lotto del frantoio «in attesa» è rifiutato dal DDT di vendita, prima di prendere il numero, e dai movimenti di vendita all'ingrosso, omaggio e banco (R18). Scarto: il passaggio a un punto vendita (S9) resta ammesso, con rottura, svuotamento e reso (R28); da confermare con D4. | Applicare lo stesso controllo, da confermare con D4. |
| X4 | R10 | La classificazione richiede l'analisi, ma la categoria di T0A/T0B si cambia anche dalla bozza senza analisi ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md) X4). **Risolta in 5fb430a il 29/12/2026**: su T0A, T0B e C4 la bozza segue la politica della classificazione ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md) R39, R40); lo scarto è descritto in UC-SIA-02 X4 e si conferma con UC-SIA-02 D6. | Vedi UC-SIA-02 D6. |
| X5 | R30 | `classifications.reverse` non chiama `bottling`: i lotti riclassificati da `reclassify_pending_lots` (commit 38d0e73) tengono la categoria. Stornata una classificazione sbagliata, la botte torna «in attesa» ma i suoi lotti restano, per esempio, extra vergine e vendibili. **Risolta in d55acaa3 il 29/12/2026**: lo storno riporta «in attesa» i lotti che la classificazione aveva riclassificato, prima delle righe SIAN (R30). Scarto: tornano «in attesa» anche i lotti già in parte usciti, mentre la proposta parlava dei lotti non ancora usciti; da confermare con D6. | Riportare «in attesa» i lotti che hanno preso la categoria da quella classificazione e non sono ancora usciti, o avvisare l'amministratore; da decidere con D6. |
| X6 | R29 | `reclassify_pending_lots` (`services/bottling.py:1168-1174`) esclude i lotti confezionati prima dell'ultimo carico della botte, e nessun'altra funzione cambia la categoria di un lotto (`run.category` si scrive solo lì, riga 1184): quei lotti restano «in attesa» per sempre e, con R18, non si vendono né si regalano. **In parte risolta in d55acaa3 il 29/12/2026**: la classificazione li elenca nell'avviso `pending_lots_not_reclassified` (R31) e nel rifiuto `no_stock` (R32). Resta che nessuna funzione li classifica, e che la pagina non mostra l'elenco (X8); da decidere con D7 e D8. | Classificare un lotto con l'analisi di un suo campione (i campioni di lotto ci sono, UC-QUA-01 R5), o elencare alla classificazione i lotti che restano «in attesa»; da decidere con D7. |
| X7 | Registro attività | L'evento `bottling.lot_reclassified` (`services/bottling.py:1187`, commit 38d0e73) non ha l'etichetta in `audit.types` di `apps/web-ui/src/locales/it/audit.json` (né in `en`): il «Registro attività» mostra il codice grezzo (`AuditPage.eventTypeLabel` con `defaultValue`). **Risolta in d9d398c8 il 29/12/2026**: l'etichetta è «Lotto confezionato riclassificato» (it) e «Bottled lot reclassified» (en). | Aggiungere l'etichetta it/en, per esempio «Lotto classificato con la botte». |
| X8 | R31, R32 | Il backend elenca i lotti esclusi (`warnings` della classificazione registrata, `pending_lots_not_reclassified` del 409 `no_stock`), ma `SianClassificationsTab.jsx:232` mostra solo «Classificazione registrata: …» e `SianClassifyFlyout.jsx:116-120` solo il testo di `no_stock`: l'ufficio non vede quali lotti restano «in attesa». Il codice `pending_lots_not_reclassified` non ha traduzioni (seguiti backend §7). **In parte risolta in 80f923be il 30/12/2026**: dopo la registrazione e nel rifiuto la pagina dice quanti lotti restano «in attesa» (R31, R32). Resta che non dice quali (nessun codice del lotto), e che nel rifiuto il testo parla sempre di lotti confezionati prima dell'ultimo carico (X10). | Mostrare l'avviso con i codici dei lotti dopo la registrazione e nel rifiuto. |
| X9 | R32 | `lots_left_pending` (`services/bottling.py:1173-1179`) tiene solo i lotti con `performed_at <= last_load`. Un lotto confezionato dopo l'ultimo carico, che ha preso tutto l'olio del proprietario, porta la giacenza a zero: la classificazione è `no_stock` prima di `reclassify_pending_lots`, e il lotto non è nell'elenco. Il commit d55acaa3 e il rapporto dei seguiti (§5, «o che hanno preso tutto l'olio») dicono che il rifiuto li nomina. Quel lotto resta «in attesa» senza nessun segnale e senza modo di classificarlo. **Risolta in 1f145b79 il 30/12/2026**: senza olio da classificare il rifiuto `no_stock` elenca tutti i lotti «in attesa» del proprietario fino al giorno (`lots_left_pending(..., oil_left=False)`), anche quelli dopo l'ultimo carico (R32). Resta che nessuna funzione li classifica (X6, D8). | Nel caso `no_stock`, elencare anche i lotti «in attesa» dopo l'ultimo carico; da decidere con D8. |
| X10 | R32 | Problema nuovo del rilascio. Dal commit 1f145b79 il rifiuto `no_stock` elenca anche i lotti confezionati dopo l'ultimo carico, ma la pagina li conta con `sian.classifications.pending_lots_left` (`apps/web-ui/src/locales/it/sian.json:764-765`, `SianClassifyFlyout.jsx:121`), che dice «imbottigliato prima dell'ultimo carico della botte»: per il lotto di X9, che ha preso tutto l'olio dopo l'ultimo carico, la frase è sbagliata. Il test della UI (`sianFixRound.test.jsx`) prova il rifiuto con questo testo. | Un testo proprio per il rifiuto, per esempio «N lotti in attesa di classificazione hanno preso tutto l'olio del proprietario: restano in attesa.». |
