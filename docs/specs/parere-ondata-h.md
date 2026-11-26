# Parere di dominio per l'ondata H, prima dell'implementazione

> **Decisioni dell'orchestratore per l'ondata H** (26/11/2026), in attesa del titolare:
> - Valgono i default proposti qui sotto.
> - Ordine: H0 da sole (backend e frontend in parallelo); poi WH-P, WH-B ed WH-E in parallelo; poi WH-C (dopo WH-P) e WH-R (dopo WH-E).
> - WH-I (impianti) è facoltativo: si fa per ultimo, in sola lettura, se il resto dell'ondata è chiuso.
> - Le migrazioni partono dalla `0110`, con gli intervalli del §8.

> **Default proposti per l'ondata H** (26/11/2026). Li confermano l'orchestratore e poi il titolare; finché non rispondono valgono questi:
> - **Conto proprio**:
>   - una partita conto proprio appartiene al frantoio (cliente nullo) e contiene le olive di **un solo fornitore** (`per_supplier`). Le partite cumulative restano configurabili;
>   - molitura registrata con **B3**;
>   - un **A1 per pesata**;
>   - senza contratto scritto si chiede una conferma, mai un blocco;
>   - la vendita di sfuso "in attesa di classificazione" è bloccata.
> - **Cooperativa**: spenta (`cooperative_mode=off`). Quando è accesa, la fattura del conferimento la emette la cooperativa per conto del socio.
> - **Prenotazione**: spenta di default. Quando è accesa, si conferma con la verifica del contatto (codice via SMS o email); senza canale, la conferma l'ufficio.
> - **Etichette**: nessun testo di legge seminato. Le diciture obbligatorie le inserisce il titolare con il consulente, `verified=False`; la TMC di default è di 18 mesi come prassi, non come limite.
> - **Banco**: RT con l'adattatore `manual` esistente; S0 settimanale per lotto.
> - **Impianti**: pacchetto facoltativo, sola lettura.
> - **Migrazioni**: si parte dalla `0110`.

- **Autore e data**: agente `esperto-frantoio`, 26/11/2026.
- **Codice letto**: `main` @ 6878818.
  - `apps/backend/oilmill/models.py`:
    - `Customer`, `QueueTicket`, `MillingBatch`, `StorageTank`, `TankMovement`;
    - `PriceListItem`, `AppConfiguration`, `AdminPolicy`, `RegulatoryThreshold`;
    - `PublicLink`, `CustomerNotification`, `OilSettlement`, `CustomerCampaignProfile`;
    - `FiscalDocument`, `Payment`, `PaymentAllocation`;
    - `PackagingFormat`, `BottlingRun`, `DeliveryNote`, `SianOperationCode`, `SianOperation`;
    - `ByProductSale`, `ProcessingLine`, `ProtectedFile`, `MillingTemperatureReading`;
    - `EInvoice`, `EInvoiceLine`, `TaxLegalReference`.
  - `services/sian/sources.py` (tabella delle chiavi), `services/einvoicing/rt.py`, `services/portal.py`, `services/queue.py`, l'indice delle funzioni di `services/bottling.py`.
  - `permissions.py`, `migrations/0082_adm4_seed_operation_codes.py`, `migrations/0085_sian_fix_seed_code_o0.py`.
  - In `docs/`: `ROADMAP.md`, `piano-ripresa.md`, `specs/parere-ondata-g.md`, `specs/amministrazione-parere-ondata-f.md`, `specs/amministrazione-sian.md`, `specs/fase-2-pagamenti-e-limiti.md`.
- **Migrazioni**: lineari fino alla `0109`; la prossima è la `0110`.
- **Legenda**:
  - **(da verificare)**: serve un consulente;
  - **non verificato**: in questa sessione non ho trovato o non ho potuto leggere la fonte. Non blocca mai: resta un avviso o un dato configurabile.

## Fonti lette in questa sessione (consultate il 26/11/2026)

| Fonte | Cosa ho verificato |
|---|---|
| Guida SIAN registro olio v6 (S-AGE-ABAA-C3-11001, 02/11/2015): https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a | <ul><li>§7.1-§7.7, pp. 53-57: termini, S0 settimanale, lotto, origine, "in attesa di classificazione";</li><li>§8.4-§8.11.8, pp. 61-73: codici AP, A1-A16, B0-B3, C0-C10, M1-M4, F, N, O0, O1, C9, L, L1, L2, X, S0-S10, SP, SS, Q;</li><li>§8.13.11-§8.14.1, pp. 81-83: T6, T9, TP1, TG*, cessione dell'olio di terzi al frantoio, triangolazioni;</li><li>§11, pp. 104-106: DOP/IGP, codici vietati, campi, ora di presa in carico.</li></ul> |
| DM MASAF 18/9/2024, "Modalità di registrazione … delle consegne delle olive da olio ai frantoi oleari da parte dei commercianti di olive" (GU n. 226 del 26/9/2024, codice 24A05005). Copia consultata (stampa da gazzettaufficiale.it del 27/9/2024): https://saappianmonitorprod001.blob.core.windows.net/documentiprod/Decreti/5748.pdf | <ul><li>Premesse: L. 206/2023 art. 9 c. 1.</li><li>Art. 1: sei ore.</li><li>Art. 3: si applica dal 1/7/2025.</li><li>Allegato 1: codici, orario nelle note, arrotondamento, coacervo.</li></ul> |
| DPR 633/72 art. 34, testo in vigore dal 12/8/2018 al 31/12/2026: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art34!vig=2026-11-26 | cc. 1, 2 lett. c), 4, 6, 7, 8, 11 |
| DPR 633/72 art. 6, testo in vigore dal 30/6/2021 al 31/12/2026: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art6!vig=2026-11-26 | <ul><li>cc. 1-4.</li><li>Nessuna regola sui conferimenti alle cooperative: quella è nell'art. 34 c. 7.</li></ul> |
| DPR 633/72 art. 22, testo in vigore dal 30/6/2019 al 31/12/2026: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art22!vig=2026-11-26 | <ul><li>c. 1, alinea: la fattura è obbligatoria solo se il cliente la chiede "non oltre il momento di effettuazione dell'operazione".</li><li>Nn. 1 e 4.</li></ul> |
| TU IVA, D.Lgs. 10/2026, art. 133 "Regime speciale per i produttori agricoli": https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art133 | <ul><li>cc. 1-10.</li><li>Corrispondenza: il vecchio c. 6 diventa c. 5, il c. 7 diventa c. 6, l'opzione del c. 11 diventa c. 9.</li><li>Rinvii agli artt. 72 (fattura) e 88 (registrazione).</li></ul> |
| DPR 601/1973 art. 12, testo in vigore dal 1/1/2001 al 31/12/2026: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1973-09-29;601~art12!vig=2026-11-26 | <ul><li>Deducibilità delle somme ripartite tra i soci come restituzione di parte del prezzo o maggiore compenso per i conferimenti.</li><li>Possono essere imputate a incremento delle quote.</li><li>Abrogato dal D.Lgs. 117/2026 dal 1/1/2027.</li></ul> |
| TU imposte sui redditi, D.Lgs. 19/6/2026 n. 117 (GU n. 152 del 3/7/2026, SO n. 26; in vigore dal 4/7/2026): https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-06-19;117 | <ul><li>Artt. 263 (riserve), 264 (rivalutazione delle quote), 265 (fondi mutualistici).</li><li>Art. **266 "Somme attribuite ai soci"**: deriva dall'art. 12 DPR 601/1973 e dall'art. 6 c. 2 DL 63/2002.</li></ul> |
| D.Lgs. 198/2021: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2021-11-08;198~art1 (e ~art2, ~art3, ~art4) | <ul><li>Art. 1, dal 14/6/2023: cc. 2-4.</li><li>Art. 2, dal 16/5/2024: lett. a), b), i), m).</li><li>Art. 3, dal 14/7/2024: cc. 1-4.</li><li>Art. 4, dal 11/8/2023: cc. 1-3 e 5-bis, lett. g).</li></ul> |
| L. 9/2013 art. 1, testo dal 23/7/2016: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2013-01-14;9~art1 | cc. 1-5 sull'origine in etichetta |
| L. 9/2013 art. 7, testo dal 23/7/2016: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2013-01-14;9~art7 | <ul><li>cc. 1-4.</li><li>**Nessun termine massimo** della TMC nel testo vigente.</li></ul> |
| D.Lgs. 152/2006 art. 219 c. 5, testo dal 16/6/2023: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2006-04-03;152~art219!vig=2026-11-26 | Etichettatura ambientale degli imballaggi, dal 1/1/2023 (c. 5.2) |
| D.Lgs. 127/2015 art. 2, testo dal 18/12/2025 al 31/12/2026: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2015-08-05;127~art2!vig=2026-11-26 | <ul><li>cc. 1, 3 e 5, più 6-ter (dodici giorni).</li><li>c. 3: POS sempre collegato, dal 1/1/2026 (L. 207/2024 art. 1 c. 77, nota di Normattiva).</li></ul> |
| AdE, collegamento POS-RT: https://www.agenziaentrate.gov.it/portale/collegamento-pos-rt | <ul><li>Provvedimento del 31/10/2025 attuativo della L. 207/2024 art. 1 cc. 74 e 77: "memorizzazione puntuale e trasmissione aggregata dei dati dei pagamenti elettronici".</li><li>Manuale aggiornato il 29/4/2026, FAQ del 25/3/2026.</li></ul> |
| AdE, Guida alla compilazione delle fatture elettroniche v1.10: https://www.agenziaentrate.gov.it/portale/documents/d/guest/guida_compilazione-fe-esterometro-v1-10_aprile_2025 | <ul><li>Indice (pp. 3-4).</li><li>pp. 40-42: "ALI-COMP" con la percentuale di compensazione in `RiferimentoNumero`, "NO-COMP", "OCC34BIS".</li></ul> |

**Non letti o illeggibili (marcati nel testo)**:
- **EUR-Lex** non ha restituito testo per tutta la sessione, in HTML, PDF ed ELI. Restano quindi non riletti:
  - Reg. delegato (UE) 2022/2104, salvo le parti verificate nell'ondata G il 25/11: art. 2, art. 5 par. 3, artt. 10-11, allegato I tabella A;
  - Reg. (UE) 2026/2358, che WG-Q usa per i limiti: se modifichi anche l'etichettatura è da riscontrare;
  - Reg. (UE) 1169/2011, Reg. (UE) 2018/848 (biologico), Reg. (UE) 2024/1143 (DOP/IGP), Reg. (UE) 2016/679 (GDPR).
- **Codice civile**, artt. 2421, 2512-2514, 2525, 2528, 2532-2533 e 2545-sexies: Normattiva restituisce solo l'indice del codice.
- **Corrispettivi**:
  - DM 7/12/2016 sul contenuto del documento commerciale;
  - specifiche tecniche RT ("Tipi dati per i corrispettivi");
  - il testo del provvedimento AdE del 31/10/2025 e la guida POS-RT;
  - le pagine AdE sui corrispettivi: URL in 404.
- **Altre norme**: D.Lgs. 228/2001 art. 1 c. 2; D.Lgs. 198/2021 art. 10 (sanzioni); L. 59/1992; D.Lgs. 196/2003 art. 130; linee guida del Garante sui cookie (10/6/2021).
- **Integrazione impianti**: norme Industria 4.0 e Transizione 5.0; D.Lgs. 138/2024 (NIS2).

**Correzioni ai documenti esistenti**:
1. **ROADMAP §3, riga "Commercianti di olive", e §4 Fase 5 ("acquisto olive con la regola delle 6 ore")**: il DM 18/9/2024 vincola i **commercianti di olive**, non il frantoio.
   - Il frantoio "anche qualora venda le olive" non è un commerciante (guida p. 66).
   - Per il frantoio la regola è solo un controllo sui fornitori che sono commercianti (§1.2 punto 4).
   - Il DM si applica dal 1/7/2025.
2. **Limite della TMC**: l'art. 7 della L. 9/2013 in vigore (dal 23/7/2016) fissa solo la dicitura e chi stabilisce la data. **Non c'è un termine massimo**: un limite di 18 mesi non ha fonte nel testo vigente e non va implementato come blocco.
3. **Deduzione dei ristorni**: l'art. 12 DPR 601/1973 vale fino al 31/12/2026. Dal 1/1/2027 la regola è l'**art. 266 del TU imposte sui redditi (D.Lgs. 117/2026)**. Va aggiunta a `TaxLegalReference` (§2.3).
4. **[fase-2-pagamenti-e-limiti.md](specs/fase-2-pagamenti-e-limiti.md) §1.3**: i termini di pagamento del D.Lgs. 198/2021 ora sono **verificati** (art. 4: 30 o 60 giorni, interessi maggiorati di 4 punti).
5. **L. 9/2013 art. 1** rinvia all'art. 4 del DM 10/11/2009 e all'art. 4 del Reg. 29/2012, abrogato dal Reg. 2022/2104: il rinvio va letto sul regolamento nuovo **(da verificare)**.
6. **Punto aperto dell'ondata G "il confezionamento non memorizza il flag a freddo"** ([piano-ripresa.md](piano-ripresa.md) §6): è un prerequisito delle etichette, lo chiude WH-E (§4.2).

---

## 0. Richieste alle fondamenta (H0, da sole e prima dei pacchetti)

| # | Richiesta | Perché |
|---|---|---|
| H0-1 | `QueueTicket.account`: `third_party` (default, `db_default`) oppure `own`. `QueueTicket.customer` diventa nullable.<ul><li>Vincolo: `(account='third_party' AND customer IS NOT NULL) OR (account='own' AND customer IS NULL)`.</li><li>La reverse si rifiuta se esistono partite `own`.</li><li>Guardia unica `services.partita.is_third_party(ticket)`.</li><li>Consegna e molenda, addebiti, crediti, portale, ricevuta con PIN, avvisi e fascicolo per cliente rispondono 409 `own_partita_not_supported` su una partita `own`.</li></ul> | Nel conto proprio e nella cooperativa che acquisisce le olive, olive e olio sono del frantoio (guida p. 63, "conferimento"). L'invariante "partita = un solo cliente" resta per il conto terzi |
| H0-2 | `Weighing.account` (`third_party` o `own`, con `db_default`) e `Weighing.trader_acquired_at` (DateTime, null) | L'A1 nasce alla pesata, entro 6 giorni dalla consegna, prima della molitura. L'ora di acquisto del commerciante serve per le 6 ore (DM 18/9/2024) |
| H0-3 | Nuovo `OliveIntake`, solo lo schema; il servizio è di WH-P, WH-C lo usa.<ul><li>OneToOne con `Weighing`, PROTECT.</li><li>`kind`: `purchase`, `contribution` (conferimento del socio), `own_harvest` (olive proprie, AP).</li><li>`supplier` (Customer, null solo per `own_harvest`), `contract` (null).</li><li>`kg` e `received_at`, copiati dalla pesata; `price_status`: `open`, `priced`, `approved`.</li><li>Importi e storno.</li></ul> | Acquisto, conferimento e olive proprie hanno lo stesso effetto nel registro (carico di olive del frantoio, A1/AP) e gli stessi prezzi |
| H0-4 | `MillingBatch.SIAN_MODE_CHOICES` aggiunge `own`, con la botte obbligatoria (vincolo come `t0b`). `TankMovement.KIND_CHOICES` aggiunge:<ul><li>`own_milling_load` (B1/B2/B3);</li><li>`purchase_load` (C0/C1/C2);</li><li>`sold_to_mill_unload` (T6 o T0A dell'olio del cliente comprato dal frantoio);</li><li>`sale_unload` (S1/S2/S3/S5);</li><li>`site_transfer_out` (S4);</li><li>`self_use_unload` (S8), `other_use_unload` (S7);</li><li>`customer_return_load` (C7), `supplier_return_unload` (S10);</li><li>`surplus` (SS: oggi il codice c'è ma nessun movimento lo genera).</li></ul>`StorageTank.reserved_for`: `any` (default), `own`, `third_party` | La proprietà dell'olio resta `owner` nullo = frantoio. Ogni codice nasce da un fatto, come nelle ondate F e G |
| H0-5 | Data migration dei codici. Tutti `verified=False`, `valid_from` 2014-01-01 come la `0082`, fonte "Guida v6 §… p. …":<ul><li>**olive, unità kg, `requires_tank=False`**: AP, A1, A2, A3, A7, A8 (§8.6.1 p. 62); B0, B1, B2, B3 (§8.6.2-§8.6.4 pp. 63-64); A9, A10, A11, A12 (§8.9 p. 66); A13, A14, A15 (§8.10 p. 67); A16 (§8.8 p. 65);</li><li>**olio**: C0, C1, C2, C3, C5, C7, C10 (kg, botte) e C8 (litri, lotto) (§8.11.1 pp. 67-68); C9 (§8.11.5 p. 70); X (kg e litri, categoria finale, §8.11.6 p. 71); F (kg, categoria finale, p. 69); Q (kg, p. 73);</li><li>**uscite**: S1-S5, S7, S8, S10 (kg); S0, S6, S9 (litri e lotto) (§8.11.7 pp. 71-72);</li><li>**disattivati** (`valid_to` uguale a `valid_from`): M3 e M4, che non sono operazioni del frantoio.</li></ul>`SianOperation`:<ul><li>`principal_customer` FK null: il "committente" delle triangolazioni, §8.14.1 p. 83;</li><li>`DOCUMENT_TYPE_CHOICES` aggiunge `receipt`, ricevuta di pesata o di acquisto del frantoio (**da verificare**, Q-H-ICQRF-2).</li></ul>Nuove chiavi di bozza (§1.4): `intake:<id>`, `intake_day:<supplier>:<aaaammgg>`, `batch:<id>:B3`, `batch:<id>:B0`, `batch:<id>:B2`, `sale:<id>`, `retail:<run id>:<aaaa-Wss>`, `fg_movement:<id>` | Guida §8.6-§8.11. La `0082` aveva seminato solo L, L1, L2, C4, M1, M2, N, O1, SP, SS e Z del conto proprio |
| H0-6 | `RegulatoryThreshold.UNIT_CHOICES` aggiunge `HOURS`, `MONTHS` e `MM`. Si seminano:<ul><li>`OLIVE_TRADER_DELIVERY_HOURS` = 6 `HOURS`, dal 2025-07-01 (DM 18/9/2024 art. 1 c. 2 e art. 3);</li><li>`AGRI_PAYMENT_DAYS_PERISHABLE` = 30 e `AGRI_PAYMENT_DAYS_NON_PERISHABLE` = 60, `DAYS`, dal 2023-08-11, la data della versione letta (D.Lgs. 198/2021 art. 4 c. 1);</li><li>`AGRI_LATE_PAYMENT_EXTRA_POINTS` = 4 `PERCENT` (art. 4 c. 2);</li><li>`AGRI_CONTRACT_MIN_MONTHS` = 12 `MONTHS`, dal 2024-07-14 (art. 3 c. 4);</li><li>`LABEL_ORIGIN_MIN_X_HEIGHT_MM` = 1,20 `MM`, dal 2016-07-23 (L. 9/2013 art. 1 c. 2);</li><li>`AGRI_COMPENSATION_OLIVES`, `PERCENT`, **senza valore**, come `AGRI_COMPENSATION_OLIVE_OIL` di WG-F.</li></ul> | Valori di legge verificati, con fonte e data. La percentuale di compensazione è **non verificata** (decreto MEF non letto) |
| H0-7 | Nuove sezioni di `AdminPolicy`: `own_account`, `cooperative`, `booking`, `labels`, `retail`, `plant` (campi nei §1-§6). `ROLE_FIELDS` aggiunge `retail_void_roles` e `supplier_payment_void_roles` | Ogni pacchetto possiede la sua sezione |
| H0-8 | Capability:<ul><li>STAFF: `purchases.write`, `supplier_payments.write`, `labels.write`, `labels.print`, `retail.sell`, `plant.read`;</li><li>ADMINS: `purchases.prices` (contratti, prezzi, approvazione della valorizzazione), `cooperative.members` (libro soci), `cooperative.settlement`, `plant.devices`;</li><li>`booking.manage` STAFF con lettura TABLET; `booking.checkin` STAFF più TABLET;</li><li>le politiche delle sezioni nuove: ADMINS.</li></ul>Ambito di dispositivo `plant` | `permissions.py` e `capabilities.js` |
| H0-9 | `ProtectedFile.KIND_CHOICES` aggiunge `contract`, `member_document` e `purchase_document` | Contratti firmati, domande di ammissione, delibere, fatture dei fornitori: contengono dati personali |
| H0-10 | Nuovo `ProductArticle`, schema di base (WH-E aggiunge i campi dell'etichetta):<ul><li>codice, nome, categoria, `format` FK `PackagingFormat`, `is_active`.</li></ul>`PriceListItem.KIND_CHOICES` aggiunge `finished_product`, con la FK `product_article` | WH-E e WH-R usano lo stesso articolo |
| H0-11 | `BottlingRun.order` e `BottlingRun.owner` diventano nullable, con un vincolo: `owner IS NULL` ⇔ lotto del frantoio. La chiave `run:<id>` resta: con `owner` nullo il codice è L o L1, e L2 per `run:<id>:TL2`. Nuovo `FinishedGoodsMovement` (schema):<ul><li>lotto, formato, unità, litri, `kind`, direzione, istante;</li><li>riferimento al DDT, alla vendita al banco o allo storno.</li></ul> | Il confezionamento conto proprio (guida §8.11.6) e il magazzino del prodotto finito sono usati sia da WH-E sia da WH-R |
| H0-12 | `SupplierPayment` (schema; il servizio è di WH-P):<ul><li>controparte, data, importo, metodo (come `Payment`, senza `oil`), riferimento;</li><li>storno con `void_kind`.</li></ul>`SupplierPaymentAllocation` verso `OliveIntake`, acquisti di olio e liquidazioni dei soci | Pagamenti in uscita di WH-P e WH-C, con lo stesso limite del contante (D.Lgs. 231/2007 art. 49, verificato nell'ondata E: "anche quando è lui a pagare") |
| H0-13 | `TaxLegalReference`, nuovi concetti (§2.3): `agri_special_regime`, `coop_as_producer`, `coop_transfer_effectuation`, `coop_invoice_on_behalf`, `self_invoice_registration`, `retail_invoice_on_request`, `coop_ristorni_deduction` | TU IVA e TU imposte sui redditi dal 1/1/2027 |
| H0-14 | `services/countries.py`: gli Stati UE (27, fonte europa.eu, **da riscontrare** all'implementazione) e la funzione `counterparty_area(customer)` → `it`, `eu`, `extra_eu` (da `country_code`) | Sceglie A1/A2/A3, C0/C1/C2, S1/S2/S3 e G3/G4. San Marino e Città del Vaticano sono extra UE |

---

## 1. CONTO PROPRIO (pacchetto WH-P)

### 1.1 Contesto normativo

| Norma | Articolo | Contenuto | Stato |
|---|---|---|---|
| Guida v6 §8.6.1, pp. 62-63 | — | AP "carico di olive proprie", solo da oliveti condotti dalla ditta titolare del frantoio. A1, A2 e A3 per le olive da ditta italiana, comunitaria ed extracomunitaria. A7 da un altro stabilimento della stessa impresa o di terzi; A8 reso di olive da clienti | verificato |
| | p. 63 | A1 si usa per le olive "acquistate, cedute o conferite da ditta italiana … successivamente lavorate per conto proprio". Ammette una **registrazione riepilogativa giornaliera** per olivicoltore, con i riferimenti ai documenti d'acquisto ("da 001 a 022" oppure "011/012/016") | verificato |
| | p. 62 | Si registrano solo le olive destinate alla molitura o alla vendita, non le olive da mensa. Le olive proprie e acquistate destinate all'autoconsumo non obbligano al registro | verificato |
| Guida v6 §8.6.2-§8.6.4, pp. 63-64 | — | B0 scarico giornaliero delle olive avviate alla molitura; B1 produzione di olio vergine classificato; B2 "in attesa di classificazione"; B3 olive e olio insieme, che "presuppone un carico di olive" con A1, A2, A3 o AP. **B3 è obbligatorio per l'olio "atto a divenire DOP/IGP"**: B0, B1 e B2 lì non sono attivi | verificato |
| Guida v6 §8.7-§8.9, pp. 65-66 | — | <ul><li>Commercianti di olive: A4, A5, A6.</li><li>**I frantoi, anche se vendono olive, non sono commercianti**.</li><li>A9 e A10 per la vendita o lo scarico verso ditte, anche verso il frantoio di terzi; A11 verso un deposito proprio; A12 per l'autoconsumo o per le olive non destinate all'olio.</li></ul> | verificato |
| Guida v6 §8.10, p. 67 | — | A13 perdite, A14 superi, A15 reso al fornitore | verificato |
| Guida v6 §8.11.1, pp. 67-68 | — | <ul><li>C0, C1, C2: acquisto da ditta italiana, comunitaria, extracomunitaria.</li><li>C3: da lavorazione o deposito presso terzi.</li><li>C4: molenda, riservato ai frantoi.</li><li>C5: da un altro stabilimento della stessa impresa.</li><li>C7: reso di sfuso; C8: reso di confezionato, con "vedi note" se manca il documento commerciale.</li><li>C10: lampante da recupero.</li></ul> | verificato |
| Guida v6 §8.11.7, pp. 71-73 | — | <ul><li>S0 consumatore finale; S1, S2, S3 vendita a ditte; S4 altro stabilimento proprio; S5 deposito di terzi.</li><li>S6 omaggio di confezionato; S7 altri usi interni (non è un'uscita); S8 autoconsumo; S9 verso i punti vendita aziendali; S10 reso al fornitore.</li><li>SP e SS, Q per le morchie.</li></ul> | verificato |
| Guida v6 §8.13.13, p. 82 | — | **Olio di terzi ceduto al frantoio**:<ol><li>scarico al proprietario con T3 o T0A se ceduto subito dopo la lavorazione, con T6 se sosta in un recipiente;</li><li>carico con **C0**, oppure C4 per la molenda.</li></ol>Sul T6: "vedasi note", la data dell'operazione, la nota "scarico di olio dal conto terzi per acquisto diretto del frantoio" con il riferimento alla fattura d'acquisto | verificato |
| Guida v6 §8.14.1, p. 83 | — | Triangolazioni del conto proprio: "committente" = chi compra (o vende); "fornitore/destinatario" = chi riceve (o consegna) la merce | verificato |
| Guida v6 §11.2, pp. 104-106 | — | Codici vietati per il DOP/IGP: A2, A3, A5, A6, A10, A14, B0, B1, B2, C2, SS, L1, L2, M2, T1-T4, T16, T19, T22, T30, TL1, TL2. C9 certifica l'olio. Con AP e A1 l'"ora di presa in carico" va nelle note, se il disciplinare limita il tempo tra presa in carico e molitura | verificato |
| Guida v6 §7.6-§7.7, pp. 55-57 | — | L'origine si indica anche per le olive. L'origine di uno sfuso introdotto si sceglie secondo l'olio della botte di destinazione (esempio p. 56). "In attesa di classificazione" vale solo per l'olio **non ancora posto in commercio** | verificato |
| DM 18/9/2024 (GU 226 del 26/9/2024), dal 1/7/2025 | art. 1 c. 2; allegato 1 | <ul><li>Consegne del commerciante al frantoio e annotazioni entro **6 ore** dalla consegna delle olive al commerciante da parte degli olivicoltori.</li><li>Orario nelle "Note", **arrotondato all'ora successiva**.</li><li>Coacervo di più acquisizioni: conta la prima.</li><li>Codici: A4, A5, A6, A9, A10, T1, T18, T19, Z.</li></ul> | verificato |
| DPR 633/72 art. 6 | c. 1, c. 4 | Cessione di beni mobili effettuata alla consegna o spedizione; acconti limitatamente all'importo | verificato |
| DPR 633/72 art. 34 (dal 2027 TU art. 133) | c. 1 | Regime speciale con le percentuali di compensazione | verificato |
| | c. 6 (TU c. 5) | Esonerati fino a 7.000 €. Il cessionario emette la fattura "con le modalità e nei termini di cui all'articolo 21" (TU art. 72), alle percentuali di compensazione, ne consegna copia e la registra a parte (art. 25, TU art. 88) | verificato |
| AdE, Guida FE v1.10 | pp. 41-42 | "ALI-COMP" con la percentuale di compensazione, "NO-COMP" e "OCC34BIS" nelle fatture dell'impresa agricola in regime speciale | verificato |
| D.Lgs. 198/2021 | art. 1 cc. 2-3 | Si applica alle cessioni di prodotti agricoli e alimentari "indipendentemente dal fatturato". Non si applica ai contratti diretti con i consumatori | verificato |
| | art. 2 lett. i) e m) | "Fornitore": qualsiasi produttore agricolo o persona fisica o giuridica che vende. "Deperibili": possono diventare inadatti alla vendita "entro 30 giorni dalla raccolta, produzione o trasformazione" | verificato |
| | art. 3 cc. 2-4 | <ul><li>Contratto "mediante atto scritto stipulato prima della consegna", con durata, quantità e caratteristiche, prezzo ("fisso o determinabile sulla base di criteri stabiliti nel contratto"), consegna e pagamento.</li><li>DDT, fatture e ordini sono equipollenti **solo con un accordo quadro**.</li><li>Durata di almeno 12 mesi, salvo una deroga motivata (anche per stagionalità); altrimenti "si considera comunque pari a dodici mesi".</li></ul> | verificato |
| | art. 4 cc. 1-2 | <ul><li>Pagamento entro 30 giorni (deperibili) o 60 (non deperibili), dalla consegna o dalla data in cui è stabilito l'importo, **la più tarda**.</li><li>Per le consegne periodiche, dalla fine del periodo (al massimo un mese).</li><li>Interessi automatici maggiorati di 4 punti.</li></ul> | verificato |
| | art. 10 | Sanzioni | **non riletto** |
| L. 9/2013 art. 16 c. 3 | — | Sanzione al frantoio che annota olive od olio di un produttore senza fascicolo (ondata E) | verificato nell'ondata E |

### 1.2 Regole operative

1. **Ruolo nel registro**: il frantoio che compra olive resta "frantoio" e usa i codici dei §8.6 e §8.11. Non è un commerciante di olive (p. 66).
2. **Contratti** (`PurchaseContract`):
   - **Campi**:
     - controparte, campagna, oggetto (`olives` o `bulk_oil`, oppure `bulk_oil_sale` quando il frantoio vende: anche lì è un "fornitore", art. 2 lett. i);
     - date di inizio e fine; quantità attesa o massima (kg);
     - caratteristiche: cultivar, biologico, DOP/IGP con denominazione, metodo di raccolta, giorni massimi tra raccolta e consegna;
     - modo del prezzo (punto 3); termini di pagamento e di consegna;
     - file firmato (`ProtectedFile` `contract`); numero `contract:<aaaa>`.
   - **Durata sotto i 12 mesi**: è l'avviso `contract_duration_below_minimum`, con il motivo della deroga obbligatorio. La legge non la rende nulla: la considera di 12 mesi.
   - **Consegna senza contratto o prima della firma**:
     - politica `purchase_contract_required`: `confirm` (default, con motivo), `warn` o `block`;
     - il default non è il blocco perché l'equipollenza dei documenti richiede un accordo quadro, e per l'acquisto "al cancello" va chiesto al consulente **(da verificare)**;
     - è disponibile la stampa del "contratto di cessione" con i campi dell'art. 3 c. 2, da far firmare prima della pesata.
3. **Prezzi** (per contratto, versionati per data):
   - **Modi**:
     - `per_kg_olives`: €/kg di olive, 4 decimali;
     - `per_yield`: €/kg di olive per punto di resa, oppure €/kg di olio × resa;
     - `per_kg_oil`: €/kg di olio ottenuto;
     - `per_quality`: €/kg di olio per categoria proposta dall'analisi (WG-Q), oppure una griglia per fasce di parametri (`QualityGrid`, nessun valore di legge);
     - `to_be_fixed`: prezzo determinabile, con il criterio in testo e la data di fissazione (art. 3 c. 2).
   - **Maggiorazioni contrattuali** (biologico, DOP, cultivar) come righe della griglia.
   - **Resa usata per il prezzo**:
     - quella **industriale della partita**: `oil_kg / olives_kg` del batch, 2 decimali;
     - oppure una resa analitica di laboratorio (`yield_basis=lab`), salvata a parte.
   - **Regola di integrità** (il titolare ha già rifiutato la resa sottostimata):
     - la resa del prezzo non modifica mai `MillingBatch.oil_kg` né la riga B3;
     - una "resa convenzionale" pattuita si salva a parte e mostra l'avviso `price_yield_differs_from_register`.
   - **Partite cumulative**: con `pooled` la resa del singolo fornitore non esiste. `per_yield`, `per_kg_oil` e `per_quality` su un'assunzione cumulativa → 409 `yield_not_individual`.
4. **Acquisto di olive** (WH-P possiede `services/purchases.py`):
   - **Alla convalida di una pesata `own`**: nasce l'`OliveIntake`, con fornitore, contratto, kg netti e provenienza dalla pesata (cultivar, biologico, DOP, data di raccolta, particelle), `received_at` = `occurred_at`, e il documento del fornitore dai campi già esistenti `customer_document_*`.
   - **Fascicolo**: si usa il profilo esistente con la destinazione `sold_to_mill`. Un fornitore senza fascicolo dà `FASCICOLO_REQUIRED` con conferma e motivo (decisione D4 dell'ondata E). Per chi vende non c'è l'esonero dell'autoconsumo.
   - **Commercianti di olive** (`Customer.is_olive_trader`, H0-2):
     - la scadenza è `ceil_ora(trader_acquired_at) + 6 h`; con più acquisizioni conta la prima (allegato 1, punti 2 e 3);
     - una consegna dopo la scadenza dà l'avviso `olive_trader_delivery_late {hours}`; un'ora mancante dà `trader_time_missing`;
     - non si blocca mai: l'obbligo è del commerciante. Vale anche per le partite conto terzi di un commerciante.
   - **Codici**:
     - fornitore `it` → A1, `eu` → A2, `extra_eu` → A3 (H0-14);
     - olive proprie (`own_harvest`, senza controparte) → AP;
     - reso dei clienti → A8 (raro, manuale).
   - **Chiave**:
     - `intake:<id>` per pesata (`a1_aggregation=per_weighing`, default);
     - oppure `intake_day:<supplier>:<aaaammgg>` (`daily_per_supplier`, p. 63), con i numeri delle ricevute nel campo documento ("da 12 a 14", oppure "12/13/15").
   - **Documento dell'A1**: il DDT del fornitore se c'è (`customer_ddt`), altrimenti la ricevuta di pesata del frantoio (`receipt`, **da verificare**, Q-H-ICQRF-2). La fattura o autofattura arriva dopo; il suo riferimento si aggiunge nelle note.
   - **Note DOP**: con una provenienza DOP l'"ora di presa in carico" va nelle note (p. 106).
   - **Giacenza delle olive del frantoio**: è una vista del registro per (origine, biologico, certificazione), come quella dell'olio. Il nuovo controllo `olive_stock_non_negative` (blocco) copre B3, B0, A9-A13 e A15.
5. **Molitura conto proprio**:
   - **Partita** `account=own`, cliente nullo.
     - Con `own_milling_pooling=per_supplier` (default) accetta solo le assunzioni di un fornitore (`own_partita_mixed_supplier`).
     - Con `pooled` ne accetta molte.
     - Biologico e certificazione restano chiavi di gruppo, come oggi.
   - **Al completamento**: `sian_mode=own`, l'olio va in una botte del frantoio (`own_milling_load`, `owner` nullo, botte obbligatoria). Una botte `reserved_for=third_party` dà `tank_reserved_mismatch` (conferma).
   - **Codici** (politica `own_milling_codes`):
     - `b3` (default): una riga `batch:<id>:B3` con olive, olio, botte, categoria (default "in attesa"), origine, biologico, "a freddo" dal batch (WG-Q) e campi DOP;
     - `b0_b1_b2`: `batch:<id>:B0` più `batch:<id>:B2` o `B1`. Con una provenienza DOP il sistema usa comunque B3 (`dop_requires_b3`, p. 64).
   - **Classificazione**: O0 esistente (`classification:<id>`, olio del frantoio).
   - **Sottoprodotti**: sansa e acque seguono WG-S senza cambiamenti, perché la sansa della molitura propria è del frantoio.
   - **Esclusi**: consegna, molenda, addebiti e crediti (H0-1).
6. **Acquisto di olio sfuso** (`OilPurchase`):
   - **Campi**: fornitore, contratto, data e ora, botte, kg, categoria dichiarata, origine, biologico e DOP, DDT e fattura del fornitore, analisi del fornitore (`ProtectedFile`).
   - **Movimento e codice**: `purchase_load` → C0, C1 o C2 per area.
   - **Origine** (p. 56): un'origine diversa da quella della botte di destinazione dà `origin_tank_mismatch`, con una conferma e la designazione proposta (per esempio "3 – Unione Europea").
   - **DOP**: C2 è vietato (fisso).
   - **Categoria**: dichiarata dal fornitore. Una categoria diversa dall'ultima analisi del frantoio sulla stessa botte dà `category_declared_unverified`.
7. **Acquisto dell'olio di un cliente** (generalizza il percorso della molenda in `services/molenda.py`):
   - **Olio in botte (T0B)**: `sold_to_mill_unload` (T6, documento `see_notes`, nota della p. 82 con la fattura o l'autofattura) più `purchase_load` (C0) nella botte di destinazione del frantoio. Può essere la stessa botte, con cambio di proprietario.
   - **Ceduto subito (T0A)**: il T0A di tutto l'olio, come oggi, più il C0 della parte comprata.
   - **Chiavi**: `movement:<id>` per entrambi i movimenti.
   - **Rifiuto**: kg oltre la giacenza del cliente → `stock_negative`.
8. **Documenti fiscali degli acquisti**:
   - **Esonerato** (`agri_exempt`): autofattura art. 34 c. 6 (TU art. 133 c. 5). Estende il percorso `SOURCE_SELF_INVOICE` di WG-F, oggi solo per la molenda: nuove righe `olives_purchase` e `oil_purchase`.
     - TD01, `SoggettoEmittente` CC, serie AF.
     - Aliquota: `AGRI_COMPENSATION_OLIVES` per le olive, `AGRI_COMPENSATION_OLIVE_OIL` per l'olio.
     - Senza percentuale → 409 `compensation_rate_missing`.
     - Termine: art. 21. La consegna è l'effettuazione (art. 6 c. 1), quindi la fattura va emessa entro 12 giorni.
     - Un'autofattura differita mensile (TD24 con CC e le ricevute come documento idoneo) è **(da verificare)**: si offre solo con la politica `self_invoice_deferred` (default `off`).
   - **Regime speciale, ordinario o forfettario**: la fattura la emette il fornitore (passiva). Si registra come `PurchaseDocument`:
     - numero, data, imponibile, IVA, totale, tipo TD indicato, file (`purchase_document`);
     - collegamento alle assunzioni, agli acquisti di olio e ai DDT del fornitore.
     - Il punto di riconciliazione `PURCHASE_DOCUMENT_MISSING` (avviso) si apre il 16 del mese successivo alla consegna più `document_unmatched_grace_days`. Vale per TD01 e TD24 del fornitore.
   - **Privato non imprenditore** (olive del giardino di famiglia): nessun documento IVA, solo una ricevuta interna di acquisto, come per la molenda dei privati. Trattamento ai fini dei redditi **(da verificare)**.
9. **Vendita di olio sfuso** (`BulkOilSale`):
   - **Campi**:
     - acquirente, contratto, data e ora di consegna, righe per botte con kg;
     - categoria (dal registro della botte), origine, biologico e DOP;
     - riferimento all'analisi; prezzo €/kg; aliquota per riga, esplicita e salvata. Il ripiego su `DEFAULT_VAT_RATE` resta solo della molitura (WG-F).
   - **Codici**:
     - `sale_unload` → S1, S2 o S3 per area dell'acquirente;
     - S5 se l'olio va in deposito presso terzi e resta del frantoio;
     - S4 verso un altro stabilimento proprio. Il C5 della sede di arrivo è fuori ambito (multi-sede).
   - **Triangolazione**: con un destinatario diverso dall'acquirente, `principal_customer` = acquirente e la controparte = destinatario (p. 83).
   - **Olio "in attesa"**: non si vende (p. 56). 409 `category_unclassified_sale`; la politica `bulk_sale_unclassified` ammette `confirm`.
   - **Lampante** a una raffineria: ammesso (S1).
   - **DDT** (`DeliveryNote.kind=oil_sale`, righe sfuse):
     - **TD01** entro 12 giorni dalla consegna;
     - **TD24** con i DDT del mese allo stesso acquirente, entro il 15 del mese successivo (WG-F, serie D).
     - La politica `bulk_sale_invoice_mode` (`ask` di default, `td01`, `td24`) suggerisce il tipo.
   - **ALI-COMP**: se il frantoio è in regime speciale (impresa agricola o cooperativa, art. 34 c. 2 lett. c), la riga riporta "ALI-COMP" con la percentuale (pp. 41-42). Lo decide la politica `einvoice_ali_comp`, default `off` **(da verificare)**: regime del frantoio e voce della tabella A.
   - **Incassi**: `PaymentAllocation` riceve `bulk_sale` FK null, con il vincolo "esattamente uno tra `credit` e `bulk_sale`".
10. **Pagamenti ai fornitori** (`SupplierPayment`, H0-12):
    - limite del contante: 409 `cash_limit` come per gli incassi;
    - **scadenza** = 30 giorni (olive, `perishable_olives=true`, default **da verificare**) o 60 (olio), dalla **più tarda** tra la consegna e la data in cui l'importo è stabilito (molitura, analisi o fissazione del prezzo);
    - avvisi `supplier_payment_due_soon` e `supplier_payment_overdue`; gli interessi si indicano soltanto (+4 punti);
    - lo storno è degli ADMINS per default (`supplier_payment_void_roles`).
11. **Valorizzazione delle giacenze** (facoltativa, non di legge): `TankMovement.unit_cost` null sui carichi del frantoio, cioè il prezzo d'acquisto per kg, oppure il costo delle olive diviso per i kg di olio. Alimenta il "margine per partita" della ROADMAP.

### 1.3 Cosa c'è e cosa aggiungere

| Esiste | Manca |
|---|---|
| <ul><li>Pesate con il DDT del cliente.</li><li>Profilo di campagna con `sold_to_mill`.</li><li>Molenda T6 più C4 (`services/molenda.py`).</li><li>Giacenze con `owner` nullo, C4 nella botte del frantoio.</li><li>Codici L, L1, L2, SP, SS, M1, N, O0, O1, Z.</li><li>Autofattura AF della molenda, TD01 e TD24 con DDT.</li><li>`Payment` in entrata, controllo del contante.</li><li>Analisi e categoria proposta (WG-Q).</li><li>Linee e "a freddo".</li></ul> | <ul><li>`PurchaseContract` con `PurchaseContractPrice` e la griglia; `QualityGrid`.</li><li>Servizio di `OliveIntake` e valorizzazione (`price_status`, resa, categoria, prezzo unitario, importo, congelati all'approvazione).</li><li>`OilPurchase`, `BulkOilSale` con le righe, `PurchaseDocument`.</li><li>Servizio di `SupplierPayment`.</li><li>Codici e chiavi di H0-5; controllo `olive_stock_non_negative`.</li><li>`DeliveryNote.kind` `oil_sale`; `EInvoice.SOURCE` `bulk_sale` e `purchase`; righe `oil_sale`, `olives_purchase`, `oil_purchase`.</li><li>`PaymentAllocation.bulk_sale`.</li></ul> |

**Politiche (sezione `own_account`) e default**:

| Politica | Default | Valori |
|---|---|---|
| `own_milling_pooling` | `per_supplier` | `per_supplier`, `pooled` |
| `own_milling_codes` | `b3` | `b3`, `b0_b1_b2` |
| `a1_aggregation` | `per_weighing` | `per_weighing`, `daily_per_supplier` |
| `purchase_contract_required` | `confirm` | `warn`, `confirm`, `block` |
| `perishable_olives` | `true` (30 giorni) | — **(da verificare)** |
| `bulk_sale_unclassified` | `block` | `block`, `confirm` |
| `bulk_sale_invoice_mode` | `ask` | `ask`, `td01`, `td24` |
| `self_invoice_deferred` | `off` | `off`, `on` **(da verificare)** |
| `einvoice_ali_comp` | `off` | `off`, `on` |
| `supplier_payment_due_warning_days` | 5 | 1-60 |

### 1.4 Rifiuti e avvisi

**Si rifiuta (409 o 400)**:

| Codice | Quando |
|---|---|
| `own_partita_not_supported` | Consegna, molenda, addebiti, crediti o portale su una partita `own` (H0-1) |
| `own_partita_account_mismatch` | Pesata conto terzi in una partita `own`, o il contrario |
| `own_partita_mixed_supplier` | Due fornitori nella stessa partita con `per_supplier` |
| `yield_not_individual` | Prezzo a resa o a qualità su una partita cumulativa |
| `yield_missing` / `analysis_missing_for_price` | Approvazione del prezzo senza la resa o senza l'analisi richieste |
| `olive_stock_non_negative` (controllo del registro) | B3, B0, A9-A13 o A15 oltre la giacenza delle olive |
| `dop_code_not_allowed` (fisso) | Un codice della p. 105 su olive od olio DOP/IGP |
| `tank_required` | Olio del frantoio senza botte |
| `category_unclassified_sale` | Vendita di sfuso "in attesa", con la politica `block` |
| `stock_negative` | Vendita o acquisto dal cliente oltre la giacenza |
| `cash_limit` | Pagamento in contanti al fornitore pari o superiore alla soglia |
| `compensation_rate_missing` / `self_invoice_not_exempt` | Come in WG-F |
| `contract_supplier_mismatch` | Contratto di un'altra controparte |
| `price_approved_immutable` | Modifica di una valorizzazione approvata: si storna e si rifà |

**Solo avviso o conferma**:
- contratto e fornitore: `contract_missing` (conferma, per politica), `contract_duration_below_minimum`, `contract_signed_after_delivery`, `contract_quantity_exceeded`;
- commercianti e fascicolo: `olive_trader_delivery_late`, `trader_time_missing`, `FASCICOLO_REQUIRED` (esistente, conferma);
- botti e olio comprato: `origin_tank_mismatch`, `tank_reserved_mismatch`, `category_declared_unverified`;
- prezzo e resa: `price_yield_differs_from_register`, `yield_out_of_range` (contro `expected_yield_percent`);
- pagamenti e documenti: `supplier_payment_due_soon`, `supplier_payment_overdue`, `PURCHASE_DOCUMENT_MISSING`, `vat_rate_unverified`.

### 1.5 Criteri di accettazione

- **P-01**: fornitore italiano `agri_exempt` con fascicolo, pesata netta 1.250,00 kg convalidata alle 10:20:
  - nasce un `OliveIntake` con una bozza A1 `intake:<id>`: `olives_kg` 1.250,00, controparte il fornitore, origine "1", documento `receipt` con il numero della ricevuta;
  - un fornitore spagnolo dà A2, uno tunisino A3;
  - le olive proprie (`own_harvest`) danno AP senza controparte.
- **P-02**: con `daily_per_supplier`, tre pesate dello stesso fornitore nello stesso giorno (400,00, 350,00, 500,00, ricevute 12-14) danno **un** A1 di 1.250,00 con documento "da 12 a 14". Una quarta pesata in concorrenza (`transaction=True`) aggiorna la stessa bozza: nessun duplicato.
- **P-03**: partita `own` di 2.000,00 kg, olio 300,00 kg in P1 → una bozza `batch:<id>:B3` (olive 2.000,00, olio 300,00, botte P1, categoria "in attesa"). Nessuna riga T0A/T0B, nessun credito, nessuna consegna.
- **P-04**: un B3 senza carichi A precedenti nel registro → la conferma è bloccata da `olive_stock_non_negative`; insieme all'A1 passa.
- **P-05**: partita DOP con `b0_b1_b2` → il sistema crea comunque B3 (`dop_requires_b3`). Una riga manuale B0 su olive DOP → `dop_code_not_allowed`.
- **P-06**: 1.000,00 kg di olive, olio 180,00 kg, quindi resa 18,00 %:
  - `per_kg_olives` a 0,8000 €/kg → 800,00 €;
  - `per_yield` a 0,0500 €/kg per punto → 1.000 × 18,00 × 0,0500 = 900,00 €;
  - `per_quality` con EVO 9,5000, vergine 7,0000 e lampante 4,0000 €/kg di olio, e un'analisi che propone vergine → 1.260,00 €.
- **P-07**: `per_yield` su una partita `pooled` → 409 `yield_not_individual`.
- **P-08**: cliente A con 500,00 kg in S1 (T0B), il frantoio ne compra 200,00:
  - → T6 di 200,00 su S1 per A, con documento `see_notes` e la nota della p. 82;
  - → C0 di 200,00 per il frantoio. Con 600,00 kg → 409 `stock_negative`.
  - Su un T0A: il T0A di tutto l'olio più il C0 della parte comprata.
- **P-09**: vendita di 5.000,00 kg di EVO da P1 a una società italiana:
  - → S1 di 5.000,00, DDT `oil_sale`, poi TD24 il 30/11 con il DDT in `DatiDDT`;
  - un acquirente francese → S2;
  - dalla botte P2 "in attesa" → 409 `category_unclassified_sale`.
- **P-10**: autofattura per un esonerato, 1.250,00 kg × 0,8000:
  - → TD01, CC, serie AF, aliquota `AGRI_COMPENSATION_OLIVES`, copia al produttore;
  - senza percentuale → 409 `compensation_rate_missing`.
- **P-11**: pagamento in contanti al fornitore di 5.000,00 → 409 `cash_limit`; di 4.999,99 → 201.
- **P-12**: olive consegnate il 3/11, prezzo stabilito alla molitura del 5/11 → scadenza 5/12; il 6/12 → `supplier_payment_overdue`.
- **P-13**: contratto firmato il 4/11, consegna del 3/11 → avviso `contract_signed_after_delivery`. Contratto dal 1/10/2026 al 31/1/2027 senza motivo di deroga → 400 `derogation_reason_required`; con il motivo "stagionalità" → 201 e avviso `contract_duration_below_minimum`.
- **P-14**: commerciante, acquisto dall'olivicoltore alle 08:10 (arrotondato alle 09:00):
  - consegna alle 15:00 → nessun avviso;
  - alle 15:30 → `olive_trader_delivery_late {hours: 6.5}`;
  - due acquisizioni (08:10 e 11:00) → conta la prima.
- **P-15**: acquisto di sfuso spagnolo (origine "2", Spagna) in una botte di miscela UE → 409 `confirmation_required` con `origin_tank_mismatch` e la proposta "3". Con conferma: C1, origine "3".
- **P-16**: privacy. Audit `purchase.*` e websocket con id, kg, codici e importi, mai il nome o il CF del fornitore. I contratti si scaricano solo come STAFF, con `no-store`.
- **P-17**: storno di un'assunzione con l'A1 esportato → riga `action=cancel` con i kg originali (meccanismo esistente). Con un B3 già confermato su quella giacenza → 409 `intake_in_use`.

### 1.6 Domande

- **ICQRF e AGEA**:
  - Q-H-ICQRF-1: A1 anche per le olive di un olivicoltore privato senza "ditta"?
  - Q-H-ICQRF-2: documento giustificativo dell'A1 quando la fattura o l'autofattura arriva dopo: la ricevuta di pesata del frantoio va bene?
  - Q-H-ICQRF-3: B3 per partita, oppure B0 "giornaliero" per le molture cumulative?
  - Q-H-ICQRF-4: olio del cliente comprato dal frantoio nella stessa botte: T6 più C0 senza travaso?
  - Q-H-ICQRF-5: il frantoio deve annotare nelle proprie note l'ora di acquisto del commerciante?
- **Commercialista**:
  - percentuali di compensazione di olive e olio;
  - regime del frantoio (RF04 o ordinario, da riscontrare sulla tabella `FiscalRegimeCode` di WG-F) e uso di ALI-COMP;
  - autofattura per consegna o differita mensile (TD24 con CC e le ricevute);
  - acquisti da privati non imprenditori;
  - aliquota dell'olio venduto sfuso.
- **Consulente sul D.Lgs. 198/2021**:
  - le olive da molire sono "deperibili"?
  - la forma scritta nell'acquisto al cancello;
  - le sanzioni (art. 10).
- **Titolare**:
  - compra olive (da chi: olivicoltori, commercianti, società) e con quale prezzo (a kg, a resa, a qualità)?
  - molisce per fornitore o in modo cumulativo?
  - compra o vende sfuso, verso chi e con quali origini?

---

## 2. COOPERATIVA (pacchetto WH-C)

### 2.1 Contesto normativo

| Norma | Contenuto | Stato |
|---|---|---|
| Guida v6 p. 63 | "Conferimento" = cessione delle olive al frantoio cooperativo "che ne acquisisce la piena titolarità": le lavora come proprie e vende l'olio a proprio nome. Nel registro è **A1**, poi B3 o B0+B1/B2. Se invece la cooperativa molisce per il socio, che riprende l'olio, è conto terzi (T0A/T0B) | verificato |
| DPR 633/72 art. 34 c. 2 lett. c) (TU art. 133 c. 2 lett. c) | Sono produttori agricoli "le cooperative e loro consorzi di cui all'articolo 1, comma 2, del decreto legislativo 18 maggio 2001, n. 228" che cedono beni prodotti prevalentemente dai soci | verificato |
| art. 34 c. 1 | Ai passaggi verso gli enti del c. 2 lett. c) che applicano il regime speciale si applicano le aliquote pari alle percentuali di compensazione | verificato |
| art. 34 c. 7 (TU art. 133 c. 6) | I passaggi ai soci "si considerano effettuati all'atto del versamento del prezzo ai produttori agricoli soci". L'obbligo di fattura "può essere adempiuto dagli enti stessi per conto dei produttori agricoli conferenti", con copia al socio | verificato |
| art. 34 c. 11 (TU art. 133 c. 9) | Chi opta per l'ordinario esce dal regime speciale, ma la fattura per conto del socio resta possibile | verificato |
| art. 34 c. 6 (TU art. 133 c. 5) | Socio esonerato: la fattura la emette la cooperativa, che compra | verificato |
| DPR 601/1973 art. 12 (fino al 31/12/2026) | Le cooperative deducono le somme ripartite tra i soci come restituzione di parte del prezzo dei beni e servizi acquistati o come maggiore compenso per i conferimenti; "possono essere imputate ad incremento delle quote sociali" | verificato |
| **TU imposte sui redditi (D.Lgs. 117/2026) art. 266** (applicazione dal 1/1/2027: l'art. 12 cessa il 31/12/2026; la data di efficacia del TU va **riscontrata**) | <ul><li>c. 1: la stessa deduzione.</li><li>c. 2: le somme imputate al capitale non concorrono al reddito del socio, né al valore della produzione netta.</li><li>c. 2: per i soci persone fisiche, ritenuta facoltativa del **12,50 %** a titolo d'imposta su delibera assembleare, esclusi gli imprenditori dell'art. 74 c. 1 e i titolari di partecipazioni qualificate; versamento entro il 16 del mese dopo il trimestre della delibera.</li></ul> | verificato |
| TU imposte sui redditi art. 264 | Aumento gratuito del capitale con utili, oltre i limiti dell'art. 2525 c.c., nei limiti della variazione ISTAT | verificato |
| c.c. art. 2545-sexies | Ristorni in proporzione a quantità e qualità degli scambi mutualistici; criteri nello statuto; indicazione separata in bilancio; assegnazione anche con aumento del capitale | **non riletto** |
| c.c. artt. 2512-2513 | Prevalenza: per le cooperative agricole, prodotti conferiti dai soci oltre il 50 % per quantità o valore | **non riletto** |
| c.c. artt. 2421, 2525, 2528, 2532-2533 | Libro soci, valore delle quote, ammissione, recesso, esclusione | **non riletti** |
| D.Lgs. 198/2021 art. 4 lett. g) | Il divieto sul rifiuto di confermare per iscritto non vale per i prodotti "consegnati da un socio alla propria organizzazione di produttori o ad una cooperativa della quale sia socio", se lo statuto ha effetti analoghi. **Per i termini di pagamento (c. 1) non c'è alcuna eccezione per le cooperative** | verificato |
| D.Lgs. 228/2001 art. 1 c. 2 | Cooperative di imprenditori agricoli | **non riletto** |

### 2.2 Regole operative

1. **Due modi per una consegna del socio**:
   - **`service`**: conto terzi a prezzo socio. Esiste già: `Customer.is_member` e i prezzi del listino.
   - **`contribution`**: conferimento. È un `OliveIntake` `kind=contribution` in una partita `own` (H0-1, H0-3), con A1 e B3 come nel §1.2.
   - **Default** per socio e per campagna: la politica `member_delivery_default` (`contribution`), modificabile sulla singola pesata.
   - **Non socio**: un conferimento di un non socio → 409 `not_a_member`; si registra come acquisto.
2. **Libro soci** (`Member`, OneToOne `Customer`):
   - **Campi**:
     - numero di socio, unico e mai riusato (`numbering.allocate("member")`);
     - categoria (`cooperator`; `investor` per i sovventori, L. 59/1992 **non riletta**);
     - domanda e delibera di ammissione (date, file `member_document`);
     - quote sottoscritte e valore nominale; stato (`active`, `withdrawn`, `excluded`, `deceased`), data e causa dell'uscita.
   - **Movimenti delle quote** (`MemberShareMovement`, immutabili, storno con motivo): sottoscrizione, versamento, rimborso, ristorno a capitale, rivalutazione (art. 264).
   - **Vincoli dello statuto**: valore nominale, minimo e massimo nella sezione `cooperative`. Nessun valore di legge seminato (art. 2525 non riletto): fuori dai limiti è l'avviso `share_value_out_of_statute`.
   - **Coerenza con `Customer.is_member`**: lo scrive solo il servizio. Un socio attivo ha `is_member=true`; all'uscita `false`, dalla data dell'uscita.
   - **Privacy**: dati personali ed economici. Libro soci solo ADMINS (`cooperative.members`); mai nel portale, negli eventi o nell'audit.
3. **Impegni di conferimento** (`MemberCommitment`, per campagna): ettari, kg attesi, obbligo dello statuto (`all_production` o `quota`). Uno scostamento a fine campagna dà l'avviso `commitment_shortfall`.
4. **Liquidazione** (`SettlementPlan` per campagna):
   - **Comparti** (`SettlementPool`): categoria × biologico × certificazione. Un conferimento biologico in un comparto convenzionale → conferma `pool_mismatch`.
   - **Metodi**: `per_kg_olives`, `per_yield` (resa della partita del socio: serve `per_supplier`), `per_quality` (coefficiente da `QualityGrid` sull'analisi, WG-Q), `points` (kg × coefficienti).
   - **Prezzo di liquidazione**: lo delibera l'organo della cooperativa e si inserisce. Il software può simularlo dai ricavi e dai costi registrati, ma non lo calcola come dato contabile.
   - **Acconti** (`MemberAdvance`):
     - importo per kg o forfettario a una data;
     - si pagano con `SupplierPayment` (H0-12);
     - oltre `advance_max_ratio` del valore stimato (default 0,80) → conferma `advance_exceeds_estimate`.
   - **Saldo**: valore − acconti. Un saldo negativo dà l'avviso `negative_balance` e un conguaglio a debito del socio.
   - **Approvazione**: il piano si **approva** (ADMINS). Dopo è immutabile (`settlement_approved_immutable`); una correzione è un piano di rettifica.
   - **Prospetto per socio**: PDF con kg, resa, qualità, prezzo del comparto, lordo, acconti, ristorni, netto, IVA e riferimenti delle fatture.
5. **IVA dei conferimenti** (art. 34 c. 7, TU art. 133 c. 6):
   - **Effettuazione**: ogni **versamento** al socio (acconto, saldo, ristorno come maggior compenso) è un'operazione effettuata per quell'importo.
   - **Fattura per conto del socio** (`member_invoice_mode=cooperative_issues`, default). Si genera una bozza `EInvoice` `source=member_settlement` alla registrazione del pagamento:
     - TD01, `SoggettoEmittente` CC, cedente il socio, cessionario la cooperativa;
     - serie propria, per esempio `AS` **(da verificare)**;
     - termine: 12 giorni dal versamento **(da verificare)**.
   - **Aliquota**:
     - socio esonerato (c. 6), o socio in regime speciale verso una cooperativa in regime speciale (c. 1): la percentuale di compensazione;
     - socio in ordinario: l'aliquota propria del prodotto (non verificata).
     - Senza il dato → 409 `compensation_rate_missing`.
   - **TD01 o TD02** per l'acconto di liquidazione: **(da verificare)**. Il default è TD01, perché per il c. 7 il versamento è l'effettuazione.
   - **Socio che fattura da sé** (`member_issues`): la cooperativa registra il `PurchaseDocument` del socio. Con un pagamento senza fattura passati i 12 giorni → `MEMBER_INVOICE_MISSING` (avviso).
6. **Ristorni** (`Ristorno` e `RistornoAllocation`):
   - **Delibera**: data della delibera assembleare, importo totale, base di riparto (`value` o `kg` dei conferimenti; per i soci del servizio il valore dei servizi acquistati).
   - **Forma**: contanti o capitale, con le percentuali; il riparto è per socio.
   - **Vincoli**: la somma assegnata non supera la delibera (`ristorno_exceeds_resolution`). I criteri dello statuto sono **non riletti** (art. 2545-sexies): la base resta una scelta dell'utente con la nota dello statuto.
   - **Imposte dirette**: deduzione art. 12 DPR 601/1973, dal 2027 art. 266. Ritenuta facoltativa del 12,50 % solo sulla parte a capitale e solo per i soci persone fisiche non imprenditori (art. 266 c. 2): politica `ristorno_withholding` (default `off`).
   - **IVA** **(da verificare)**:
     - al conferente: maggior compenso, quindi una fattura per conto del socio al pagamento (c. 7);
     - al socio del servizio: riduzione del prezzo, quindi una nota di variazione (TD04, art. 26).
     - Il sistema propone lo schema e mostra l'avviso `ristorno_vat_unverified`.
7. **Prevalenza mutualistica**:
   - **Rapporto annuo**: kg o valore conferiti dai soci / totale dei prodotti acquisiti (conferimenti + acquisti da non soci). Per la cooperativa di servizi: ricavi dai soci / ricavi totali.
   - **Avviso** `prevalence_below_threshold` sotto `prevalence_warning_ratio` (default 0,50). L'art. 2513 non è riletto: è solo informativo.
8. **SIAN**:
   - **Conferimento**: un A1 per socio, con il CUAA del socio, poi B3 e le vendite S. Il fascicolo serve sempre (ondata E, R1: il socio che conferisce non produce olio per autoconsumo).
   - **Servizio**: T0A/T0B come oggi.

### 2.3 Riferimenti normativi stampati (`TaxLegalReference`, H0-13)

| Concetto | Fino al 31/12/2026 | Dal 1/1/2027 |
|---|---|---|
| `agri_special_regime` | art. 34 c. 1 DPR 633/72 | art. 133 c. 1 D.Lgs. 10/2026 (verificato) |
| `coop_as_producer` | art. 34 c. 2 lett. c) | art. 133 c. 2 lett. c) (verificato) |
| `coop_transfer_effectuation` / `coop_invoice_on_behalf` | art. 34 c. 7 | art. 133 c. 6 (verificato) |
| `agri_exemption` (esiste) | art. 34 c. 6 | art. 133 c. 5 (verificato) |
| `self_invoice_registration` | art. 25 | art. 88 (dal testo dell'art. 133 c. 5, verificato) |
| `retail_invoice_on_request` | art. 22 | art. 81 (mappatura dell'ondata E, **non riletta**) |
| `coop_ristorni_deduction` | art. 12 DPR 601/1973 | art. 266 D.Lgs. 117/2026 (verificato) |

### 2.4 Rifiuti e avvisi

**Si rifiuta**:
- soci e conferimenti: `not_a_member`, `member_not_active`, `member_number_taken`;
- piani di liquidazione: `settlement_approved_immutable`, `pool_category_mismatch` (comparto EVO con conferimenti classificati lampante, senza conferma);
- ristorni: `ristorno_exceeds_resolution`, `ristorno_member_not_eligible` (socio non attivo nell'esercizio);
- pagamenti e fatture: `cash_limit`, `compensation_rate_missing`, `yield_not_individual`.

**Solo avviso o conferma**:
- statuto, impegni e prevalenza: `share_value_out_of_statute`, `commitment_shortfall`, `prevalence_below_threshold`;
- liquidazione e pagamenti: `advance_exceeds_estimate`, `negative_balance`, `pool_mismatch`, `MEMBER_INVOICE_MISSING`, `member_payment_terms_198`;
- fiscale e fascicolo: `ristorno_vat_unverified`, `FASCICOLO_REQUIRED`.

`member_payment_terms_198`: una liquidazione oltre i 30 o 60 giorni dalla consegna, mentre l'applicazione dell'art. 4 ai conferimenti è **(da verificare)**.

### 2.5 Criteri di accettazione

- **C-01**: con `cooperative_mode=on`:
  - una pesata del socio S1 (2.000,00 kg) diventa `contribution` → A1 con il CUAA di S1;
  - con il socio uscito il 1/11 e la pesata del 5/11 → 409 `member_not_active`;
  - un non socio → 409 `not_a_member`.
- **C-02**: `per_quality`, comparto EVO a 8,0000 €/kg di olio, resa del socio 17,50 % → 350,00 kg di olio; griglia con acidità ≤ 0,50 → 1,00, 0,51-0,80 → 0,95:
  - un'analisi con acidità 0,30 → 2.800,00 €;
  - con 0,60 → 2.660,00 €.
- **C-03**: acconti di 1.500,00 il 15/12 e di 500,00 il 15/2, saldo 800,00 → ogni versamento genera una bozza TD01 CC per conto del socio, per quell'importo, alla percentuale di compensazione configurata. Senza percentuale → 409.
- **C-04**: piano approvato, poi un cambio di prezzo → 409 `settlement_approved_immutable`; una rettifica crea un piano di rettifica con le sole differenze.
- **C-05**: ristorno deliberato di 40.000,00 € in base al valore:
  - il socio S1 ha 2.800,00 su 280.000,00 → 400,00;
  - con il 50 % a capitale: 200,00 come quota (`MemberShareMovement` `ristorno_capital`) e 200,00 in pagamento;
  - una somma oltre i 40.000,00 → 409.
- **C-06**: prevalenza con soci a 450.000 kg e acquisti da non soci a 550.000 kg → 45,0 % e avviso. Con 600.000 e 400.000 → 60,0 %, nessun avviso.
- **C-07**: un saldo negativo di 120,00 → avviso `negative_balance` e nessuna fattura negativa automatica: la gestione del conguaglio è **(da verificare)**.
- **C-08**: il libro soci si legge solo come ADMINS (403 per l'ufficio). Il prospetto PDF è `no-store`; l'audit `cooperative.*` ha id, importi e numero di socio, mai il nome.
- **C-09**: socio in servizio (`service`) → T0A al prezzo socio esistente, nessun A1 e nessuna liquidazione.
- **C-10**: data del documento: 31/12/2026 → "art. 34, c. 7, DPR 633/72"; 2/1/2027 → "art. 133, c. 6, D.Lgs. 10/2026". La nota del ristorno riporta "art. 12 DPR 601/1973" fino al 31/12/2026 e "art. 266 D.Lgs. 117/2026" dopo.

### 2.6 Domande

- **Commercialista**:
  1. Regime IVA della cooperativa (speciale o ordinario) e ALI-COMP.
  2. Fattura per conto del socio (art. 34 c. 7): TD01 o TD02 per gli acconti, CC, serie, termine dal versamento.
  3. Ristorni: IVA come maggior compenso o come variazione; ritenuta del 12,50 %; documento al socio.
  4. Saldo negativo del socio.
  5. Rimborso e rivalutazione delle quote.
- **Consulente sul D.Lgs. 198/2021**: i termini di 30 o 60 giorni valgono per i conferimenti dei soci, liquidati a fine campagna?
- **ICQRF**: il conferimento con prezzo da determinare si registra come A1 alla consegna?
- **Titolare**:
  - il frantoio è una cooperativa?
  - lo statuto: quote, obbligo di conferimento, metodo di liquidazione, calendario degli acconti, base dei ristorni;
  - quale significato ha il campo legacy `Customer.conferitore`.

---

## 3. PRENOTAZIONE ONLINE (pacchetto WH-B)

### 3.1 Contesto normativo

| Norma | Contenuto | Stato |
|---|---|---|
| Reg. (UE) 2016/679 | <ul><li>Art. 5: minimizzazione e limitazione della conservazione.</li><li>Art. 6 par. 1 lett. b): misure precontrattuali su richiesta dell'interessato, che è la base della prenotazione.</li><li>Art. 6 par. 1 lett. a): consenso, solo per il marketing.</li><li>Art. 7: consenso distinguibile e revocabile.</li><li>Artt. 12-13: informativa.</li><li>Art. 25: protezione fin dalla progettazione.</li><li>Art. 32: sicurezza.</li></ul> | **non riletto** (EUR-Lex vuoto; sul sito del Garante solo l'indice) |
| D.Lgs. 196/2003 art. 130; linee guida del Garante sui cookie (10/6/2021) | Comunicazioni indesiderate; con soli cookie tecnici non serve il banner | **non riletti** |
| L. 9/2013 art. 16 c. 3 | Il fascicolo serve prima della molitura (ondata E) | verificato nell'ondata E |
| Codice del consumo, informativa precontrattuale dei contratti a distanza | Se una prenotazione senza pagamento sia un contratto a distanza | **(da verificare)** |

Non esiste una norma di settore sulla prenotazione: capienza e regole sono scelte del frantoio.

### 3.2 Regole operative

1. **Calendario per linea** (`BookingCalendar`, FK `ProcessingLine`):
   - giorni e orari, durata dello slot (default 60 min);
   - capacità dello slot in kg = `capacity_t_per_8h × 1000 / 8 × ore dello slot × booking_capacity_ratio` (default 0,80: una quota resta agli arrivi senza prenotazione);
   - chiusure (`BookingClosure`); finestra prenotabile (`booking_window_days` 14); preavviso minimo (`booking_cutoff_hours` 12); kg minimi e massimi.
   - Gli slot si materializzano in `BookingSlot` (linea, inizio, capacità, kg confermati), che è la riga da bloccare.
2. **Prenotazione** (`Booking`):
   - **Stati**: `pending_verification`, `confirmed`, `cancelled_by_customer`, `cancelled_by_mill`, `no_show`, `checked_in`, `converted`.
   - **Dati della prenotazione**: slot, kg stimati, biologico e DOP (una partita non li mescola: l'ufficio ne tiene conto), destinazione dell'olio (`self_use` o `sale`: serve per avvisare in anticipo del fascicolo).
   - **Contatto**: nome come lo scrive la persona, telefono e/o email.
   - **Identificativi**: un codice breve per l'ufficio, per esempio `PR-7K3Q`, cercabile solo dallo STAFF; il **token di gestione** di 22 caratteri casuali, di cui si salva solo lo SHA-256.
   - **Privacy**: la versione dell'informativa (`PrivacyNotice`, versionata).
   - Nessun CF, P.IVA o CUAA nel flusso pubblico: li raccoglie l'ufficio al check-in.
3. **Conferma** (politica `booking_confirmation`):
   - **`verify_contact`** (default se un canale SMS o email è attivo):
     - codice di 6 cifre, valido 10 minuti, 5 tentativi;
     - si salva solo l'hash, come il PIN;
     - poi `confirmed`, se lo slot ha ancora capacità.
   - **`manual`** (default senza canali): conferma l'ufficio.
   - **`auto`**: solo su scelta del titolare.
4. **Annullamento**:
   - il cliente annulla dal link fino a `booking_cancel_cutoff_hours` (6) prima; l'ufficio sempre, con motivo;
   - `no_show` d'ufficio dopo la fine dello slot più 2 ore;
   - oltre `booking_no_show_limit` (2) assenze nella campagna con lo stesso contatto, la conferma passa a `manual`;
   - il contatto si confronta tramite **HMAC con il segreto del server**, mai in chiaro nei log.
5. **Collegamento con la coda**:
   - al check-in (tablet o ufficio, `booking.checkin`) si associa il cliente, esistente o nuovo;
   - alla creazione della partita, `QueueTicket.booking` (OneToOne, null) e lo stato `converted`;
   - priorità di coda: politica `booking_queue_priority`, `none` (default: l'ordine resta quello d'arrivo) oppure `slot_order`;
   - lo schermo pubblico non cambia: nomi mascherati, nessun dato della prenotazione.
6. **Capienza** (invariante della concorrenza):
   - la conferma prende `select_for_update` sul `BookingSlot` e verifica Σ kg confermati + kg ≤ capacità × `booking_overbooking_ratio` (1,00);
   - l'ufficio può superarla con un motivo (`slot_overbooked`).
7. **Endpoint pubblici** (`views/booking.py`, allow-list in `public_payloads`):
   - `GET public/booking/availability/?line=&from=&to=` → per slot solo `available`, `limited` o `full`: nessun conteggio di altri clienti;
   - `POST public/booking/`, con un throttle per IP (per esempio 10 all'ora) e per contatto HMAC (3 prenotazioni attive) → risponde con codice breve, link di gestione e contatto mascherato ("+39 *** *** 12");
   - la risposta è identica che il contatto sia già noto o no: niente enumerazione;
   - `POST public/booking/<token>/verify/`, `GET public/booking/<token>/` (stato, slot, linea, kg, nome mascherato; dopo la conversione lo stato della partita come sullo schermo pubblico), `POST public/booking/<token>/cancel/`;
   - mai `AllowAny` con controlli nei metodi: una classe di permesso dedicata al token, come `PortalKeyRequired`.
8. **Avvisi**:
   - eventi `booking_confirmed`, `booking_reminder` (il giorno prima), `booking_cancelled`, con i modelli esistenti;
   - sono messaggi di servizio, sulla base del contratto (**da verificare** con il consulente privacy), mai marketing;
   - `CustomerNotification.ticket` diventa nullable con una FK `booking`, e il vincolo "esattamente uno dei due" (solo WH-B tocca quel modello).
9. **Conservazione**:
   - le prenotazioni non convertite si anonimizzano `booking_retention_days` (90) dopo lo slot: contatto e nome cancellati, restano stato e kg per le statistiche;
   - quelle convertite cancellano il contatto quando è collegato a un `Customer`.

### 3.3 Cosa c'è e cosa aggiungere

| Esiste | Manca |
|---|---|
| <ul><li>`PublicLink` con token casuale, PIN e lockout.</li><li>Throttle pubblici, `public_payloads`.</li><li>Modelli degli avvisi e consensi per canale.</li><li>`ProcessingLine.capacity_t_per_8h`, `AppConfiguration.milling_capacity`, ETA della coda.</li></ul> | <ul><li>`BookingCalendar`, `BookingClosure`, `BookingSlot`, `Booking`, `PrivacyNotice`, `BookingVerification`.</li><li>`QueueTicket.booking`; `CustomerNotification.booking`.</li><li>Endpoint pubblici e STAFF; pagina pubblica EUI.</li><li>Task di anonimizzazione e di `no_show`.</li></ul> |

### 3.4 Rifiuti e avvisi

**Si rifiuta**:

| Codice | Quando |
|---|---|
| `slot_full` (409) | Capacità superata |
| `slot_closed`, `slot_in_past`, `outside_booking_window`, `booking_cutoff` | Slot non prenotabile |
| `kg_out_of_range` | kg fuori dai limiti configurati |
| `contact_required` / `invalid_contact` | Contatto mancante o non valido |
| `privacy_notice_required` | Informativa non confermata come letta (presa visione, non consenso) |
| `verification_failed` / `verification_locked` (429) | Codice errato o troppi tentativi |
| `booking_cancel_cutoff` / `booking_not_cancellable` | Annullamento fuori tempo, o di una prenotazione già convertita |
| `throttled` (429) | Troppe richieste |
| `booking_disabled` (404) | Funzione spenta |

**Solo avviso**:
- `slot_overbooked`: superamento d'ufficio, con motivo;
- `booking_no_show_history`;
- `fascicolo_may_be_required`: destinazione `sale`;
- `booking_unmatched_customer`: check-in senza un cliente associato.

### 3.5 Criteri di accettazione

- **B-01**: L1 a 8,00 t/8 h, slot di 60 min, rapporto 0,80 → 800 kg per slot. Con 500 kg confermati:
  - una prenotazione di 300 kg → 201;
  - una di 1 kg in più → 409 `slot_full`.
- **B-02**: due `POST` concorrenti per gli ultimi 300 kg (`transaction=True` con `interleave()`) → una 201 e una 409.
- **B-03**: `GET availability` → solo stati per slot. Nessun nome, conteggio, kg altrui o contatto nel payload, con un test che lo verifica su tutte le chiavi.
- **B-04**: la risposta al `POST` con un telefono già noto è identica a quella con un telefono nuovo, a parte il codice e il token.
- **B-05**: codice di verifica errato 5 volte → 429 `verification_locked`; il database contiene solo l'hash del codice e del token.
- **B-06**: annullamento 5 ore prima con un preavviso di 6 → 409 `booking_cancel_cutoff`; l'ufficio annulla con motivo → 200.
- **B-07**: check-in e prima pesata convalidata → la partita ha `booking`, la prenotazione è `converted` e il link pubblico mostra lo stato "in coda" mascherato.
- **B-08**: dopo 90 giorni una prenotazione non convertita ha contatto e nome vuoti; le statistiche contano ancora i kg.
- **B-09**: audit `booking.*` con attore anonimo, id, stato e kg, mai nome o contatto. I websocket solo sul canale staff, con id e stato.
- **B-10**: senza canali attivi `booking_confirmation` vale `manual`, e la prenotazione resta `pending` finché l'ufficio non la conferma.

### 3.6 Domande

- **Consulente privacy**:
  - base giuridica dei messaggi di servizio e del promemoria;
  - testo dell'informativa;
  - conservazione a 90 giorni;
  - conteggio delle assenze tramite HMAC (legittimo interesse);
  - cookie della pagina pubblica, solo tecnici;
  - informativa del codice del consumo per una prenotazione senza pagamento.
- **Titolare**:
  - vuole la prenotazione?
  - linee, orari e durata dello slot; kg minimi e massimi;
  - modo di conferma;
  - fornitore SMS o email;
  - priorità in coda per chi prenota.

---

## 4. PRODOTTO FINITO ED ETICHETTE (pacchetto WH-E)

### 4.1 Contesto normativo

| Norma | Contenuto | Stato |
|---|---|---|
| L. 9/2013 art. 1 | <ul><li>c. 1: l'origine "in modo facilmente visibile e chiaramente leggibile nel campo visivo anteriore", distinta dalle altre indicazioni.</li><li>c. 2: caratteri con "parte mediana … pari o superiore a 1,2 mm" e un contrasto significativo con lo sfondo.</li><li>c. 3: in alternativa, caratteri uguali a quelli della denominazione di vendita, nello stesso campo visivo e con la stessa rilevanza cromatica.</li><li>c. 4: miscele di più Stati, in un punto evidente, mai nascoste o separate.</li></ul> | verificato |
| L. 9/2013 art. 7 | <ul><li>c. 1: "da consumarsi preferibilmente entro il" (con il giorno), altrimenti "entro fine".</li><li>c. 3: la TMC la stabilisce il produttore o il confezionatore "sotto la propria responsabilità" e va preceduta dalla campagna di raccolta se il 100 % viene da quella raccolta.</li><li>c. 2: nei pubblici esercizi, fuori dagli usi di cucina, confezioni etichettate con chiusura che impedisce l'alterazione e un sistema antirabbocco.</li><li>Sanzioni da 2.000 a 8.000 € e da 1.000 a 8.000 €.</li><li>**Nessun termine massimo della TMC.**</li></ul> | verificato |
| D.Lgs. 231/2017 art. 17 | Lotto con la "L", stabilito dal confezionatore (ondata F) | verificato nell'ondata F |
| D.Lgs. 152/2006 art. 219 c. 5 | <ul><li>Tutti gli imballaggi etichettati secondo le norme UNI.</li><li>Natura dei materiali secondo la decisione 97/129/CE.</li><li>Informazione ai consumatori sulle destinazioni finali.</li><li>Obbligo dal 1/1/2023 (c. 5.2).</li><li>Il c. 5 nomina i "produttori": se l'obbligo ricada sul frantoio, che riempie gli imballaggi, è **(da verificare)**.</li></ul> | verificato |
| Guida v6 §7.5 p. 54; §8.11.6 pp. 70-71; p. 81 | <ul><li>Nel registro va solo il lotto dell'etichetta.</li><li>Confezionato fino a 5 L, o 25 L per la ristorazione.</li><li>L, L1, L2; cartello del confezionato non etichettato.</li><li>X per lo svuotamento.</li></ul> | verificato |
| Reg. 2022/2104 art. 10 lett. a), b), d); art. 11 | "A freddo"; acidità solo insieme a perossidi, cere e UV nello stesso campo visivo; annata solo al 100 % | verificato nell'ondata G |
| Reg. 2022/2104, altri articoli (diciture di categoria, origine, presentazione al consumatore in recipienti fino a 5 L) e Reg. 2026/2358 | — | **non riletti** |
| Reg. (UE) 1169/2011 | Artt. 8-9 (obblighi e informazioni obbligatorie), 13 (1,2 mm e 0,9 mm, campo visivo), 15 (lingua), 23-25 (quantità, TMC, conservazione), 30-35 (dichiarazione nutrizionale), allegato V punto 19 (piccole quantità) | **non riletto** |
| Reg. (UE) 2018/848 artt. 30-33 | Logo biologico UE, codice dell'organismo di controllo, luogo di coltivazione, "in conversione" | **non riletto** |
| Reg. (UE) 2024/1143 | Simboli DOP e IGP | **non riletto** |

### 4.2 Regole operative

1. **Articolo** (`ProductArticle`, H0-10, esteso da WH-E):
   - **Dati del prodotto**: denominazione di vendita, categoria (`evo` o `virgin`; `lampante` vietato come oggi: `category_not_packageable`), formato e capacità nominale, marchio, EAN facoltativo.
   - **Testi**:
     - testo della categoria e dell'origine da `CategoryLabelText` e `OriginLabelText`, **senza testi seminati** (Reg. 2022/2104 non riletto): li inserisce il titolare con il consulente, `verified=False` finché non li conferma, avviso `label_text_unverified`;
     - modalità di conservazione (testo libero).
   - **Responsabile** (art. 8 del 1169 non riletto): `fbo_mode` `mill`, `customer` o `packed_for` ("Confezionato da … per …", **da verificare**).
   - **Dichiarazione nutrizionale**: valori per 100 ml inseriti con la loro base (analisi, calcolo, dati generalmente accettati), oppure un'esenzione dichiarata con motivo (allegato V punto 19, **da verificare**). Mai un default.
   - **Etichetta ambientale** per componente (bottiglia, tappo, etichetta, cartone): codice della decisione 97/129/CE e indicazioni di conferimento, **inseriti dall'utente**.
2. **Dati del lotto** (`BottlingRun`): lotto, TMC, campagna di raccolta, categoria, origine, biologico, certificazione.
   - WH-E aggiunge `cold_extraction` e `first_cold_pressing`, calcolati da `cold_after` della botte al confezionamento. Chiude il punto aperto dell'ondata G.
   - Il lotto del frantoio (`owner` nullo, H0-11) registra L, L1 o L2. Il DOP non ammette L1 né L2 (p. 105).
3. **TMC**:
   - proposta = data del confezionamento + `tmc_default_months` (18, **prassi**, non un limite di legge);
   - oltre `tmc_warning_months` (24) → avviso `tmc_long`; prima della data di confezionamento → 400 `tmc_before_bottling`;
   - stampa "da consumarsi preferibilmente entro il gg/mm/aaaa", oppure "entro fine mm/aaaa" se senza giorno (art. 7 c. 1);
   - "Campagna di raccolta aaaa/aaaa" prima della TMC solo se `harvest_campaign` è valorizzata, cioè lotto al 100 % (art. 7 c. 3).
4. **Diciture facoltative**: tutte bloccano quando i dati interni non le sostengono (sono false dichiarazioni, non dipendono da fonti non lette).
   - "A freddo": solo se il lotto ha il flag. "Prima spremitura" o "estratto" secondo il sistema della linea (WG-Q). Altrimenti 409 `cold_claim_not_supported`.
   - Annata o campagna: solo con `harvest_campaign` valorizzata (`vintage_claim_not_supported`).
   - Acidità: solo insieme a perossidi, cere e K232/K270 di un'analisi del lotto o della botte, nello stesso blocco (`acidity_claim_incomplete`).
   - Termini organolettici: solo con un'analisi con panel. L'allegato II non è verificato: avviso `organoleptic_terms_unverified`.
   - Biologico (logo e codice dell'organismo di controllo inserito dall'utente): solo se `is_organic` (`organic_claim_not_supported`).
   - DOP/IGP: solo se il lotto è certificato, cioè con la C9 registrata, non "atto a divenire" (`dop_claim_not_certified`, guida p. 104); serie dei collarini dai campi DOP.
5. **Leggibilità**:
   - il generatore PDF calcola il corpo minimo dalla metrica del font (x-height dal font, tabella OS/2 `sxHeight`, mai una costante): corpo_pt ≥ `LABEL_ORIGIN_MIN_X_HEIGHT_MM` / (x-height_em × 0,3528). Per esempio, con x-height 0,52 em servono almeno 6,55 pt;
   - l'origine sotto il minimo e non uguale alla denominazione → 409 `origin_text_too_small`, oppure il campo visivo anteriore assente (`origin_not_front`);
   - le altre diciture obbligatorie usano lo stesso minimo come avviso (`text_below_1169_minimum`): l'art. 13 del 1169 non è riletto, quindi non bloccano;
   - il modello ha i pannelli `front` e `back`: denominazione, quantità e origine sul `front`.
6. **Stampa** (`LabelPrint`):
   - dal lotto: unità per formato più `spare`;
   - `LabelTemplate` versionato (dimensioni, foglio A4 o rotolo, campi);
   - snapshot JSON congelato: la ristampa è identica;
   - il cartello TL1/L1 esistente (`sign_pdf`) resta.
7. **Lotti conto terzi** (politica `third_party_label_mode`): `lot_only` (default: lotto, TMC e campagna su un'etichetta adesiva) oppure `full` con `fbo_mode`. Resta la domanda dell'ondata F all'ICQRF.
8. **Magazzino del prodotto finito** (`FinishedGoodsMovement`, H0-11; WH-E possiede `services/finished_goods.py`):
   - **Movimenti per lotto e formato**:
     - `production` (L o L1);
     - uscite: `wholesale` (S1/S2/S3 in litri con il lotto, con DDT `product_sale`; chiave `ddt:<id>:run:<id>` riusata, con il codice scelto dal proprietario), `gift` (S6), `shop_transfer` (S9), `retail_sale` (WH-R);
     - rientri: `return` (C8, in quarantena);
     - `emptying` (X: litri del lotto in uscita, kg sfusi in una botte, categoria iniziale e finale);
     - `breakage` (unità rotte; il codice SIAN è la domanda F-ICQRF-3 dell'ondata F: bozza `needs_code`).
   - **Giacenza**: ≥ 0 sotto il lock del lotto.
9. **Ristorazione**: per un formato `for_catering`, il nuovo campo `anti_refill_closure` (bool). Falso → avviso `catering_closure_missing` (art. 7 c. 2).

### 4.3 Cosa c'è e cosa aggiungere

| Esiste | Manca |
|---|---|
| <ul><li>`PackagingFormat`.</li><li>`BottlingRun` con lotto, TMC, campagna, origine, categoria, biologico, certificazione, TL/TL1/TL2.</li><li>Cartello del lotto (`sign_pdf`).</li><li>`cold_after` sui movimenti, analisi.</li><li>Campi DOP su `SianOperation`.</li></ul> | <ul><li>Campi dell'etichetta su `ProductArticle`; `CategoryLabelText`, `OriginLabelText`, `LabelTemplate`, `LabelPrint`.</li><li>`BottlingRun.cold_extraction` e `first_cold_pressing`; lotti del frantoio (L/L1/L2).</li><li>`PackagingFormat.anti_refill_closure` ed `environmental_label` (JSON).</li><li>Servizio `finished_goods`; `DeliveryNote.kind=product_sale`.</li></ul> |

### 4.4 Rifiuti e avvisi

**Si rifiuta**:
- dati e date: `label_data_missing {fields}` (lotto, TMC, categoria, origine, quantità o responsabile), `tmc_before_bottling`;
- leggibilità dell'origine: `origin_text_too_small`, `origin_not_front`;
- diciture non sostenute dai dati: `cold_claim_not_supported`, `vintage_claim_not_supported`, `acidity_claim_incomplete`, `organic_claim_not_supported`, `dop_claim_not_certified`;
- articolo e lotto: `category_not_packageable`, `article_format_mismatch` (articolo e formato diversi dalla riga del lotto), `lot_stock_negative`, `lot_reversed`.

**Solo avviso**:
- testi e leggibilità: `label_text_unverified`, `text_below_1169_minimum`, `organoleptic_terms_unverified`;
- dati facoltativi o dichiarati: `nutrition_missing`, `nutrition_exempt_declared`, `environmental_label_missing`;
- TMC, formati e lotti di terzi: `tmc_long`, `catering_closure_missing`, `fbo_is_customer`.

### 4.5 Criteri di accettazione

- **E-01**: lotto L26-0012 confezionato il 20/11/2026 → TMC proposta 20/05/2028 e stampa "da consumarsi preferibilmente entro il 20/05/2028".
  - Con la sola campagna 2026/2027 al 100 %: "Campagna di raccolta 2026/2027" prima della TMC.
  - Senza campagna: nessuna riga.
- **E-02**: font con x-height 0,52 em:
  - origine a 6,0 pt → 409 `origin_text_too_small`;
  - a 6,6 pt → PDF generato;
  - a 6,0 pt ma uguale alla denominazione nello stesso campo visivo → generato.
- **E-03**: lotto senza flag "a freddo" e un articolo con "Estratto a freddo" → 409 `cold_claim_not_supported`. Lotto da una botte con `cold_after` vero e linea a centrifuga → generato con "Estratto a freddo".
- **E-04**: acidità 0,25 senza perossidi → 409 `acidity_claim_incomplete`.
- **E-05**: logo biologico su un lotto con `is_organic=false` → 409; DOP "atto a divenire" senza C9 → 409 `dop_claim_not_certified`.
- **E-06**: articolo senza testi di categoria e di origine → 409 `label_data_missing {fields: ["category_text", "origin_text"]}`. Con testi `verified=False` → generato con l'avviso `label_text_unverified`.
- **E-07**: TMC a 30 mesi → avviso `tmc_long`, nessun blocco.
- **E-08**: ristampa dopo un cambio del testo dell'articolo → identica alla prima (snapshot).
- **E-09**: lotto del frantoio di 120 bottiglie da 0,75 L da P1 → bozza L con kg dalla botte e 90,00 L, `owner` nullo. Una L1 su olio DOP → 409.
- **E-10**: X di 10 bottiglie da 0,75 L del lotto L26-0012 verso la botte P3 → riga X con 7,50 L scaricati e i kg sfusi in P3, categoria iniziale e finale. Giacenza del lotto −10 unità.
- **E-11**: formato `for_catering` senza `anti_refill_closure` → avviso. L'audit `labels.*` non ha nomi di clienti.

### 4.6 Domande

- **Consulente etichettatura o ICQRF**:
  - diciture obbligatorie di categoria e origine secondo il Reg. 2022/2104 vigente (con il 2026/2358);
  - responsabile e dicitura "confezionato da … per …" per i lotti conto terzi;
  - esenzione nutrizionale (allegato V punto 19);
  - logo biologico e codice dell'organismo di controllo;
  - simbolo DOP e collarini;
  - etichetta ambientale: obbligo del frantoio o del fornitore degli imballaggi;
  - minimi per le confezioni piccole;
  - codice SIAN della rottura di confezionato.
- **Titolare**:
  - articoli e marchi;
  - stampante (A4 o rotolo, modello);
  - chi disegna le etichette;
  - valori nutrizionali disponibili;
  - organismo di controllo del biologico;
  - confeziona olio DOP? (domanda già aperta).

---

## 5. VENDITA AL BANCO CON RT (pacchetto WH-R)

### 5.1 Contesto normativo

| Norma | Contenuto | Stato |
|---|---|---|
| D.Lgs. 127/2015 art. 2 (dal 2027 TU art. 82) | <ul><li>c. 1: chi fa operazioni dell'art. 22 memorizza e trasmette i corrispettivi giornalieri.</li><li>c. 3: strumenti che garantiscono inalterabilità e sicurezza; lo strumento di pagamento elettronico "è sempre collegato", dal 1/1/2026 (L. 207/2024 art. 1 c. 77).</li><li>c. 5: sostituisce scontrino e ricevuta; la fattura resta su richiesta; memorizzazione e consegna "non oltre il momento dell'ultimazione dell'operazione".</li><li>c. 6-ter: invio entro 12 giorni.</li></ul> | verificato |
| DPR 633/72 art. 22 (dal 2027 TU art. 81) | Nel commercio al minuto in locali aperti al pubblico la fattura non è obbligatoria, se il cliente non la chiede "non oltre il momento di effettuazione dell'operazione" | verificato |
| AdE, collegamento POS-RT, provv. 31/10/2025 | "Memorizzazione puntuale e trasmissione aggregata dei dati dei pagamenti elettronici" | verificato (pagina) |
| DM 7/12/2016 (contenuto del documento commerciale); specifiche tecniche RT; documento di reso e di annullo | — | **non riletti** |
| Guida v6 §7.1 p. 53; §8.11.7 pp. 71-72; §8.11.1 p. 68 | <ul><li>S0 per totale settimanale per lotto (dal lunedì alla domenica): data dell'operazione la domenica, registrazione entro il sabato successivo; in alternativa per giorno e per lotto, o per singola cessione.</li><li>C8 per il confezionato reso dal consumatore, con "vedi note" senza documento commerciale.</li></ul> | verificato |
| D.Lgs. 231/2007 art. 49; DL 179/2012 art. 15 | Contante; obbligo del POS (ondata E) | verificato nell'ondata E |
| Reg. 2022/2104: presentazione al consumatore solo confezionata | Vale anche per la vendita di sfuso al consumatore | **non riletto** |

### 5.2 Regole operative

1. **Cosa vende il banco**:
   - il prodotto finito del frantoio, cioè i lotti con giacenza (WH-E);
   - i sottoprodotti: le righe di nocciolino creano un `ByProductSale` collegato (`ByProductSale.retail_sale` FK), perché il modello esistente resti l'unico che scarica il nocciolino.
   - Cliente facoltativo: obbligatorio solo se chiede la fattura.
2. **Flusso** (`RetailSale` e `RetailSaleLine`):
   - **Righe**: articolo, lotto, formato e unità, prezzo lordo dalla voce di listino `finished_product` (H0-10), aliquota esplicita per riga (`vat_rate_required` senza; nessun ripiego).
   - **Pagamento**: contanti, elettronico, non riscosso.
   - **Due fasi**:
     1. `draft`, che prenota la giacenza sotto lock;
     2. con l'adattatore `manual`, l'operatore emette il documento sul registratore e inserisce matricola, numero "zzzz-nnnn" e importo. La conferma chiama il `rt.record` esistente (`FiscalDocument` commerciale, `rt_document_kind=sale`), scrive i movimenti `retail_sale` e chiude la vendita.
   - **Importo diverso** → 409 `rt_amount_mismatch`.
   - **Driver futuro**: l'I/O verso il registratore avviene **fuori** dalla transazione, con una chiave di idempotenza per vendita. Prima di riemettere, il driver interroga l'ultimo documento.
3. **Interfaccia dell'adattatore**: estende `RtAdapter`, oggi solo `record`.
   - `issue(sale, idempotency_key) → {serial, number, issued_at, amounts}`;
   - `void(original)`, `refund(original, lines)`;
   - `last_document()` e `status()`.
   - `issues=False` per `manual`. Il protocollo del modello in uso resta la domanda al titolare (§7).
4. **Vendita senza documento**: una vendita confermata senza documento del registratore (dichiarato "emesso dopo") apre `RETAIL_WITHOUT_RT_DOCUMENT`, severità alta (politica `retail_require_rt_document=require`). Lo scontrino dimenticato si sistema con lo scontrino, come ha deciso il titolare.
5. **Fattura richiesta**:
   - entro la vendita: documento commerciale più bozza TD01 con il cliente, che rimanda al documento commerciale. Come evitare il doppio conteggio dei corrispettivi è **(da verificare)**;
   - dopo la vendita → avviso `invoice_requested_after_sale` (art. 22).
6. **Annullo e reso** (con il `rt.record` esistente, che richiede `rt_original` e controlla importi e date):
   - **annullo**: storno dei movimenti di vendita (la merce torna disponibile). Su una settimana S0 non ancora esportata la bozza si ricalcola; se esportata, la riga S0 si rettifica con `update`;
   - **reso** dal consumatore: movimento `return` in **quarantena** (`retail_return_restock=false`), più una bozza **C8** in litri con il lotto (`fg_movement:<id>`), "vedi note" e la nota "reso di olio confezionato da consumatore finale" (p. 68). La rimessa in vendita è **(da verificare)** (Q-H-ICQRF-7);
   - per default lo storno è degli ADMINS (`retail_void_roles`).
7. **S0** (politica `retail_s0_period`):
   - `weekly` (default): chiave `retail:<run id>:<aaaa-Wss>`, litri della settimana, data dell'operazione la domenica, scadenza il sabato successivo (domenica + 6 = `SIAN_REG_DAYS`);
   - `daily`: una riga per giorno e per lotto;
   - `per_sale`: una riga per vendita.
   - Categoria, origine e biologico vengono dal lotto.
8. **Chiusura giornaliera**:
   - con l'adattatore `manual` l'operatore inserisce i totali della chiusura "Z" (`RtDailyClose`);
   - una differenza con le vendite del giorno apre `RT_DAILY_TOTAL_MISMATCH` (avviso);
   - il confronto con il POS resta `RT_POS_MISMATCH` (esistente).
9. **Sfuso al consumatore**: la regola UE non è verificata. Politica `retail_bulk_sale` `confirm` (default) con l'avviso `bulk_to_consumer`; nessun blocco.
10. **Privacy**: la vendita anonima non salva dati personali; il cliente si collega solo per la fattura.

### 5.3 Cosa c'è e cosa aggiungere

| Esiste | Manca |
|---|---|
| <ul><li>`FiscalDocument` RT con vendita, annullo, reso, ripartizione dei pagamenti e dell'IVA.</li><li>`rt.record` e `RtAdapter` `manual`.</li><li>`RT_POS_MISMATCH`; limite del contante; `ByProductSale`.</li></ul> | <ul><li>`RetailSale`, `RetailSaleLine`, `RtDailyClose`.</li><li>`ByProductSale.retail_sale`.</li><li>Estensione di `RtAdapter` (`issue`, `void`, `refund`, `last_document`).</li><li>Chiavi S0 e C8; punti `RETAIL_WITHOUT_RT_DOCUMENT` e `RT_DAILY_TOTAL_MISMATCH`.</li><li>Pagina "Banco" EUI.</li></ul> |

### 5.4 Rifiuti e avvisi

**Si rifiuta**:
- giacenza e lotto: `lot_stock_negative`, `lot_reversed`, `sale_category_not_retail` (lotto lampante o "in attesa" senza conferma);
- prezzo e IVA: `price_missing`, `vat_rate_required`;
- pagamenti e documenti: `cash_limit`, `rt_amount_mismatch`;
- annulli e resi (esistenti): `void_amount_mismatch`, `return_exceeds_original`, `date_before_original`, `rt_customer_mismatch`.

**Solo avviso**:
- `bulk_to_consumer`, `invoice_requested_after_sale`;
- `RETAIL_WITHOUT_RT_DOCUMENT` (severità alta), `RT_DAILY_TOTAL_MISMATCH`;
- `return_in_quarantine`.

### 5.5 Criteri di accettazione

- **R-01**: vendita di 2 bottiglie da 0,75 L del lotto L26-0004 a 12,00 € l'una, aliquota sulla riga, pagata 10,00 in contanti e 14,00 con il POS:
  - → `FiscalDocument` commerciale da 24,00 con `amount_cash` 10,00 e `amount_electronic` 14,00;
  - giacenza −2;
  - la riconciliazione confronta i 14,00 con il POS.
- **R-02**: un documento del registratore da 23,00 per una vendita da 24,00 → 409 `rt_amount_mismatch`.
- **R-03**: vendite del lotto L26-0004 di 1,50 L lunedì 23/11/2026 e di 3,00 L sabato 28/11 → una bozza S0 `retail:<run>:2026-W48` di 4,50 L, data 29/11/2026, scadenza 5/12/2026. Con `daily` → due righe.
- **R-04**: annullo della vendita di sabato con la S0 ancora in bozza → la S0 scende a 1,50 L. Con la S0 esportata → riga di rettifica `update`.
- **R-05**: reso di 1 bottiglia → documento di reso con l'originale, movimento in quarantena e bozza C8 di 0,75 L con il lotto. Un reso oltre il residuo dell'originale → 400 `return_exceeds_original`.
- **R-06**: contanti a 5.000,00 → 409 `cash_limit`.
- **R-07**: vendita confermata con "documento da emettere" → `RETAIL_WITHOUT_RT_DOCUMENT` severità alta, che si risolve da sola quando l'operatore registra il documento.
- **R-08**: due cassieri vendono l'ultima unità del lotto in concorrenza (`transaction=True`) → una 201 e una 409 `lot_stock_negative`.
- **R-09**: una vendita anonima non ha `customer`; audit `retail.*` senza dati personali.

---

## 6. INTEGRAZIONE IMPIANTI, OPC-UA e Modbus (pacchetto WH-I, **facoltativo**)

### 6.1 Contesto

| Norma o riferimento | Contenuto | Stato |
|---|---|---|
| Reg. (UE) 2022/2105 art. 5 par. 2 | La conformità all'art. 10 ("a freddo") si prova anche con "registrazioni automatiche" | verificato nell'ondata G |
| Reg. CE 852/2004 | Registrazioni HACCP | **non riletto** |
| Industria 4.0 e Transizione 5.0 (interconnessione per i crediti d'imposta) | Il gestionale che legge il PLC può essere un requisito di interconnessione | **non riletto**: solo informativo, domanda al titolare |
| D.Lgs. 138/2024 (NIS2) | Applicabilità al settore alimentare secondo le dimensioni | **non riletto** |
| DM 93/2017 | Metrologia: un contalitri non verificato non sostituisce la misura dell'olio registrata | **(da verificare)**. Il sistema non lo usa mai come quantità |

### 6.2 Dati utili

| Dato | Uso | Destinazione nel modello |
|---|---|---|
| Temperatura della pasta in gramola, per gramola | "A freddo" (WG-Q), HACCP | `MillingTemperatureReading` `malaxer_paste`, `source=device` |
| Temperatura all'ingresso del decanter, acqua di processo | Punti del "a freddo" (`cold_temperature_points`) | `decanter_inlet`, `process_water` |
| Inizio e fine della gramolatura, minuti | Finestra della molitura, qualità | `BatchPlantSummary` |
| Portata di pasta od olive al decanter (kg/h) | ETA e capienza della coda e della prenotazione | `BatchPlantSummary`; media mobile per linea |
| Contalitri dell'olio (L) o massa Coriolis (kg) | Anteprima della resa; confronto con l'olio registrato | `BatchPlantSummary.flow_meter_liters`, avviso `plant_oil_mismatch` |
| Acqua aggiunta (L/h) | Stima delle acque di vegetazione (WG-S) | `BatchPlantSummary` |
| Stati macchina, cicli di lavaggio (CIP), allarmi | Registro della pulizia HACCP | voce `HaccpEntry` proposta, mai automatica |
| Energia (kWh) | Costo per kg | `BatchPlantSummary` (facoltativo) |
| Livelli delle vasche | Giacenza delle acque (WG-S) | `VegetationWaterMovement` proposto, confermato dall'ufficio |

### 6.3 Sicurezza: sola lettura

- **Un gateway esterno**, come il lettore della bilancia, in un container proprio nella zona OT:
  - legge OPC-UA (Read e Subscribe) o Modbus (solo le funzioni 1-4);
  - spinge i dati al backend con `Authorization: Device` e l'ambito `plant`;
  - il backend **non apre mai** connessioni verso i PLC.
- **Mai scrittura**:
  - le funzioni Modbus 5, 6, 15 e 16 e i servizi OPC-UA `Write` e `Call` sono assenti dal codice;
  - una richiesta di scrittura → 400 `write_not_supported`;
  - nessuna ricetta né set-point in questa ondata.
- **Configurazione e rete**:
  - allow-list dei nodi e dei registri (`PlantTag`); OPC-UA `SignAndEncrypt` con certificato, nessun accesso anonimo;
  - Modbus TCP non ha autenticazione: resta dietro il gateway, su una VLAN OT separata.
- **Affidabilità**:
  - store-and-forward con un numero di sequenza: duplicati idempotenti su `(source, source_ref)`, come per le letture di WG-Q;
  - ora dal PLC o dal gateway con NTP; uno scarto oltre 2 minuti → `plant_clock_skew`.

### 6.4 Modello minimo

- **`PlantDevice`**:
  - codice, linea, protocollo (`opcua`, `modbus_tcp`, `modbus_rtu`, `csv`);
  - endpoint (non segreto), modalità di sicurezza, `DeviceToken`, `enabled`, `last_seen_at`.
- **`PlantTag`**:
  - dispositivo, chiave, indirizzo (node id, oppure registro, tipo e scala), unità;
  - `maps_to`: un punto di temperatura, oppure una metrica: `paste_flow_kg_h`, `oil_flow_l`, `oil_mass_kg`, `water_l_h`, `malaxing_minutes`, `energy_kwh`, `cip_cycle`;
  - campionamento, intervallo plausibile.
- **`PlantSample`**: grezzo, conservato `plant_sample_retention_days` (30), poi solo i riepiloghi.
- **`BatchPlantSummary`**: per batch e metrica, minimo, massimo, media, conteggio, primo e ultimo.
- **Letture di temperatura**: i tag di temperatura scrivono `MillingTemperatureReading` al più ogni `plant_temperature_interval_seconds` (60). `source_ref` = `<dispositivo>:<tag>:<sequenza>`, così il ricalcolo del "a freddo" resta quello di WG-Q.
- **Politiche (sezione `plant`)**: `plant_ingest_enabled` (`false`), `plant_temperature_interval_seconds` (60), `plant_sample_retention_days` (30), `plant_oil_mismatch_percent` (5,00).

### 6.5 Rifiuti, avvisi e criteri

- **Si rifiuta**: `tag_unknown`, `device_disabled`, `write_not_supported`, `invalid_value` (fuori dall'intervallo del tag; per le temperature −5…60 °C come oggi).
- **Avvisi**: `plant_device_offline` (nessun dato da 10 minuti durante una molitura), `plant_clock_skew`, `plant_oil_mismatch`, `cold_point_unmapped`.
- **I-01**: il tag `Malaxer1.PasteTemp` mappato su `malaxer_paste`, campioni ogni 10 s → una lettura al minuto per il batch in corso. Il massimo 27,0 rende il batch `not_eligible`, come in Q-11.
- **I-02**: lo stesso campione inviato due volte → una sola lettura.
- **I-03**: contalitri 205,0 L contro 180,00 L registrati (+13,9 %) → avviso `plant_oil_mismatch`. `oil_kg` non cambia.
- **I-04**: un token senza l'ambito `plant` → 403; un utente di sessione → 403.
- **I-05**: nessun endpoint, comando o codice scrive verso il PLC. Un test verifica che le funzioni Modbus 5, 6, 15 e 16 non esistano nel client del gateway.

### 6.6 Domande

- **Titolare e installatore**:
  - marca e modello di decanter, gramole e PLC;
  - server OPC-UA disponibile, oppure mappa Modbus;
  - contalitri o Coriolis;
  - rete OT;
  - chi ne fa la manutenzione;
  - se interessa l'interconnessione 4.0/5.0.

---

## 7. Domande consolidate da inviare

- **ICQRF e AGEA**:
  - Q-H-ICQRF-1…5 del conto proprio (§1.6);
  - Q-H-ICQRF-6: conferimento con prezzo da determinare, A1 alla consegna (§2.6);
  - Q-H-ICQRF-7: confezionato reso dal consumatore (C8), si può rimettere in vendita?
  - Q-H-ICQRF-8: S0 dello sfuso al consumatore, ammesso e in kg?
  - Q-H-ICQRF-9: lotti conto terzi, etichetta e responsabile;
  - Q-H-ICQRF-10: codice della rottura di confezionato (ripresa dall'ondata F).
- **Commercialista**: §1.6 e §2.6, più:
  - fattura su richiesta al banco e documento commerciale;
  - nocciolino e olio sullo stesso scontrino;
  - aliquota dell'olio confezionato venduto.
- **Consulente sul D.Lgs. 198/2021**: deperibilità delle olive; forma scritta al cancello; termini per i conferimenti dei soci; sanzioni.
- **Consulente privacy**: §3.6; libro soci e invio dei prospetti di liquidazione per email.
- **Consulente etichettatura**: §4.6.
- **Titolare**:
  - §1.6, §2.6, §3.6, §4.6, §6.6;
  - il modello e il protocollo del registratore (ancora aperta);
  - il POS collegato;
  - se vende sfuso ai privati.

## 8. Ordine consigliato e migrazioni

1. **H0** (§0), da solo.
2. **In parallelo**, dopo H0:
   - **WH-P**: conto proprio, il nucleo, che possiede i servizi di `OliveIntake` e di `SupplierPayment`;
   - **WH-B**: prenotazione, che dipende solo da H0-8 e dalle linee;
   - **WH-E**: etichette e prodotto finito, che dipende da H0-10 e H0-11. I lotti del frantoio si provano con una giacenza di avvio del frantoio;
   - **WH-I** (facoltativo): dipende da H0-8 e dalle letture di WG-Q.
3. **Dopo WH-P**: **WH-C**, che usa assunzioni, partite `own`, B3 e i pagamenti in uscita.
4. **Dopo WH-E**: **WH-R**, che usa articoli, lotti e magazzino.
5. **Proprietà dei file e del codice**:
   - **WH-P**: `services/sian/sources.py` per le chiavi nuove; WH-C, WH-E e WH-R vi aggiungono solo i propri rami, come in WG-S e WG-Q;
   - **WH-B**: `CustomerNotification`;
   - **WH-E**: `services/finished_goods.py`;
   - **WH-R**: `services/einvoicing/rt.py`.

| Pacchetto | Migrazioni | Contenuto |
|---|---|---|
| H0 | `0110`-`0113` | `0110` schema; `0111` codici SIAN (H0-5); `0112` soglie e `TaxLegalReference` (H0-6, H0-13); `0113` riserva |
| WH-P | `0114`-`0117` | Contratti, acquisti, vendite, documenti passivi, pagamenti; `PaymentAllocation.bulk_sale` |
| WH-B | `0118`-`0120` | Calendari, slot, prenotazioni, informativa; `QueueTicket.booking`; `CustomerNotification.booking` |
| WH-C | `0121`-`0124` | Libro soci, quote, impegni, liquidazioni, ristorni |
| WH-E | `0125`-`0128` | Etichette, testi, modelli, stampe; campi "a freddo" del lotto; formati |
| WH-R | `0129`-`0131` | Vendite al banco, chiusure; `ByProductSale.retail_sale` |
| WH-I | `0132`-`0133` | Dispositivi, tag, campioni, riepiloghi |
| Giri di correzione | dalla `0134` | — |

All'integrazione l'orchestratore incatena le dipendenze dei rami paralleli, come nell'ondata G. Le migrazioni restano reversibili; le colonne nuove sono nullable o con `db_default`.

## File di riferimento

- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/models.py`:
  - `Customer` alla riga 113;
  - `QueueTicket` alla 292;
  - `MillingBatch` alla 356 (`sian_mode` alla 386);
  - `StorageTank` alla 422;
  - `TankMovement` alla 475 (`KIND_CHOICES` alla 510);
  - `Weighing` alla 732;
  - `PriceListItem` alla 892;
  - `AdminPolicy` alla 1174 (`SECTIONS` alla 1517, `ROLE_FIELDS` alla 1562);
  - `RegulatoryThreshold` alla 1640;
  - `PublicLink` alla 1792;
  - `CustomerNotification` alla 1967;
  - `FiscalDocument` alla 2255;
  - `Payment` alla 2391, `PaymentAllocation` alla 2454;
  - `PackagingFormat` alla 2572;
  - `BottlingRun` alla 2649;
  - `DeliveryNote` alla 2725;
  - `SianOperationCode` alla 2836, `SianOperation` alla 2927;
  - `ProcessingLine` alla 3322;
  - `ProtectedFile` alla 3396;
  - `MillingTemperatureReading` alla 3716;
  - `EInvoice` alla 4500, `EInvoiceLine` alla 4641.
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/services/sian/sources.py`: la tabella delle chiavi e `KEY_PATTERN` alla riga 71, che va estesa (H0-5).
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/services/einvoicing/rt.py`: `RtAdapter`, da estendere in WH-R.
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/services/molenda.py`: il percorso T6 più C4, da generalizzare in T6 più C0 (§1.2 punto 7).
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/services/portal.py` e `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/public_payloads.py`: il modello per gli endpoint pubblici della prenotazione.
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/services/queue.py`: lock della capienza e seam delle transizioni.
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/permissions.py`: `CAPABILITIES` alla riga 79, `device_required` alla 108.
- `/home/lamoriello/pers/oilmillsoft/apps/backend/oilmill/migrations/0082_adm4_seed_operation_codes.py`: modello per il seme dei codici di H0-5.
- `/home/lamoriello/pers/oilmillsoft/docs/specs/parere-ondata-g.md` e `/home/lamoriello/pers/oilmillsoft/docs/specs/amministrazione-parere-ondata-f.md`: pareri precedenti, le cui domande restano valide.
