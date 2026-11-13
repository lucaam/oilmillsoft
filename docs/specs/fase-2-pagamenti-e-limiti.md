# Fase 2 — Pagamenti, crediti e avvisi sui limiti normativi

- **Data**: 2026-11-12. Tutte le fonti sono state consultate in questa data. **Stato**: proposta da validare. **Autore**: agente `esperto-frantoio`.
- **Base**:
  - `apps/backend/oilmill/models.py` del branch `fase-1/stabilizzazione`;
  - le spec sorelle [fase-2-funzioni-competitor.md](fase-2-funzioni-competitor.md), in particolare F1 (olio in kg), F3 (listino e `PartitaCharge`), F6 (molenda e consegna, `OilSettlement`) e F8 (template e avvisi), e [fase-2-ux-offline.md](fase-2-ux-offline.md), che possiede le pagine coda, pesate e clienti.
- **Confine con la spec dei concorrenti** (suo §6.2): il debito della partita è di F3/F6. Questa spec possiede incassi, crediti, scadenze, solleciti e avvisi normativi, e non crea un secondo modello di addebito.
- **Legenda**:
  - **(da verificare)**: serve un commercialista o un consulente privacy;
  - **(non verificato)**: nessuna fonte ufficiale trovata, quindi è escluso da ciò che si implementa.

## 0. In breve
1. **Fascicolo aziendale.** L'esonero vale solo per l'olio destinato esclusivamente all'autoconsumo, fino a **350 kg per campagna** (L. 9/2013 art. 16 c. 3-bis, dal 2016). La ROADMAP §3 e il DM del 2013 dicono ancora 200 kg: il valore è superato. Il frantoio che registra olive o olio di un produttore inadempiente rischia **500–3.000 €** (c. 3).
2. **Annotazione mensile.** È ammessa per gli olivicoltori che vendono solo olio proprio e restano entro **700 kg per campagna**; oltre, valgono i 6 giorni. Riguarda il cliente, non il frantoio.
3. **Contante.** Vietato da **5.000 €** in su, anche quando il pagamento è frazionato artificiosamente. Va bloccato all'incasso.
4. **Regime di esonero IVA agricolo.** Soglia 7.000 € di volume d'affari: oggi art. 34 c. 6 DPR 633/72, dal 1/1/2027 art. 133 c. 5 del TU IVA. L'app non può calcolarla, la registra come attributo del cliente.
5. **Densità.** Il fattore SIAN è "1 litro = 0,916 kg" (guida SIAN v6 §8.17): dà la fonte al default 0,9160 di F1.
6. **Crediti.** Un credito nasce alla consegna della partita, dall'`amount_due_cash` di F6. Gli incassi sono parziali, con metodo e operatore; ogni incasso, acconti compresi, è un'operazione IVA da documentare.
7. **Avvisi ai clienti.** Si inviano a mano, con anteprima, tramite il motore di F8. L'invio automatico è sconsigliato ora (§2.7).
8. **SIAN.** Mappatura al §3. Servono credenziali, canale e specifiche dal titolare.

---

## 1. Limiti normativi rilevanti per i clienti del frantoio

### 1.1 Dati dell'app e conversioni

| Grandezza | Oggi | Con F1 | Uso nei limiti |
|---|---|---|---|
| Olive | `Weighing.net_kg` (3 decimali), `QueueTicket.olives_kg` (2) | invariato | proiezione dell'olio delle partite aperte |
| Olio | `MillingBatch.oil_liters` (2) | `MillingBatch.oil_kg` (2) e densità salvata sul batch | le soglie sono in **kg** |
| Densità | — | `AppConfiguration.oil_density_kg_per_l`, `db_default=0.9160` | kg = L × 0,916, il fattore citato dalla [guida SIAN v6][sian-guida] §8.17. Nel confezionamento la guida vieta di usarlo: si caricano i litri effettivi. Se l'olio è pesato, vale il peso |
| Periodo | `Campaign`, 1/7–30/6 | — | è la "campagna di commercializzazione" delle norme. L'olio si attribuisce alla campagna della **data di molitura** (`MillingBatch.completed_at`, Europe/Rome), non a quella del ticket |
| Tipo di cliente | `customer_type` (1 persona, 2 società: `CUSTOMER_TYPE_*` in `serializers.py`), `vat_number`, `is_member` | — | B2B = P.IVA presente oppure tipo 2 |
| Destinazione dell'olio, fascicolo, regime IVA | assenti | nuovi campi (§2.3) | R1, R2, R3, R8 |

- **Equivalenze**: 350 kg = 382,10 L e 700 kg = 764,19 L, a 0,916 kg/L.
- **Limite**: l'app vede solo l'olio molito in questo frantoio, mentre le soglie riguardano tutta la produzione del cliente. Ci sono quindi un campo "olio molito altrove" (dichiarato) e messaggi che dicono "presso questo frantoio".
- **Proiezione**: `olives_kg` × resa % media delle partite completate nella campagna, ripiego su `expected_yield_percent` di F1. Se nessuna delle due è disponibile la proiezione vale 0 e la risposta lo segnala.

### 1.2 Regole

#### R1 — Fascicolo aziendale dell'olivicoltore: soglia 350 kg — DA IMPLEMENTARE
- **Fonte**:
  - [L. 9/2013 art. 16][l9-16], commi 1, 2, 3 e 3-bis, testo in vigore dall'11/1/2024. Il c. 3-bis è stato introdotto dalla [L. 154/2016 art. 1 c. 1][l154]; i commi 1 e 3 sono stati modificati dalla L. 206/2023 art. 9 c. 2 (cronologia su Normattiva).
  - Il momento dell'obbligo, "prima della commercializzazione delle olive e/o prima della molitura", sta nel DM 10/11/2009 art. 7 c. 3, come sostituito dal [DM 23/12/2013][dm2013] art. 8.
- **Soglia**: sono esonerati solo i produttori che producono olio **destinato esclusivamente all'autoconsumo**, se la produzione **non supera 350 kg di olio per campagna di commercializzazione**. In tutti gli altri casi il fascicolo è obbligatorio.
  - Il DM del 2013 (art. 8) e la guida SIAN v6 (§2.4) indicano 200 kg. Prevale la legge successiva **(da verificare: il DM non è stato aggiornato)**.
  - La riga "Fascicolo aziendale" della ROADMAP §3 va corretta.
- **A chi si applica**:
  - ogni olivicoltore cliente: privato, impresa agricola o socio. Anche una famiglia che ottiene 400 kg di olio per sé deve avere il fascicolo. Il socio che conferisce le olive non produce olio per autoconsumo, quindi gli serve sempre;
  - **il frantoio**: c. 3, sanzione da 500 a 3.000 € a chi annota nel registro olive o oli di produttori inadempienti;
  - il produttore: senza fascicolo "le produzioni non possono essere destinate al commercio" (c. 1). Chi viola il divieto paga da 500 a 3.000 € (c. 2).
- **Calcolo**: `olio_kg(cliente, campagna)` = Σ `oil_kg` dei batch completati nella campagna (oppure `oil_liters` × densità) + olio dichiarato molito altrove + proiezione delle partite aperte.
- **Avvisi**:
  - `FASCICOLO_REQUIRED` (danger), se il fascicolo non è "presente" né "verificato" e vale almeno una delle condizioni:
    - la destinazione non è l'autoconsumo;
    - l'olio, proiezione compresa, supera 350,00 kg.
  - `FASCICOLO_NEAR_LIMIT` (warning) da 280,00 kg, cioè l'80 %, configurabile.
  - `FASCICOLO_NO_SALE` (warning): olio destinato alla vendita, ceduto al frantoio o trattenuto come molenda da un produttore senza fascicolo. Che la molenda rientri nel "commercio" è **(da verificare)**.
- **Dove**: validazione della pesata, creazione della partita, avvio della molitura, profilo del cliente. Per avviare la molitura con `FASCICOLO_REQUIRED` serve una conferma con motivo, che finisce nell'audit (decisione D4).

#### R2 — Chi deve tenere il registro telematico — INFORMATIVO
- **Fonte**: [Reg. (UE) 2022/2105 art. 5 par. 1][ue2105]; [DM 23/12/2013][dm2013] art. 5 c. 1–2; [guida SIAN v6][sian-guida] §2.5–2.6.
- **Soglia**: nessuna quantità.
  - Il registro è obbligatorio per chi produce, detiene o commercializza oli per scopi professionali o commerciali, uno per stabilimento.
  - Nel conto terzi lo tiene il contoterzista, cioè il frantoio.
  - Sono esenti gli operatori che detengono solo oli destinati all'autoconsumo, usati come ingredienti, per usi non alimentari, oppure preconfezionati ed etichettati.
- **A chi si applica**:
  - il frantoio, sempre;
  - l'olivicoltore che **ritira** il proprio olio sfuso per venderlo: diventa "commerciante di olio sfuso" e deve tenere il registro;
  - non chi vende l'olio al frantoio senza ritirarlo (guida §2.5).
- **Avviso**: `CUSTOMER_REGISTER_REQUIRED` (info) sulla partita con destinazione "vendita propria". Nessun avviso per l'autoconsumo.

#### R3 — Annotazione mensile per gli olivicoltori fino a 700 kg — INFORMATIVO (P3)
- **Fonte**:
  - [DM 23/12/2013][dm2013] art. 5 c. 5. Il testo originario in GU dice 500 kg.
  - Il valore vigente di 700 kg è nella [guida SIAN v6][sian-guida] §7.2 e nella circolare MASAF-ICQRF prot. 0316321 del 10/07/2025, nota 1 ([copia consultata][icqrf-2025]; l'originale è nell'area "Documentazione" del Portale dell'olio del SIAN).
  - L'atto che ha portato la soglia a 700 kg **non è stato individuato in GU (da verificare)**.
- **Soglia**: fino a 700 kg di olio da molitura per campagna, ottenuto solo da olive della propria azienda, le annotazioni si fanno entro il 10 del mese successivo. Oltre, si torna ai 6 giorni.
- **A chi si applica**: gli olivicoltori clienti che vendono il proprio olio e tengono un registro. Non riguarda il frantoio.
- **Avviso**: `MONTHLY_REGISTRATION_EXCEEDED` (info), se la destinazione è "vendita propria" e `olio_kg` supera 700,00.

#### R4 — Termine di registrazione del frantoio — FASE 4 (§3)
- **Fonte**: [DM 23/12/2013][dm2013] art. 5 c. 4; guida §7.1. Sanzioni del [D.Lgs. 103/2016 art. 7][dlgs103-7]:
  - da 1.000 a 6.000 € a chi non istituisce il registro;
  - da 300 a 1.200 € a chi non rispetta le modalità di tenuta telematica.
- **Soglia**: entro il 6° giorno successivo all'operazione, festivi compresi, in ordine cronologico.
- **Calcolo**: scadenza = data dell'operazione + N giorni, con N in `RegulatoryThreshold`. Il DAO a 3 giorni è annunciato in ROADMAP e **non verificato** qui.

#### R5 — Olio "in attesa di classificazione" — FASE 2, LOTTI (fuori da questa spec)
- **Fonte**: circolare ICQRF del 10/07/2025 ([copia][icqrf-2025]).
- **Termini di classificazione** con il codice O0:
  - olio prodotto entro il 31/12: entro il 10/1;
  - olio prodotto a gennaio: entro il 10/2;
  - dal 1/2: entro 6 giorni dalla molitura.

  La registrazione avviene entro 6 giorni dalla classificazione. Per gli olivicoltori fino a 700 kg ci sono tabelle diverse.
- **A chi si applica**: il frantoio, per l'olio che resta in deposito. L'olio di terzi restituito subito può uscire non classificato (guida §8.13.1).
- Richiede lotti e categorie, che oggi non esistono.

#### R6 — Limite all'uso del contante — DA IMPLEMENTARE
- **Fonte**: [D.Lgs. 231/2007 art. 49][dlgs231-49] c. 1 e c. 3-bis, testo in vigore dal 1/1/2023.
- **Soglia**:
  - è vietato il trasferimento di contante tra soggetti diversi quando è "complessivamente pari o superiore" a **5.000 €**: si incassano al massimo 4.999,99 €;
  - il divieto vale "anche quando è effettuato con più pagamenti, inferiori alla soglia, che appaiono artificiosamente frazionati";
  - la soglia è per operazione, non per campagna.
- **A chi si applica**: a tutti, privati, imprese e soci, e al frantoio anche quando è lui a pagare.
- **Calcolo** (§2.5):
  - singolo incasso in contanti ≥ soglia: rifiutato;
  - contanti imputati alla stessa partita ≥ soglia: rifiutato;
  - contanti dello stesso cliente su partite diverse in una finestra di 7 giorni ≥ soglia: avviso da confermare con nota.
- **Non verificati, quindi né mostrati né implementati**: le sanzioni dell'art. 63 e la liceità delle rate pattuite per iscritto **(da verificare)**.

#### R7 — Obbligo di accettare le carte — DA IMPLEMENTARE (metodo POS)
- **Fonte**: [DL 179/2012 art. 15][dl179-15] c. 4 e 4-bis.
- **Regola**: chi vende prodotti o presta servizi accetta almeno una carta di debito e una di credito. Il rifiuto costa 30 € più il 4 % della transazione (dal 30/6/2022), per qualsiasi importo.
- **A chi si applica**: il frantoio. Il metodo `pos` è sempre disponibile. Nessun avviso.

#### R8 — Regime di esonero IVA dei produttori agricoli — ATTRIBUTO E AVVISO
- **Fonte**: [DPR 633/72 art. 34 c. 6][dpr633-34], in vigore fino al 31/12/2026. Dal 1/1/2027 è sostituito dal [TU IVA, D.Lgs. 10/2026, art. 133 c. 5][tu-133]: il TU si applica da quella data ([art. 171][tu-171]) e abroga l'art. 34. Fattura elettronica: [AdE, soggetti esonerati][ade-fe].
- **Soglia**: volume d'affari dell'anno solare precedente fino a **7.000 €**, costituito per almeno 2/3 da cessioni di prodotti agricoli della Tab. A, parte I. Il regime cessa dall'anno successivo al superamento, a condizione che le cessioni di altri beni non superino un terzo.
- **A chi si applica**: i clienti produttori agricoli che vendono olio o olive, al frantoio o ad altri.
  - Per loro: niente versamento dell'IVA, niente documenti e niente fattura elettronica.
  - Per chi compra per la propria impresa: emette la fattura al posto loro, con le percentuali di compensazione, ne consegna una copia e la registra a parte.
- **Calcolo**: l'app non conosce il volume d'affari. `Customer.vat_regime = agri_exempt` è dichiarato dal cliente.
- **Avviso**: `SELF_INVOICE_REQUIRED` (info) quando il frantoio acquisisce olio da quel cliente: molenda di F6, incasso in olio, acquisto. La fattura arriva con la Fase 3.

#### R9 — Molenda e sansa sono permute — INFORMATIVO (da verificare)
- **Fonte**: [DPR 633/72 art. 11][dpr633-11]; dal 2027 [TU IVA art. 30][tu-30].
- **Regola**: le cessioni o prestazioni rese come corrispettivo di altre sono tassate **separatamente**. Fanno eccezione i residui o sottoprodotti della lavorazione di materie del committente ceduti al prestatore, come la sansa lasciata al frantoio, se valgono **non più del 5 % del corrispettivo in denaro**.
- **Impatto**:
  - la molenda e l'incasso in olio registrano kg e valore in €/kg;
  - avviso `OIL_PAYMENT_DOCUMENT` (info): la cessione dell'olio va documentata;
  - il trattamento IVA puntuale resta **(da verificare)** (ROADMAP §5, D8 della spec dei concorrenti);
  - il test del 5 % richiede il valore della sansa, che arriva con la Fase 4: escluso ora.

#### R10 — Documenti fiscali degli incassi — DA IMPLEMENTARE (riferimento al documento)
- **Fonte**:
  - [art. 6 c. 3–4][dpr633-6] DPR 633/72, dal 2027 [TU art. 24][tu-24];
  - [art. 21 c. 4][dpr633-21], dal 2027 [TU art. 72][tu-72];
  - [art. 22][dpr633-22], dal 2027 [TU art. 81][tu-81];
  - [D.Lgs. 127/2015 art. 1 c. 3][dlgs127-1], dal 2027 [TU art. 77][tu-77];
  - [D.Lgs. 127/2015 art. 2 c. 1][dlgs127-2], dal 2027 [TU art. 82][tu-82].
- **Regole**:
  - la molitura è una prestazione di servizi, che si considera effettuata al pagamento. Un acconto rende effettuata l'operazione "limitatamente all'importo fatturato o pagato": **ogni incasso, acconti compresi, va documentato**;
  - la fattura va emessa entro 12 giorni. Per i servizi documentati resi nello stesso mese allo stesso cliente basta una fattura differita entro il 15 del mese successivo;
  - tra soggetti stabiliti in Italia la fattura è elettronica via SdI, anche verso i consumatori, ai quali va messa a disposizione una copia;
  - per le prestazioni "rese ... in locali aperti al pubblico" (art. 22 n. 4) la fattura serve solo se il cliente la chiede entro l'effettuazione, e i corrispettivi si trasmettono telematicamente. Che la molitura per i privati rientri in questo caso è **(da verificare)**.
- **Impatto**: `Payment.fiscal_document_number`. L'avviso `PAYMENT_WITHOUT_DOCUMENT` compare nella schermata dei crediti. L'emissione dei documenti arriva con la Fase 3.

#### R11 — Termini di pagamento tra imprese — DA IMPLEMENTARE
- **Fonte**: [D.Lgs. 231/2002][dlgs231-4], art. 2 c. 1 lett. a), art. 4 c. 1–3 e art. 5 c. 1.
- **Regola**:
  - si applica solo ai contratti tra imprese, o tra imprese e PA;
  - il termine legale è di 30 giorni dal ricevimento della fattura. Termini più lunghi vanno pattuiti, e oltre i 60 giorni servono un patto espresso, una prova scritta e condizioni non gravemente inique;
  - gli interessi di mora decorrono dal giorno successivo alla scadenza, senza costituzione in mora.
- **A chi si applica**: i clienti con P.IVA, cioè imprese agricole, società e soci con impresa. Non i privati: per loro vale l'accordo, che nella prassi è il saldo al ritiro.
- **Calcolo**: §2.4. Un termine oltre 60 giorni per un cliente B2B richiede il riferimento all'accordo scritto. Gli interessi si indicano soltanto, non si calcolano.

#### R12 — Documenti per trasportare e detenere olio e olive — DA IMPLEMENTARE (campi documento)
- **Fonte**:
  - [DPR 472/1996 art. 1][dpr472] c. 1 e 3; [D.Lgs. 504/1995 art. 21][tua21]; [DPR 441/1997 art. 1][dpr441] c. 2 lett. b) e c. 5;
  - [DM 23/12/2013][dm2013] art. 5-bis, inserito dal DM 4075 dell'8/07/2015 (testo nella nota 8 della circolare ICQRF 2025);
  - [guida SIAN v6][sian-guida] §8.4 e §8.13.13.
- **Esito della verifica**:
  - per l'olio d'oliva alimentare **non esiste un documento di accompagnamento obbligatorio generale**. La bolla è soppressa; le eccezioni riguardano tabacchi, fiammiferi e prodotti in accisa o imposta di consumo. Gli oli vegetali (NC 1507–1518) sono prodotti energetici solo se usati come combustibile o carburante (art. 21 c. 1 lett. a);
  - il DDT contiene data, generalità di cedente, cessionario ed eventuale vettore, e natura, qualità e quantità dei beni. Serve per la fattura differita e, per i soggetti IVA, per provare che i beni consegnati in conto lavorazione non sono stati ceduti;
  - nel registro SIAN ogni movimento riporta il documento giustificativo, se esiste. Quando manca si usa "vedasi note" (§8.13.13);
  - i recipienti di stoccaggio riportano categoria, origine, capacità totale e codice (art. 5-bis).
- **Soglie quantitative per i clienti**: nessuna.
- **Impatto**: numero e data del DDT del cliente sulla pesata, con causale conto lavorazione. Il documento di consegna dell'olio si stampa con la Fase 3.

### 1.3 Esclusi o non verificati
- **"DM 16059/2016"**: non esiste. Il DM n. 16059 è del 23/12/2013. Nel 2016 sono intervenuti il D.Lgs. 103/2016 (sanzioni) e la L. 154/2016 (soglia di 350 kg).
- **Soglia di 200 kg** (DM 2013 art. 8, guida v6 §2.4): superata dalla L. 9/2013 art. 16 c. 3-bis. Non va implementata.
- **Soglie di quantità per i produttori che vendono olio**: oltre a R2, R3 e R8 non ne è stata trovata nessuna **(non verificato in modo esaustivo)**.
- **De minimis agricolo**: riguarda gli aiuti di Stato ricevuti dalle imprese e nell'app non c'è alcun dato collegato. **Non verificato, escluso.**
- **Sanzioni non verificate**: art. 63 D.Lgs. 231/2007 e art. 8 D.Lgs. 103/2016. Non si mostrano importi.
- **Termini per gli acquisti di olive e olio da parte del frantoio** (D.Lgs. 198/2021): **non verificati**, fuori ambito (conto proprio, Fase 5).
- **Codici operazione SIAN**: vengono dalla guida v6 del 2015 e vanno riscontrati sulla specifica vigente (§3).

### 1.4 Cosa si implementa

| Regola | Codice dell'avviso | Severità | Dove compare | Pacchetto |
|---|---|---|---|---|
| R1 | `FASCICOLO_REQUIRED`, `FASCICOLO_NEAR_LIMIT`, `FASCICOLO_NO_SALE` | danger e warning | pesate, coda, cliente | WP-LIM-BE, WP-LIM-FE |
| R2, R3 | `CUSTOMER_REGISTER_REQUIRED`, `MONTHLY_REGISTRATION_EXCEEDED` | info | cliente | WP-LIM-BE, WP-LIM-FE |
| R6 | `cash_limit` (400), `cash_split_suspect` | errore e warning | incasso | WP-PAG-BE |
| R7 | metodo `pos` | — | incasso | WP-PAG-BE |
| R8, R9 | `SELF_INVOICE_REQUIRED`, `OIL_PAYMENT_DOCUMENT` | info | consegna e incasso in olio | WP-LIM-BE |
| R10 | `PAYMENT_WITHOUT_DOCUMENT` | warning | crediti | WP-PAG-BE |
| R11 | `terms_agreement_required` (400) | errore | cliente | WP-PAG-BE |
| R12 | campi DDT sulla pesata | — | pesata | WP-LIM-BE |

---

## 2. Pagamenti e crediti verso i clienti

### 2.1 Prassi dei frantoi
Sono prassi di mercato e non norme. La fonte è secondaria: le funzioni dei concorrenti in ROADMAP §2.
- **Privati**: saldo al ritiro dell'olio, in contanti o con POS.
- **Soci**: pagamento differito a fine campagna oppure compensato con la liquidazione dei conferimenti, secondo il regolamento della cooperativa.
- **Acconti** alla consegna delle olive, saldo al ritiro.
- **Molenda**: pagamento in olio, a percentuale o a controvalore (F6). Nel SIAN diventa uno scarico al proprietario più un carico "C4 – Carico olio da molenda", codice riservato ai frantoi (guida §8.11.1 e §8.13.13).
- **Fatturazione** a fine mese (fattura differita, R10) o a fine campagna.

### 2.2 Il debito della partita
- **Importo**: dopo la consegna è `OilSettlement.amount_due_cash` (F6), cioè il totale degli addebiti chiusi (`pricing.summary(ticket)`, F3) meno la parte pagata in olio. Prima della consegna `pricing.summary(ticket).total` è solo una stima e non costituisce un credito.
- **Quando nasce il credito**:
  1. alla consegna (F6), nella stessa transazione;
  2. se il tablet porta la partita a `collected` senza consegna, cosa che F6 consente: al ritiro, con importo **provvisorio** pari a `pricing.summary(ticket).total`. Si aggiorna quando la consegna viene registrata o quando gli addebiti si chiudono o si riaprono.
- **Hook verso F3/F6**, da concordare con WP-LIST e WP-MOL. Lavorano nella stessa transazione, con il lock al punto 5 dell'ordine del §3.3 della spec dei concorrenti:
  - `credits.on_delivered`;
  - `credits.on_collected`;
  - `credits.on_amount_changed`;
  - `credits.on_delivery_undone`, che risponde 409 se la partita ha incassi imputati: prima vanno stornati.
- **Ripiego**: se F3/F6 non sono ancora fusi, il debito è la somma delle righe delle pesate, calcolata come in `analytics.revenue_by_customer` (arrotondamento per riga), e il credito nasce al passaggio a `collected`.

### 2.3 Modello dati
Le migrazioni vengono dopo la catena delle fondamenta uniche (spec dei concorrenti §6.1). Sono reversibili, i campi nuovi sono nullable o con `db_default`, e le soglie iniziali entrano con una data migration separata.

| Modello / campo | Campi e tipi | Vincoli e note |
|---|---|---|
| `PartitaCredit` (nuovo) | `ticket` OneToOne QueueTicket PROTECT (`credit`); `customer` FK PROTECT (`credits`); `campaign` FK PROTECT; `amount_due` Decimal(10,2); `is_provisional` Bool; `due_date` Date; `terms_days` PositiveSmallInt; `terms_basis` Char(12): `b2b`, `private`, `member`, `customer`, `agreement`; `agreement_note` Char(200); `document_type` Char(12): vuoto, `invoice`, `commercial` (documento commerciale), `other`; `document_number` Char(40); `document_date` Date; `status` Char(10): `open`, `settled`, `cancelled`; `settled_at`, `overdue_notified_at`, `created_at` DateTime; `created_by` FK User SET_NULL | `is_provisional` `db_default=False`; `status` `db_default="open"`; date null; CHECK `amount_due >= 0`; indici (`customer`, `status`) e (`status`, `due_date`) |
| `Payment` (nuovo) | `customer` FK PROTECT (`payments`); `campaign` FK PROTECT, la campagna di `received_on`; `received_on` Date; `amount` Decimal(10,2); `method` Char(16): `cash`, `pos`, `bank_transfer`, `cheque`, `oil`, `other`; `oil_kg` Decimal(10,2); `oil_value_per_kg` Decimal(8,2), come nel listino F3; `reference` Char(64), per CRO/TRN, autorizzazione POS o numero dell'assegno; `fiscal_document_number` Char(40); `notes` Text; `recorded_by` FK User SET_NULL più `recorded_by_username` Char(150); `recorded_at` auto; `voided_at`; `voided_by` FK SET_NULL; `void_reason` Char(200) | CHECK `amount > 0`; CHECK: con `method = oil` servono `oil_kg` e `oil_value_per_kg`, altrimenti entrambi null. Non si cancella mai: si storna |
| `PaymentAllocation` (nuovo) | `payment` FK PROTECT (`allocations`); `credit` FK PartitaCredit PROTECT (`allocations`); `amount` Decimal(10,2); `created_at`; `created_by` FK SET_NULL | CHECK `amount > 0`; unique (`payment`, `credit`) |
| `CustomerCampaignProfile` (nuovo) | `customer` FK CASCADE; `campaign` FK PROTECT; `oil_destination` Char(16): `unknown`, `self_use`, `sale_own`, `sold_to_mill`, `mixed`; `fascicolo_status` Char(16): `unknown`, `present`, `verified`, `exempt_declared`; `external_oil_kg` Decimal(10,2); `checked_at`; `checked_by` FK SET_NULL; `notes` Text | unique (`customer`, `campaign`); `db_default` `unknown` e 0. Il CUAA coincide con il codice fiscale (guida §3.2), quindi non serve un campo |
| `RegulatoryThreshold` (nuovo) | `code` Char(48); `value` Decimal(14,4); `unit` Char(8): `EUR`, `KG`, `DAYS`, `KG_L`, `RATIO`; `period` Char(12): `operation`, `campaign`, `year`; `valid_from` Date; `valid_to` Date null; `source_title` Char(200); `source_url` URL(500); `notes` Text | unique (`code`, `valid_from`). Lo modifica solo il superuser, con audit |
| `Customer` | `payment_terms_days` PositiveSmallInt null; `payment_terms_agreement` Char(200); `vat_regime` Char(16): `unknown`, `private`, `ordinary`, `agri_exempt`, `flat_rate`; `vat_regime_checked_at` DateTime null | `vat_regime` `db_default="unknown"` |
| `Weighing` | `customer_document_number` Char(40); `customer_document_date` Date null | DDT del cliente (R12); il numero ha `db_default=""` |
| `AppConfiguration` | `payment_terms_b2b_days` (30); `payment_terms_private_days` (0); `member_due_rule` Char(12): `same`, `days`, `campaign_end`; `member_payment_terms_days` null; `pickup_open_balance_policy` Char(12): `warn`, `block_tablet`; `compliance_prewarning_ratio` Decimal(3,2) (0,80); `reminder_min_interval_days` (7); `cash_split_window_days` (7) | tutti con `db_default` |

- **Soglie iniziali** (data migration):

  | Codice | Valore | Unità | Periodo | Dal | Fonte |
  |---|---|---|---|---|---|
  | `CASH_LIMIT` | 5.000 | EUR | operazione | 2023-01-01 | D.Lgs. 231/2007 art. 49 c. 3-bis |
  | `FASCICOLO_SELF_USE_MAX` | 350 | KG | campagna | vigore della L. 154/2016 **(data da verificare)** | L. 9/2013 art. 16 c. 3-bis |
  | `MONTHLY_REG_MAX` | 700 | KG | campagna | **da verificare** | DM 2013 art. 5 c. 5, circ. ICQRF 2025 |
  | `AGRI_EXEMPT_TURNOVER` | 7.000 | EUR | anno | — | art. 34 c. 6 / TU art. 133 c. 5 |
  | `SIAN_REG_DAYS` | 6 | DAYS | operazione | 2014-01-01 | DM 2013 art. 5 c. 4 |
  | `B2B_TERMS_DAYS` | 30 | DAYS | — | — | D.Lgs. 231/2002 art. 4 c. 2 |
  | `B2B_TERMS_AGREEMENT_OVER` | 60 | DAYS | — | — | art. 4 c. 3 |
  | `OIL_DENSITY` | 0,916 | KG_L | — | — | guida SIAN v6 §8.17; il valore operativo resta quello di F1 |

  `services/thresholds.value(code, on=date)` restituisce un `Decimal`. Se il codice manca solleva un errore esplicito, senza default silenziosi.
- **Solleciti**: niente tabella nuova. Si usa F8, con l'evento `payment_reminder` in `NotificationTemplate` e `CustomerNotification`, legato alla partita più scaduta.

### 2.4 Regole di calcolo (`services/credits.py`, Decimal con `quantize(0.01, ROUND_HALF_UP)`)
- **Residuo**:
  - residuo del credito = `amount_due` − Σ imputazioni degli incassi non stornati;
  - a residuo 0 lo stato diventa `settled`, con `settled_at`;
  - se un nuovo `amount_due` è più basso dell'imputato, l'eccedenza torna agli incassi come acconto, a partire dall'imputazione più recente, con audit.
- **Scadenza**:
  - data base: la consegna o il ritiro. Per i clienti B2B, quando si registra `document_date` la base diventa quella, come approssimazione della data di ricevimento della fattura prevista da R11;
  - giorni, nell'ordine: `Customer.payment_terms_days`, poi la regola dei soci (`campaign_end` = fine della campagna del credito), poi 30 per i B2B e `payment_terms_private_days` per i privati;
  - un B2B con più di 60 giorni senza `payment_terms_agreement` viene rifiutato (400).
- **Scaduto**: stato `open` e `due_date` < `timezone.localdate()`. I giorni di ritardo sono la differenza tra le due date.
- **Saldo del cliente per campagna**:
  - da incassare: Σ dei residui dei crediti della campagna;
  - acconti non imputati: Σ degli incassi della campagna meno le loro imputazioni;
  - netto: da incassare meno acconti.

  I crediti delle campagne passate restano aperti e visibili: il debito non scade con la campagna.
- **Imputazione**: manuale, oppure automatica sui crediti aperti del cliente ordinati per `due_date` e poi per id. Lock nell'ordine: incasso, poi crediti per id crescente (`select_for_update`). Non si supera mai il residuo.
- **Ripristino**: lo storno (solo ADMINS) rilascia le imputazioni e riapre i crediti.

### 2.5 Regole normative applicate agli incassi
- **Contante (R6)**: valida in `credits.record_payment`, sotto lock.
  - Rifiuto con 400 `{"code": "cash_limit"}` in due casi:
    - `amount` ≥ soglia;
    - contanti già imputati alla stessa partita + nuova imputazione ≥ soglia.
  - Contanti dello stesso cliente su partite diverse in `cash_split_window_days` giorni ≥ soglia: avviso `cash_split_suspect`. Si salva solo con `acknowledge=["cash_split_suspect"]` e una nota; altrimenti 400 con l'elenco degli avvisi.
  - Si usa la soglia in vigore alla data `received_on`.
- **Documento (R10)**: `fiscal_document_number` è facoltativo in questa fase. Il suo valore vuoto alimenta l'avviso e il filtro "senza documento".
- **Incasso in olio (R8, R9)**: richiede kg e €/kg; l'importo è `quantize(kg × €/kg)` e uno diverso dà 400. La risposta contiene gli avvisi. Il movimento in botte e il SIAN restano a F6 e alla Fase 4. La molenda alla consegna resta di F6: questo metodo serve per debiti saldati in olio dopo.
- **B2B (R11)**: termini e accordo come al §2.4.

### 2.6 GDPR e solleciti
- **Base giuridica**:
  - esecuzione del contratto ([GDPR art. 6 par. 1 lett. b][gdpr]) per crediti, incassi e solleciti;
  - obbligo legale (lett. c) per le scritture fiscali.

  Il [provvedimento del Garante del 30/11/2005][garante-2005] sul recupero crediti richiede l'informativa (punto 5), non il consenso. Per l'evento `payment_reminder` il motore F8 salta quindi il controllo del consenso e applica solo recapito e canale **(da verificare con il consulente privacy, come la D7 della spec dei concorrenti)**.
- **Minimizzazione** (art. 5 par. 1 lett. c): il messaggio contiene solo nome del frantoio, numero di partita e campagna, importo, scadenza e modalità di pagamento. Nessun dato di altri clienti.
- **Esattezza** (lett. d): prima dell'invio l'anteprima mostra l'ultimo incasso registrato. Non si sollecita un credito con incassi registrati nelle ultime 24 ore.
- **Divieti dal provvedimento del 2005, applicati ai canali digitali**:
  - niente comunicazione della morosità a terzi: nessun CC o BCC, solo il recapito del cliente;
  - niente messaggi che rivelino il debito all'esterno: l'oggetto è neutro, "Riepilogo partita n. {queue_number} – {mill_name}", e non contiene "sollecito" o "recupero crediti";
  - niente stato debitorio su viste pubbliche, TV, tablet, websocket, push e localStorage.
- **Audit**: `credit.reminder_requested` registra id, canale ed esito, mai recapito o testo. Il modello `CustomerNotification` di F8 non salva il testo.
- **Conservazione** (lett. e): gli incassi sono scritture contabili. Il periodo è quello degli obblighi fiscali (art. 39 DPR 633/72, poi [TU art. 95][tu-95]): **(da verificare)** con il commercialista. Va anche aggiornata l'informativa al cliente (decisione D6).

### 2.7 Notifiche
- **In-app** (solo STAFF):
  - un nuovo gruppo websocket `staff` (consumer con `allowed_roles = STAFF`): i gruppi di oggi, `customers` e `operations`, includono anche tablet, forklift e viewer;
  - eventi: `credit.overdue` (conteggio dei nuovi scaduti), `payment.recorded` (id), `pickup.open_balance` (id della partita);
  - il payload contiene solo id e conteggi, mai nomi né importi; il client li rilegge via API;
  - pubblicazione con `realtime.publish_after_commit(..., push=False)`;
  - tipi aggiunti a `NOTIFICATION_TYPES`, attivi per default solo per i ruoli STAFF.
- **Push**: spento per default. `send_push_event` oggi invia a tutte le sottoscrizioni (audit §3). Per questi eventi deve filtrare per ruolo STAFF e per preferenza, con testo generico ("Crediti scaduti: 3").
- **Task giornaliero** `credits.notify_overdue`, alle 7:30 Europe/Rome (`CELERY_BEAT_SCHEDULE`):
  - marca `overdue_notified_at` sui nuovi scaduti;
  - emette un solo `credit.overdue`;
  - è idempotente nella giornata;
  - se Redis è giù, logga e prosegue.
- **Email e SMS al cliente**: **manuale**, singolo o "sollecita gli scaduti selezionati" con conferma e conteggio. Il motivo:
  1. **esattezza**: contanti, POS e olio si registrano a mano, spesso in ritardo. Un invio automatico su dati vecchi raggiunge chi ha già pagato (art. 5 par. 1 lett. d);
  2. **nessun effetto legale**: tra imprese la mora decorre senza intimazione (D.Lgs. 231/2002 art. 4 c. 1), quindi l'automatismo non aggiunge nulla;
  3. **saldi aperti legittimi**: soci con pagamento a fine campagna e dilazioni concordate;
  4. **coerenza**: oggi gli avvisi ai clienti sono solo manuali (`send_customer_notification`) e F8 rinvia l'automatismo (D10);
  5. **relazione**: in un frantoio di paese il sollecito è una scelta dell'ufficio.

  L'automatismo può arrivare in seguito come opzione: per categoria di cliente, mai per i soci con `campaign_end`, solo su crediti con documento, al massimo uno ogni `reminder_min_interval_days`, con lo stesso registro.

### 2.8 Interfaccia
Le pagine coda, pesate e clienti sono della spec UX: vi si montano slot, creati nelle fondamenta (WP0-FE), sotto `WEB/features/credits/` e `WEB/features/compliance/`. Gli slot decidono da soli la visibilità con `can(user, …)`. Ogni stringa passa da `t()`, nei namespace `credits` e `compliance` (it ed en). I prefissi dei `data-test-subj` sono `credits-`, `payment-` e `compliance-`.

- **Pesate** (`CreditBadge`, `ComplianceBadges`), solo STAFF:
  - nella cella del cliente un EuiBadge `weighing-credit-badge`: "Aperto" (warning) oppure "Scaduto da N gg" (danger), con un EuiToolTip sul residuo;
  - `compliance-badge-<codice>` per R1;
  - il forklift non vede né badge né campi: il serializer li omette.
- **Coda**:
  - `CreditBadge` sulle card;
  - `RecordPaymentButton` (`credits-record-payment`) sulle partite `collected` con residuo, che apre il flyout dell'incasso;
  - al ritiro con saldo aperto lo STAFF vede un EuiConfirmModal (`pickup-open-balance-modal`) con l'importo; il tablet un EuiCallOut "Saldo da regolare in ufficio", senza importo (`pickup-open-balance-callout`);
  - con la policy `block_tablet` il tablet riceve 409.
- **Cliente**: nel flyout due EuiTab nuove.
  - **"Contabilità"** (`CustomerAccountPanel`, `credits-account-tab`):
    - selettore della campagna;
    - EuiStat di addebitato, incassato, residuo, acconti e scaduto;
    - tabelle dei crediti (partita, data, importo, residuo, scadenza, documento) e degli incassi (data, metodo, importo, operatore, documento, stornato);
    - azioni: registra incasso, imputa acconti, invia comunicazione, storna (ADMINS).
  - **"Conformità"** (`CustomerCompliancePanel`, `compliance-tab`):
    - olio della campagna in kg e L, con la quota proiettata separata;
    - EuiProgress verso i 350 kg, e verso i 700 kg se la destinazione è "vendita propria";
    - selettori di destinazione, fascicolo e regime IVA, più l'olio molito altrove;
    - elenco degli avvisi con la fonte.
- **`CreditsPage`**, route `/credits` (STAFF; voce di menu "Crediti aperti", aggiunta in WP0-FE perché `routes.jsx` è congelato):
  - **Intestazione**: EuiStat di residuo totale, scaduto totale, clienti con scaduto e incassi di oggi per metodo, come chiusura di cassa sintetica.
  - **Tabella** (`credits-table`, paginata lato server, una riga per cliente, `credits-row-<customerId>`). Colonne:
    - numero e nome del cliente;
    - badge socio;
    - tipo (persona, impresa, non classificato);
    - partite aperte;
    - addebitato, incassato, residuo, acconti non imputati;
    - scadenza più vecchia e giorni di ritardo;
    - ultimo incasso;
    - ultimo sollecito, con canale ed esito;
    - stato;
    - avvisi (senza documento, contante, fascicolo).
  - **Riga espansa**: crediti e incassi del cliente.
  - **Filtri**:
    - campagna, default "tutte";
    - stato: con residuo, solo scaduti, non scaduti (`credits-filter-status`);
    - ritardo ≥ N giorni;
    - soci sì/no;
    - tipo di cliente;
    - residuo minimo;
    - "senza documento fiscale";
    - ricerca per numero o nome.
  - **Azioni di riga**:
    - registra incasso (`credits-register-payment`). Il flyout ha `payment-amount`, `payment-method`, `payment-date`, `payment-reference`, `payment-document`, l'imputazione automatica o per partita, kg e €/kg per l'olio, e `payment-save`. Un rifiuto per contante mostra `payment-cash-limit-error`;
    - invia comunicazione: modale con canale, anteprima (`reminder-preview`) e invio (`reminder-send`);
    - apri cliente;
    - concorda dilazione (ADMINS): nuova scadenza e nota obbligatoria.
  - **Azioni in blocco**: comunicazione ai selezionati, con riepilogo per esito; esportazione CSV, con audit `credits.exported` senza dati.
  - **Stato vuoto**: "Nessun credito aperto".
- **Undo**: gli incassi non hanno undo, si stornano. L'imputazione manuale ha undo (DELETE dell'imputazione), registrato solo dopo una risposta ok.

### 2.9 API e permessi
Sono dichiarati in `permissions.py` e nella mappa `CAPABILITIES`, con le capability `credits.read`, `payments.write`, `payments.void`, `credits.remind` e `thresholds.write`. Gli importi viaggiano come stringhe a 2 decimali.

| Metodo e path | Ruoli | Note |
|---|---|---|
| `GET /api/v1/credits/?campaign=&status=&min_days=&member=&type=&min_residual=&no_document=&q=` | STAFF | righe per cliente con totali |
| `GET /api/v1/customers/{id}/account/?campaign=` | STAFF | estratto conto |
| `GET`, `PATCH /api/v1/customers/{id}/compliance/?campaign=` | STAFF | profilo di campagna e avvisi |
| `POST /api/v1/payments/` | STAFF | `{customer_id, received_on, amount, method, oil_kg?, oil_value_per_kg?, reference?, fiscal_document_number?, allocations?: [{credit_id, amount}], auto_allocate?, acknowledge?: [], notes?}` |
| `POST /api/v1/payments/{id}/void/` | ADMINS | `{reason}`; DELETE e PUT rispondono 405 |
| `POST`, `DELETE /api/v1/payments/{id}/allocations/[{alloc_id}/]` | STAFF | |
| `PATCH /api/v1/credits/{id}/` | STAFF per il documento; ADMINS per `due_date` con `agreement_note` | audit before/after |
| `POST /api/v1/credits/remind/` | STAFF | `{credit_ids, channels}`: usa F8 e risponde 202 con esito per credito |
| `GET`, `PATCH /api/v1/regulatory-thresholds/` | GET ADMINS, PATCH superuser | |

- **Serializer della pesata e della partita**: `customer_credit {state, residual, overdue_days}` e `compliance [{code, severity}]` compaiono solo per lo STAFF, calcolati con annotazioni (nessun N+1).
- **Transizione a `collected`**: la risposta include `warnings: [{code: "open_balance", residual}]` per lo STAFF, e lo stesso avviso senza `residual` per il tablet.
- **Audit**: `payment.recorded`, `payment.allocated`, `payment.unallocated`, `payment.voided`, `credit.opened`, `credit.amount_changed`, `credit.due_date_changed`, `credit.reminder_requested`, `compliance.profile_changed`, `compliance.override`, `threshold.changed`.
  - L'attore è sempre esplicito.
  - Nel payload ci sono solo id, `customer_number`, importi, metodo e codici: mai nome, CF, P.IVA, recapiti.

### 2.10 Decisioni del titolare
- **D1**, termini per i privati: 0 giorni, cioè saldo al ritiro come oggi, oppure N giorni di tolleranza?
- **D2**, scadenza dei soci: N giorni o fine campagna?
- **D3**, ritiro con saldo aperto: solo avviso (default, compatibile con F6) o blocco per il tablet?
- **D4**, molitura con `FASCICOLO_REQUIRED`: conferma con motivo (proposta) o blocco?
- **D5**, chi chiede al cliente destinazione dell'olio e fascicolo, e quando: proposta, l'ufficio alla prima pesata della campagna.
- **D6**, informativa privacy: va aggiornata con la gestione dei pagamenti e dei solleciti.

---

## 3. Mappatura SIAN sui modelli reali

I prompt generici presupponevano `MovimentoMagazzino`, `Stabilimento`, `Prodotto` e un frontend Svelte. L'app reale è Django/DRF con React/EUI. I codici operazione vengono dalla [guida SIAN v6][sian-guida] (2015, §8.13) e vanno riscontrati sulla specifica vigente **(da verificare)**.

| SIAN | Modello reale | Cosa manca |
|---|---|---|
| Stabilimento: un registro ciascuno (DM 2013 art. 5 c. 1) | `AppConfiguration`, sede unica | codice dello stabilimento, CUAA dell'impresa; tabella `Establishment` solo se multisede |
| Soggetti (ANAGFCTO) | `Customer`; CUAA = codice fiscale | codice soggetto SIAN; fascicolo (§2.3) |
| Recipienti (ANAGSILO) | `StorageTank`, solo in litri | `capacity_kg`, codice SIAN, categoria, origine, bio, proprietario (frantoio o cliente), dati del cartello (art. 5-bis) |
| T1, carico olive conto terzi, giornaliero per soggetto | `Weighing` validata (`net_kg`) | — |
| T2, avvio alla molitura | `MillingBatch.started_at` | — |
| T3, produzione con restituzione immediata; T4, olio preso in carico | `MillingBatch` completato | `oil_kg` (F1), destinazione |
| T0A "carico olive e produzione olio con restituzione immediata" (al posto di T1+T2+T3, senza silos); T0B "… stoccato presso il frantoio" (al posto di T1+T2+T4, silos obbligatorio). Si possono usare sempre e sono obbligatori per l'olio "atto a divenire DOP/IGP"; nessuna soglia di quantità (guida §8.13.1; vedi [amministrazione-sian.md](amministrazione-sian.md) §1.1) | partita e batch | `MillingBatch.sian_mode`, botte per T0B, flag DOP/IGP (F2) |
| T6, restituzione dello sfuso stoccato; T9, del confezionato | `TankMovement` di scarico | kg, cliente, documento giustificativo |
| T12/T16, movimenti interni dell'olio di terzi; M1, dell'olio proprio | `TankMovement` | serbatoio di origine e di destinazione |
| Cessione o molenda: T3 o T6 al proprietario, poi C0 o C4 (§8.13.13) | `OilSettlement` (F6) | collegamento al carico |
| AP/A1, olive proprie; perdite e cali; sansa G3/G4/G9 e TG | — | Fasi 4-5 |
| O0, classificazione (circolare ICQRF 2025) | — | lotti con categoria e scadenzario |
| Giacenze | somma dei movimenti | kg per serbatoio e proprietario, riconciliati |

**Tabelle nuove**
- `OilLot`: partita d'origine, proprietario, categoria, origine, bio, estratto a freddo, DOP/IGP, kg.
- `SianOperationCode`: codici con periodo di validità.
- `SianOperation` (outbox), una riga per operazione:
  - codice, data, soggetto, serbatoio o lotto, kg di olive e di olio, categoria, origine e flag;
  - documento giustificativo e flag conto terzi;
  - `due_date` = data + `SIAN_REG_DAYS`;
  - stato: bozza, pronta, inviata, confermata, errore; esito;
  - oggetto di dominio di origine.

  Le operazioni conto terzi non si cumulano tra clienti (§8.13) e le correzioni sono righe nuove.
- `SianSubmission`: file o chiamata, con ricevuta ed errori.

Il task `process_sian_outbox`, che era uno stub, è stato rimosso: il registro SIAN e il modo in cui consumerà l'outbox li progetta ADM-4. Lo sfuso si registra in kg, il confezionato in litri (§8.17).

**Dal titolare servono**
1. Credenziali SIAN dell'impresa, codice dello stabilimento e recipienti già censiti.
2. La scelta del canale:
   - upload dei file ANAGFCTO, ANAGSILO e OPERREGI, con la specifica vigente (la guida cita S-AGE-ABAA-C3-12001 v2.3);
   - oppure la cooperazione applicativa.
3. Per la cooperazione applicativa:
   - accreditamento;
   - WSDL e documento tecnico;
   - utenze e ambiente di prova (pre-esercizio).

   Questi requisiti sono **non verificati**: la pagina SIAN richiede un browser.
4. La classificazione dello stabilimento sul SIAN, che determina i codici disponibili (§8.2).
5. L'eventuale delega a un CAA (DM 2013 art. 5 c. 6).

---

## 4. Criteri di accettazione e pacchetti di lavoro

Si testa con pytest-django e factory_boy su Postgres, con il tempo fissato in Europe/Rome. Gli importi si confrontano come stringhe.

### 4.1 pytest
**Soglie e conformità** (`BE/tests/test_thresholds.py`, `test_compliance.py`)
- **AC-01 conversione**: batch con 100,00 L, senza kg, densità 0,9160 → 91,60 kg. Con `oil_kg` 50,00 conta il peso.
- **AC-02 campagna**: una partita creata nel 2025/26 e molita il 2026-07-01 alle 00:30 conta nel 2026/27.
- **AC-03 soglia 350 kg**: autoconsumo, fascicolo `unknown`:
  - 279,99 kg → nessun avviso;
  - 280,00 → `FASCICOLO_NEAR_LIMIT`;
  - 350,00 → solo il preavviso;
  - 350,01 → `FASCICOLO_REQUIRED`.
- **AC-04 destinazione**: con `sale_own` e 10 kg → `FASCICOLO_REQUIRED`. Con fascicolo `present` o `verified` → nessun avviso sul fascicolo, per qualsiasi quantità.
- **AC-05 proiezione e olio altrove**:
  - partita aperta di 1.000 kg con resa media della campagna del 16,00 % → +160,00 kg;
  - senza storico né resa attesa → proiezione 0 e `projection_available=false`;
  - `external_oil_kg` si somma.
- **AC-06 soglia 700 kg**: con `sale_own`, 700,00 → nessun R3; 700,01 → `MONTHLY_REGISTRATION_EXCEEDED`.
- **AC-07 override**: avvio della molitura con `FASCICOLO_REQUIRED` senza motivo → 409 con il codice. Con il motivo → 200 e `compliance.override` con attore, senza dati personali.
- **AC-08 soglie versionate**: `CASH_LIMIT` a 2.000 fino al 2022-12-31 e a 5.000 dal 2023-01-01 dà 2.000 il 31/12/2022 e 5.000 il 1/1/2023. Un codice assente solleva errore. Il PATCH dell'admin risponde 403, quello del superuser 200 con audit.

**Incassi e contante** (`test_payments.py`)
- **AC-10**: contanti 5.000,00 → 400 `cash_limit`; 4.999,99 → 201.
- **AC-11**: 3.000,00 in contanti sulla partita X, poi 2.000,00 in contanti su X → 400. Gli stessi 2.000,00 con POS → 201.
- **AC-12**: 3.000 in contanti su X e 2.500 su Y entro 7 giorni → 400 con `cash_split_suspect`. Con `acknowledge` e nota → 201.
- **AC-13**: bonifico da 12.000,00 → 201.
- **AC-14 importi non validi**: importo 0, negativo o con 3 decimali → 400. Olio senza kg o senza €/kg → 400.
- **AC-15 incasso in olio**: 12,50 kg × 9,80 → 122,50. Con `agri_exempt` la risposta contiene `SELF_INVOICE_REQUIRED`.

**Crediti** (`test_credits.py`)
- **AC-20 consegna**: consegna F6 con `amount_due_cash` 27,00 → `PartitaCredit` 27,00 `open`. Con importo 0 → nessun credito.
- **AC-21 ripiego**: pesate da 1.000,000 kg e 523,457 kg a 0,15 €/kg → 150,00 + 78,52 = 228,52, come `analytics.revenue_by_customer`.
- **AC-22 ritiro senza consegna**: il tablet porta la partita a `collected` → credito provvisorio pari a `pricing.summary(ticket).total`. La consegna registrata dopo lo aggiorna, con audit `credit.amount_changed`.
- **AC-23 incassi parziali**: 100,00 → residuo 128,52; poi 128,52 → `settled`. Audit `payment.recorded` e `payment.allocated` con attore.
- **AC-24 eccedenze**:
  - un'imputazione oltre il residuo → 400;
  - un incasso maggiore dei crediti lascia l'eccedenza come acconto;
  - un acconto di 50,00 prima della consegna, con imputazione automatica → residuo 178,52.
- **AC-25 concorrenza**: due imputazioni simultanee da 200,00 su un credito di 228,52 (`transaction=True`, due thread) → ne riesce una sola.
- **AC-26 storno**:
  - ADMINS → imputazioni rilasciate, residuo ripristinato, `payment.voided`;
  - office → 403;
  - DELETE → 405.
- **AC-27 scadenze**:
  - B2B con documento del 2026-11-12 e 30 giorni → scadenza 2026-12-12, non scaduto il 12/12, scaduto il 13/12;
  - privato con 0 giorni → scadenza il giorno del ritiro;
  - socio con `campaign_end` → 30/6;
  - B2B con 90 giorni senza accordo → 400.
- **AC-28 annullamento della consegna** con incassi imputati → 409. Senza incassi → credito `cancelled`.
- **AC-29 riduzione dell'importo** sotto l'imputato → l'eccedenza diventa acconto, con audit.
- **AC-30 saldo per campagna**: un cliente con crediti in due campagne vede nell'estratto conto della campagna solo quelli; i totali sono stringhe a 2 decimali.

**Notifiche e privacy** (`test_credit_notifications.py`)
- **AC-40 task giornaliero**: 3 nuovi scaduti → un solo `credit.overdue` con conteggio 3 al gruppo `staff`. La seconda esecuzione della giornata non produce nulla.
- **AC-41 Redis giù**: con il channel layer che solleva un'eccezione, task e incassi terminano senza errore e senza 500.
- **AC-42 payload**: websocket e push di questi eventi hanno solo chiavi in allow-list, senza nome, CF, P.IVA, telefono, email, indirizzo o importo.
- **AC-43 push**: una sottoscrizione forklift non riceve nulla; una office con la preferenza attiva sì.
- **AC-44 lista pesate**:
  - come forklift non contiene `customer_credit` né `compliance`; come office sì;
  - con 1 e con 20 pesate il numero di query è identico.
- **AC-45 ritiro con saldo aperto**: office → 200 con `open_balance` e `residual`; tablet → 200 senza `residual`; con `block_tablet` il tablet riceve 409 senza importo.
- **AC-46 sollecito** (backend locmem):
  - tablet → 403;
  - un solo messaggio al recapito del cliente, senza CC né BCC, con l'oggetto neutro;
  - `CustomerNotification` senza testo;
  - audit senza recapito;
  - un secondo invio entro 7 giorni → 409;
  - un incasso nelle ultime 24 ore → 409 `recent_payment`.
- **AC-47 endpoint pubblici**: coda pubblica e pesata pubblica sono invariati, senza campi di credito (snapshot delle chiavi).

### 4.2 E2E (Playwright)
- **Dati**: clienti `F2PAG01`–`F2PAG05` e `F2LIM01`–`F2LIM03`, creati con `E2E/helpers/fase2.js`. La UI gira in inglese e le regex coprono entrambe le lingue.
- **Spec**: `E2E/credits.spec.js`, `E2E/compliance.spec.js`.
- **PAG-1**: l'ufficio apre "Crediti aperti" e filtra gli scaduti. Vede `F2PAG01` con residuo 228,52. Registra 100,00 con POS e la riga mostra 128,52; registra 128,52 e la riga sparisce.
- **PAG-2**: 5.000,00 in contanti mostrano `payment-cash-limit-error`. Dopo il reload il residuo è invariato.
- **PAG-3**: in Pesate il cliente scaduto ha `weighing-credit-badge` "Scaduto". Il forklift non vede il badge.
- **PAG-4**: in Coda l'ufficio porta a ritirata una partita con saldo e vede il modale con l'importo. Il tablet vede il callout senza importo.
- **PAG-5**: il sollecito mostra l'anteprima con l'oggetto neutro. Con l'email disattivata nello stack E2E compare un callout d'errore e nessun invio.
- **LIM-1**: in Cliente → Conformità `F2LIM01` ha 340 kg su 350 ed è "Fascicolo da verificare". Impostato il fascicolo "presente", l'avviso sparisce.
- **LIM-2**: con la destinazione "vendita propria" e il fascicolo `unknown`, il badge `compliance-badge-FASCICOLO_REQUIRED` compare anche sulla pesata.

### 4.3 Pacchetti di lavoro (per priorità)
I pacchetti della stessa fetta si committano insieme (sezioni verticali, CLAUDE.md). Vengono dopo le fondamenta uniche; i crediti dipendono da WP-LIST e WP-MOL, oppure usano il ripiego del §2.2.

| # | Pacchetto | Agente | Contenuto | Criteri | Dipende da |
|---|---|---|---|---|---|
| 1 | WP-PAG-BE1 | backend-django | `RegulatoryThreshold`, data migration delle soglie, `services/thresholds.py`, campi di `AppConfiguration` e `Customer` | AC-08 | fondamenta |
| 2 | WP-PAG-BE2 | backend-django | `PartitaCredit`, `Payment`, `PaymentAllocation`; `services/credits.py` (hook F6, imputazione, storno, scadenze, contante, saldi); audit | AC-10–15, AC-20–30 | 1, WP-MOL |
| 3 | WP-PAG-BE3 | backend-django | API e permessi del §2.9, campi del serializer, avvisi al ritiro | AC-44, AC-45, AC-47 | 2 |
| 4 | WP-PAG-FE1 | frontend-eui | `CreditsPage`, flyout dell'incasso, i18n `credits`, capability | Vitest e PAG-1/2 | 3, WP0-FE (route) |
| 5 | WP-PAG-FE2 | frontend-eui | slot `CreditBadge`, `RecordPaymentButton`, `CustomerAccountPanel`, modale del ritiro | PAG-3/4 | 3 |
| 6 | WP-PAG-E2E | e2e-playwright | `credits.spec.js` PAG-1–4, helper dei dati | PAG-1–4 | 4, 5 |
| 7 | WP-LIM-BE | backend-django | `CustomerCampaignProfile`, campi DDT della pesata, `services/compliance.py`, API di conformità, override | AC-01–07 | 1, F1 |
| 8 | WP-LIM-FE | frontend-eui | `CustomerCompliancePanel`, `ComplianceBadges`, i18n `compliance` | Vitest | 7 |
| 9 | WP-LIM-E2E | e2e-playwright | `compliance.spec.js` LIM-1/2 | LIM-1/2 | 8 |
| 10 | WP-NOT-BE | backend-django | gruppo `staff`, filtro del push, tipi di notifica, task giornaliero, evento F8 `payment_reminder` con i segnaposto `{amount_due}`, `{due_date}`, `{open_total}`, `{partita_count}`, endpoint del sollecito | AC-40–43, AC-46 | 3, WP-AVV |
| 11 | WP-NOT-FE+E2E | frontend-eui, poi e2e-playwright | modale del sollecito, voci del pannello notifiche, preferenze; PAG-5 | PAG-5 | 10 |

Revisione con `revisore` su ogni fetta: invarianti di Decimal, lock, `on_commit`, audit e privacy.

### 4.4 Da verificare prima del rilascio
- **Commercialista**:
  - documento fiscale per acconti e saldi dei privati: fattura o documento commerciale (art. 22 n. 4);
  - IVA della molenda e dell'incasso in olio, e loro valorizzazione;
  - regola del 5 % sulla sansa;
  - rate in contanti pattuite;
  - periodi di conservazione.
- **Consulente privacy**:
  - solleciti senza consenso (base contrattuale);
  - aggiornamento dell'informativa;
  - retention.
- **ICQRF / SIAN**:
  - coordinamento tra DM 2013 (200 kg) e legge (350 kg);
  - atto che ha portato la soglia a 700 kg;
  - codici operazione vigenti;
  - requisiti della cooperazione applicativa;
  - molenda di un produttore senza fascicolo.

---

## Fonti (consultate il 2026-11-12)
I testi UE sono stati letti dal servizio CELLAR dell'Ufficio delle pubblicazioni, che riproduce il testo della GU UE; i link puntano a EUR-Lex.

[l9-16]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2013-01-14;9~art16
[l154]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2016-07-28;154~art1
[dm2013]: https://www.gazzettaufficiale.it/atto/serie_generale/caricaDettaglioAtto/originario?atto.dataPubblicazioneGazzetta=2014-02-08&atto.codiceRedazionale=14A00759
[ue2105]: https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:32022R2105
[sian-guida]: https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a
[icqrf-2025]: https://static.tecnichenuove.it/olivoeolio/2025/09/CIRCOLARE-icqrf-olio-in-attesa-di-classificazione.pdf
[dlgs103-7]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2016-05-23;103~art7
[dlgs231-49]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2007-11-21;231~art49
[dl179-15]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2012-10-18;179~art15
[dpr633-34]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art34!vig=2026-11-12
[dpr633-6]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art6!vig=2026-11-12
[dpr633-11]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art11!vig=2026-11-12
[dpr633-21]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art21!vig=2026-11-12
[dpr633-22]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art22!vig=2026-11-12
[tu-24]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art24
[tu-30]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art30
[tu-72]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art72
[tu-77]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art77
[tu-81]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art81
[tu-82]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art82
[tu-95]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art95
[tu-133]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art133
[tu-171]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art171
[ade-fe]: https://www.agenziaentrate.gov.it/portale/aree-tematiche/fatturazione-elettronica/guida-fatturazione-elettronica/la-fattura-elettronica/chi-e-esonerato-fe
[dlgs127-1]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2015-08-05;127~art1!vig=2026-11-12
[dlgs127-2]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2015-08-05;127~art2!vig=2026-11-12
[dlgs231-4]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2002-10-09;231~art4
[dpr472]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1996-08-14;472~art1
[tua21]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:1995-10-26;504~art21
[dpr441]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1997-11-10;441~art1
[gdpr]: https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:32016R0679
[garante-2005]: https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/1213644

- **Norme italiane**:
  - [L. 9/2013 art. 16][l9-16]; [L. 154/2016 art. 1][l154];
  - [DM 23/12/2013][dm2013], GU SG n. 32 dell'8/2/2014;
  - [D.Lgs. 103/2016 art. 7][dlgs103-7]; [D.Lgs. 231/2007 art. 49][dlgs231-49]; [DL 179/2012 art. 15][dl179-15];
  - DPR 633/72, testo vigente al 12/11/2026: [art. 6][dpr633-6], [art. 11][dpr633-11], [art. 21][dpr633-21], [art. 22][dpr633-22], [art. 34][dpr633-34];
  - TU IVA (D.Lgs. 10/2026): [art. 24][tu-24], [art. 30][tu-30], [art. 72][tu-72], [art. 77][tu-77], [art. 81][tu-81], [art. 82][tu-82], [art. 95][tu-95], [art. 133][tu-133], [art. 171][tu-171];
  - D.Lgs. 127/2015: [art. 1][dlgs127-1], [art. 2][dlgs127-2]; [D.Lgs. 231/2002][dlgs231-4], artt. 2, 4 e 5 (stesso atto, articoli adiacenti);
  - [DPR 472/1996 art. 1][dpr472]; [D.Lgs. 504/1995 art. 21][tua21]; [DPR 441/1997 art. 1][dpr441].
- **UE**: [Reg. (UE) 2022/2105][ue2105], art. 5; [Reg. (UE) 2016/679][gdpr], artt. 5 e 6.
- **Prassi amministrativa**:
  - [guida rapida SIAN al registro dell'olio][sian-guida], v6 del 02/11/2015 (S-AGE-ABAA-C3-11001);
  - [circolare MASAF-ICQRF prot. 0316321 del 10/07/2025][icqrf-2025], copia non istituzionale;
  - [AdE, soggetti esonerati dalla fattura elettronica][ade-fe];
  - [Garante privacy, provvedimento del 30/11/2005][garante-2005], doc. web 1213644.
