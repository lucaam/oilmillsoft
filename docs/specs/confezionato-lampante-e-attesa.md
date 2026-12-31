# Confezionato lampante o «in attesa»: uscite verso il punto vendita e classificazione del lotto

- **Autore**: agente `esperto-frantoio`, 30/12/2026.
- **Base**: analisi funzionale a `d5ed325d` (origin/main), letta dal worktree `.claude/worktrees/analisi-funzionale` (le pagine portano `codice: d5ed325d`). Il codice è quello del checkout locale `b8f49f6a`. La riga di `SALE_KINDS` in `services/finished_goods.py` è la stessa nei due.
- **Risponde a**:
  - UC-PRO-04: D3, X8;
  - UC-SIA-03: D4, D7, D8, X6, X12;
  - piano di ripresa §4.2: scelte 50 e 51.
- **Fonti**: consultate il 30/12/2026, elencate al §1.

## 0. In breve

| Domanda | Risposta |
|---|---|
| Un lotto lampante va al punto vendita aziendale (S9)? | No: blocco, non configurabile |
| Un lotto «in attesa» va al punto vendita aziendale? | No: blocco, non configurabile |
| E il lampante destinato a raffinazione o a un uso tecnico? | Mai con S9. Prima lo svuotamento (X) in una botte, poi una di queste uscite di olio sfuso:<ul><li>S1, S2 o S3 alla raffineria;</li><li>S5 se la raffinazione è in conto lavorazione;</li><li>S4 verso un altro stabilimento dell'impresa;</li><li>S7 per altri usi nello stesso stabilimento.</li></ul> |
| Come si classifica un lotto confezionato «in attesa»? | Serve l'analisi di un campione del lotto, oppure di un campione della botte prelevato nella «finestra» del lotto (§3.1). Il registro riceve una riga O0 sul lotto, in litri: va confermata con l'ICQRF |
| Per quanto tempo può restare «in attesa»? | Fino al termine della circolare ICQRF del 10/07/2025, non oltre. La scelta 50 («restano in attesa») regge solo se il programma offre il modo di classificarli prima di quel termine |

## 1. Contesto normativo

| Fonte | Punto | Contenuto | In vigore | Stato |
|---|---|---|---|---|
| Reg. (UE) 1308/2013, all. VII, parte VIII (GU UE L 347 del 20/12/2013) | frase introduttiva; punto 1 c) | Al minuto si commercializzano solo questi oli:<ul><li>extra vergine e vergine (punto 1 a, b);</li><li>«olio di oliva composto di oli di oliva raffinati e oli di oliva vergini» (punto 3);</li><li>olio di sansa di oliva (punto 6).</li></ul>Il lampante (punto 1 c) non è tra questi | vigente | **non riletto** (EUR-Lex non era leggibile). Due conferme indirette:<ul><li>la guida SIAN, p. 12: l'«impresa di condizionamento» confeziona gli oli dei punti 1 a, 1 b, 3 e 6;</li><li>il D.Lgs. 103/2016, art. 2: regole sugli imballaggi al consumatore solo per queste quattro categorie.</li></ul> |
| Reg. (CE) 178/2002, art. 3 n. 8 | «immissione sul mercato» | La detenzione a scopo di vendita e ogni forma di cessione, gratuita o a pagamento | vigente | **non riletto** (EUR-Lex) |
| Reg. delegato (UE) 2022/2104, all. I; Reg. di esecuzione (UE) 2022/2105, artt. 8-9 | caratteristiche delle categorie; campionamento e valutazione | La categoria si dimostra con i parametri chimici e con la valutazione organolettica del panel (Md e Mf) | vigenti | **non riletti**. Il modello li usa già (`OilQualityLimit`, `OilSample`, `OilAnalysis`) |
| Guida SIAN registro olio v6 (S-AGE-ABAA-C3-11001, 02/11/2015), [PDF](https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a) | §2.6 p. 15 | Sono esentati dal registro gli operatori che detengono esclusivamente oli «preconfezionati ed etichettati», oppure «destinati ad usi non alimentari» | in uso | verificato |
| | §7.1 p. 53 | Le registrazioni vanno in ordine cronologico, «coerenti alle azioni effettivamente svolte» (art. 5 c. 4 DM 23/12/2013) | | verificato |
| | §7.5 p. 54 | Nel registro va il lotto dell'etichetta. Il confezionato è l'unità di vendita al consumatore: fino a 5 L, o 25 L per la ristorazione | | verificato |
| | §7.6 p. 55 | Il lampante non ha origine | | verificato |
| | §7.7 pp. 56-57 | «In attesa di classificazione» vale solo per gli oli vergini «non ancora posti in commercio». Sono quelli nella fase che precede la commercializzazione e/o il confezionamento, e «non detenuti nei locali presso i quali si effettui la vendita all'ingrosso e/o al minuto» | | verificato |
| | §8.11.4 pp. 69-70 | <ul><li>O0: «Classificazione (attribuzione di categoria extra vergine, vergine, lampante)» di un olio in attesa.</li><li>O1: «Cambio di categoria/qualifica», usato anche per «omogeneizzare» il silos dopo l'immissione di un olio di altra categoria.</li></ul>La sezione parla sempre di **silos** | | verificato |
| | §8.11.6 pp. 70-71 | <ul><li>L, L1 e L2: confezionamento ed etichettatura.</li><li>X: scarico del confezionato in litri con il lotto, carico dello sfuso in kg. La categoria finale può essere diversa da quella iniziale.</li><li>Le partite confezionate e non etichettate hanno un cartello.</li></ul> | | verificato |
| | §8.11.7 pp. 71-73 | <ul><li>S1-S3: vendita a una ditta.</li><li>S4: altro stabilimento della stessa impresa.</li><li>S5: stabilimento o deposito di terzi.</li><li>S6: omaggio di confezionato.</li><li>S7: altri usi (non è un'uscita dallo stabilimento).</li><li>S9: «Trasferimento olio confezionato verso punti vendita aziendali».</li></ul> | | verificato |
| | §8.16-§8.17 p. 88 | Z solo per le operazioni senza codice, con le note obbligatorie. Kg per lo sfuso, litri per il confezionato | | verificato |
| Circolare ICQRF prot. 0316321 del 10/07/2025, [PDF](https://static.tecnichenuove.it/olivoeolio/2025/09/CIRCOLARE-icqrf-olio-in-attesa-di-classificazione.pdf) | pp. 2-4 | Dalla campagna 2025/26 l'olio «in attesa» del registro si classifica con O0 in extra vergine, vergine o lampante, con questi termini:<ul><li>olio prodotto entro il 31/12: entro il 10/1;</li><li>olio prodotto a gennaio: entro il 10/2;</li><li>dal 1/2: entro 6 giorni dalla molitura.</li></ul>La registrazione va fatta entro 6 giorni dalla classificazione, e i cartelli si aggiornano «contestualmente» (art. 5-bis c. 1 DM 23/12/2013). Chi non rispetta queste regole ricade nell'art. 7 del D.Lgs. 103/2016; per i cartelli vale l'art. 8 | dalla campagna 2025/26 | verificato |
| D.Lgs. 103/2016, [Normattiva](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2016-05-23;103) | art. 3 cc. 1-2 | Categoria omessa in etichetta: 1.600-9.500 €. Categoria indicata «in maniera difforme»: 2.500-15.000 € | dal 1/7/2016 | verificato |
| | art. 7 c. 1 | Registro non istituito: 1.000-6.000 €. Tenuta non conforme: 300-1.200 € | dal 1/7/2016 | verificato |
| | art. 8 cc. 1, 1-bis, 2 | Confezionato non etichettato senza il cartello (lotto, numero e capacità delle confezioni, categoria): 500-3.000 €. Importi ×2 per la media impresa, ×3 per la grande | testo dal 14/7/2024 | verificato |
| | art. 9 | Sanzioni a metà fino a 700 kg o litri, doppie oltre 30.000, minimo 150 €. Per un preimballato conta il quantitativo del lotto | testo dal 14/7/2024 | verificato |

Note:
- Gli artt. 2, 3 e 8 del D.Lgs. 103/2016 rinviano al Reg. 29/2012, che il 2022/2104 ha abrogato. Che il rinvio si legga verso il nuovo regolamento è **(da verificare)**.
- Il DAO annunciato dal MASAF il 9/10/2026 **non è in vigore**. Può cambiare i termini: va monitorato.

## 2. Uscite di un lotto lampante o «in attesa» (domanda 1)

### 2.1 Esito per tipo di uscita

| Uscita | SIAN | Lotto «in attesa» | Lotto lampante |
|---|---|---|---|
| Vendita al banco | S0 | (a) blocco, già oggi | (a) blocco, già oggi |
| Vendita con DDT del confezionato | S1-S3 | (a) blocco, già oggi | (a) blocco, già oggi |
| Omaggio | S6 | (a) blocco, già oggi | (a) blocco, già oggi |
| **Punto vendita aziendale** | **S9** | **(a) blocco, nuovo** | **(a) blocco, nuovo** |
| Svuotamento in botte | X | (c) consentito | (c) consentito; (b) conferma se la botte ha olio di un'altra categoria (proposta §2.4) |
| Rottura | da scegliere | (c) consentito | (c) consentito |
| Reso | C8 | (c) consentito, in quarantena | (c) consentito, in quarantena |
| Storno di un'uscita già registrata | — | (c) consentito | (c) consentito |

### 2.2 Perché un blocco e non un avviso

**Lampante**:
1. Non si vende al minuto (all. VII parte VIII). Il punto vendita aziendale vende al consumatore, e S9 è il passaggio del confezionato verso quella vendita.
2. Dopo l'S9 il registro non segue più l'olio. Un punto vendita che tiene solo preconfezionato etichettato è esentato (guida §2.6): il gestionale è l'ultimo controllo.
3. Tenere l'olio nel punto vendita è già «immissione sul mercato» (Reg. 178/2002 art. 3 n. 8).
4. Le confezioni possono portare ancora l'etichetta con la categoria di prima. Farle circolare espone all'art. 3 c. 2 del D.Lgs. 103/2016.

**«In attesa»**:
1. La guida (§7.7) ammette questa categoria solo per l'olio non posto in commercio e non detenuto nei locali di vendita. Il punto vendita aziendale è un locale di vendita.
2. Senza categoria l'etichetta non ha la denominazione (D.Lgs. 103/2016 art. 3 c. 1). Infatti OilMillSoft non stampa l'etichetta completa di un lotto «in attesa» (`services/labels.py:1067-1068`).
3. La circolare del 2025 chiede di classificare l'olio entro il termine, non di spostarlo.

**Niente avviso con conferma**: non c'è un caso lecito, e una conferma registrerebbe soltanto la violazione. In UC-PRO-04 D3 e in UC-SIA-03 D4 la decisione è dell'integratore e «il titolare può cambiarla». Qui il titolare non deve poterla cambiare: sono obblighi, non scelte.

### 2.3 Lampante destinato a un altro uso

Il punto vendita aziendale non è mai la destinazione giusta: S9 riguarda solo il confezionato che va a un punto vendita. Il lampante esce come sfuso, dopo lo svuotamento:

| Destinazione | Percorso nel gestionale | SIAN e documento |
|---|---|---|
| Raffineria che compra | 1. Svuotamento (X) in una botte vuota o di solo lampante.<br>2. «Vendita di olio sfuso», `BulkOilSale.destination = sale`. | S1, S2 o S3 in kg, categoria lampante, senza origine; DDT di vendita dello sfuso |
| Raffinazione in conto lavorazione | X, poi `destination = third_party_deposit` | S5, con il DDT «integrato con la relativa causale» (DPR 441/1997 art. 1). Il rientro è un C3 **(da verificare)** |
| Altro stabilimento dell'impresa, con un suo registro | X, poi `destination = own_site` | S4 |
| Uso tecnico nello stesso stabilimento | X, poi lo scarico «altri usi» (`TankMovement.KIND_OTHER_USE_UNLOAD`) | S7, che non è un'uscita (p. 73) |

Vendere a una ditta le bottiglie di lampante così come sono (S1 in litri) resta bloccato, come oggi con R40. Se al titolare serve, è una domanda per l'ICQRF.

### 2.4 Impatto sul codice e sul modello
- **`services/finished_goods.py`**:
  - `require_classified` (righe 185-196) va chiamata per tutte le uscite verso altri, cioè `RETURNABLE_KINDS` (riga 27: wholesale, gift, shop_transfer, retail_sale), non solo per `SALE_KINDS` (righe 29 e 286-287).
    - **Attuato in 85cd8eb1 (#62).** A a7df9405 `record_movement` chiama `require_classified` (righe 184-196, con `kind` tra gli extra) per ogni uscita di `EXIT_TO_OTHERS_KINDS` (riga 28, riga 285). È lo stesso insieme, rinominato da `RETURNABLE_KINDS` in a12780c5 (#96). `SALE_KINDS` non c'è più.
  - I codici restano `category_unclassified_sale` e `category_lampante_sale`, con `kind` tra gli extra.
  - Testi nuovi: «Il lotto … è in attesa di classificazione: non si vende, non si regala e non va al punto vendita.» e «Il lotto … è olio lampante: non si vende, non si regala e non va al punto vendita.».
- **UI**:
  - `labelsModel.notForSale` toglie anche «Punto vendita aziendale» (`StockTab.jsx:270`).
  - I testi it ed en vanno aggiornati in `labels.errors`, `retail.errors` e `bottling.errors`.
- **Dati**: nessuna colonna e nessuna migrazione. Gli S9 già registrati restano: si stornano, o le confezioni rientrano come reso.
- **Proposte collegate (decisione del titolare)**:
  - Svuotare un lotto lampante in una botte con olio di un'altra categoria chiede una conferma (`emptying_category_mismatch`). Il sistema avvisa poi che la botte va omogeneizzata con un O1 (guida p. 70).
  - Rottura e svuotamento si possono fare anche dalla quarantena per i lotti «in attesa» e lampanti, che non si rimettono in vendita (UC-PRO-04 X4).

### 2.5 Criteri di accettazione
- **CA-1.1**
  - Dato: lotto del frantoio L26-0012, categoria `pending`, 20 confezioni disponibili.
  - Quando: `POST finished-goods/movements/` con `{kind: "shop_transfer", units: 5}`.
  - Allora:
    - 409 `category_unclassified_sale` con `{run_id, lot_code: "L26-0012", category: "pending", kind: "shop_transfer"}`;
    - nessun `FinishedGoodsMovement`, nessuna bozza `fg_movement:*`;
    - la giacenza resta 20.
- **CA-1.2** Come CA-1.1, con il lotto `lampante`: 409 `category_lampante_sale`.
- **CA-1.3** Lotto `evo` o `virgin`, S9 di 5 confezioni: 201, con una bozza S9 in litri, il lotto e la categoria del lotto.
- **CA-1.4** Lotto `pending` o `lampante`:
  - `emptying` in una botte vuota: 201, X con `category_end` uguale alla categoria del lotto;
  - `breakage`: 201;
  - `return` di confezioni uscite con un S9 registrato prima della correzione: 201, in quarantena.
- **CA-1.5**
  - Dato: un lotto `evo`, diventato `lampante` tra l'apertura del modulo e l'invio.
  - Quando: si invia l'S9.
  - Allora: 409 `category_lampante_sale`, perché la categoria si legge dopo `lock_runs`.
- **CA-1.6**
  - Dato: un lotto `pending` o `lampante` in giacenza.
  - Allora: il `MovementFlyout` non offre «Punto vendita aziendale», «Omaggio» né «Vendita con DDT», e offre svuotamento, rottura e reso.
  - Per un lotto `evo` li offre tutti.
  - Test: E2E in `tests/e2e/products.spec.js`, con i `data-test-subj` delle opzioni.
- **CA-1.7** Storno di un S9 registrato prima della correzione, su un lotto oggi `pending`: 201. La categoria non blocca mai lo storno di un'uscita.
- **CA-1.8** Proposta.
  - Dato: un lotto lampante e una botte con olio `evo`.
  - Quando: si registra lo svuotamento.
  - Allora:
    - senza conferma: 409 `confirmation_required` con l'avviso `emptying_category_mismatch {tank_id, tank_categories: ["evo"]}`;
    - con `acknowledge`: 201 e l'avviso `tank_reclassification_needed`.
- **CA-1.9** Dopo lo svuotamento in una botte di solo lampante:
  - vendita di olio sfuso a una ditta con partita IVA: 201, S1 in kg, categoria lampante, `origin_code_end` vuoto;
  - a un privato: rifiutata (scelta 53, regressione).
- **CA-1.10** Proposta. Lotto lampante con 0 confezioni disponibili e 2 in quarantena: `breakage` o `emptying` di 2 dà 201.

### 2.6 Da verificare
- **(da verificare, ICQRF)**: che S9 sia escluso per il lampante e per l'«in attesa», e che non esista un «uso tecnico» al punto vendita.
- **(da verificare, ICQRF)**: S5 per la raffinazione in conto lavorazione, e C3 per il rientro.
- **(da verificare, consulente)**: la sanzione nazionale per la vendita al minuto di lampante. Gli artt. 2 e 3 del D.Lgs. 103/2016 riguardano le quattro categorie vendibili; per il resto, l'eventuale art. 515 c.p.
- **(da verificare, ICQRF)**: dopo un X di lampante in una botte di altra categoria, l'O1 della botte (guida p. 70).

## 3. Classificare un lotto confezionato «in attesa» (domanda 2)

### 3.1 Regole

**Termine.** Il lotto «in attesa» è olio «in attesa» del registro, quindi lo riguardano i termini della circolare del 2025. Si calcolano con `quality_tanks.due_date` sulla data di produzione più vecchia dell'olio preso dal lotto: primo entrato, primo uscito, come `_take`. Quale data valga per un lotto fatto da una botte con più moliture è **(da verificare)**. Superato il termine, il lotto ricade nell'art. 7 del D.Lgs. 103/2016.

**Analisi.**
- Per extra vergine e vergine servono tutti i parametri chimici della categoria e la valutazione del panel (Md e Mf). Per il lampante basta un valore oltre i limiti del vergine. Sono le regole già implementate (UC-QUA-01 R19-R23, `quality.classification_check`).
- **L'analisi della botte vale solo se il campione rappresenta l'olio del lotto.** Si chiama B il momento del confezionamento, L_prev l'ultimo carico della botte prima di B e L_next il primo carico dopo B (carichi non stornati di `stock.LOAD_KINDS`, di qualsiasi proprietario). Il campione della botte, dello stesso proprietario, è valido se è stato prelevato dopo L_prev e prima di L_next. Questa è la **finestra del lotto**.
  - Il campione della classificazione della botte, prelevato dopo un carico successivo al lotto, non vale mai: è olio diverso. È il caso del lotto A nell'esempio di UC-SIA-03.
  - Vale invece un campione della botte prelevato tra il carico e il carico successivo, anche se è stato analizzato dopo.
- Un campione di partita (molitura conto proprio) vale se il suo carico è L_prev:
  - con la botte vuota prima di quel carico, vale senza conferme;
  - con altro olio in botte, serve la conferma di UC-QUA-01 R36.
- Fuori dalla finestra serve un **campione del lotto**: bottiglie chiuse del lotto, `OilSample.bottling_run`.
- La categoria deve valere quando l'olio va in commercio. Non ho trovato un'età massima di legge dell'analisi (**non verificato**). Resta l'avviso `analysis_stale` (60 giorni). Per un lotto confezionato da settimane conviene il campione del lotto.
- Laboratorio accreditato e panel riconosciuto: si applicano i controlli di UC-QUA-01 R38. Se siano obbligatori per la classificazione fatta dall'operatore è **(da verificare)**.

**Operazione SIAN.**
- La guida v6 non ha un codice per classificare un lotto confezionato. O0 classifica l'olio «in attesa» (§8.11.4), e la circolare del 2025 lo chiede per tutto l'olio «in attesa» del registro: quindi anche per i litri di un lotto.
- Riga proposta:
  - codice O0 (T10 per un lotto di un cliente, fuori da questa specifica);
  - data della classificazione;
  - lotto: `lot_code`;
  - litri: la giacenza del lotto nel registro a fine giornata, quarantena compresa;
  - categoria iniziale «in attesa», finale quella nuova;
  - origine finale quella del lotto, vuota per il lampante (§7.6);
  - documento: il rapporto di prova, come per l'O0 della botte (`sources.py`, documento `lab_report`);
  - note, per esempio: «Classificazione del lotto L26-0001: Olio extra vergine di oliva. Rapporto di prova n. … del … (laboratorio …), panel …; campione … del lotto o della botte B6 del gg/mm/aaaa.»
- **Non verificato**: che O0 accetti un lotto in litri invece di un silos. Dove cercare:
  - il tracciato OPERREGI (S-AGE-ABAA-C3-11002);
  - le FAQ del Portale dell'olio;
  - l'ICQRF.

  Se l'O0 non accetta un lotto, si usa Z con le note (§8.16), ma solo con il loro assenso. Mai X più un nuovo L se le bottiglie non si svuotano davvero (§7.1).
- Per declassare un lotto già classificato si usa O1 sul lotto, con la stessa riserva.
- **Rilievo collegato: R29 di UC-SIA-03, da verificare nel codice.** L'O0 della botte copre i kg sfusi, non i litri già confezionati.
  - `reclassify_pending_lots` (`services/bottling.py:1182-1213`) cambia `run.category` senza scrivere righe del lotto.
  - Se la L è già inviata come «in attesa», il lotto resta «in attesa» nel registro. Gli S0, S1-S3, S6 e S9 che seguono portano invece la categoria nuova (`sources.py:1421-1426`): sono incoerenti, e probabilmente il SIAN li rifiuta.
  - Una L non inviata e riscritta in `evo`, datata prima dell'O0 della botte, dovrebbe fallire `category_consistent` (`not_in_stock`, `checks.py:297`).
  - Proposta: la L resta «in attesa», che è il fatto del giorno del confezionamento, e ogni lotto riclassificato da R29 riceve un O0 suo in litri. Il meccanismo è lo stesso di §3.3.

**Chi e con quali controlli.**
- Registrano ufficio, amministratori e titolare (`sian.edit`, come UC-SIA-03 R14). Stornano gli amministratori (`sian.classify_reverse`), con un motivo.
- La bozza O0 si rivede e si conferma come le altre (UC-SIA-02).
- Le conferme sono quelle della classificazione della botte, più i controlli della finestra del lotto (CA-2.x).
- Il lock prende la botte e poi il lotto (7, poi 11).
- L'audit scrive `bottling.lot_classified`, senza dati personali.

**Classificazione inferiore all'etichetta.**
- *Lotto «in attesa»*. OilMillSoft non stampa l'etichetta completa, quindi le confezioni hanno al massimo lotto, TMC e campagna. Il programma però non sa se fuori sono state stampate etichette con una categoria.
  - **Proposta P-1 (decisione del titolare)**: l'olio «in attesa» si confeziona solo come L1, con il cartello (art. 8 c. 2 D.Lgs. 103/2016).
  - L'etichetta completa e la L2 vengono dopo la classificazione.
  - Il problema dell'etichetta sbagliata sparisce, e la registrazione «L» (confezionamento ed etichettatura) non dichiara più un'etichetta senza denominazione.
  - Cambia la scelta 10 e UC-PRO-04 R4 e R6. Un olio DOP «in attesa» non si confeziona, perché un DOP non può essere L1 (R5).
- *Lotto già classificato e etichettato, poi declassato* (O1 dopo un autocontrollo):
  - le uscite verso altri restano bloccate (`lot_label_outdated`) finché non si stampa un'etichetta completa con la nuova categoria, successiva alla classificazione;
  - se diventa lampante non si rietichetta (`category_not_packageable`, `labels.py:1061-1063`): restano svuotamento e rottura;
  - la risposta conta le confezioni già uscite con la categoria più alta, per tipo e senza nomi. Il titolare decide se ritirarle.
  - Le sanzioni possibili: D.Lgs. 103/2016 art. 3 c. 2, sul quantitativo del lotto (art. 9 c. 3). L'obbligo di ritiro ai sensi del Reg. 178/2002 art. 19, per una non conformità di sola categoria, è **(da verificare)**.

### 3.2 Flusso minimo
1. «Magazzino», riga di un lotto «in attesa»: si sceglie «Classifica il lotto».
2. Il modulo chiede data, categoria, analisi e motivo. L'elenco delle analisi offre solo:
   - quelle dei campioni del lotto;
   - quelle dei campioni della botte nella finestra del lotto;
   - quelle dei campioni di partita del §3.1.

   Le conferme sono quelle della classificazione della botte.
3. Senza un'analisi utilizzabile, il modulo offre «Nuovo campione del lotto» (UC-QUA-01, soggetto lotto).
4. «Registra»:
   - il lotto prende la categoria;
   - nasce la bozza O0 del lotto;
   - un lotto L1 ha il cartello da ristampare;
   - l'audit registra l'evento.
5. Storno (amministratori), con un motivo:
   - il lotto torna «in attesa»;
   - la bozza si annulla, o nasce l'annullamento se era già inviata (come UC-SIA-03 R22);
   - un avviso conta le confezioni uscite nel frattempo.
6. Avvisi:
   - le scadenze di classificazione elencano i lotti «in attesa» con il loro termine;
   - l'avviso di R31 nomina i lotti e porta a «Classifica il lotto».

### 3.3 Modello dati
Lo stato attuale è in `models.py`: `BottlingRun` (riga 4086), `OilClassification` (4808), `OilSample` con `bottling_run` (5432), `OilAnalysis` (5509).
- **Nuovo `LotClassification`**:
  - `run` (FK `BottlingRun`, PROTECT), `classified_on`;
  - `category_from` e `category_to` (16 caratteri), `liters` (Decimal 10,2: la giacenza del lotto nel registro);
  - `analysis` (FK `OilAnalysis`, PROTECT, null);
  - `basis`: `lot_sample`, `tank_sample`, `partita_sample` o `none`;
  - `tank_classification` (FK `OilClassification`, null), per i lotti di R29 se si adotta la proposta del §3.1;
  - `reason`, `override_reason`, `quality_warnings` (JSON);
  - `created_by`, `created_at`, `reversed_at`, `reversed_by`, `reverse_reason`.
  - Vincoli:
    - la categoria cambia;
    - `liters > 0`;
    - motivo obbligatorio sullo storno;
    - indice parziale unico su `run` per le righe non stornate con `category_from='pending'`.
- **`BottlingRun.category`** si scrive sotto il lock del lotto. `reclassified_by` resta per R29.
- **`bottling.lots_not_restored`** (righe 1238-1248) non deve elencare i lotti classificati da soli. Per questo l'evento è `bottling.lot_classified`, distinto da `bottling.lot_reclassified`.
- **SIAN**:
  - chiave `lot_classification:<id>`;
  - spec `O0` (O1 dopo una categoria) con `bottling_run_id`, `oil_liters`, `category_mode="fixed"`, `category_end` e documento `lab_report`;
  - nessun `tank_id`, a meno che l'ICQRF non lo richieda.
- **Politiche**: si usano quelle della classificazione (`classification_analysis_required`, `_lampante`, `analysis_max_age_days`, controlli su laboratorio e panel). Se il titolare accetta P-1 si aggiunge una politica, per esempio `pending_bottling_l1_only`.
- **Migrazione**: solo la tabella nuova, reversibile.
- **API**, nomi indicativi che sceglie `backend-django`:
  - `POST /api/v1/finished-goods/lots/{id}/classify/` (STAFF);
  - `POST /api/v1/sian/lot-classifications/{id}/reverse/` (ADMINS).

### 3.4 Criteri di accettazione
Scenario comune, quello di UC-SIA-03:
- botte B6 del frantoio, carico «in attesa» il 3/11/2026 alle 10:00;
- lotto A (L26-0001) il 5/11, 100,00 L;
- carico il 7/11;
- lotto B l'8/11;
- il 10/11 la botte è classificata `evo` con il campione C-2 del 9/11: A resta `pending`.

- **CA-2.1**
  - Dato: un campione del lotto A dell'11/11, con un'analisi `evo` completa (Md 0,0, Mf 3,0, valori chimici nei limiti).
  - Quando: si classifica A come `evo` il 12/11, con un motivo.
  - Allora:
    - 201; A diventa `evo`;
    - nasce la bozza O0 `lot_classification:<id>` con `bottling_run` A, i litri della giacenza, categoria da `pending` a `evo` e il rapporto di prova come documento;
    - la L di A resta «in attesa»;
    - c'è l'audit `bottling.lot_classified`;
    - dopo, S0, S1, S6 e S9 di A sono accettati.
- **CA-2.2** Con il campione della botte B6 del 4/11 (nella finestra 3/11-7/11): 201, con `basis` uguale a `tank_sample`.
- **CA-2.3** Con il campione C-2 del 9/11 (dopo il carico del 7/11): 409 `lot_sample_out_of_window {sample_id, sampled_at, load_at}`. A resta `pending`.
- **CA-2.4** Con un campione della botte del 2/11 (prima del carico del 3/11): 409 `lot_sample_out_of_window`.
- **CA-2.5** Con un campione di un'altra botte o di un altro lotto: 409 `analysis_subject_mismatch`.
- **CA-2.6** Categoria `evo`:
  - analisi senza Md e Mf: 409 `organoleptic_missing`;
  - acidità 1,20: 409 `analysis_does_not_support`.
- **CA-2.7** Lampante senza analisi, con la politica «Chiedi una conferma»:
  - senza conferma: 409 `confirmation_required` (`analysis_missing`);
  - con la conferma e il motivo: 201, e da quel momento valgono i limiti di §2 (CA-1.2).
- **CA-2.8** Date:
  - `classified_on` 4/11 (prima del lotto) o una data futura: 400 `invalid_date`;
  - prima dell'«Inizio del registro»: 409 `before_registry_start`;
  - campione del 13/11 per una classificazione del 12/11: 409 `analysis_after_classification`.
- **CA-2.9** Stato del lotto:
  - lotto già `evo` classificato `evo`: 409 `category_unchanged`;
  - lotto di un cliente: 409 `lot_not_of_mill`;
  - lotto stornato: 409 `lot_reversed`;
  - 0 confezioni in giacenza, quarantena compresa: 409 `lot_no_stock`.
- **CA-2.10** Due classificazioni simultanee di A: una dà 201, l'altra 409 `category_unchanged`. Nasce una sola bozza O0.
- **CA-2.11** Storno:
  - da un amministratore: 201, A torna `pending`, la bozza si annulla;
  - con 5 confezioni uscite dopo la classificazione: l'avviso `units_out_since_classification {units: 5}`;
  - dall'ufficio: 403.
- **CA-2.12** Dopo CA-2.1, lo storno della classificazione della botte del 10/11 lascia A `evo`, e A non compare in `lots_not_restored`.
- **CA-2.13** Lotto L1: la risposta della classificazione contiene `sign_outdated`, e il cartello ristampato mostra la nuova categoria.
- **CA-2.14** Termine:
  - olio di A prodotto il 3/11/2026: termine 10/1/2027;
  - il 10/1 le scadenze mostrano A «in scadenza»;
  - una classificazione dell'11/1 dà 201 con l'informazione `classification_overdue {due_on: "2027-01-10"}`.
- **CA-2.15** Declassamento, dopo il riscontro ICQRF sull'O1.
  - Dato: lotto B `evo`, con un'etichetta completa `evo`, declassato `virgin`.
  - Allora:
    - S0, S1, S6 e S9: 409 `lot_label_outdated`;
    - dopo una nuova etichetta completa `virgin`: 201.
  - Se B diventa lampante: svuotamento e rottura soltanto.
- **CA-2.16** Declassamento con confezioni già uscite:
  - la risposta contiene `units_out_before_classification {wholesale, retail_sale, gift, shop_transfer}`, solo conteggi;
  - l'audit non ha nomi.
- **CA-2.17** Campione della partita conto proprio caricata il 3/11, con la botte vuota prima del carico: 201 per A.
  - Con altro olio in botte: 409 `confirmation_required` (`analysis_not_representative`, politica di UC-QUA-01 R36).

### 3.5 Da verificare
- **(da verificare, ICQRF o assistenza SIAN)**: se O0 e O1 accettano un lotto in litri (tracciato OPERREGI). In caso contrario, se si può usare Z.
- **(da verificare, ICQRF)**: se un L di olio «in attesa» è ammesso; la guida (§7.7) parla della fase «che precede … il confezionamento». Collegato a P-1 e alla scelta 10.
- **(da verificare, ICQRF)**: quale data di produzione vale per il termine di un lotto fatto da più moliture.
- **(da verificare, ICQRF o consulente)**: la validità del campione della botte nella finestra del lotto, l'età massima dell'analisi, e se laboratorio accreditato e panel riconosciuto siano obbligatori.
- **(da verificare, consulente)**: l'obbligo di ritiro delle confezioni vendute con una categoria più alta, e le sanzioni (art. 3 c. 2 e art. 9 D.Lgs. 103/2016, art. 515 c.p.).
- **(da verificare, ICQRF)**: quale categoria va sul cartello di un L1 «in attesa».
- **(da verificare nel codice, con un test)**: il rilievo su R29 del §3.1, cioè la L inviata o riscritta e gli S successivi.

## 4. Documenti da aggiornare dopo l'implementazione
- **UC-PRO-04**: R18, R40, V7, V8 (niente più punto vendita) e D3 (obbligo, non scelta); X8 risolta.
- **UC-SIA-03**: R28 (niente più punto vendita); R31 e R32, con il rimando a «Classifica il lotto»; D7, D8, X6 e X12 risolte.
- **Piano di ripresa §4.2**: la scelta 50 si completa così: «e si classificano con l'analisi di un loro campione, o di un campione della botte nella loro finestra (riga O0 del lotto)»; la scelta 51 aggiunge «né al punto vendita aziendale».
- **Manuale**: `funzioni/prodotto/prodotto-finito.md`, la tabella dei movimenti (punto vendita).
