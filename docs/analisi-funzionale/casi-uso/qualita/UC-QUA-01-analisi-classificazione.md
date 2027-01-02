---
id: UC-QUA-01
titolo: Campioni, analisi e classificazione dell'olio
area: Qualità e HACCP
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 9
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-QUA-01 · Campioni, analisi e classificazione dell'olio

## In breve
L'olio appena molito è «in attesa di classificazione». Per dichiararlo extra vergine o vergine serve un campione, un'analisi di laboratorio con il panel di assaggio e il confronto con i limiti di legge (Reg. UE 2022/2104, dal 24/10/2026 Reg. 2026/2358). Il gestionale registra laboratori, panel, campioni e analisi, propone la categoria e, quando si classifica una botte, controlla che l'analisi la dimostri.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): registra laboratori, panel, campioni e analisi nella pagina «Qualità» (schede «Laboratori e panel», «Campioni», «Analisi»).
- **Amministrazione o Titolare**: decide le regole della qualità (Regole amministrative › Qualità).
- **Chi classifica** l'olio nel registro SIAN (vedi [UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md)) sceglie l'analisi su cui si basa.
- Dopo ogni molitura o carico, entro le scadenze della classificazione.

## Prima di iniziare
- Il laboratorio e il panel sono registrati, con accreditamento e riconoscimento.
- L'olio da campionare è in una botte (vedi [UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)), in una partita molita o in un lotto confezionato.

## Come si svolge
1. L'ufficio registra il «Nuovo campione»: soggetto (botte e proprietario, partita o lotto), giorno e ora, finalità, aliquote, sigilli, punto di prelievo.
2. Quando lo spedisce, registra la «Spedizione»: laboratorio e giorno dell'invio.
3. Arrivato il rapporto di prova, registra la «Nuova analisi»: numero e data del rapporto, laboratorio, panel, valori.
4. Mentre scrive i valori, il sistema mostra la «Categoria proposta» e i valori fuori limite (R44).
5. L'ufficio allega il PDF del rapporto con «Allega rapporto».
6. Al momento di «Classifica olio» si sceglie l'analisi: il sistema la controlla, chiede le conferme previste e scrive il riferimento del rapporto nella riga SIAN.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Controllo ufficiale dell'ICQRF | Finalità «Controllo ufficiale»: va indicato dove è custodita l'aliquota lasciata al frantoio. |
| V2 | Campione chiesto dal cliente o di autocontrollo | Finalità «Richiesta del cliente» o «Autocontrollo»: stesso percorso, senza classificazione. |
| V3 | Declassare a lampante senza analisi | Si conferma con un motivo. |
| V4 | Campione o analisi sbagliati | Si stornano con un motivo e si registrano di nuovo. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Un laboratorio è «Accreditato» se ha ente e numero di accreditamento e la scadenza non è passata; altrimenti «Accreditamento scaduto» o «Non accreditato». | Calcolo |
| R2 | Un panel è «Riconosciuto» se ha gli estremi del riconoscimento e il riesame non è scaduto; altrimenti «Riesame scaduto» o «Non riconosciuto». | Calcolo |
| R3 | Laboratori e panel non si cancellano, si disattivano; uno disattivato non si sceglie in campioni e analisi. | Blocco |
| R4 | Il campione riceve un codice per campagna del giorno di prelievo, per esempio C26-0001. | Automatico |
| R5 | Il soggetto è uno solo: una botte con il suo proprietario (frantoio o cliente), una partita o un lotto non stornato. | Blocco |
| R6 | Per una botte, il proprietario deve avere olio lì al momento del prelievo. | Blocco |
| R7 | I kg rappresentati, se non scritti, sono la giacenza del proprietario nella botte al prelievo, l'olio della molitura della partita o i kg del lotto. | Calcolo |
| R8 | Il prelievo non è nel futuro né più vecchio di un anno; un giorno senza ora vale adesso se è oggi, mezzogiorno se è un altro giorno. | Blocco |
| R9 | Le aliquote sono da 1 a 20; il metodo, se non scritto, è «EN ISO 5555». | Calcolo |
| R10 | Con «Controllo ufficiale» va indicato dove è custodita l'aliquota dell'operatore. | Blocco |
| R11 | La data di invio al laboratorio non precede il prelievo e richiede il laboratorio. | Blocco |
| R12 | Dopo la registrazione si cambiano solo laboratorio, invio, sigilli, punto di prelievo, aliquota dell'operatore e note; per il resto si storna e si registra di nuovo. | Blocco |
| R13 | Un campione si storna con un motivo da 10 a 300 caratteri, solo se non ha analisi valide. | Blocco |
| R14 | L'analisi richiede numero e data del rapporto; la data non precede il prelievo e «Ricevuto il» non precede la data del rapporto. | Blocco |
| R15 | I valori hanno i decimali del rapporto: acidità 2, perossidi 1, K232 2, K268 o K270 2 (indicando quale), ΔK 3, Md e Mf 1 (da 0 a 10), esteri etilici, cere e polifenoli interi. | Blocco |
| R16 | Il laboratorio dell'analisi, se non indicato, è quello del campione; il panel è facoltativo. | Calcolo |
| R17 | La categoria proposta usa i limiti in vigore il giorno del prelievo. | Calcolo |
| R18 | Il confronto è diretto, senza tolleranze, al numero di decimali del limite, arrotondando per eccesso da 5 in su: ΔK 0,014 vale 0,01, 0,015 vale 0,02. | Calcolo |
| R19 | Extra vergine se tutti i parametri ci sono e rispettano: acidità ≤ 0,80; perossidi ≤ 20,0; K232 ≤ 2,50; K268/K270 ≤ 0,22; ΔK ≤ 0,01; Md = 0,0; Mf > 0,0; esteri etilici ≤ 35. | Calcolo |
| R20 | Altrimenti vergine se ci sono e rispettano: acidità ≤ 2,0; perossidi ≤ 20,0; K232 ≤ 2,60; K268/K270 ≤ 0,25; ΔK ≤ 0,01; Md ≤ 3,5; Mf > 0,0. | Calcolo |
| R21 | Lampante quando un valore presente supera un limite del vergine, anche con acidità fino a 2,0. | Calcolo |
| R22 | Senza Md e Mf extra vergine e vergine non si dimostrano: nessuna proposta, con «Manca la valutazione del panel (Md e Mf)», salvo un lampante certo. | Calcolo |
| R23 | Un parametro chimico mancante lascia la categoria non dimostrata («Manca un parametro chimico»). | Calcolo |
| R24 | Le cere (dal 24/10/2026: C42+C44+C46 ≤ 150 mg/kg per extra vergine e vergine, C40…C46 ≤ 300 per il lampante) fuori limite danno solo un avviso, mai la categoria. I polifenoli non hanno regole. | Avviso |
| R25 | Una categoria dichiarata dal laboratorio diversa da quella proposta dà un avviso. | Avviso |
| R26 | Il PDF del rapporto si allega una sola volta, resta nell'archivio protetto e lo scarica solo l'ufficio. | Blocco |
| R27 | Un'analisi si storna con un motivo, solo se nessuna classificazione valida si basa su di essa. | Blocco |
| R28 | Classificare extra vergine o vergine senza analisi è rifiutato («La classificazione richiede l'analisi dell'olio»); con «Chiedi una conferma» serve un motivo. | Blocco · configurabile |
| R29 | Classificare lampante senza analisi chiede una conferma con motivo. | Conferma · configurabile |
| R30 | L'analisi scelta dev'essere valida, della stessa botte e dello stesso proprietario, e il prelievo non può essere successivo alla classificazione. | Blocco |
| R31 | L'analisi si rilegge con i limiti del giorno del prelievo e con quelli del giorno della classificazione: vale il risultato più severo. | Calcolo |
| R32 | Un valore fuori dai limiti della categoria scelta la rifiuta sempre («L'analisi non dimostra la categoria scelta»): non si classifica più in alto della proposta. | Blocco |
| R33 | Extra vergine o vergine senza Md e Mf sono rifiutati sempre. | Blocco |
| R34 | Un parametro chimico della categoria non riportato chiede una conferma con un motivo; con «Blocca» è rifiutato. | Conferma · configurabile · scelta provvisoria |
| R35 | Un campione della botte prelevato prima di un carico successivo nella stessa botte, di qualsiasi proprietario, è rifiutato; con «Chiedi una conferma» serve un motivo. | Blocco · configurabile |
| R36 | Un campione di partita, se nella botte c'era altro olio o sono arrivati altri carichi, chiede una conferma con un motivo; con «Blocca» è rifiutato. | Conferma · configurabile · scelta provvisoria |
| R37 | «Classifica olio» propone le analisi dei campioni di quella botte e proprietario, e anche quelle dei campioni delle partite molite in quella botte, con la conferma di R36: per l'olio di un cliente le sue partite, per l'olio del frantoio le partite del conto proprio. Le analisi delle partite di altri proprietari sono rifiutate. | Blocco · cambiata il 29/12/2026 |
| R38 | Un laboratorio non accreditato, scaduto o mancante chiede una conferma; con «Solo avviso» lo segnala. Lo stesso per il panel non riconosciuto, solo per extra vergine e vergine. | Conferma · configurabile |
| R39 | Un'analisi più vecchia di «Età massima dell'analisi» (60 giorni dal prelievo) dà solo un avviso; vuoto: mai. | Avviso · configurabile |
| R40 | Classificare più in basso della proposta dà l'avviso «Categoria inferiore a quella dell'analisi». | Avviso |
| R41 | Ogni conferma va spuntata; quando serve un motivo è da 10 a 300 caratteri, senza dati personali, e resta nel «Registro attività». | Conferma |
| R42 | Campioni, analisi, laboratori e panel li gestisce l'ufficio; le regole della qualità solo gli amministratori; tablet, mulettista e sola lettura no. | Permesso |
| R43 | Il sistema conta i campioni, le analisi e i rapporti allegati delle campagne finite da più degli «Anni di conservazione»: con 5 anni, al 29/12/2026 quelli delle campagne finite prima del 29/12/2021, cioè fino alla campagna 2020/2021. Non cancella nulla. Gli amministratori vedono il conteggio in Regole amministrative › Qualità, nel riquadro «Documenti oltre la conservazione», aggiornato a ogni salvataggio delle regole, con la nota «Il gestionale non cancella nulla in automatico.». | Calcolo · configurabile · cambiata il 29/12/2026 |
| R44 | Ogni valore fuori dai limiti di una categoria si legge con la virgola e i decimali del rapporto, accanto al limite: per esempio «Acidità libera (%) 0,95: per Extra vergine serve ≤ 0,80» o «Mediana del difetto (Md) 1,5: per Extra vergine serve = 0,0». Così nella «Nuova analisi» e accanto alla «Categoria proposta» dell'elenco delle analisi. | Avviso |

## Esempio
Analisi con tutti i valori al limite dell'extra vergine: acidità 0,80, perossidi 20,0, K232 2,50, K270 0,22, ΔK 0,010, Md 0,0, Mf 1,5, esteri etilici 35.

| Variazione | Proposta | Perché |
|---|---|---|
| nessuna | Extra vergine | limiti inclusi |
| acidità 0,81 | Vergine | 0,81 > 0,80, ma ≤ 2,0 |
| Md 0,1 | Vergine | Md non è 0,0 |
| K232 2,61 | Lampante | supera anche il 2,60 del vergine |
| acidità 2,10, senza panel | Lampante | lampante certo per l'acidità |
| acidità 0,30, senza panel | nessuna | «Manca la valutazione del panel» |

## Che cosa resta registrato
- Laboratori e panel con le modifiche; campioni con codice, soggetto, kg, spedizione, storno; analisi con valori, proposta e motivi, rapporto allegato, storno.
- Sulla classificazione: l'analisi usata e il riferimento del rapporto nella riga SIAN, anche in quella di ogni lotto confezionato «in attesa» che la classificazione riclassifica ([UC-PRO-01](../prodotto/UC-PRO-01-confezionamento.md) R52).
- Nel «Registro attività»: ogni scrittura e ogni conferma data, con codici e motivo, mai nomi di persone o di file.

## Impostazioni che cambiano il comportamento
| Impostazione (Regole amministrative › Qualità) | Valore iniziale | Effetto |
|---|---|---|
| «Extra vergine e vergine senza analisi» | «Blocca» | R28 |
| «Lampante senza analisi» | «Chiedi una conferma» | R29 |
| «Campione della botte precedente a un carico» | «Blocca» | R35 |
| «Campione della partita in una botte con altri carichi» | «Chiedi una conferma» | R36 |
| «Parametro chimico mancante nell'analisi» | «Chiedi una conferma» | R34 |
| «Età massima dell'analisi (giorni)» | 60 | R39 |
| «Laboratorio non accreditato» e «Panel non riconosciuto» | «Chiedi una conferma» | R38 |
| «Anni di conservazione» | 5 | Il conteggio di R43; nulla si cancella |

## Casi d'uso collegati
- [UC-SIA-03 · Classificare l'olio per il SIAN](../sian/UC-SIA-03-classificare-olio.md): la classificazione che usa l'analisi.
- [UC-SIA-02 · Rivedere, correggere e confermare le registrazioni](../sian/UC-SIA-02-rivedere-confermare.md): la bozza della molitura prende extra vergine o vergine solo da un'analisi che li dimostra con gli stessi limiti (UC-SIA-02 R39) e, a differenza di R34, rifiuta un parametro chimico mancante (UC-SIA-02 R45).
- [UC-QUA-03 · Lotti e cartello della botte](UC-QUA-03-lotti-cartello-botte.md): scadenze e stato della classificazione per botte.
- [UC-QUA-02 · Dichiarare l'olio «estratto a freddo»](UC-QUA-02-estratto-a-freddo.md): l'altra indicazione legata alla qualità.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Chi preleva i campioni, e a quale laboratorio e panel vi appoggiate? | Titolare | Per registrarli con accreditamento e riconoscimento (R1, R2). |
| D2 | Chi classifica l'olio, e quanto tempo dopo la molitura? | Titolare, Amministrazione | La classificazione usa queste analisi (R30). |
| D3 | Se il rapporto non riporta un parametro chimico, basta una conferma con il motivo o va bloccato? | Titolare | È la scelta provvisoria 14 (R34). È un dato del frantoio (piano di ripresa §8.2, n. 10). |
| D4 | Un campione di partita mescolata in botte con altro olio deve chiedere una conferma o essere rifiutato? | Titolare | È la scelta provvisoria 15 (R36). È un dato del frantoio (piano di ripresa §8.2, n. 10). |
| D5 | Il programma ora fa così (R37): in «Classifica olio» si scelgono anche le analisi dei campioni delle partite molite in quella botte, con la conferma di R36: per l'olio di un cliente le sue partite, per l'olio del frantoio quelle del conto proprio. Va bene? | Titolare | La modifica ha risposto anche alla domanda sull'olio del frantoio: prima le sue analisi di partita non si potevano scegliere. |
| D6 | Un'analisi di oltre 60 giorni va bene per classificare? | Titolare | Oggi è solo un avviso (R39). |
| D7 | Usate laboratori non accreditati per l'autocontrollo? Basta un avviso? | Titolare | Oggi serve una conferma (R38). |
| D8 | Il programma ora mostra agli amministratori quanti campioni, analisi e rapporti di prova sono oltre il periodo di conservazione, senza cancellarli (R43). Per quanto tempo li conservate? Vi basta così? | Amministrazione | La modifica ha risposto alla domanda precedente; resta da decidere il periodo e se cancellare. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/quality.py` (`limits_on`, `meets`, `_assess`, `_proposal`, `evaluate`, `evaluate_stricter`, `laboratory_state`, `panel_state`, `save_laboratory`, `save_panel`, `create_sample`, `update_sample`, `void_sample`, `create_analysis`, `attach_certificate`, `void_analysis`, `analyses`, `_subject_matches`, `loads_after`, `partita_mixing`, `_category_refusal`, `classification_check`, `on_classified`, `retention_report`); comuni in `services/quality_common.py` (`REASON_MIN=10`, `REASON_MAX=300`, `MAX_BACK_DAYS=366`; `parse_day` su `common.parse_day` da 445ca836, `parse_moment`: una data futura è 400 `date_in_future` da 6e8c1216, prima `invalid_date`).
- Limiti: `OilQualityLimit` seminati da `migrations/0089_g0_seed_line_cold_quality_limits.py` (2022/2104 dal 24/11/2022 al 23/10/2026; 2026/2358 dal 24/10/2026 con le cere), `0104_wg_fix_quality_haccp.py` (`waxes_c40_c46`).
- Classificazione: `services/sian/classifications.record` chiama `quality.classification_check` sotto il lock della botte. Da 111e9e94 la classificazione sincronizza anche l'O0/T10 di ogni lotto che riclassifica (`sources.classification_keys`), con il rapporto dell'analisi come documento `lab_report` (`sources.lot_classification_spec`; UC-PRO-01 R52). Bozza della molitura (commit 582a6a5c, c8ae5b14): `services/sian/review._assessment` legge le analisi della partita, della molitura o della botte con `evaluate_stricter` su `sampling_day` e sul giorno della riga, senza `classification_check` (UC-SIA-02 R39, R45).
- Analisi di partita (e916455, 2bfabc12): `quality.analyses` (`services/quality.py:884`) con `tank_id` anche su `sample__ticket__batch__storage_tank_id` e `customer_id` anche su `sample__ticket__customer_id`; `owner=mill` (riga 894) prende `sample__owner__isnull=True, sample__tank__isnull=False` oppure `sample__ticket__account=own`. `_subject_matches` (riga 981): un campione di partita vale per un cliente se `ticket.customer_id` è il proprietario, per il frantoio se `ticket.account == ACCOUNT_OWN`, e in entrambi i casi se `batch.storage_tank_id` è la botte. Test `test_quality_analyses.py` (commit 2bfabc12).
- Conservazione (92c0335): `quality.retention_report` (`services/quality.py:1189`, `campaign__end_date` prima di `years_before(oggi, quality_document_retention_years)`, anche i campioni stornati; `automatic_purge: false`), `GET /api/v1/quality/retention/` (`RetentionView`, `views/quality.py:388`, `quality.policy` ADMINS). UI (commit c2e337a): `QualityPolicyPanel.jsx`, componente `Retention` (`policy-quality-retention`, `-cutoff`, `-counts`, `-none`), mostrato solo con `quality.policy` e riletto dopo ogni salvataggio; `qualityApi.paths.retention`; E2E in `tests/e2e/quality.spec.js`.
- Valori fuori limite (commit 8f39fe5d): `qualityApi.outOfRangeText` e `measureLabel` (`features/quality/qualityApi.js:118-129`: i decimali del valore dell'API, il separatore della lingua), usati da `AnalysisFlyout` (`quality-analysis-out-<parametro>-<categoria>`) e dalla colonna della proposta di `AnalysesTab`; test `qualityTabs.test.jsx` («writes the values out of a limit and the limits with the language's separator…»).
- Viste: `apps/backend/oilmill/views/quality.py` (`quality/limits/`, `quality/laboratories/`, `quality/panels/`, `quality/samples/`, `.../void/`, `quality/analyses/`, `.../preview/`, `.../void/`, `.../certificate/`, `admin-policy/quality/`). Permessi `quality.read`, `quality.write` (STAFF), `quality.policy` (ADMINS).
- Codici: 409 `no_stock`, `lot_reversed`, `sample_voided`, `sample_has_analyses`, `certificate_present`, `analysis_in_use`, `analysis_required`, `analysis_voided`, `analysis_subject_mismatch`, `analysis_after_classification`, `analysis_does_not_support`, `organoleptic_missing`, `analysis_predates_load`, `analysis_not_representative`, `parameter_missing`, `confirmation_required`; 400 `aliquot_location_required`, `field_not_editable`, `invalid_subject`, `invalid_date` (data malformata, troppo vecchia o in un ordine sbagliato), `date_in_future` (prelievo, rapporto o ricezione nel futuro, `quality.errors.date_in_future` con il campo). Avvisi `lab_not_accredited`, `panel_not_recognized`, `analysis_stale`, `classification_below_analysis`, `purity_out_of_range`, `lab_category_differs`, `limits_missing`.
- UI: `apps/web-ui/src/pages/QualityPage.jsx`, `apps/web-ui/src/features/quality/` (`SampleFlyout.jsx`, `AnalysisFlyout.jsx`, `RegistriesTab.jsx`, `ClassificationQualitySection.jsx` con `analysesQuery` su `tank_id` e `customer_id`/`owner=mill`, `QualityPolicyPanel.jsx`).
- Test: `apps/backend/oilmill/tests/test_quality_analyses.py` (`test_the_analysis_of_a_partita_sample_is_offered_for_its_tank_and_customer`, `test_the_retention_report_counts_the_quality_documents_past_their_years`), `test_quality_classification.py`; E2E `tests/e2e/quality.spec.js` (Q-08/Q-16/Q-18, Q-2/Q-3/Q-7).
- Specifiche: `docs/specs/parere-ondata-g.md` §1.1-§1.6 (Q-01…Q-09, Q-17…Q-19). Domande esterne: Q-ICQRF-1, 2, 4, 5 (O0 o T10, citazione del rapporto, laboratorio e panel, età dell'analisi).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R37 | `_subject_matches` accetta i campioni di partita (botte della molitura T0B, cliente), ma `analysesQuery` filtra per `sample__tank_id` e `sample__owner_id`, che un campione di partita non ha: la regola R36 (scelta provvisoria 15) si raggiunge solo dall'API. **Risolta in e916455 il 29/12/2026**: R37. Per l'olio del frantoio i campioni di partita restano esclusi, come in `_subject_matches`; da confermare con D5. **Risolta in 2bfabc12 il 29/12/2026** anche per l'olio del frantoio: l'elenco e la classificazione prendono i campioni delle partite del conto proprio molite nella botte (R37); da confermare con D5. | Includere nel filtro i campioni delle partite caricate nella botte; da decidere con D5. |
| X2 | Impostazioni | `quality_document_retention_years` (5) non è letto da nessun servizio: nessun conteggio né avviso, a differenza dell'HACCP. **In parte risolta in 92c0335 il 29/12/2026**: il rapporto di conservazione, non la rimozione dell'impostazione (R43). Resta che nessuna pagina lo mostra (l'HACCP lo mostra in Regole amministrative › HACCP › «Conservazione»). Da confermare con D8. **Risolta in c2e337a il 29/12/2026**: gli amministratori vedono il conteggio in Regole amministrative › Qualità (R43); periodo e rimozione restano da decidere con D8. | Un rapporto di conservazione come `haccp.retention_report`, o togliere l'impostazione; da decidere con D8. |
| X3 | R35 | La specifica §1.4 parla del carico "di quel proprietario"; il codice considera i carichi di qualsiasi proprietario (correzione Q-3, la botte è un'unica massa). | Nessuna: aggiornare la specifica. |
| X4 | R17, R31 | La specifica §1.2 propone la categoria con i limiti della data del rapporto; il codice usa il giorno del prelievo e, alla classificazione, il più severo tra prelievo e classificazione (Q-5). | Nessuna: aggiornare la specifica. |
