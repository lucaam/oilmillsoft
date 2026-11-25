# Parere di dominio per l'ondata G, prima dell'implementazione

> **Decisioni dell'orchestratore per l'ondata G** (25/11/2026), in attesa del titolare:
> - Il pacchetto WG-F implementa la FatturaPA, con l'emissione, le ricevute SdI e l'adattatore manuale.
>   - Per il registratore telematico (RT) implementa solo l'astrazione: modello e protocollo del RT in uso sono una domanda al titolare (§5).
> - Sansa, acque di vegetazione e piano di spandimento stanno nella pagina Sottoprodotti, accanto al nocciolino.
> - Qualità, fatture elettroniche e HACCP hanno ciascuno una pagina propria.
> - Le migrazioni partono dalla `0088`.

- **Autore e data**: agente `esperto-frantoio`, 25/11/2026.
- **Codice letto**: `main` @ 2d4e392. File letti:
  - `apps/backend/oilmill/models.py`;
  - `services/sian/classifications.py`, `services/sian/review.py`, `services/sian/bodies.py`;
  - `services/byproducts.py`;
  - `migrations/0082_adm4_seed_operation_codes.py`.
- **Migrazioni**: la prossima è la `0088`.
- **Legenda**:
  - **(da verificare)**: serve un consulente;
  - **non verificato**: in questa sessione non ho trovato o non ho potuto leggere la fonte. Va escluso dai blocchi e resta solo come avviso o come dato configurabile.

## Fonti lette in questa sessione (consultate il 25/11/2026)

| Fonte | Cosa ho verificato |
|---|---|
| Guida SIAN registro olio v6 (S-AGE-ABAA-C3-11001, 02/11/2015): https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a | §6.2.6 p. 44 (percentuale di sansa); §8.12 pp. 73-75 (G1-G9); §8.13.12 pp. 81-82 (TG1-TG9); §9.5.3 p. 99 (giacenza di sansa in kg); §8.17 p. 88; §12 e §12.2 pp. 109-110 ("a freddo" e comunicazione preventiva); p. 46 (cisterni) |
| Circolare MASAF-ICQRF prot. 0316321 del 10/07/2025, copia: https://static.tecnichenuove.it/olivoeolio/2025/09/CIRCOLARE-icqrf-olio-in-attesa-di-classificazione.pdf | Testo integrale, 4 pagine |
| Reg. delegato (UE) 2022/2104: https://eur-lex.europa.eu/legal-content/IT/TXT/HTML/?uri=CELEX:32022R2104 | art. 2, art. 5 par. 3, artt. 10-11, allegato I tabella A. La tabella B e l'allegato II sono immagini: **non verificati** |
| Reg. di esecuzione (UE) 2022/2105: https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32022R2105 | artt. 3, 5, 8, 9, 10, 11; allegato I (metodi) |
| L. 574/1996: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1996-11-11;574 | artt. 1, 2, 3, 4, 5, 6, 8, 9 |
| Regione Campania, guida tecnica sullo spandimento (2006): https://agricoltura.regione.campania.it/reflui_oleari/guida-tecnica.pdf | pp. 2-5 |
| DPR 633/72, artt. 16 e 34 vigenti: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art34!vig=2026-11-25 | Testo vigente |
| TU IVA, D.Lgs. 10/2026 | Indice e art. 34: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art34 |
| Formato FatturaPA: https://www.fatturapa.gov.it/it/norme-e-regole/documentazione-fattura-elettronica/formato-fatturapa/ | Versioni del formato e degli schemi |
| AdE, area fatturazione elettronica: https://www.agenziaentrate.gov.it/portale/aree-tematiche/fatturazione-elettronica | Versioni delle specifiche |
| AdE, elenco degli aggiornamenti delle specifiche (24/11/2026): https://www.agenziaentrate.gov.it/portale/documents/d/guest/motivi_dell_aggiornamento_24novembre2026 | Novità della v1.10 |
| AdE, Guida alla compilazione delle fatture elettroniche e dell'esterometro v1.10 (1/4/2025): https://www.agenziaentrate.gov.it/portale/documents/d/guest/guida_compilazione-fe-esterometro-v1-10_aprile_2025 | pp. 6-9, 26-27, 40-42 |
| AdE, collegamento POS-RT: https://www.agenziaentrate.gov.it/portale/collegamento-pos-rt | Base normativa e provvedimento |
| RENTRI: https://www.rentri.gov.it/ | Solo l'home page |

**Non letti o illeggibili (marcati nel testo)**:
- DM 6/7/2005 (errore di Normattiva);
- D.Lgs. 152/2006, artt. 112, 184-bis e 185 (Normattiva non restituisce il testo degli atti lunghi);
- Reg. CE 852/2004 (EUR-Lex vuoto);
- Reg. UE 432/2012 sui claim salutistici;
- la guida AdE sul bollo, giugno 2026 (solo l'indice);
- le FAQ AdE (in aggiornamento);
- DPR 642/1972;
- DM 8077/2009, art. 8.

**Due correzioni ai documenti esistenti**:
- **ROADMAP §3, riga "Estratto a freddo"**: il riferimento corretto è il Reg. 2022/2104 art. 10 lett. a) e b) e il Reg. 2022/2105 art. 5 par. 2. La "comunicazione preventiva" è la funzione "Dichiarazione a freddo (art. 8 DM 807/2009)" del Portale dell'olio (guida p. 110). "807" è un refuso della guida per il **DM 8077 del 10/11/2009**, che la circolare ICQRF 2025 cita correttamente (nota 9).
- **Nota sulla circolare ICQRF 2025**: dice di classificare con il codice "**O0-Classificazione**" e ammette anche la categoria **lampante**. Il codice oggi usa T10 per l'olio di terzi (guida §8.13.8). Va chiesto all'ICQRF (domanda Q-ICQRF-1).

---

## 0. Richieste alle fondamenta (G0, da sole e prima dei pacchetti)

| # | Richiesta | Perché |
|---|---|---|
| G0-1 | `RegulatoryThreshold.UNIT_CHOICES` aggiunge `CELSIUS` e `M3_HA` | Soglia del "a freddo" (27 °C) e limiti di spandimento |
| G0-2 | Nuovo `ProcessingLine` (codice, nome, `extraction_system`: `press`, `centrifuge_2ph`, `centrifuge_3ph`, `centrifuge_2_5ph`, `percolation`; `is_active`), con la data migration di una riga. `MillingBatch.line` FK null | Il sistema di estrazione decide quale flag "a freddo" è ammesso (art. 10 lett. a/b) e il limite di spandimento (impianto tradizionale o continuo, L. 574 art. 2) |
| G0-3 | Nuove sezioni di `AdminPolicy`: `quality`, `spreading`, `einvoicing`, `haccp`. `byproducts` si estende con la sansa | Ogni pacchetto possiede la sua sezione |
| G0-4 | `SianOperation.pomace_kg` Decimal(10,2) null. `DOCUMENT_TYPE_CHOICES` aggiunge `lab_report` e `fir`. Nuove chiavi di bozza: `pomace:<id>`, `pomace_inventory:<id>`, `classification:<id>` (che resta, con l'analisi collegata) | La sansa ha la sua quantità: mai `oil_kg` |
| G0-5 | Data migration dei codici G1, G2, G3, G4, G5, G6, G7, G9 (frantoio, `third_party=False`) e TG1-TG9 (`third_party=True`), tutti `unit=kg`, `verified=False`, fonte "guida v6 §8.12 pp. 73-75 / §8.13.12 pp. 81-82". G8 e TG8 (produzione di olio di sansa greggio) si seminano disattivati, con `valid_to` alla stessa data: non sono del frantoio. `requires_tank=False` (**non verificato** se il SIAN chieda un recipiente per la sansa) | Guida §8.12 |
| G0-6 | `Customer`: `sdi_recipient_code` (7 caratteri), `pec`, `fiscal_regime_code` (RFxx, solo per le autofatture), `einvoice_checked_at`. `AppConfiguration`: `fiscal_regime_code` del frantoio, blocco REA (ufficio, numero, capitale, socio unico, stato di liquidazione), IBAN, `sdi_recipient_code` e PEC propri | Campi FatturaPA (§3) |
| G0-7 | Capability: `quality.read`, `quality.write`, `byproducts.pomace`, `spreading.write`, `einvoice.issue`, `einvoice.void`, `haccp.write` | `permissions.py` e `capabilities.js` |
| G0-8 | Archivio binario protetto, come `SianSubmission.content`, per certificati, XML, ricevute, relazioni tecniche e FIR. Mai sotto `MEDIA_ROOT`. Download STAFF con `Cache-Control: no-store`. Campo `sha256` | Contengono dati personali (nomi, CF) |

---

## 1. QUALITÀ (pacchetto WG-Q)

### 1.1 Contesto normativo

| Norma | Articolo | Contenuto | Stato |
|---|---|---|---|
| Reg. (UE) 2022/2104, in vigore dal 24/11/2022 (pubblicato in GU L 284 del 4/11/2022, art. 14) | art. 2 par. 1 | La categoria deriva dal rispetto dell'allegato I, punti 1-8, tabelle A e B | verificato |
| | allegato I, tabella A | Limiti per categoria, vedi §1.2 | verificato |
| | allegato I, nota b) | Basta una sola caratteristica fuori limite per riclassificare l'olio o dichiararlo non conforme | verificato |
| | allegato I, nota c) | Per il lampante, acidità e Md (con asterisco) possono essere contemporaneamente fuori dai valori indicati | verificato |
| | art. 10 lett. a) | "Prima spremitura a freddo": solo EVO o vergine "ottenuti a meno di 27 °C con la prima spremitura meccanica della pasta di olive", con presse idrauliche tradizionali | verificato |
| | art. 10 lett. b) | "Estratto a freddo": solo EVO o vergine, a meno di 27 °C, per percolazione o centrifugazione | verificato |
| | art. 10 lett. c) | Caratteristiche organolettiche: solo per EVO e vergine, sulla base del metodo dell'all. I punto 5 del Reg. 2022/2105; termini e intervalli dell'allegato II | allegato II **non verificato** |
| | art. 10 lett. d) | Acidità massima attesa alla TMC solo insieme a perossidi, cere e assorbimento UV, nello stesso campo visivo | verificato |
| | art. 11 | Annata solo se il 100 % viene da quella raccolta; il mese è quello dell'estrazione | verificato |
| Reg. (UE) 2022/2105 | art. 5 par. 1 | Registri di entrata e uscita per categoria, dalla molitura all'imbottigliamento | verificato |
| | art. 5 par. 2 | La conformità agli artt. 6, 8 e 10 del 2022/2104 (quindi anche il "a freddo") si prova anche con "risultati di analisi o registrazioni automatiche" su campioni rappresentativi | verificato |
| | art. 8 | Campionamento EN ISO 5555, preparazione EN ISO 661, invio al laboratorio entro il 5° giorno lavorativo (controlli ufficiali) | verificato |
| | art. 9 par. 2 | Sfuso: analisi entro 6 mesi dal mese del prelievo | verificato |
| | art. 10 | Valutazione organolettica da parte di comitati di assaggio "riconosciuti dagli Stati membri", con riesame annuale | verificato |
| | art. 11 par. 2 | Su richiesta dell'operatore, due controperizie da altri panel riconosciuti, di cui uno dello Stato di produzione | verificato |
| | allegato I | Metodi: acidità COI/T.20/Doc. 34; perossidi Doc. 35; K232, K268/K270 e ΔK Doc. 19; organolettico Doc. 15; esteri etilici e cere Doc. 28 | verificato |
| | — | Nessun obbligo di accreditamento dei laboratori nel testo letto (pagina troncata) | Per i controlli ufficiali vale il Reg. (UE) 2017/625 art. 37 (ISO/IEC 17025), **non riletto** |
| Guida v6 §12.2, pp. 109-110 | — | Per usare le diciture il **frantoio** fa una comunicazione preventiva ("Dichiarazione a freddo", DM 8077/2009 art. 8), valida finché non cambia qualcosa. Nel registro "a freddo", bio e in conversione sono flag | verificato (guida) |
| Guida v6 p. 46 | — | I cisterni contengono olio della stessa categoria, origine, ottenimento a freddo e biologico: il "a freddo" qualifica il recipiente come il BIO | verificato (guida) |
| Circolare ICQRF 0316321/2025 | — | Classificazione con O0 in EVO, vergine o lampante: entro il 10/1, il 10/2 o entro D+6 dalla molitura, e registrazione entro 6 giorni dalla classificazione | verificato |
| | p. 4 | Il cartello del recipiente si aggiorna **contestualmente** alla classificazione (art. 5-bis c. 1 DM 23/12/2013): categoria, origine, indicazioni facoltative usate (a freddo, annata), capacità totale, codice, dispositivo di misura | verificato |
| | p. 4 | Sanzioni: D.Lgs. 103/2016 art. 7 per la tenuta del registro, art. 8 per i cartelli | verificato |

### 1.2 Regole operative

**Parametri e limiti (allegato I, tabella A)**. Si seminano in una tabella versionata con `valid_from` 2022-11-24 e la fonte. La tabella B resta `verified=False`.

| Parametro | Unità | Decimali | EVO | Vergine | Lampante |
|---|---|---|---|---|---|
| Acidità libera | % acido oleico | 2 | ≤ 0,80 | ≤ 2,0 | > 2,0 (\*) |
| Numero di perossidi | meq O2/kg | 1 | ≤ 20,0 | ≤ 20,0 | — |
| K232 | — | 2 | ≤ 2,50 | ≤ 2,60 | — |
| K268 o K270 (salvare quale) | — | 2 | ≤ 0,22 | ≤ 0,25 | — |
| ΔK | — | 3 | ≤ 0,01 | ≤ 0,01 | — |
| Mediana del difetto (Md) | — | 1 | = 0,0 | ≤ 3,5 | > 3,5 (\*) (nota 3 **non verificata**) |
| Mediana del fruttato (Mf) | — | 1 | > 0,0 | > 0,0 | — |
| Esteri etilici (FAEE) | mg/kg | 0 | ≤ 35 | — | — |
| Cere (tabella B) | mg/kg | 0 | **non verificato** | **non verificato** | **non verificato** |
| Polifenoli totali | mg/kg | 0 | nessun limite di legge | — | — |

- **Polifenoli**: il claim salutistico del Reg. (UE) 432/2012 **non è verificato**. Si registrano senza alcuna regola.

**Algoritmo della categoria proposta** (`services/quality.category_for(analysis, on=report_date)`):
1. EVO se **tutti** i limiti EVO sono rispettati e Md e Mf sono presenti.
2. Altrimenti vergine, se tutti i limiti del vergine sono rispettati, con Md e Mf presenti.
3. Altrimenti lampante. Per la nota c) è la categoria di ripiego, anche con acidità ≤ 2,0.
4. Senza Md o Mf: EVO e vergine "non determinabili". La proposta è `null` con `organoleptic_missing`, salvo un lampante certo per l'acidità > 2,0.
5. Una cera fuori dal limite seminato, se verificato, non dà la categoria: diventa un avviso `purity_out_of_range` e la decisione resta umana.

Il confronto è diretto con i limiti (art. 9 par. 5 del 2022/2105): i valori arrotondati del rapporto di prova, senza tolleranze.

**Campionamento** (buona prassi modellata sul Reg. 2022/2105 art. 8):
- **Dati obbligatori del campione**:
  - codice univoco per campagna;
  - data e ora;
  - botte e proprietario, oppure partita, batch o lotto;
  - kg rappresentati (la giacenza al prelievo);
  - punto di prelievo;
  - metodo (default "EN ISO 5555");
  - numero di aliquote e sigilli;
  - chi ha prelevato;
  - laboratorio e data di invio;
  - finalità: `classification`, `self_control`, `customer_request`, `official_control`.
- **Controllo ufficiale**: si registra dove è custodita l'aliquota lasciata all'operatore. Serve per la controperizia dell'art. 11.

**Laboratori e panel**:
- **`Laboratory`**:
  - nome;
  - ente e numero di accreditamento ISO/IEC 17025 (ACCREDIA);
  - prove accreditate (testo);
  - scadenza.
- **`TastingPanel`**:
  - nome;
  - estremi del riconoscimento (in Italia l'elenco MASAF dei comitati di assaggio riconosciuti: URL **non verificato**);
  - scadenza o data del riesame annuale.
- **Un laboratorio non accreditato o un panel non riconosciuto** non bloccano: per l'autocontrollo dell'operatore la norma letta non lo impone **(da verificare con l'ICQRF)**. La classificazione chiede però una conferma.

**Collegamento analisi → classificazione → SIAN**:
- **Collegamento**: `OilClassification` riceve la FK `analysis` (PROTECT, null). `analysis_ref` resta per lo storico e si compila da sé ("RdP n. X del gg/mm/aaaa – Lab").
- **Riga T10/O0** (e T11/O1):
  - nelle note: "Rapporto di prova n. … del … (laboratorio …), panel …";
  - `document_type="lab_report"`, `document_number` = numero del rapporto, `document_date` = data del rapporto.
  - L'adattatore ufficiale decide come mapparli. L'esistenza di un tipo documento "analisi" in OPERREGI è **non verificata** (domanda Q-ICQRF-2).
- **Cartello del recipiente** (nuovo: oggi esiste solo il cartello del lotto TL1 in `services/bottling.py`):
  - PDF per botte e proprietario: codice, capacità totale, categoria, designazione dell'origine, biologico, indicazioni facoltative usate (a freddo, campagna di raccolta);
  - `StorageTank.sign_printed_at` e `sign_snapshot` (JSON);
  - dopo una classificazione, un carico che cambia qualifica o un travaso, il cartello è "da aggiornare" finché non si ristampa.

**Scadenzario della classificazione** (circolare 2025, tabella "tutti gli operatori"; il frantoio non è un olivicoltore fino a 700 kg):
- per ogni giacenza "in attesa" (botte, proprietario), contano i carichi in attesa ancora presenti e vale il **più vecchio**:
  - prodotto entro il 31/12: classificazione entro il 10/1;
  - prodotto a gennaio: entro il 10/2;
  - prodotto dal 1/2: entro D+6;
- poi la registrazione entro 6 giorni dalla classificazione. Questa parte c'è già: `due_date` della riga.
- L'olio T0A restituito subito non entra nello scadenzario: non è più nel registro del frantoio.
- Gli stati da mostrare: nessun campione, campione inviato, rapporto ricevuto, classificato.

**"Estratto a freddo" e "prima spremitura a freddo"**:
- **Dichiarazione del frantoio** (nuovi campi della sezione `quality`): `cold_declaration_submitted_on`, `cold_declaration_ref`, `cold_declaration_withdrawn_on`.
  - Valida "finché non intervengono variazioni" (guida p. 110).
  - Un `ProcessingLine` creato o modificato dopo la data della dichiarazione dà l'avviso `cold_declaration_outdated`.
- **Letture di temperatura** (nuovo `MillingTemperatureReading`, immutabile, correzione per storno):
  - campi: batch, linea, punto (`malaxer_paste`, `decanter_inlet`, `press`, `process_water`), istante, °C Decimal(4,1), fonte (`manual`, `device`, `import`), riferimento della sonda;
  - la sonda invia con `Authorization: Device` come la bilancia, oppure tramite import CSV.
- **Idoneità** (`MillingBatch.cold_status`: `unknown`, `eligible`, `not_eligible`; `cold_max_c`; `cold_reasons[]`), calcolata al completamento e ricalcolata a ogni nuova lettura:
  - si richiedono almeno una lettura nella finestra (avvio, completamento) e `max(letture) < soglia`;
  - la soglia è la `RegulatoryThreshold` `COLD_EXTRACTION_MAX_C` = 27,0 `CELSIUS`, con il confronto **stretto** (la norma dice "a meno di 27 °C");
  - servono la dichiarazione presente e non ritirata e una linea con un sistema compatibile:
    - `press` → solo `first_cold_pressing`;
    - centrifuga o percolazione → solo `cold_extraction`;
    - mai entrambi.
  - **Punti da misurare**: quali debbano stare sotto i 27 °C (pasta in gramola, ingresso del decanter, acqua di processo) è **(da verificare con l'ICQRF)**. Default: tutte le letture registrate per il batch.
- **Flusso verso il SIAN**:
  - la bozza T0A/T0B riceve il flag quando il batch è `eligible` (politica `cold_flag_mode`: `suggest` di default, `off`);
  - l'ufficio può sempre toglierlo, perché la menzione è facoltativa;
  - non può metterlo se il batch non è idoneo: si aggancia a `services/sian/review.py:732`.
- **Propagazione**:
  - un carico o un travaso che mescola olio "a freddo" con olio che non lo è dà, nella botte di arrivo, flag falso e l'avviso `cold_lost_mixing`. Va in un JSON nuovo `TankMovement.cold_after`, per non cambiare la forma di `qualification_after`;
  - il `BottlingRun` è "a freddo" solo se lo è tutta la giacenza scaricata;
  - con il lampante il flag non vale (art. 10: solo EVO e vergine).

### 1.3 Cosa c'è e cosa aggiungere

| Esiste | Manca |
|---|---|
| `OilClassification` (botte, proprietario, categorie, kg, `analysis_ref` testo, storno). `SianOperation.cold_extraction/first_cold_pressing`, modificabili solo su T0A/T0B. `oil_categories` unico. Blocco del TL di lampante | `Laboratory`, `TastingPanel`, `OilSample`, `OilAnalysis` (risultati, categoria proposta e dichiarata dal laboratorio, file del certificato, storno), `OilQualityLimit` (seminato), `MillingTemperatureReading`, `OilClassification.analysis`, `MillingBatch.cold_*`, `TankMovement.cold_after`, cartello del recipiente, scadenzario della classificazione |

**Politiche (sezione `quality`) e default**:

| Politica | Default | Valori | Nota |
|---|---|---|---|
| `classification_analysis_required` | `block` per EVO e vergine; `confirm` (con motivo) per il lampante | — | Declassare a lampante senza analisi non è un rischio di frode |
| `analysis_sample_after_last_load` | `block` | `block`, `confirm` | |
| `analysis_max_age_days` | 60, avviso | — | Buona prassi |
| `lab_accreditation_check` | `confirm` | — | |
| `panel_recognition_check` | `confirm` | — | |
| `cold_flag_mode` | `suggest` | `suggest`, `off` | |
| `quality_document_retention_years` | 5 dopo la fine della campagna | — | **(da verificare)** |

### 1.4 Rifiuti e avvisi

**Si rifiuta (409 o 400)**:

| Codice | Quando |
|---|---|
| `analysis_does_not_support` | Categoria scelta più alta di quella proposta: è una falsa designazione, nessuno lo supera |
| `organoleptic_missing` | EVO o vergine senza Md e Mf |
| `analysis_subject_mismatch` | Botte o proprietario del campione diversi da quelli della classificazione |
| `analysis_predates_load` | Prelievo precedente all'ultimo carico di quel proprietario in quella botte, con la politica `block` |
| `analysis_voided` | L'analisi è stata stornata |
| `cold_not_supported` | Flag "a freddo" senza idoneità |
| `cold_declaration_missing` | Flag "a freddo" senza la dichiarazione |
| `cold_flag_system_mismatch` | Flag non coerente con il sistema della linea |
| `invalid_value` | Una lettura fuori da −5…60 °C, che è un errore di battitura |

**Solo avviso o conferma**:
- `lab_not_accredited`, `panel_not_recognized`;
- `analysis_stale`;
- `classification_below_analysis` (si declassa volontariamente);
- `purity_out_of_range`;
- `cold_lost_mixing`;
- `cold_declaration_outdated`;
- `tank_sign_outdated`;
- `classification_due_soon` / `classification_overdue`;
- `classified_tank_mixed`: olio "in attesa" caricato su olio già classificato dello stesso proprietario; serve una nuova analisi.

### 1.5 Criteri di accettazione

- **Q-01**: EVO con tutti i valori al limite → proposta EVO (limiti inclusivi). Valori: acidità 0,80, perossidi 20,0, K232 2,50, K270 0,22, ΔK 0,010, Md 0,0, Mf 1,5, FAEE 35.
- **Q-02**: come Q-01 con acidità 0,81 → vergine.
- **Q-03**: come Q-01 con Md 0,1 → vergine.
- **Q-04**: come Q-01 con K232 2,61 → lampante.
- **Q-05**: Mf 0,0 → lampante.
- **Q-06**: acidità 2,10 senza panel → lampante. Acidità 0,30 senza panel → proposta `null` e `organoleptic_missing`.
- **Q-07**: carichi e prelievo in sequenza:
  - S1/cliente A carica il 10/11 alle 15:00, mentre il campione è stato prelevato il 10/11 alle 08:00;
  - la classificazione EVO del 12/11 con quel campione → 409 `analysis_predates_load`;
  - con la politica `confirm` → 409 `confirmation_required`, poi 201 con motivo.
- **Q-08**: classificazione EVO con un'analisi che propone vergine → 409 `analysis_does_not_support`. In vergine → 201: la bozza T10 ha `document_type=lab_report`, il numero e la data del rapporto e le note "Rapporto di prova n. …".
- **Q-09**: lampante senza analisi:
  - → 409 `confirmation_required`;
  - con motivo → 201, con l'audit `quality.override` (id e codici, nessun nome).
- **Q-10**: linea a centrifuga, dichiarazione presente, letture 24,0, 26,9 e 25,5 → `eligible`. La bozza T0A ha `cold_extraction=True` e `first_cold_pressing=False`.
- **Q-11**: lettura massima 27,0:
  - → `not_eligible` (`max_at_or_above`);
  - il PATCH della bozza con `cold_extraction=true` → 409 `cold_not_supported`;
  - il PATCH con `false` → 200.
- **Q-12**: linea a pressa, 25,0 °C:
  - → `first_cold_pressing=True`;
  - il PATCH con `cold_extraction=true` → 409 `cold_flag_system_mismatch`.
- **Q-13**: senza dichiarazione → nessun flag; il PATCH con `true` → 409 `cold_declaration_missing`.
- **Q-14**: nessuna lettura nella finestra → `not_eligible` con `no_readings`. Una lettura arrivata dopo il completamento ricalcola lo stato e aggiorna la bozza solo se è ancora `draft`.
- **Q-15**: travaso di olio "a freddo" in una botte con olio che non lo è → `cold_after` falso e avviso. Il TL successivo è "non a freddo".
- **Q-16**: dopo una classificazione confermata, la botte mostra `tank_sign_outdated`. La ristampa del cartello lo toglie e il PDF mostra la nuova categoria.
- **Q-17**: scadenzario:
  - carichi in attesa del 20/12 e del 5/1 nella stessa botte e per lo stesso proprietario → scadenza 10/1;
  - con il solo carico del 3/2 → 9/2.
- **Q-18**: il certificato si scarica solo come STAFF, con `no-store`, e non è sotto MEDIA. L'audit e i websocket non hanno nomi.
- **Q-19**: due analisi dello stesso campione: la classificazione usa quella scelta. Stornare un'analisi già usata → 409 `analysis_in_use`, salvo lo storno della classificazione.

### 1.6 Domande
- **ICQRF**:
  - Q-ICQRF-1: O0 per tutto, come dice la circolare 2025, o T10 per l'olio di terzi?
  - Q-ICQRF-2: come si cita il rapporto di prova sulla riga di classificazione?
  - Q-ICQRF-3: quali punti di temperatura devono stare sotto i 27 °C?
  - Q-ICQRF-4: per la classificazione servono un laboratorio accreditato e un panel riconosciuto?
  - Q-ICQRF-5: età massima dell'analisi rispetto alla classificazione.
- **Titolare**:
  - chi preleva e a quale laboratorio e panel si appoggia;
  - quale sistema di estrazione (o quali linee) usa;
  - se ha già fatto la "Dichiarazione a freddo" e se ha le sonde in gramola.

---

## 2. SOTTOPRODOTTI: sansa e acque di vegetazione (pacchetto WG-S)

### 2.1 Contesto normativo

| Norma | Contenuto | Stato |
|---|---|---|
| Guida v6 §6.2.6, p. 44 | Registrando lo stabilimento come FRANTOIO va indicata obbligatoriamente la % di sansa da molitura: il sistema calcola da sé la sansa prodotta | verificato |
| Guida v6 §8.12.1, pp. 73-74 | G1 "carico di sansa da ditta italiana", G2 "da ditta estera". **Il frantoio non deve usarli per la produzione** | verificato |
| Guida v6 §8.12.2, p. 74 | Codici di scarico (sotto) | verificato |
| Guida v6 §8.12.3, p. 75 | G6 "perdite o cali di sansa", G7 "superi di sansa": il frantoio li usa per compensare la differenza tra la sansa calcolata e quella effettivamente venduta | verificato |
| Guida v6 §8.12.4 | G8 "produzione di olio di sansa greggio": è del sansificio | verificato |
| Guida v6 §8.13.12, pp. 81-82 | TG1-TG9, gli stessi significati "per terzisti" | verificato |
| Guida v6 §9.5.3, p. 99 | Giacenza di sansa in **kg** | verificato |
| L. 574/1996 (GU 265 del 12/11/1996; Corte cost. 380/1997 solo per Trento e Bolzano) | art. 1: acque di vegetazione non trattate e senza additivi (salvo l'acqua di diluizione delle paste e di lavaggio degli impianti), su terreni agricoli. Sanse umide come ammendanti, con le stesse regole, tranne l'art. 6 | verificato |
| | art. 2: 50 m³/ha/anno per gli impianti a ciclo tradizionale e 80 per quelli a ciclo continuo; il sindaco può solo sospendere o ridurre | verificato |
| | art. 3: comunicazione al **sindaco del comune dei terreni** almeno 30 giorni prima, con relazione tecnica (dettagli al §2.3) | verificato |
| | art. 4: distribuzione uniforme, senza ruscellamento | verificato |
| | art. 5: terreni esclusi (dettagli al §2.3) | verificato |
| | art. 6: stoccaggio delle acque per **non più di 30 giorni**, in silos, cisterne o vasche, previa comunicazione al sindaco del luogo | verificato |
| | art. 8: sanzioni ancora in lire (comma 1: da 500.000 a 1.000.000; superamento dei limiti: da 1 a 3 milioni; divieti: da 1 a 5 milioni); le irroga il comune | verificato |
| | art. 9: controlli dell'agenzia ambientale | verificato |
| DM 6/7/2005 (criteri per la disciplina regionale) | Testo **non letto**: Normattiva in errore. Contenuto riscontrato solo attraverso la guida della Campania | — |
| Guida tecnica Regione Campania (2006), pp. 2-5 | Dettagli al §2.3 | verificato |
| D.Lgs. 152/2006 artt. 112 (utilizzazione agronomica), 184-bis (sottoprodotto), 185 (esclusioni) | **Non riletti** | — |
| RENTRI (DM 59/2023) | FIR digitale per gli iscritti dopo il 13/2/2026. La L. 199/2025 ha escluso alcuni soggetti dall'iscrizione (avviso del 30/1/2026): quali, **non verificato** | — |

**Dettagli della guida SIAN e della L. 574/1996**:
- **Scarichi di sansa** (guida §8.12.2, p. 74):
  - G3 "scarico/vendita di sansa a ditta italiana";
  - G4 "a ditta estera";
  - G5 "trasferimento verso altro stabilimento proprio";
  - G9 "scarico sansa non destinata alla produzione di olio".
- **Regola della guida (ATTENZIONE, p. 74)**: per la vendita o cessione si usano **sempre** G3 o G4, "indipendentemente dall'uso" del destinatario. G9 vale solo per la sansa "reimpiegata in ambito aziendale", per esempio per l'energia.
- **Relazione tecnica** (L. 574/1996 art. 3):
  - è di un agronomo, perito agrario, agrotecnico o geologo iscritto all'albo;
  - descrive l'assetto pedogeomorfologico, le condizioni idrologiche e l'ambiente ricevente, con la mappatura, i tempi e i mezzi di spandimento.
- **Terreni esclusi** (L. 574/1996 art. 5): spandimento vietato
  - a meno di 300 m dalle aree di salvaguardia delle captazioni;
  - a meno di 200 m dai centri abitati;
  - con colture orticole in atto;
  - con falde che possono venire a contatto con le acque di percolazione o a meno di 10 m di profondità;
  - su terreni gelati, innevati, saturi d'acqua o inondati.

**Dettagli della guida tecnica della Campania** (pp. 2-5):
- **Comunicazione**:
  - per ogni campagna olearia, almeno 30 giorni prima, al sindaco di ogni comune interessato;
  - la prima volta con il modello AV1 e la relazione tecnica, poi con il modello AVS.
- **Parti della comunicazione**:
  - A, frantoio: tipo di impianto, potenzialità in t/8 h, stima di acque e sanse;
  - B, titolare del sito: indirizzo, fogli e particelle, superficie totale e SAU, titolo di possesso, periodo, quantità, anni di utilizzo;
  - C, contenitore di stoccaggio: ubicazione, volume, modalità, caratteristiche.
- **Limiti**:
  - impianto misto: 50 m³/ha/anno se le acque sono miscelate;
  - **sanse umide: 10 m³/ha/anno** (impianto tradizionale) e **15** (continuo).
- **Anno**: dal 1/9 al 31/8.
- **Stime**:
  - acque = Pf (t/8 h) × r × giorni; r (m³ per t di olive): pressione 0,6-0,7, due fasi 0,1-0,2, tre fasi 0,8-1,2, due fasi e mezzo 0,6-0,7;
  - sansa (kg per kg di olive): 0,35, 0,80-0,90, 0,55, 0,55;
  - conversione: 1 t di sansa = 0,81 m³ (due fasi) o 0,75 m³ (gli altri impianti).
- **Contenitori**: almeno le acque di 15 giorni, e mai oltre i 30 giorni di stoccaggio.

**Il "tipo di terreno"**: la legge nazionale non fissa limiti per tipo di terreno. Li fissa per **tipo di impianto** (art. 2) e prevede le **esclusioni** dell'art. 5. Pendenze, zone vulnerabili ai nitrati e coltura in atto sono regole regionali: vanno nel set di regole della regione, mai nel codice.

### 2.2 Sansa: regole operative

1. **Produzione**:
   - al completamento della molitura, la sansa teorica SIAN è `olives_kg × sian_pomace_percent / 100`, quantizzata a 0,01 kg;
   - è un movimento interno, `theoretical_production`, che non genera **nessuna** bozza SIAN (G1 e G2 vietati per la produzione, p. 74);
   - la giacenza fisica è un dato separato: pesate in uscita e inventari.
2. **Uscite e codici** (bozze con chiave `pomace:<id>`, kg da `pomace_kg`, tutte `verified=False`):

| Destinazione | Codice (sansa del frantoio) | Documenti |
|---|---|---|
| Sansificio o altra ditta italiana (vendita o cessione, anche gratuita) | **G3** | Pesata in uscita; DDT di vendita o cessione (DPR 472/1996); fattura immediata o differita TD24. Controparte con P.IVA e CUAA e codice soggetto SIAN (ANAGFCTO) |
| Ditta estera | **G4** | Come G3, più i documenti intra-UE o di esportazione **(da verificare)** |
| Altro stabilimento proprio | **G5** | DDT di trasferimento (causale "trasferimento tra sedi") |
| Biogas o compostaggio di un'**altra** impresa | **G3** (mai G9: p. 74) | DDT; per il 184-bis scheda tecnica e dichiarazione di conformità del DM 264/2016 (**non verificato**); dichiarazioni di sostenibilità dell'impianto (decreto del 7/8/2024: **non verificato**) come allegato |
| Energia, compost o spandimento **nella stessa impresa** | **G9** | Registrazione interna; per lo spandimento la comunicazione della L. 574 |
| Spandimento della sansa umida su terreni di terzi | G3 (è una cessione) **(da verificare con l'ICQRF)** | Comunicazione della L. 574, documento di trasporto |
| Rifiuto (smaltimento o recupero autorizzato) | **(da verificare)**: G9, G6 o altro | FIR (digitale se iscritti al RENTRI), codice EER (**dal consulente ambientale**), trasportatore iscritto all'Albo |
| Inventario: fisico < teorico | **G6** per la differenza | Verbale di inventario |
| Inventario: fisico > teorico | **G7** | Verbale di inventario |

3. **Proprietà della sansa nel conto terzi**:
   - politica `pomace_ownership_default`: `mill` (la prassi: le condizioni del servizio lasciano la sansa al frantoio) oppure `customer`. **Default `mill`, da confermare con il titolare**;
   - per partita: `customer_keeps_pomace` con i kg ritirati;
   - se la sansa è del cliente, i codici sarebbero TG3/TG9: la bozza nasce `needs_code` finché l'ICQRF non risponde (Q-ICQRF-6);
   - la ricevuta di conferimento stampa la clausola sulla sansa.
4. **IVA e permuta** (DPR 633/72 art. 11, dal 2027 TU art. 30; revisione E, R9):
   - la sansa lasciata al frantoio non si tassa a parte se vale non più del 5 % del corrispettivo in denaro;
   - con `pomace_value_per_tonne` impostato (default null), l'avviso informativo `pomace_value_over_5pct` sulla partita;
   - mai un blocco: decide il commercialista.
5. **Nocciolino**: resta in `ByProduct`. Se l'ICQRF risponde che è un movimento di sansa, `sales_report` alimenta righe G3 manuali.

### 2.3 Acque di vegetazione e sanse umide: regole operative

1. **Unità**: m³, Decimal(10,3). Gli ettari Decimal(8,4).
2. **Produzione per molitura**:
   - stima: `olives_kg / 1000 × r` della linea, oppure la misura (contalitri o livello della vasca), che prevale;
   - default di r dalla guida della Campania, per l'Italia solo come **stima**: pressione 0,65, due fasi 0,15, tre fasi 1,00, due fasi e mezzo 0,65;
   - sansa umida: kg per kg di olive 0,35, 0,85, 0,55, 0,55.
3. **Stoccaggio** (art. 6):
   - `VegetationWaterContainer`: codice, volume m³, comune, estremi della comunicazione di stoccaggio al sindaco;
   - età FIFO dei volumi presenti: avviso a 25 giorni (`av_storage_warning_days`), punto di riconciliazione `AV_STORAGE_OVER_30_DAYS` (severità alta) oltre i 30 giorni;
   - non si blocca nulla: il tempo passa comunque.
4. **Set di regole versionato per regione** (`SpreadingRuleSet`):
   - limiti delle acque per impianto tradizionale, continuo e misto; limiti delle sanse umide per impianto tradizionale e continuo;
   - `notice_lead_days`, `storage_max_days`;
   - anno: `rolling_365`, oppure `fixed` con giorno e mese di inizio;
   - fonte e URL.
   - **Seed "Nazionale L. 574/1996"**: acque 50 e 80; misto 50 (regola prudente); sanse umide **null** (lo spandimento delle sanse umide è bloccato finché la regione non lo definisce); 30 e 30 giorni; anno `rolling_365` (prudente, perché la legge dice "nel periodo di un anno").
   - **Seed "Campania 2006"**: 50, 80, 50, 10, 15; anno dal 1/9.
   - La politica `spreading_region` **non ha default**: senza regione lo spandimento è disattivato.
5. **Terreni** (`SpreadingParcel`):
   - comune ISTAT, sezione, foglio, particella;
   - superficie e SAU in ha;
   - titolare (`Customer` o testo), titolo di possesso;
   - esclusioni dell'art. 5 (lett. a-e) con la data dell'ultima verifica.
6. **Comunicazione** (`SpreadingNotice`):
   - destinatario: comune o sindaco;
   - date: invio, numero e data di protocollo;
   - anno di spandimento, periodo da e a;
   - terreni con i m³ previsti per materiale;
   - relazione tecnica: tipo di professionista, iscrizione all'albo, data, file;
   - modello (AV1 o AVS);
   - stato.
   - Una comunicazione per comune (art. 3: "del comune in cui sono ubicati i terreni").
7. **Registro degli spandimenti** (`SpreadingEvent`):
   - data, terreno, comunicazione, materiale, m³;
   - contenitore di provenienza, documento di trasporto, targa;
   - chi lo ha eseguito.
   - Esportazione per comune e per comunicazione.
   - Che esista un registro obbligatorio e quale sia il suo modello è regionale **(da verificare)**. Il default è tenerlo.
8. **Quando diventano rifiuti** (D.Lgs. 152/2006, **non riletto**: parere del consulente):
   - fuori dalle condizioni della L. 574 (senza comunicazione, oltre i limiti, su terreni esclusi, con additivi o trattamenti, oltre lo stoccaggio) le acque e le sanse umide escono dall'utilizzazione agronomica e vanno gestite come rifiuti;
   - servono: codice EER, FIR, registro di carico e scarico, RENTRI se iscritti, impianto autorizzato;
   - il software registra il flusso come `waste` con EER, numero del FIR, trasportatore e destinatario;
   - non integra il RENTRI in questa ondata: riferimenti manuali.

### 2.4 Modello dati

| Esiste | Manca |
|---|---|
| `ByProduct`, `ByProductSale`, `ByProductMovement` per il nocciolino (sansa e acque escluse da `kind_not_solid_byproduct`). `DeliveryNote` solo per la restituzione dell'olio. `WeighingParcel` (catasto delle olive) | `PomaceMovement`, che si alimenta dagli hook delle moliture e dalle pesate in uscita:<ul><li>tipi `theoretical_production`, `exit`, `customer_return`, `loss`, `surplus`, `opening_balance`, `reversal`;</li><li>campi: kg, istante, destinazione, controparte, pesata, DDT, documento fiscale, `waste`, EER, FIR, motivo del ritardo.</li></ul>`VegetationWaterContainer`, `VegetationWaterMovement`, `SpreadingParcel`, `SpreadingRuleSet`, `SpreadingNotice`, `SpreadingEvent`. `DeliveryNote.kind` (`oil_return` di default, `pomace`) e una riga `pomace` (kg, pesata). Configurazione: `sian_pomace_percent` Decimal(5,2) (nessun default: si copia dall'anagrafica SIAN), `pomace_ownership_default`, `pomace_value_per_tonne`, `av_storage_warning_days` (25), `spreading_region` |

- Causale di default del DDT della sansa: "Vendita sansa vergine di oliva" oppure "Cessione…". Va confermata dal commercialista.
- Numerazione: la stessa serie annuale dei DDT, **(da verificare)**.

### 2.5 Rifiuti e avvisi

**Si rifiuta**:

| Codice | Quando |
|---|---|
| `pomace_percent_missing` | Uscita di sansa senza percentuale SIAN configurata (non si possono fare bozze coerenti) |
| `counterparty_required` | G3 o G4 senza controparte |
| `notice_missing` / `notice_too_recent` | Spandimento senza comunicazione, o con invio a meno di `notice_lead_days` giorni |
| `spreading_limit_exceeded` | Σ m³ dell'anno sul terreno / ha > limite. Nessun superamento: è un limite di legge |
| `limit_missing` | Limite assente per quel materiale e quel tipo di impianto |
| `parcel_excluded` | Terreno con un'esclusione dell'art. 5 |
| `region_not_configured` | Nessuna regione impostata |
| `fir_required` | Uscita `waste` senza FIR o senza EER |
| `stock_negative` | Uscita oltre la giacenza **fisica** di un contenitore delle acque |

**Solo avviso**:
- `pomace_theoretical_negative`: uscita oltre la giacenza teorica SIAN. Il controllo `stock_non_negative` del registro blocca la G3 finché non si conferma una G7;
- `event_outside_notice_period`;
- `notice_quantity_exceeded` (oltre i m³ previsti, ma entro il limite);
- `parcel_check_stale` (esclusioni verificate da oltre un anno);
- `av_storage_warning` / `AV_STORAGE_OVER_30_DAYS`;
- `pomace_value_over_5pct`;
- `technical_report_missing`;
- `same_parcel_av_and_pomace`: acque e sanse umide sullo stesso terreno nello stesso anno; se i limiti si sommino è **(da verificare)**.

### 2.6 Criteri di accettazione

- **S-01**: percentuale 40,00; partita di 1.000,00 kg completata → sansa teorica +400,00 kg e nessuna bozza G1.
- **S-02**: uscita al sansificio (società con P.IVA e codice soggetto SIAN), pesata netta 12.340 kg, DDT 15/2026 → bozza G3 con `pomace_kg` 12.340,00, `document_type=ddt` e numero e data del DDT. Senza codice soggetto → il controllo `subject_code` blocca la conferma.
- **S-03**: compratore estero → G4. Trasferimento a un'altra sede propria → G5.
- **S-04**: biogas della stessa impresa → G9; biogas di un'altra impresa → G3.
- **S-05**: inventario:
  - teorico 5.000,00 e fisico 4.700,00 → bozza G6 di 300,00;
  - fisico 5.200,00 → G7 di 200,00.
- **S-06**: teorico 1.000,00 e uscita G3 di 1.200,00:
  - → avviso `pomace_theoretical_negative`;
  - la conferma della G3 da sola → blocco `stock_non_negative`;
  - insieme alla G7 di 200,00 → passa.
- **S-07**: linea a tre fasi con r = 1,00 e una partita di 2.000 kg → +2,000 m³ di acque nel contenitore di default.
- **S-08**: comunicazione inviata il 1/11/2026, con `notice_lead_days` 30:
  - evento del 30/11 → 409 `notice_too_recent`;
  - evento del 1/12 → 201.
- **S-09**: terreno di 2,0000 ha, impianto continuo (80) → 160,000 m³ nell'anno:
  - eventi da 100,000 e 60,000 → 201;
  - un evento da 0,001 in più → 409 `spreading_limit_exceeded`.
- **S-10**: regola Campania (anno dal 1/9): 160 m³ ad agosto 2026 e 80 m³ il 5/9/2026 → 201 (anno nuovo). Con la regola nazionale `rolling_365` → 409.
- **S-11**: età delle acque:
  - acque caricate il 1/11 → avviso il 26/11;
  - il 1/12 (30 giorni) nessun punto aperto;
  - il 2/12 (31 giorni) → `AV_STORAGE_OVER_30_DAYS`.
- **S-12**: spandimento di sanse umide con la regola nazionale → 409 `limit_missing`.
- **S-13**: terreno con "colture orticole in atto" → 409 `parcel_excluded`.
- **S-14**: uscita di acque `waste` senza FIR → 400 `fir_required`.
- **S-15**: partita con `customer_keeps_pomace` → la bozza ha `needs_code` (TG3/TG9 suggeriti) e non si conferma senza il codice.
- **S-16**: privacy: nessun nome di titolare di terreno o di controparte nell'audit o nei websocket. Il catasto si vede solo dallo STAFF.

### 2.7 Domande
- **ICQRF**:
  - Q-ICQRF-6: con la sansa del conto terzi lasciata al cliente servono TG3/TG9? E quando resta al frantoio, servono movimenti?
  - Q-ICQRF-7: lo spandimento della sansa umida su terreni di terzi è un G3?
  - Q-ICQRF-8: la sansa smaltita come rifiuto, con quale codice?
  - Q-ICQRF-9: la giacenza di sansa richiede un recipiente nel SIAN?
  - Q-ICQRF-10: in OPERREGI c'è un campo "quantità sansa"?
- **Consulente ambientale**:
  - regione di riferimento e norma regionale vigente;
  - limiti delle sanse umide;
  - registro degli spandimenti e documento di trasporto;
  - se acque e sanse sullo stesso terreno si sommano;
  - codici EER di acque e sanse come rifiuto;
  - obbligo di iscrizione al RENTRI del frantoio dopo la L. 199/2025;
  - sansa vergine per biogas o compost: 184-bis e DM 264/2016;
  - testo del DM 6/7/2005.
- **Commercialista**:
  - aliquota della sansa venduta;
  - DDT della sansa: causale e serie;
  - soglia del 5 % dell'art. 11.
- **Titolare**:
  - percentuale di sansa dichiarata al SIAN;
  - sistema di estrazione;
  - di chi è la sansa del conto terzi;
  - destinazioni abituali;
  - se spande le acque, dove, e se ha già comunicazioni e relazioni.

---

## 3. FATTURAZIONE ELETTRONICA E CORRISPETTIVI (pacchetto WG-F)

### 3.1 Contesto normativo e tecnico

| Fonte | Contenuto | Stato |
|---|---|---|
| AdE, Allegato A, specifiche tecniche **v1.9.1** | Utilizzabili dal 15/5/2026 (pubblicate il 31/3/2026): controllo 00327, numero massimo di codici destinatario | verificato |
| AdE, specifiche **v1.10** | Pubblicate il 20/11/2026, corrette il 24/11/2026, **utilizzabili dall'11/1/2027**, retrocompatibili. Introducono:<ul><li>i riferimenti normativi del D.Lgs. 10/2026 (in vigore dal 1/1/2027);</li><li>il nuovo regime **RF21** per i forfettari;</li><li>nuovi riferimenti per RF13 e RF19.</li></ul> | verificato |
| fatturapa.gov.it, formato | Oggi: specifiche del formato 1.4 e schema **FatturaPA/Ordinaria 1.2.3**, Semplificata 1.0.2 (dal 1/4/2025). Dall'11/1/2027: formato 1.5, schema **1.2.4** (`Schema_VFPR12_v1.2.4.xsd`), Semplificata 1.0.3 | verificato |
| Guida alla compilazione v1.10 (1/4/2025) | TD01 entro 12 giorni dall'effettuazione (p. 7); TD04 art. 26 c. 2 con gli estremi della fattura in 2.1.6 (pp. 7-8); dopo TD24, TD25 o TD27 si usa TD04 (p. 8); TD24 per i beni con DDT e per i servizi "individuabili attraverso idonea documentazione" resi nello stesso mese allo stesso soggetto, trasmessa entro il 15 del mese successivo; data in quel mese, consigliata quella dell'ultima operazione (pp. 26-27); `AltriDatiGestionali` "ALI-COMP", "NO-COMP", "OCC34BIS" per le imprese agricole in regime speciale (pp. 41-42) | verificato |
| DPR 633/72 art. 16 c. 3, vigente fino al 31/12/2026 | Per le prestazioni "dipendenti da contratti d'opera, di appalto e simili che hanno per oggetto la produzione di beni" l'imposta si applica "con la stessa aliquota che sarebbe applicabile in caso di cessione dei beni prodotti" | verificato |
| **TU IVA art. 34 c. 3** | Stessa regola. Il **c. 2** porta il 4 %, 5 % e 10 % nelle **parti II, III e IV** della tabella A: la numerazione delle parti cambia | verificato |
| DPR 633/72 art. 34 c. 6 | Esonerati fino a 7.000 € di volume d'affari, per almeno 2/3 da cessioni di prodotti del c. 1. Il cessionario che acquista nell'esercizio d'impresa "deve emettere fattura, con le modalità e nei termini di cui all'articolo 21", con l'imposta calcolata sulle **percentuali di compensazione**, ne consegna copia al produttore e la registra separatamente (art. 25). Dal 2027 TU art. 133 c. 5 (spec. dei pagamenti, R8) | verificato |
| Olio d'oliva in tabella A, parte II (4 %) e parte I (regime speciale) | Numero della voce e percentuale di compensazione | **non verificati**: tabelle non lette |
| D.Lgs. 127/2015 art. 2 (dal 2027 TU art. 82); L. 207/2024 art. 1 cc. 74 e 77; provvedimento AdE del 31/10/2025 | Collegamento POS-RT: memorizzazione puntuale e trasmissione aggregata dei pagamenti elettronici | verificato (pagina AdE) |
| Imposta di bollo | 2 € sulle fatture con importi senza IVA oltre 77,47 € (DPR 642/1972, tariffa all. A, parte I, art. 13), con `DatiBollo` e versamento trimestrale (DM 17/6/2014 art. 6) | **da riscontrare** sulla guida AdE "L'imposta di bollo sulle fatture elettroniche" (giugno 2026): https://www.agenziaentrate.gov.it/portale/imposta-di-bollo-sulle-fatture-elettroniche |
| Ricevute SdI, scarto e conservazione | Dettagli in §3.4 e §3.5 | prassi nota, **da riscontrare** |

### 3.2 Documenti che il frantoio emette o riceve

| Caso | Tipo | Chi lo emette | Note |
|---|---|---|---|
| Molitura e servizi a un cliente con P.IVA | **TD01** (immediata, entro 12 giorni dall'effettuazione), oppure **TD24** (differita: tutte le partite del mese, entro il 15 del mese successivo) | Frantoio | La prestazione è effettuata al pagamento (art. 6 c. 3): ogni incasso va documentato (revisione E, C1). La fattura "di fine campagna" è corretta per le partite pagate alla fine; un acconto va documentato quando lo si incassa (**TD02**, o TD01 per l'acconto, **da verificare**) |
| Molitura per un privato | Fattura TD01 con codice destinatario "0000000" e CF, più copia di cortesia; **oppure** documento commerciale dell'RT se vale l'art. 22 | Frantoio | Quale dei due è **(da verificare)**: è una domanda già aperta |
| Nota di credito | **TD04** | Frantoio | Estremi della fattura in 2.1.6: è il "documento rettificativo" del `void_kind=fiscal_cancellation` |
| Molenda (permuta, art. 11): servizio | TD01 o TD24 per il **totale** (contanti più valore della molenda, revisione E, C1) | Frantoio | — |
| Molenda: l'olio ceduto da un **privato** | Nessun documento IVA | — | Ricevuta interna non fiscale di acquisto (kg × €/kg), richiamata nella nota del T6/C4 |
| Molenda: l'olio ceduto da un **esonerato** (`agri_exempt`) | **Autofattura art. 34 c. 6**: TD01 con `SoggettoEmittente=CC`; `CedentePrestatore` = produttore; `CessionarioCommittente` = frantoio | Frantoio | Aliquota = percentuale di compensazione dell'olio; serie propria; copia al produttore; registrazione separata. TD01 e "CC" sono la prassi AdE, **da riscontrare**; RegimeFiscale del cedente **da verificare** |
| Molenda: l'olio ceduto da un produttore in regime speciale (`agri_special`) o ordinario | Fattura **del cliente** al frantoio | Cliente | Il frantoio la riceve (passiva); qui solo il riferimento al documento ricevuto |
| Molenda: l'olio ceduto da un forfettario | Fattura del cliente senza IVA (RF19, poi RF21 dalla v1.10) | Cliente | — |
| Vendita di sansa o nocciolino a un'impresa | TD01, oppure TD24 con i DDT in `DatiDDT` | Frantoio | Aliquota per riga, nessun default |

### 3.3 Aliquote, bollo e dati del cliente

**Aliquote**:
- La molitura conto terzi prende l'aliquota del bene prodotto, l'olio. La regola dell'art. 16 c. 3 (TU art. 34 c. 3) è **verificata**. Il 4 % resta il default di `DEFAULT_VAT_RATE` finché il commercialista non conferma la voce della tabella A.
- Lavaggio, defogliazione, stoccaggio, contenitori e imbottigliamento **non** producono un bene: l'aliquota va **(da verificare)**.
- Il ripiego su `DEFAULT_VAT_RATE` (oggi per ogni voce del listino) si restringe a `kind=milling`, come già per il nocciolino.
- Le altre voci senza `vat_rate` bloccano l'emissione con `vat_rate_required`.

**Imponibile e scorporo**:
- Nel tracciato le righe sono sempre nette (`PrezzoUnitario` fino a 8 decimali).
- Con i prezzi del listino IVA inclusa, lo scorporo si fa per aliquota nel `DatiRiepilogo` e lo si riporta sulle righe, così il lordo coincide con quanto incassato.
- Vanno rispettati i controlli 00421 e 00422 delle specifiche (tolleranze **da riscontrare**).

**Bollo**:
- Regola:
  - se Σ delle righe con Natura N1, N2.x o N4 (ed eventualmente le altre esenti dal bollo, **da verificare**) supera 77,47, il documento ha `BolloVirtuale=SI` e `ImportoBollo=2.00`;
  - soglie in `RegulatoryThreshold`: `BOLLO_THRESHOLD` 77,47 EUR e `BOLLO_AMOUNT` 2,00 EUR, con `verified=False`.
- Addebito al cliente: politica `bollo_charged_to_customer` (default `false`). Con `true`, una riga "Rimborso imposta di bollo" N1 (art. 15).
- L'autofattura dell'esonerato ha l'IVA: niente bollo.

**Dati del cliente**:
- **Obbligatori**:
  - denominazione, oppure nome e cognome;
  - CF e/o P.IVA (`IdPaese` IT più `IdCodice`);
  - sede: indirizzo, CAP (5 cifre per l'Italia), comune, provincia (2 lettere), nazione.
- **Canale**: `sdi_recipient_code` di 7 caratteri, oppure PEC (allora `CodiceDestinatario=0000000` più `PECDestinatario`), oppure nessuno dei due ("0000000", con l'obbligo di consegnare la copia). Il punto 3.4 del provvedimento AdE 89757/2018 è **da riscontrare**.
- **Regime**: `fiscal_regime_code` serve solo quando il cliente è il cedente, cioè nell'autofattura. Il regime del frantoio sta in `AppConfiguration` ed è obbligatorio per emettere.
- **Tabelle**: RF01-RF21 e N1-N7 sono tabelle versionate per `valid_from` e versione dello schema (RF21 solo da 1.2.4), mai `choices` fisse.
- **Pubblica amministrazione**: fuori ambito, `pa_not_supported`.

### 3.4 Flusso SdI, numerazione e date

**Ricevute** (import manuale dei file XML in questa ondata):

| Ricevuta | Significato | Effetto sul documento |
|---|---|---|
| **RC** (ricevuta di consegna) | Consegnata | `delivered`: certifica |
| **MC** (mancata consegna) | Non consegnata | Emessa comunque, a disposizione nell'area riservata del cliente: `issued_not_delivered`, certifica, e apre l'attività "consegnare copia al cliente" |
| **NS** (notifica di scarto) | Con la lista degli errori 00xxx | `rejected`: **non certifica** (il documento non è emesso). Si corregge e si reinvia; entro 5 giorni con lo stesso numero e la stessa data (circ. 13/E/2018, **da riscontrare**) |
| NE, DT, AT | Solo verso la PA | Ignorate, con un errore esplicito se arrivano |

**Certificazione**: solo un documento `delivered` o `issued_not_delivered` certifica (`FiscalDocument.certifies`). Uno `generated` non ancora inviato non chiude `MILLING_NOT_CERTIFIED`.

**Numerazione**:
- progressiva per serie e anno (art. 21), allocata con `numbering.allocate("einvoice:<serie>:<anno>")` **alla generazione**, mai sulla bozza;
- serie di default: `A` per TD01, TD02, TD04 e TD24; `AF` per le autofatture art. 34 c. 6 (registrazione separata). La scelta delle serie è **(da verificare)**.

**Date e versioni**:
- `DataFattura` mai futura;
- TD01: la data dell'effettuazione (il pagamento); trasmissione oltre 12 giorni → avviso `invoice_late`;
- TD24: una data nel mese delle operazioni (default l'ultima); trasmissione oltre il 15 del mese successivo → avviso `deferred_late`;
- schema scelto per data: fino al 10/1/2027 la 1.2.3, dall'11/1/2027 la 1.2.4.

### 3.5 Conservazione e TU IVA

**Conservazione**:
- il software tiene XML, ricevute, `sha256` e una copia PDF in sola lettura;
- **non** fa la conservazione a norma: la fa l'intermediario, oppure il servizio gratuito AdE con adesione;
- termine di riferimento: art. 39 DPR 633/72 (dal 2027 TU art. 95) e art. 2220 c.c. (10 anni). La conservazione digitale (DM 17/6/2014) va **(da verificare)**;
- politica `einvoice_retention_years` = 10.

**TU IVA dal 1/1/2027**: una tabella `TaxLegalReference` (concetto, testo, `valid_from`) usata nelle diciture stampate e nelle note:

| Concetto | Fino al 31/12/2026 | Dal 1/1/2027 |
|---|---|---|
| Aliquota delle prestazioni che producono beni | art. 16 c. 3 DPR 633/72 | art. 34 c. 3 D.Lgs. 10/2026 (verificato) |
| Esonero agricolo | art. 34 c. 6 | art. 133 c. 5 (spec. dei pagamenti) |
| Fattura, fattura differita | art. 21, art. 21 c. 4 | art. 72 (spec. dei pagamenti); comma **da riscontrare** |
| Permuta | art. 11 | art. 30 |
| Nota di variazione | art. 26 | **non individuato** |
| Corrispettivi | D.Lgs. 127/2015 art. 2 | art. 82 |
| Conservazione | art. 39 | art. 95 |
| Bollo | DPR 642/1972 | resta: non è nel TU |

### 3.6 Corrispettivi telematici (RT)

**Che cosa fa l'RT**: memorizza, emette il documento commerciale, fa la chiusura giornaliera, trasmette i corrispettivi all'AdE e, dal collegamento POS-RT, i dati dei pagamenti elettronici. Il software **non trasmette nulla** all'AdE.

**Che cosa fa il software**:
- prepara la vendita: righe, aliquota o Natura, importi lordi, pagamento diviso tra contanti, elettronico e non riscosso;
- la passa all'RT con l'adattatore `rt_adapter` (default `manual`: l'operatore riporta matricola, numero "zzzz-nnnn" e data). I driver dei produttori sono una fase successiva;
- registra il `FiscalDocument(kind=commercial)` con:
  - `rt_document_kind`: `sale`, `void` o `return`, e il riferimento al documento originale per annullo e reso;
  - la ripartizione dell'IVA;
  - gli importi pagati in contanti, con il POS e non riscossi;
- confronta il POS con i documenti nella riconciliazione (già ad alta severità, C6).

**Restano aperti**:
- molenda di un privato con il documento commerciale (corrispettivo "non riscosso"? permuta?): **(da verificare)**;
- la "Soluzione Software" dell'AdE (provv. 111204 del 7/3/2025) come alternativa all'RT: fuori ambito.

### 3.7 Adattatore indipendente dal fornitore

- **Interfaccia `EInvoiceAdapter`**:
  - `build(document) → xml bytes`: genera FPR12 per la versione dello schema in vigore alla data;
  - `validate(xml) → errors`: XSD della versione più i controlli replicabili delle specifiche (00400-00477 dove sono deterministici);
  - `submit(document)`;
  - `import_receipt(file)`;
  - `fetch_receipts()`, facoltativo.
- **Primo adattatore `manual_xml_v1`**:
  - download del file `IT<IdCodice>_<progressivo di 5 caratteri>.xml`;
  - upload a mano dall'ufficio (portale Fatture e Corrispettivi o pannello del provider);
  - import delle ricevute XML.
- **Dopo**: un adattatore per ogni intermediario (API), scelto con la politica `einvoice_adapter`; `IdTrasmittente` dalla configurazione dell'adattatore.
- **Coesistenza con Fatture in Cloud**: l'import FIC resta. Una partita già certificata da un documento importato → 409 `already_certified` all'emissione (nessuna doppia fattura); il superamento lo fanno gli ADMINS, con motivo.

### 3.8 Modello dati

| Esiste | Manca |
|---|---|
| `FiscalDocument` (tipo, numero, data, importo, `source` manuale o FIC, storno con il documento rettificativo), `FiscalDocumentCredit`, `Payment`, `PartitaCharge.vat_rate/vat_included` congelati, `ByProductSaleLine` con l'IVA per riga, `Customer.vat_regime`, `AppConfiguration` (ragione sociale, P.IVA, CF, sedi) | `EInvoice` (OneToOne con `FiscalDocument`, `source="sdi"`):<ul><li>identificativi: tipo TD, serie, anno, numero, `issued_on`;</li><li>versioni: `schema_version`, `spec_version`;</li><li>file: XML binario, nome del file, `sha256`, `sdi_id`;</li><li>`status` (`draft`, `generated`, `sent`, `delivered`, `issued_not_delivered`, `rejected`);</li><li>`recipient_snapshot` (dati personali: mai nell'audit);</li><li>collegamenti: `corrects` (TD04) e DDT o partite collegati (TD24);</li><li>bollo;</li><li>date di generazione e invio.</li></ul>`EInvoiceLine`, `EInvoiceReceipt` (tipo, file, errori), `EInvoiceSeries`, `FiscalRegimeCode`, `VatNatureCode`, `TaxLegalReference`, campi di G0-6, `FiscalDocument.rt_document_kind` e la ripartizione dei pagamenti. Soglie `INVOICE_ISSUE_DAYS` 12, `DEFERRED_INVOICE_DAY` 15, `BOLLO_*`, `AGRI_COMPENSATION_OLIVE_OIL` (nessun valore seminato) |

### 3.9 Rifiuti e avvisi

**Si rifiuta**:

| Codice | Quando |
|---|---|
| `customer_data_incomplete {fields}` | Dati del cliente mancanti |
| `invalid_recipient_code` | Codice destinatario diverso da 7 caratteri `[A-Z0-9]` |
| `mill_fiscal_data_missing` | Mancano regime, P.IVA o sede del frantoio |
| `vat_rate_required` | Riga senza aliquota (vedi §3.3) |
| `credit_note_requires_original` / `credit_note_customer_mismatch` | TD04 senza fattura di origine, o con una fattura di un altro cliente |
| `deferred_outside_month` | TD24 con una partita o un DDT fuori dal mese della data |
| `date_in_future` | Data futura |
| `self_invoice_not_exempt` | Autofattura per un cliente che non è `agri_exempt` |
| `compensation_rate_missing` | Percentuale di compensazione assente |
| `already_certified` | Partita già certificata (vedi §3.7) |
| `schema_invalid {errors}` | Il file non supera la validazione |
| `pa_not_supported` | Il cliente è una PA |
| `document_immutable` | Si prova a modificare un documento `generated` o successivo: si annulla con una TD04, oppure si scarta e si reinvia dopo una NS |

**Solo avviso**:
- `invoice_late`, `deferred_late`;
- `courtesy_copy_required` ("0000000" o MC);
- `vat_number_checksum` / `tax_code_checksum` (si avvisa, non si blocca);
- `bollo_applied`;
- `resend_after_5_days`.

### 3.10 Criteri di accettazione

- **F-01**: listino IVA inclusa, molitura 104,00 lordi al 4 % → imponibile 100,00 e imposta 4,00. Il file passa l'XSD 1.2.3 e il totale del documento è 104,00.
- **F-02**: privato senza P.IVA → `CodiceDestinatario` 0000000, CF del cliente e avviso `courtesy_copy_required`.
- **F-03**: impresa con la sola PEC → `0000000` più `PECDestinatario`.
- **F-04**: cliente senza CAP → 400 `customer_data_incomplete {fields: ["postal_code"]}`.
- **F-05**:
  - TD04 senza originale → 400;
  - con l'originale di un altro cliente → 400;
  - con l'originale corretto → 2.1.6 valorizzato e `FiscalDocument` dell'originale con `void_kind=fiscal_cancellation` e il numero e la data della TD04.
- **F-06**: TD24 del 30/11 per le partite del 3/11 e del 25/11 → generata.
  - Con una partita del 2/12 → 400 `deferred_outside_month`.
  - Generata il 16/12 → avviso `deferred_late`.
- **F-07**: TD01 per un incasso del 1/12 generata il 14/12 → avviso `invoice_late {days: 13, term_days: 12}`.
- **F-08**: riga N2.2 da 77,47 → niente bollo; da 77,48 → `DatiBollo` 2,00.
- **F-09**: molenda di 4,80 kg × 9,80 = 47,04 da un `agri_exempt`:
  - → TD01, `SoggettoEmittente` CC, cedente il cliente, cessionario il frantoio, serie AF;
  - senza percentuale di compensazione → 409 `compensation_rate_missing`;
  - cliente `private` → 409 `self_invoice_not_exempt`.
- **F-10**: import di una NS con l'errore 00305 → `rejected`; la partita resta `MILLING_NOT_CERTIFIED`; il reinvio corretto entro 5 giorni mantiene numero e data.
- **F-11**: import di una RC → `delivered`, la partita è certificata. Una MC → `issued_not_delivered`, la partita è certificata e c'è l'attività della copia.
- **F-12**: due generazioni concorrenti nella stessa serie (`transaction=True`) → numeri consecutivi e distinti. Una bozza scartata non consuma il numero.
- **F-13**: data 10/1/2027 → schema 1.2.3; 11/1/2027 → 1.2.4. RF21 è rifiutato con lo schema 1.2.3.
- **F-14**: una dicitura con il riferimento normativo: 31/12/2026 → "art. 34, c. 6, DPR 633/72"; 2/1/2027 → "art. 133, c. 5, D.Lgs. 10/2026".
- **F-15**: XML e ricevute stanno fuori da MEDIA; il download è solo STAFF, con `no-store`; l'audit `einvoice.*` contiene id, numeri, importi e codici, mai nomi o CF.
- **F-16**: partita certificata da un documento FIC importato → 409 `already_certified`.
- **F-17**: documento commerciale registrato con 30,00 in contanti e 20,00 con il POS → la riconciliazione confronta i 20,00 con il POS; un annullo richiede il riferimento all'originale.

### 3.11 Domande per il commercialista

1. Molitura per i privati: fattura elettronica o documento commerciale (art. 22)?
2. Voce della tabella A dell'olio (4 %) e aliquote di lavaggio, stoccaggio, contenitori e imbottigliamento conto terzi.
3. Molenda:
   - due documenti;
   - valore normale;
   - autofattura dell'esonerato: TD01 con CC e RegimeFiscale del cedente;
   - percentuale di compensazione dell'olio;
   - molenda di un privato con il documento commerciale.
4. Acconti: TD02 o TD01; fattura di fine campagna.
5. Serie di numerazione (A e AF); reinvio dopo una NS oltre i 5 giorni.
6. Bollo:
   - Nature soggette;
   - addebito al cliente;
   - versamento trimestrale.
7. Intermediario SDI e conservazione: AdE o provider.
8. Riferimenti del TU per le note di variazione (art. 26) e per la fattura differita.

---

## 4. HACCP leggero (pacchetto WG-H)

### 4.1 Contesto normativo

| Norma | Contenuto | Stato |
|---|---|---|
| Reg. CE 852/2004 art. 5 | Procedure basate sui principi HACCP, con documenti e registrazioni "adeguati alla natura e alle dimensioni dell'impresa" (par. 2 lett. g), conservati per un periodo adeguato (par. 4) | **Non riletto in questa sessione**: https://eur-lex.europa.eu/eli/reg/2004/852/oj |
| Reg. CE 852/2004 allegato II | cap. VII acqua potabile; cap. IX par. 4 lotta agli infestanti; cap. XII formazione. Il Reg. (UE) 2021/382 aggiunge la cultura della sicurezza alimentare (cap. XI-bis) e gli allergeni | **Non riletto** |
| Reg. CE 178/2002 artt. 18 e 19 | Rintracciabilità (un passo indietro e uno avanti: c'è già) e ritiro o richiamo | **Non riletto** |
| D.Lgs. 18/2023 | Acque destinate al consumo umano, per un pozzo aziendale | **Non riletto** |
| Reg. CE 1935/2004 e 2023/2006 | MOCA: dichiarazioni di conformità di contenitori e tubazioni | **Non riletto** |
| D.Lgs. 193/2007 art. 6 | Sanzioni | **Non riletto**, e incerto dopo il D.Lgs. 27/2021 |

### 4.2 Registri: obbligo o buona prassi

| Registro | Obbligo o buona prassi | Dati minimi |
|---|---|---|
| Piano di autocontrollo (documento) e sua revisione | **Obbligo** (art. 5) | Versione, data, responsabile, file |
| Formazione del personale | **Obbligo** (cap. XII); forma e durata regionali **(da verificare)** | Persona, corso, data, ore, scadenza, attestato (dato personale: solo ADMINS) |
| Acqua: potabilità (pozzo o acquedotto) | **Obbligo** (cap. VII); frequenza dal piano | Data del prelievo, laboratorio, esito, file |
| Lotta agli infestanti | **Obbligo** (cap. IX par. 4); registro e frequenza dal piano | Contratto, mappa delle postazioni, controlli, interventi |
| Non conformità e azioni correttive | **Obbligo** (principi HACCP: azioni correttive e verifiche) | Apertura, descrizione, botti, lotti o partite coinvolti (FK), azione immediata, causa, azione correttiva, chiusura, verifica |
| Ritiro e richiamo (simulazioni) | Obbligo di procedura (art. 19); la simulazione è buona prassi | Lotto, quantità, destinatari (dai DDT), esito |
| Pulizia e sanificazione (linea, gramole, decanter, botti, sala) | Buona prassi o piano | Data, area o attrezzatura, prodotto, operatore, esito |
| Temperature: pasta in gramola, sala di stoccaggio | Buona prassi; per la gramola è anche la prova del "a freddo" (art. 5 par. 2 del 2022/2105) | Riusa `MillingTemperatureReading`; per la sala, letture con soglie configurabili, senza valori di legge |
| MOCA e fornitori | Buona prassi (le dichiarazioni sono obbligo del fornitore) | Fornitore, materiale, dichiarazione, scadenza |
| Taratura degli strumenti (termometri, sonde) | Buona prassi; la bilancia ha la sua verificazione (DM 93/2017) | Strumento, data, certificato, scadenza |

### 4.3 Modello e regole

- **Modelli**:
  - `HaccpRegisterType` (seminati come in §4.2, attivabili);
  - `HaccpEntry` (tipo, istante, area o attrezzatura, valori JSON, esito, operatore, note, allegato, non conformità);
  - `NonConformity`;
  - `ComplianceDocument` (tipo, emittente, valido da e a, file, persona per la formazione).
- **Promemoria**: per le scadenze dei documenti, con le notifiche staff esistenti (payload con soli id).
- **Si rifiuta**:
  - chiusura di una non conformità senza azione correttiva (`corrective_action_required`);
  - una voce con data futura.
- **Solo avviso**:
  - esito KO senza non conformità collegata (`ko_without_nc`);
  - documento scaduto;
  - registro attivo senza voci da N giorni (frequenza configurabile per tipo; default nessuna).
- **Conservazione**: `haccp_retention_years` = 5 **(da verificare con il consulente HACCP o con l'ASL)**.
- **Criteri di accettazione**:
  - **H-01**: esito KO → avviso e proposta di una non conformità precompilata;
  - **H-02**: la chiusura senza azione → 400;
  - **H-03**: attestato con scadenza 30/11, il 1/12 → `document_expired` nelle notifiche staff, senza nome nel payload;
  - **H-04**: la non conformità collegata al lotto L26-0003 mostra i DDT dei destinatari (rintracciabilità in avanti).
- **Domande al consulente HACCP o all'ASL**:
  - registri e frequenze del piano attuale del frantoio;
  - obblighi regionali di formazione;
  - periodo di conservazione;
  - analisi delle acque (pozzo o acquedotto).

---

## 5. Domande consolidate da inviare

- **ICQRF e AGEA**:
  - Q-ICQRF-1…5 della qualità (§1.6);
  - Q-ICQRF-6…10 della sansa (§2.7);
  - in più: il flag "a freddo" va anche su T12/M1 e sul TL, o solo sulla produzione?
- **Commercialista**: §3.11, più:
  - aliquota della sansa venduta;
  - DDT della sansa;
  - soglia del 5 % dell'art. 11 sulla sansa lasciata al frantoio.
- **Consulente ambientale**: §2.7.
- **Consulente HACCP o ASL**: §4.3.
- **Titolare**:
  - laboratorio e panel;
  - dichiarazione a freddo e sonde;
  - linee ed estrazione;
  - percentuale di sansa SIAN;
  - proprietà della sansa nel conto terzi;
  - destinazioni di sansa e acque;
  - regione dello spandimento;
  - intermediario SDI;
  - RT in uso (modello e protocollo);
  - piano HACCP attuale.

## 6. Ordine consigliato dei pacchetti

1. **G0** (§0).
2. **In parallelo**:
   - **WG-Q**: dipende da G0-1, G0-2, G0-4 e G0-8;
   - **WG-S**: dipende da G0-1, G0-2, G0-4, G0-5 e G0-8;
   - **WG-F**: dipende da G0-6 e G0-8; è il più grande e si può dividere tra emissione e ricevute (F1) e RT (F2);
   - **WG-H**: dipende solo da G0-3, G0-7 e G0-8.
3. **WG-S usa** `ProcessingLine` per il tipo di impianto. **WG-Q usa** `MillingTemperatureReading`, che anche WG-H legge: lo possiede WG-Q.

## File di riferimento

- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/models.py`:
  - `OilClassification` alla riga 2681;
  - `SianOperation` alla 2514;
  - `ByProduct` alla 2720;
  - `FiscalDocument` alla 1923;
  - `AdminPolicy` alla 1025;
  - `RegulatoryThreshold` alla 1311.
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/services/sian/review.py` (riga 732: flag "a freddo" modificabili solo su T0A/T0B).
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/services/sian/classifications.py`.
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/services/byproducts.py`.
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/migrations/0082_adm4_seed_operation_codes.py`: modello per il seed G/TG di G0-5.
- `/home/lamoriello/pers/oilmillsoft/docs/specs/amministrazione-parere-ondata-f.md`: parere precedente, le cui domande restano valide.