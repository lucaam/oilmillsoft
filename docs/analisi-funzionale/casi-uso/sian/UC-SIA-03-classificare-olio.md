---
id: UC-SIA-03
titolo: Classificare l'olio per il SIAN
area: Registro SIAN
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Amministrazione, Titolare]
stato: da revisionare
versione: 2
aggiornato: 2026-12-29
codice: 0e683540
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
| R18 | L'olio «in attesa di classificazione» non si vende sfuso né al banco. | Blocco · scelta provvisoria |
| R19 | Confezionare olio «in attesa di classificazione» chiede una conferma ([UC-PRO-01](../prodotto/UC-PRO-01-confezionamento.md)). | Conferma · scelta provvisoria |
| R20 | Una classificazione non si modifica: si storna e se ne registra un'altra. | Blocco |
| R21 | «Storna» lo fanno solo amministratori e titolare, con un motivo; la classificazione resta nell'elenco come «Stornata». | Permesso |
| R22 | Stornando, la bozza si annulla; se la riga era già inviata nasce l'annullamento da confermare. Le righe non inviate della botte riprendono la categoria di prima; quelle già inviate con la nuova categoria non cambiano. | Automatico |
| R23 | «Registra certificazione» (ufficio, amministratori, titolare): botte con olio DOP/IGP del frantoio «atto a divenire», di una sola provenienza; kg non oltre l'olio del frantoio in botte; numero e data del certificato, organismo di controllo. | Blocco |
| R24 | La data della certificazione non precede il certificato e non è futura. | Blocco |
| R25 | La certificazione crea un C9 che porta l'origine da 13 («atto a divenire») a 12 (DOP/IGP); il certificato è il documento della riga. | Automatico |
| R26 | La certificazione vale fino al prossimo carico della botte: dopo, la botte torna «Botte ricaricata» e l'olio «atto a divenire». | Automatico |
| R27 | Annullano una certificazione solo amministratori e titolare, e non se un lotto è stato confezionato come certificato: «storna prima il lotto». | Blocco |

## Esempio
Botte B4, cliente n. 123: T0B di 1.000,00 kg del 3/11/2026, «in attesa». Il 10/11 alle 9:00 il cliente ritira 200,00 kg sfusi (T6). Alle 17:00 l'ufficio classifica extra vergine.

| Riga | Kg | Categoria |
|---|---|---|
| T10 | 800,00 (la giacenza a fine giornata, R6) | da «in attesa» a extra vergine |
| T6 del mattino | 200,00 | extra vergine: quel giorno la botte ha 800 kg extra vergine e 200 kg «in attesa» (R16) |

Il T6 si conferma solo dopo il T10. Alla fine il registro mostra 600,00 kg extra vergine e 200,00 kg «in attesa», mentre in botte ci sono 800,00 kg extra vergine. Se il ritiro fosse stato di 600,00 kg, il T6 sarebbe rimasto «in attesa» (600 kg contro 400 kg).

## Che cosa resta registrato
- Nell'elenco «Classificazioni»: botte, proprietario, data, categoria di partenza e finale, kg, analisi, motivo, chi l'ha registrata; per uno storno chi, quando e perché. Non si cancella mai.
- Nell'elenco «Certificazioni DOP/IGP»: certificato, organismo, kg, stato («In vigore», «Botte ricaricata», «Annullata»).
- Le righe T10, O0, T11, O1 e C9 nel «Registro SIAN» con la loro «Sorgente».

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
| D4 | Confermate che l'olio «in attesa» non si vende mai, e che confezionarlo chiede solo una conferma? | Titolare | Scelte provvisorie (R18, R19). |
| D5 | Avete olio DOP/IGP certificato da un organismo di controllo? | Titolare | Decide se servono certificazioni e C9 (R23-R27). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizi: `apps/backend/oilmill/services/sian/classifications.py` (`record`, `reverse`, `_sync` delle chiavi dipendenti in stato `draft`, `awaiting_second`, `confirmed`; kg da `stock.balance(tank, owner, on=day)`), `sources.classification_spec` (T10/O0/T11/O1, `category_mode="fixed"`, documento `lab_report`), `ledger.derived_category` (righe con `operation_date <= on`, categoria con più kg), `services/quality.classification_check`. Lotti confezionati in attesa (commit 9620730): `record`, per una classificazione da `pending`, chiama `bottling.reclassify_pending_lots(tank, category_to, actor=, classified_at=)` sotto il lock della botte e prima delle righe SIAN; a 0e683540 la funzione è ancora vuota (`services/bottling.py:1392`, `return []`), quindi i lotti confezionati «in attesa» non prendono la categoria (UC-PRO-01 X2). Vocabolario: `apps/backend/oilmill/oil_categories.py` (`PENDING` default, `PACKAGEABLE`, `WITH_ORIGIN`). Certificazioni: `services/sian/certifications.py`, `sources.dop_cert_spec`.
- Viste: `GET/POST /api/v1/sian/classifications/` (STAFF), `POST …/{id}/reverse/` (ADMINS); `GET/POST /api/v1/sian/certifications/` (STAFF), `POST …/{id}/void/` (ADMINS). Errori: `category_unchanged`, `no_stock`, `before_registry_start`, `invalid_date`, `already_reversed`, `analysis_required`, `certification_not_dop`, `tank_mixed_origin`, `certification_exceeds_stock`, `certification_in_use`, `already_voided`. Capability `sian.edit`, `sian.classify_reverse`.
- UI: `apps/web-ui/src/features/sian/SianClassificationsTab.jsx`, `SianClassifyFlyout.jsx`, `SianCertificationsTab.jsx`, `SianTankClassificationsLink.jsx`.
- Politica: `AdminPolicy.classification_analysis_required="block"`, `classification_analysis_required_lampante="confirm"`. Vendite: `services/bulk_oil.py` (`category_unclassified_sale`), `services/retail.py` (`sale_category_pending`); confezionamento `services/bottling.py` (`tl_unclassified`).
- Test: `apps/backend/oilmill/tests/test_sian_fix_round.py`, `test_hfd_sian.py`; E2E `tests/e2e/sian.spec.js` ADM4-7, HFD-1.
- Specifiche: `docs/specs/amministrazione-parere-ondata-f.md` §5 «Classificazione dell'olio»; `docs/specs/parere-ondata-g.md` §1.2-1.4; punto aperto in `docs/piano-ripresa.md` §6 «Ondata F, registro SIAN». Domande ICQRF collegate: O0 o T10 per l'olio di terzi.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16 | `ledger.derived_category` considera tutte le righe del giorno (`until=on`) senza l'ora: un T6 avvenuto prima della classificazione prende la nuova categoria se ha più kg, e il registro finisce con kg «in attesa» che in botte non ci sono più (esempio). Punto aperto noto (piano-ripresa §6); il consiglio di confermare prima T10 e poi T6 evita il blocco ma non l'errore. | Ordinare per momento del fatto (`moment` dello spec) dentro il giorno, o calcolare i kg del T10 al momento della classificazione. Da decidere con D2. |
| X2 | R22 | `classifications._sync` risincronizza solo le righe aperte: stornando una classificazione, le uscite già inviate con la categoria nuova restano, e il registro diventa incoerente senza nessun avviso. | Segnalare all'amministratore le righe inviate che vanno rettificate. |
| X3 | R18 | La scelta provvisoria 22 («l'olio in attesa non si vende mai») è applicata a sfuso (`bulk_oil`) e banco (`retail`), ma non alla vendita con DDT del confezionato del frantoio (`delivery_notes.issue_product_sale`, riga 391) né a omaggi e passaggi ai punti vendita (`finished_goods.record_movement`, riga 308). | Applicare lo stesso controllo, da confermare con D4. |
| X4 | R10 | La classificazione richiede l'analisi, ma la categoria di T0A/T0B si cambia anche dalla bozza senza analisi ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md) X4). **Risolta in 5fb430a il 29/12/2026**: su T0A, T0B e C4 la bozza segue la politica della classificazione ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md) R39, R40); lo scarto è descritto in UC-SIA-02 X4 e si conferma con UC-SIA-02 D6. | Vedi UC-SIA-02 D6. |
