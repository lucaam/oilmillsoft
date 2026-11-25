# Parere di dominio per l'ondata F (prima dell'implementazione)

Integra [amministrazione-sian-pacchetti.md](amministrazione-sian-pacchetti.md) §8 (ADM-3), §9 (ADM-4) e §10 (ADM-6). Dove i due documenti divergono, prevale questo.

- **Autore**: agente `esperto-frantoio`, 25/11/2026, prima che i pacchetti fossero scritti.
- **Codice di partenza**: `013ca35`.

Fonti verificate:
- Guida rapida al registro olio SIAN v6 (S-AGE-ABAA-C3-11001, versione 6.0 del 02/11/2015), pp. 44-45, 53-61, 67-83, 88-89, 94-103: https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a
- D.Lgs. 231/2017 art. 17 (lotto): https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2017-12-15;231~art17
- DPR 472/1996 art. 1 (DDT): https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1996-08-14;472~art1
- DPR 441/1997 art. 1 (presunzioni di cessione): https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1997-11-10;441~art1
- L. 9/2013 art. 7 (TMC e campagna di raccolta): https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2013-01-14;9~art7
- DM 264/2016 (sottoprodotti), solo il titolo: https://www.normattiva.it/uri-res/N2Ls?urn:nir:ministero.ambiente.e.tutela.territorio.e.mare:decreto:2016-10-13;264
- D.Lgs. 152/2006 art. 184-bis: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2006-04-03;152~art184bis

**Non verificati in questa sessione** (EUR-Lex non era leggibile): gli articoli dei Reg. UE 2022/2104, 1169/2011 e 1308/2013.

Il D.Lgs. 109/1992 è abrogato: non va citato né nel codice né nei testi.

## 0. Richieste alle fondamenta (F0)
Passate all'agente F0-BE prima delle migrazioni `0079`-`0083`.

| # | Richiesta | Perché |
|---|---|---|
| F0-1 | `AppConfiguration`: ragione sociale, sede legale, indirizzo dello stabilimento, partita IVA e codice fiscale del frantoio | Il DDT riporta le generalità del mittente (DPR 472/1996 art. 1 c. 3). Oggi c'è solo `mill_name` |
| F0-2 | `DeliveryNote.snapshot` (JSON): mittente, destinatario e vettore al momento dell'emissione | La ristampa non cambia se cambia l'indirizzo del cliente (conservazione, art. 39 DPR 633/72) |
| F0-3 | `BottlingRun`: `labelled` (TL o TL1, default TL), `best_before` (TMC), `harvest_campaign`, `origin_code` | Guida §8.13.9 p. 80. La TMC la fissa il confezionatore (L. 9/2013 art. 7 c. 3). L'origine è obbligatoria nel registro (§7.6) |
| F0-4 | `SianOperation`, vedi sotto la tabella | |
| F0-5 | `SianOperationCode.unit`: codici con kg **e** litri (TL); `requires_category_end` | Il TL scarica in kg e carica in litri |
| F0-6 | Seed `0082`, tutti con `verified=False`: anche SP, SS, M2, N, O1, T10, T11 e Z, più L/L1/L2 per il futuro conto proprio | SP/SS per l'olio del frantoio (p. 73); M2/N/O1/T11 per le miscele; Z generico (p. 88) |
| F0-7 | `SianSubmission.outcome_status` per file: acquisito, acquisito con errori, scartato, in elaborazione | "Acquisito con errori" è lo stato del file, non della riga (p. 102) |
| F0-8 | `ByProductSaleLine`: `vat_rate`, `vat_included`, `amount_gross`. `ByProductSale.amount` è lordo | Incassi e documenti sono lordi (revisione dell'ondata E, C2) |
| F0-9 | Hook `sian_hooks.on_oil_recorded(batch, *, actor)`, chiamato da `queue.record_oil` | Senza, una T0A completata senza olio, o modificata con `oil_edit_lock=delivery`, terrebbe una bozza vecchia |
| F0-10 | `AdminPolicy`, vedi sotto la tabella | |
| F0-11 | `StorageTank.capacity_kg` | ANAGSILO vuole la capacità in kg (§6.3 p. 44) |

**F0-4**, campi di `SianOperation`:
- `action` (`insert`, `update`, `cancel`);
- FK `ticket`;
- `milling_batch` passa da PROTECT a **SET_NULL**: la coda cancella il batch senza olio e PROTECT darebbe un 500;
- `origin_code` (macro-area 1-14) e `origin_specific`;
- `category_end`;
- `cold_extraction` e `first_cold_pressing`;
- `registration_seq`: progressivo interno, unico e mai riusato;
- `document_type` aggiunge `see_notes`.

**F0-10**, campi di `AdminPolicy`:
- `sian_default_origin_code` = "1" (Italia);
- `sian_rettifica_four_eyes` = sì;
- `bottling_default_labelled` = sì;
- `byproduct_unverified_sale` = `confirm`.

## 1. ADM-3: confezionamento, lotti, DDT

### Regole
- **TL e TL1** (guida §8.13.9 p. 80). Il TL scarica in **kg** lo sfuso del terzo e carica in **litri** il confezionato del terzo, con il lotto.
  - TL1 è il confezionamento senza etichettatura, TL2 l'etichettatura successiva.
  - Il confezionato non etichettato in giacenza richiede un **cartello** con lotto, numero di confezioni, capacità, designazione con origine e biologico (p. 81).
- **T9 e T6**: il T9 è la restituzione a terzi del confezionato (§8.13.11 p. 81); il T6 è la restituzione dello sfuso.
- **Litri**: sono quelli "effettivamente ottenuti dal processo di confezionamento" (§8.17 p. 88-89). Mai il fattore 0,916.
- **Confezionato** (§7.5 p. 54): unità di vendita fino a 5 L (25 L per la ristorazione).
- **Lotto** (§7.5): nel registro va **solo** quello riportato in etichetta.
  - Lo fissa il confezionatore sotto la propria responsabilità (D.Lgs. 231/2017 art. 17).
  - Ha la "L" davanti, salvo che sia ben distinto.
  - Deve essere visibile, leggibile e indelebile.
- **DDT** (DPR 472/1996 art. 1 c. 3):
  - contiene data, generalità di mittente, destinatario ed eventuale vettore, natura, qualità e quantità dei beni;
  - la norma non dice nulla su numerazione e copie: domanda al commercialista;
  - per i beni consegnati a terzi in lavorazione o deposito, la presunzione di cessione si vince con il DDT "integrato con la relativa causale" (DPR 441/1997 art. 1 c. 2 lett. b, c. 5 lett. b).
- **TMC** (L. 9/2013 art. 7): la dicitura è "da consumarsi preferibilmente entro (il/fine)"; la precede la campagna di raccolta se il 100 % dell'olio viene da quella campagna.

### Decisioni (cambiano la specifica §8)
1. **TL o TL1**: si sceglie con `BottlingRun.labelled`. Default TL (`bottling_default_labelled`). Con TL1 serve il PDF del **cartello** del lotto finché il confezionato è in giacenza.
2. **Data del TL**: segue la regola dei ritardi (`stock.registration_moment`).
   - Mai futura.
   - Oltre il termine (`SIAN_REG_DAYS`) richiede un motivo e dà l'avviso `late_registration`.
   - Al posto del limite "al massimo 6 giorni indietro" della specifica.
3. **Formato del lotto**: deve contenere l'anno (`{yy}` o `{yyyy}`) e il progressivo (`{n}`/`{nnnn}`), solo `[A-Z0-9-/]`, al massimo 20 caratteri (la lunghezza SIAN non è verificata).
   - Altrimenti 400 `invalid_lot_format`.
   - Senza l'anno il lotto, che è unico, si ripeterebbe l'anno dopo.
4. **Categoria del TL**:
   - obbligatoria (400 `category_required`);
   - `lampante` dà 409 `category_not_packageable`, non superabile (vendita al dettaglio solo per EVO, vergine, olio di oliva e di sansa, Reg. UE 1308/2013 all. VII parte VIII, da verificare);
   - "in attesa di classificazione" dà l'avviso `tl_unclassified` (domanda all'ICQRF).
5. **Provenienza del lotto**: con una botte a provenienza mista, `is_organic=False` e `certification=""`. Mai BIO o DOP su un lotto misto; resta l'avviso `tank_mixed_origin`.
6. **Il DDT**:
   - diciture "Mittente (frantoio)" e "Destinatario (proprietario dell'olio)": non è una vendita;
   - causale configurabile, con default "Restituzione olio ottenuto da lavorazione conto terzi" ("…in conto deposito" per l'olio T0B);
   - intestazione da F0-1 e F0-2; senza i dati del frantoio, 409 `mill_data_missing` all'emissione.
7. **Data e numero del DDT**:
   - `issued_on` è oggi per default e mai futura;
   - una data passata richiede un motivo (avviso `ddt_backdated`);
   - una data precedente all'ultimo DDT dello stesso anno dà 409 `ddt_date_before_previous`: numerazione e date restano allineate, anche a cavallo d'anno.
8. **Copie**: due per default. Una terza "Copia vettore" quando il trasporto è a cura del vettore (da verificare).
9. **DDT per la restituzione T0A immediata**: facoltativo, **non in questa ondata** (domanda al commercialista e al titolare).
10. **Formati per la ristorazione**: nota informativa "solo uso cucina; per la tavola confezioni etichettate con chiusura antimanomissione" (L. 9/2013 art. 7 c. 2).

**Si rifiuta**:
- formato e stock: `format_not_packaged`, `stock_negative`;
- lotti e DDT: `lot_has_ddt`, `ddt_exceeds_lot`, `lot_reversed`, `movement_in_ddt`, `ddt_customer_mismatch`, `liters_mismatch` alla chiusura;
- validazione: `invalid_lot_format`, `category_required`, `category_not_packageable`, `ddt_date_before_previous`, `mill_data_missing`;
- date: un TL o un DDT con data futura, un TL in ritardo senza motivo.

**Solo avviso**:
- `density_out_of_range` (0,9000-0,9300);
- `tank_mixed_origin`;
- `tl_unclassified`;
- `late_registration`;
- `ddt_backdated`;
- `no_stock` sulla richiesta.

**Etichette**: fuori ambito (domanda all'ICQRF). Il lotto però deve stare fisicamente su ogni confezione. F0-3 conserva già TMC, campagna e origine per la stampa futura.

### Criteri in più
- **ADM3-P13**: `lot_format="L{nnnn}"` → 400 `invalid_lot_format`.
- **ADM3-P14**:
  - TL di categoria `lampante` → 409 `category_not_packageable`;
  - TL senza categoria → 400 `category_required`.
- **ADM3-P15**:
  - TL datato oggi − 8 senza motivo → 400 `late_reason_required`;
  - con motivo → 201 e `late_registration {days: 8, term_days: 6}`.
- **ADM3-P16**: DDT 11/2026 del 20/11, poi DDT 12 datato 19/11 → 409 `ddt_date_before_previous`.
- **ADM3-P17**: DDT emesso, poi cambio di indirizzo del cliente → la ristampa mostra il vecchio indirizzo.
- **ADM3-P18**: botte S1 con olio BIO e convenzionale di A → il TL di A ha `is_organic=False` e l'avviso `tank_mixed_origin`.

## 2. ADM-4: registro SIAN

### Dagli eventi ai codici (tutti `verified=False` fino alle risposte)

| Evento | Codice | Chiave della bozza | Note |
|---|---|---|---|
| Completamento T0A | T0A (§8.13.1 p. 75-76) | `batch:<id>:T0A` | Senza botte. `oil_kg` = **tutto** l'olio, molenda compresa (§8.13.13 p.to 1a). Categoria di default "in attesa di classificazione" (p. 77) |
| Completamento T0B | T0B | `batch:<id>:T0B` | Botte obbligatoria. Chiavi distinte per codice: un cambio di destinazione annulla una chiave e ne apre un'altra |
| Molenda in T0A con botte | C4 (§8.11.1 p. 67, riservato ai frantoi) | `movement:<id del molenda_load>` | Frantoio, botte di destinazione, documento `see_notes` |
| Molenda in T0B | T6, poi C4 (§8.13.13 p. 82) | `movement:<id del molenda_unload>`, `movement:<id del molenda_load>` | **Sostituisce** `settlement:<id>:t6/c4`: l'annullamento della consegna cancella il settlement prima dell'hook. Sul T6: numero "vedasi note", data dell'operazione, nota "scarico di olio dal conto terzi per acquisto diretto del frantoio" e riferimento alla fattura d'acquisto |
| Molenda senza botte (per politica) | C4 | bozza con il controllo `tank_code` fallito | Non si invia: resta visibile e blocca |
| Ritiro dello sfuso (`return_bulk`) | T6 | `movement:<id>` | Il documento viene dal DDT dello sfuso, quando c'è |
| Perdita di olio di terzi | TP1 (p. 81) | `movement:<id>` | Motivo nelle note |
| Perdita di olio del frantoio | **SP** (§8.11.8 p. 73) | `movement:<id>` | SS per un supero, che oggi le giacenze non registrano |
| Travaso, olio di terzi | T12; se mescola olio DOP/IGP con altro olio, **prima T11** sull'olio DOP (chiavi `declass:<id dell'uscita>:src` e `:dst:<proprietario>`), poi T12. **T16 solo** per un cambio di macro-area (corretto dalla revisione, §5) | `movement:<id dell'uscita>` | Il solo BIO è una qualifica: T12 con categoria e qualifica di inizio e fine |
| Travaso, olio del frantoio | M1; con olio DOP/IGP mescolato, **prima N** (cambio di origine), poi M1. **M2 solo** per un cambio di macro-area (corretto, §5) | `movement:<id dell'uscita>` | |
| Miscela confermata (`qualification_after`) | terzi: T11; frantoio: N (origine) o O1 (qualifica) | `mix:<id del movimento>` | `needs_code=True` con un codice suggerito (T16 escluso: vietato per DOP/IGP, §5) |
| TL / TL1 | TL / TL1 | `run:<id>` | `oil_kg` = kg scaricati, `oil_liters` = litri ottenuti, lotto, botte; categoria dal `BottlingRun` |
| DDT, per ogni lotto | T9 | `ddt:<id>:run:<id del run>` | Litri, lotto, numero/anno e data del DDT; data = `issued_on` |
| Correzione dell'olio (ADM-1) e movimento `correction` del T0B | nessun codice proprio | aggiorna `batch:*` | `on_tank_movement` **ignora** `milling_load`, `correction`, `opening_balance` e `bottling_unload`, altrimenti le righe si duplicano |
| Giacenza di avvio, `legacy` | nessuna bozza | — | Fanno da base per il controllo della giacenza |

### Decisioni
1. **Campi derivati**: si ricalcolano dalla sorgente a ogni `check` e `confirm`, oltre che negli hook. All'export il controllo `source_unchanged` (blocco) confronta `content_snapshot` con la sorgente.
2. **Batch senza olio**: nessuna bozza T0A/T0B. La crea `on_oil_recorded` (F0-9), oppure `rebuild`.
3. **`operation_date`**:
   - modificabile solo su T0A/T0B, tra la prima pesata e la fine della molitura, con un motivo;
   - sugli altri codici è derivata (400 `field_derived`): la data si corregge alla sorgente (`occurred_on`).
4. **Categoria**:
   - modificabile sui carichi (T0A, T0B, C4);
   - sugli scarichi (T6, TP1, T12, TL) deriva dalla giacenza della botte;
   - TL e T9 la prendono dal `BottlingRun`.
5. **Annullamenti e rettifiche**:
   - una riga inviata si annulla con `action=cancel` e le quantità dell'originale, **non** con kg 0: un'operazione da 0 kg non esiste nel SIAN, e il portale prevede di "cancellare un movimento" (§8.3 p. 59);
   - una rettifica è `action=update` con il numero SIAN dell'originale.
6. **Scadenza di una rettifica**: data locale di creazione + termine; `operation_date` resta quella del fatto (da verificare con l'ICQRF).
7. **Rettifiche di righe inviate**: quattro occhi per default (`sian_rettifica_four_eyes`), coerente con la "doppia verifica" voluta dal titolare.
8. **Esito**:
   - per riga, `accepted` o `rejected` con messaggio;
   - "acquisito con errori" è uno stato del file (F0-7); per riga si tiene solo se l'esito ufficiale lo prevede (non verificato).

### Controlli prima della conferma
I controlli **fissi** sono di integrità e non si configurano; gli altri stanno in `sian_check_policies`.

| Codice | Default | Cosa verifica |
|---|---|---|
| `code_valid` | blocco, fisso | Il codice esiste ed è valido alla data; `needs_code` è risolto |
| `campaign_from_date` | blocco, fisso | Campagna dalla `operation_date` |
| `unit_consistency` | blocco, fisso | Codici dello sfuso: kg e niente litri; T9: litri; TL: entrambi; T0A senza botte |
| `quantity_positive` | blocco, fisso | kg o litri > 0, salvo `cancel` |
| `lot_ddt_linked` | blocco, fisso | Come nella specifica |
| `source_unchanged` | blocco, fisso (all'export) | Lo snapshot coincide con la sorgente |
| `stock_non_negative` | blocco | **Vista del registro**, per (botte, proprietario, categoria):<ul><li>base = giacenza a `sian_registry_start_date`, giacenze di avvio comprese;</li><li>poi le righe `exported`, `accepted*` e `manual`, più quelle della richiesta, in ordine (data, `registration_seq`);</li><li>coglie un T6 confermato mentre il suo T0B è ancora in bozza, che il SIAN scarterebbe.</li></ul> |
| `category_consistent` | blocco | Uno scarico ha la categoria della giacenza che scarica; un cambio richiede T10/O0/T11 |
| `origin_required` | blocco | `origin_code` presente per EVO, vergine e "in attesa" (§7.6 p. 55). DOP/IGP: 13 "atto a divenire" e la denominazione in `origin_specific` |
| `tl_t9_balance` | **blocco** (la specifica diceva avviso) | Σ T9 ≤ litri del TL. ADM-3 già lo impedisce: lo rompono solo dati corrotti o la correzione di un TL |
| `subject_code`, `tank_code`, `pending_correction` | blocco | Come nella specifica |
| `document_required` | blocco per T9; avviso per T6, C4 e T0A | `see_notes` vale solo con le note |
| `older_drafts_pending` | avviso | Bozze più vecchie non inviate per la stessa botte e lo stesso proprietario (ordine cronologico, DM art. 5 c. 4) |
| `chronological_order`, `deadline`, `density_range`, `code_unverified`, `fascicolo`, `establishment_code` | avviso | Come nella specifica |

- **`deadline`**: la presa visione accetta il motivo strutturato `sian_malfunction`, con l'attestazione AGEA (§7.1 p. 53: i malfunzionamenti attestati da AGEA escludono la responsabilità).
- **`fascicolo`**: resta un avviso. Non registrare sarebbe un'omessa registrazione, mentre la L. 9/2013 art. 16 c. 3 sanziona il frantoio che "annota" olive od olio di un produttore senza fascicolo; il messaggio lo dice.
- **Mai un controllo su incassi o documenti fiscali.**

### Export `provisional_csv_v0`
Sono colonne in più rispetto al necessario, così la corrispondenza con OPERREGI sarà 1:1. Il tracciato ufficiale non è verificato.

**`operazioni.csv`**:
- identità della riga: `id_riga`, `revisione`, `numero_registrazione_interno` (`registration_seq`), `azione` (I/M/C), `id_riga_originale`, `numero_operazione_sian_originale`;
- operazione: `data_operazione`, `codice_operazione`, `campagna`, `conto_terzi`;
- soggetto: `cuaa_soggetto`, `codice_soggetto_sian`, `denominazione_soggetto`, `committente` (vuoto, §8.14);
- botti e lotto: `codice_recipiente`, `codice_recipiente_destinazione`, `lotto`;
- quantità: `kg_olive`, `kg_olio_carico`, `kg_olio_scarico`, `litri_carico`, `litri_scarico`, `kg_perdite_cali` (p. 73);
- olio: `categoria_inizio`, `categoria_fine`, `origine_macroarea`, `origine_specifica`, `biologico_in_conversione`, `estratto_a_freddo`, `prima_spremitura_a_freddo`, `dop_igp`;
- documento e note: `tipo_documento`, `numero_documento` ("vedasi note" per `see_notes`), `data_documento`, `note`, `motivo_rettifica`.

Gli altri file:
- `soggetti.csv` aggiunge `tipo_soggetto` e `provincia`;
- `recipienti.csv` ha **`capacita_kg`** al posto dei litri, più `tipo`.

Le righe sono ordinate per (data, `registration_seq`).

**Per l'adattatore ufficiale**:
- la guida mostra nomi di file come `<CUAA>_<AAAAMMGG>_<NNNNN>_OPERREGI.txt` (p. 102): la regola di privacy sui nomi dei file deve ammettere l'identificativo **del frantoio**, mai quello di un cliente;
- l'esito arriva entro 180 minuti (§10.3 p. 103).

### Scadenze
- `due_date` = data dell'operazione + `stock.registration_days(operation_date)`: riusa quella funzione, che gestisce già `sian_no_broadband` (7 giorni, circolare ICQRF 8818/2011, §7.3 p. 54).
- D+6 è nei termini, "giorni festivi compresi" (§7.1).
- Il DAO a 3 giorni è annunciato ma non in vigore: sarà una nuova versione della soglia.
- Il ritardo si misura su `uploaded_at`: una riga caricata in attesa d'esito non è scaduta; diventa `late` se `uploaded_at` è dopo `due_date`.

### Criteri in più
- **P15**: T0A di 48,00 kg con molenda di 4,80 kg nella botte M1 → T0A di 48,00 senza botte e C4 di 4,80 su M1.
- **P16**: consegna T0B con molenda e ritiro → esattamente un T6 per la molenda, un T6 per il ritiro e un C4. Nessuna riga per `milling_load` o `correction`.
- **P17**: righe T6/C4 esportate, poi consegna annullata → righe `action=cancel` con i kg originali.
- **P18**: un T6 confermato mentre il suo T0B è in bozza:
  - confermato da solo → blocco `stock_non_negative`;
  - confermato insieme al T0B → passa.
- **P19**:
  - perdita di olio del frantoio → SP;
  - perdita di olio di terzi → TP1.
- **P20** (corretto, §5):
  - travaso di olio di terzi in una botte con olio DOP → T11 sull'olio DOP, poi T12;
  - olio del frantoio in una botte DOP di un cliente → T11, poi M1;
  - olio DOP del frantoio → N, poi M1.
- **P21**: T0A completata senza olio, poi olio registrato → la T0A ha i kg.
- **P22**: batch senza olio con una bozza, la partita torna in coda → 200, nessun ProtectedError.
- **P23**: con `sian_no_broadband`, `due_date` = D+7.
- **P24**:
  - il CSV ha `origine_macroarea` "1" e `azione` "I";
  - un annullamento ha "C" e il numero SIAN originale.

## 3. ADM-6: nocciolino

### Regole
- **Sottoprodotto** (D.Lgs. 152/2006 art. 184-bis c. 1): devono valere tutte e quattro le condizioni:
  - origine da un processo che non ha come scopo primario quel prodotto;
  - utilizzo certo;
  - uso diretto senza trattamenti diversi dalla normale pratica industriale;
  - utilizzo legale.

  Il DM 264/2016 indica come provarle (scheda tecnica, dichiarazione di conformità, elenco facoltativo in Camera di commercio). Articoli e allegati non sono verificati.
- **Combustibile**: deve rientrare tra le biomasse dell'allegato X alla parte V (parte II, sezione 4). La voce va verificata con il consulente ambientale; la sansa esausta è una voce distinta.
- **IVA: non verificata.** Non va presunto il 10 % per analogia con la legna, né il 22 % per analogia con il pellet. Dal 1/1/2027 le tabelle passano nel TU IVA (D.Lgs. 10/2026).
- **Documenti di vendita**:
  - fattura alle imprese;
  - documento commerciale dell'RT ai privati (D.Lgs. 127/2015 art. 2), salvo gli esoneri del DPR 696/1996 art. 2 (domanda al commercialista).
- **SIAN**: la guida non ha codici per il nocciolino. La sansa si calcola dalla percentuale dichiarata (§6.2.6 p. 44); per la vendita di sansa "si deve sempre utilizzare" G3/G4 "indipendentemente dall'uso" (p. 74), e G6 copre le differenze (p. 75). La separazione e la vendita del nocciolino potrebbero quindi essere un movimento di sansa (domanda all'ICQRF).

### Decisioni (cambiano la specifica §10)
1. **IVA**:
   - una voce di listino `by_product` **deve** avere la sua `vat_rate`: altrimenti 400 `vat_rate_required`, **senza** ripiego su `DEFAULT_VAT_RATE`, che è l'aliquota dell'olio;
   - la vendita segue `price_list_vat_mode` e salva l'IVA per riga (F0-8);
   - il controllo del contante si fa sul lordo.
2. **Prodotto `unverified`**:
   - risponde 409 `confirmation_required` con il codice `byproduct_unverified`, poi 201 con `acknowledge`;
   - la politica `byproduct_unverified_sale` (default `confirm`) ammette `warn` o `block` (409 `product_unverified`);
   - la classificazione la fanno solo gli ADMINS, con una nota che rimanda alla scheda tecnica o al parere.
3. **Fattura senza cliente**: 400 `customer_required_for_invoice`.
4. **Ambito di `kind`**:
   - solo sottoprodotti solidi che non sono rifiuti;
   - la UI dice che non serve per sansa e acque di vegetazione, che hanno i loro codici SIAN (G\*/TG\*) e, per lo spandimento, la comunicazione al sindaco almeno 30 giorni prima (L. 574/1996, norme regionali).
5. **Frazionamento**: per un cliente noto, avviso `cash_split_suspect` sulle vendite in contanti nella finestra (D.Lgs. 231/2007 art. 49, "anche frazionato").
6. **Riepilogo periodico**: dei kg di nocciolino venduti, per un'eventuale registrazione manuale G\* se l'ICQRF lo richiede.

**Si rifiuta**:
- `product_is_waste`;
- `stock_negative`;
- `cash_limit`;
- `price_missing`;
- `vat_rate_required`;
- `customer_required_for_invoice`;
- `fiscal_document_required` (con la politica `require`);
- `product_unverified` (solo con la politica `block`).

**Solo avviso**:
- `byproduct_unverified` (con la politica `confirm`);
- `SALE_WITHOUT_DOCUMENT`;
- `cash_split_suspect`.

### Criteri in più
- **P09**: voce `NOC20` senza `vat_rate` → 400 `vat_rate_required`.
- **P10**: fattura senza cliente → 400.
- **P11**: prodotto `unverified`:
  - → 409 `byproduct_unverified`;
  - con `acknowledge` → 201;
  - con la politica `block` → 409.
- **P12**: modalità `included` e aliquota del 22 % sulla riga (un esempio, non un'aliquota verificata) → 10 sacchi a 4,0000 = 40,00 lordi, con aliquota e IVA salvate sulla riga.

## 4. Domande da aggiungere agli elenchi

### ICQRF / AGEA
1. Olio di terzi confezionato e restituito a privati:
   - TL o TL1?
   - Basta l'etichetta col lotto?
   - Serve il cartello se l'olio esce lo stesso giorno?
2. Un TL di olio "in attesa di classificazione" è ammesso, o prima serve il T10?
3. Rottura o perdita di confezionato di terzi: con quale codice e in quale unità? TP1 in litri con il lotto?
4. Rettifiche di operazioni inviate:
   - modifica, oppure annullamento e nuovo inserimento?
   - con quale data?
   - entro quale termine dalla scoperta?
5. Documento giustificativo del T0A: il DDT del cliente, la ricevuta di conferimento o nessuno?
6. T11 o T16 per un cambio di origine nella stessa botte; T12 quando cambia solo il biologico.
7. Nocciolino:
   - è un movimento di sansa (G3, G6 o G9)?
   - con un denocciolatore cambia la percentuale di sansa dichiarata?
8. Tracciato S-AGE-ABAA-C3-11002 (AGEA/SIAN):
   - semantica di modifica e annullamento in OPERREGI e numero di operazione;
   - esito per riga;
   - capacità di ANAGSILO in kg;
   - nome del file con il CUAA;
   - lunghezza dei campi, in particolare il lotto.
9. Elenco dei codici SIAN di categoria e di origine (sul portale l'EVO compare come "2 - OLIO EXTRAVERGINE DI OLIVA", p. 97).

### Commercialista
1. DDT:
   - numerazione per anno;
   - numero di copie;
   - dicitura della causale (lavorazione o deposito);
   - se serve un DDT anche per le restituzioni T0A (DPR 441/1997 art. 1 c. 5 lett. b).
2. Nocciolino:
   - aliquota IVA (tabella A; TU IVA dal 2027);
   - regime se il frantoio è un'impresa agricola (art. 2135 c.c., art. 34);
   - certificazione verso i privati (DPR 696/1996 art. 2).
3. Sansa e nocciolino lasciati al frantoio nel conto terzi: fanno parte del corrispettivo, come una permuta simile alla molenda, con effetti IVA?

### Consulente ambientale
1. Le condizioni del 184-bis e i documenti del DM 264/2016 (scheda tecnica, dichiarazione di conformità, elenco in Camera di commercio).
2. La voce dell'allegato X alla parte V per la combustione nelle stufe domestiche.

### Titolare
1. Va bene un formato del lotto con l'anno obbligatorio? È il default di questa ondata.
2. L'ufficio etichetta le confezioni (TL) o no (TL1)? Chi stampa le etichette? Il default di questa ondata è TL.
3. Nelle condizioni del servizio, di chi sono la sansa e il nocciolino della molitura conto terzi?
4. Va emesso un DDT anche per le restituzioni T0A? In questa ondata non c'è.
5. La vendita di nocciolino a privati anonimi va fatta solo con il documento commerciale?

## 5. Revisione dell'implementazione (25/11/2026) e correzioni

L'agente `esperto-frantoio` ha confrontato il codice (`668d542`) con questo parere e con la guida. Le correzioni sono nel giro di correzione dell'ondata F.

### Correzione di questo parere
**T16 e M2 sono vietati per l'olio DOP/IGP.** La guida (§11.2 pp. 104-105) li elenca tra i "codici operazioni non utilizzabili per la gestione degli oli DOP/IGP", insieme a TL1, TL2 e SS.
- Per togliere un olio dal circuito DOP si usa N per il frantoio (p. 104) e T11 per i terzi (p. 80).
- Un travaso che mescola olio DOP/IGP con altro olio diventa quindi due righe:
  - un cambio di origine sull'olio DOP;
  - poi il travaso T12/M1.
- T16 e M2 restano solo per un cambio di macro-area, che oggi non si verifica.
- Sono corretti sopra la tabella degli eventi e il criterio P20.

### Aggiunte decise dalla revisione
- **Classificazione dell'olio.**
  - **Nuovo fatto**: `classification:<id>` (modello `OilClassification`). Genera:
    - T10 per i terzi e O0 per il frantoio, da "in attesa di classificazione" (guida §8.13.8 p. 80, §8.11.4 pp. 69-70);
    - T11 o O1 per un declassamento.
  - **Perché serve**: senza, il TL di un olio extra vergine da una botte T0B "in attesa" sarebbe bloccato.
  - **Riga manuale**: è ammessa anche senza fatto per T10, O0, T11, O1 e Z.
- **Scadenza di un reinserimento.** Un `insert` dopo uno scarto ha scadenza data dell'operazione + termine. "Creazione + termine" vale solo per le rettifiche (`update`, `cancel`) di righe registrate (guida §7.1 p. 53).
- **Campi DOP/IGP** (guida p. 105):
  - data e ora di raccolta;
  - data e ora di molitura;
  - annata;
  - serie dei collarini;
  - capacità della confezione;
  - data e numero del certificato.

  Il controllo `dop_fields_required` è per ora un **avviso**, in attesa della risposta del titolare sull'imbottigliamento DOP.
- **Un solo vocabolario delle categorie** (`oilmill/oil_categories.py`):
  - le categorie sono extra vergine, vergine, lampante e in attesa di classificazione, con le diciture della guida;
  - olio di oliva e olio di sansa non escono da una molitura conto terzi;
  - un TL di olio "in attesa" chiede una conferma.
- **Lotti DOP/IGP**:
  - origine 13 "atto a divenire", con la denominazione;
  - TL1 vietato;
  - TL2 registrato con un'azione "etichettato il…".
- **Registro**:
  - **Valori di fine operazione**: biologico, origine e origine specifica.
  - **Molenda**: data del documento uguale al giorno del movimento per T6 e C4 con "vedasi note". Il segnaposto "da indicare" della fattura non supera il controllo del documento.
  - **SP e TP1**: si esportano come scarico.

### Domande nuove
**ICQRF / AGEA**
1. Mescolando olio DOP con olio non DOP nel conto terzi, vanno bene T11 e poi T12?
2. Quali campi DOP di p. 105 valgono per T0A/T0B, TL e T9?
3. Il C4 della molenda deve indicare il fornitore, cioè il conferente?
4. Olio biologico mescolato con olio convenzionale nella botte di arrivo:
   - basta il biologico di fine sul T12?
   - oppure serve un T11/O1 proprio?

**Commercialista**
1. L'indirizzo del destinatario è obbligatorio nel DDT (C.M. 225/E/1996)?
2. Nella nota del T6 della molenda va citata l'autofattura o la fattura del cliente?

**Titolare**
1. Si confeziona olio DOP/IGP? Se sì, come si gestiscono i collarini?
2. Chi classifica l'olio (analisi), e quando?
