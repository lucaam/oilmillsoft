# Fase 2 — Funzioni dalla ricerca sui concorrenti: specifiche implementabili

- **Data**: 2026-11-12. **Stato**: proposta; le decisioni da confermare sono al §7.
- **Base di codice**: branch `fase-1/stabilizzazione` (`6120a0c` più le modifiche non ancora committate). L'ultima migrazione committata è la `0046`; nel working tree c'è già `0047_default_notification_preferences` (Fase 1, non ancora committata), quindi questa spec parte dalla `0048`.
- **Fonti**:
  - [ROADMAP](../ROADMAP.md): §2 per i concorrenti, §4 per le fasi;
  - [audit](../audit/2026-11-stato-progetto.md): §2-3 e §10-11;
  - il codice attuale (`models.py`, `services/`, `views/`, `routes.jsx`).
- **Fuori ambito**: registro SIAN, fatturazione elettronica SdI, corrispettivi RT e DDT. Sono le Fasi 3-4 e richiedono specifiche ufficiali che non abbiamo (WSDL SIAN, SdI).
- **Percorsi abbreviati**: `BE/` = `apps/backend/oilmill/`, `CFG/` = `apps/backend/config/`, `WEB/` = `apps/web-ui/src/`, `E2E/` = `tests/e2e/`.
- **Specifiche sorelle**: `fase-2-pagamenti-e-limiti.md` e `fase-2-ux-offline.md`. I confini con queste sono al §6.

> La ROADMAP non ha una sezione "Feature tipiche dei gestionali per frantoio e copertura attuale". La matrice di copertura del §1 è ricostruita dalla tabella dei concorrenti (ROADMAP §2) e dal codice.

---

## 0. Sintesi
- **8 funzioni scelte**:
  - F1, olio in kg con densità e resa %;
  - F2, provenienza sulla pesata;
  - F3, listino servizi e addebiti di partita;
  - F4, ricevuta di conferimento con QR e PIN;
  - F5, portale cliente dal QR;
  - F6, molenda e consegna dell'olio;
  - F7, statistiche di campagna;
  - F8, avvisi "olio pronto" con template e consenso.
- **Escluse per ora**:
  - prenotazione: sforzo L, e richiede prima F5 e F8;
  - lotti e proprietà dei serbatoi: sforzo L, va progettata insieme al modello del registro SIAN.
- **Modello dati**: tutto si appoggia ai modelli attuali con colonne e tabelle additive (nullable o con `db_default`). Servono 9 migrazioni reversibili, scritte da un solo pacchetto di fondamenta.
- **Pacchetti di lavoro**: 11.
  - Fondamenta: WP0-BE e WP0-FE, in parallelo.
  - Onda 1: 6 pacchetti.
  - Onda 2: 2 pacchetti.
  - Integrazione: 1 pacchetto.
  - Stima: circa 29 giorni-agente, cioè circa 13 giorni di calendario.
- **Regola di base**: un file esistente lo modifica al massimo un pacchetto per onda. I punti d'aggancio li prepara WP0: slot nelle pagine, seam nei servizi, moduli vuoti e namespace i18n.
- **Convivenza con la spec UX**: il piano è compatibile con `fase-2-ux-offline.md`, che ridisegna coda, pesate, clienti e ricavi e possiede gran parte del backend. Per questo il backend di F1 e i seam nei file che toccherà la spec UX stanno in WP0, e i pacchetti di questa spec non modificano le pagine riprogettate (§6).

## 1. Copertura rispetto ai concorrenti

| Funzione tipica | Chi la offre (ROADMAP §2) | OilMillSoft oggi | Dopo questo piano |
|---|---|---|---|
| Peso acquisito da bilancia o muletto | tutti; SW-MILLING, Ad Hoc Oil | ✔ TCP e log K54 | = |
| Ricevuta o bolletta di conferimento | TeamSystem (bolletta), Coop Bilanciai (cartellini) | ✘ (solo il QR sulla TV) | F4 |
| Coda e pianificazione della molitura | Frantolio, appfrantoio | ✔ coda transazionale con ETA | = |
| Prenotazione a slot | appfrantoio, Ad Hoc Oil | ✘ | onda successiva |
| Olio in kg, resa, proposta di sansa e acque | TeamSystem, Ad Hoc Oil | parziale: litri e L/kg | F1; sottoprodotti in Fase 4 |
| Provenienza: catasto/UPO, cultivar, BIO/DOP | Extravirgin, IrideWEB, Frantolio | ✘ | F2 |
| Listino servizi con minimo | TeamSystem, Extravirgin | parziale: €/kg soci e non soci | F3 |
| Molenda, pagamento in natura | Extravirgin, ERP spagnoli ("maquila") | ✘ | F6, restituzione totale |
| Conto deposito e restituzioni parziali | Extravirgin, IrideWEB | ✘ | con i lotti |
| Serbatoi con proprietà, lotti, cartellini | Frantolio, Ad Hoc Oil, IrideWEB | parziale: botti in litri | con il SIAN |
| Avvisi al cliente ("olio pronto", SMS, WhatsApp) | Ad Hoc Oil, Frantolio | parziale: invio manuale con testo fisso | F8 |
| Portale cliente | appfrantoio | parziale: pagina QR mascherata | F5 |
| Statistiche e BI di campagna | Ad Hoc Oil, OLEARIO, Magoil | parziale: 14 giorni | F7 |
| DDT, fatture, SdI, RT | tutti i maturi | ✘ | Fase 3 |
| Registro SIAN | tutti | stub | Fase 4 |
| Qualità (analisi, panel, temperature) | Ad Hoc Oil, OLEARIO | ✘ | Fase 2, onda successiva |
| Cooperativa e liquidazioni | TeamSystem, IrideWEB | parziale: flag socio | Fase 5 |

## 2. Selezione

**Criteri**:
- uso quotidiano in campagna;
- presenza nei concorrenti;
- sforzo, misurato in giorni-agente con test ed E2E (S ≤ 2, M 2,5-4, L ≥ 5);
- realizzabilità sui modelli attuali;
- rischio di rifare il lavoro quando arriveranno SIAN e SdI.

| # | Funzione | Valore | Sforzo | Dipendenze | Cosa offrono i concorrenti | Scelta |
|---|---|---|---|---|---|---|
| F1 | Olio in kg, densità configurabile, resa % | Alto: unità legale SIAN, base di F6 e F7 | S (2) | — | TeamSystem: console di molitura con proposta di olio, sansa e acque. Ad Hoc Oil: resa nel MES e nell'avviso. ERP spagnoli: perdite per fase | ✔ |
| F2 | Provenienza: cultivar, comune/foglio/particella, raccolta, BIO/DOP/IGP | Alto: tracciabilità (Reg. CE 178/2002), molitura separata di BIO e DOP | M (3) | — | Extravirgin: catasto e UPO. IrideWEB: bollini DOP/IGP. Frantolio: vincoli di varietà e bio sulle cisterne | ✔ |
| F3 | Listino: molitura a kg o a q.le con minimo, lavaggio, defogliazione, stoccaggio, contenitori | Alto: oggi esiste un solo prezzo €/kg | M (4) | — | TeamSystem: listini. Extravirgin: listino a q.le con minimo. appfrantoio: fatturazione di fine campagna | ✔ |
| F4 | Ricevuta di conferimento con QR e PIN, PDF A4 e termica | Alto: documento consegnato a ogni cliente; il PIN sostituisce la data di nascita (audit §10) | M (3) | — | TeamSystem: bolletta di conferimento. Coop Bilanciai: cartellini. Ad Hoc Oil: barcode e RFID sui cassoni | ✔ |
| F5 | Portale cliente dal QR | Alto: meno telefonate in ufficio | M (2,5) | F4 (PIN), F3 (addebiti) | appfrantoio: portale clienti | ✔ |
| F6 | Molenda e consegna dell'olio | Alto nel conto terzi del Sud | M (2,5) | F1, F3 | Extravirgin: conto deposito e molenda. ERP spagnoli: liquidazione in natura | ✔ |
| F7 | Statistiche di campagna con confronto, per cliente, zona e cultivar | Medio-alto: per il titolare | M (3) | dati di F1 e F2 (schema in WP0) | Ad Hoc Oil: BI. OLEARIO e Magoil: BI | ✔ |
| F8 | Avvisi "olio pronto" con template e consenso | Medio-alto: l'endpoint c'è già ma ha un testo fisso | M (3) | dati di F1 | Ad Hoc Oil: WhatsApp "olio pronto" con resa. Frantolio: SMS al cambio di stato | ✔ |
| — | Prenotazione della molitura | Medio-alto | L (≥ 6) | F5, F8, capienza per giorno e linea, antiabuso | appfrantoio: slot per linea. Ad Hoc Oil: prenotazione | ✘ onda successiva |
| — | Lotti e proprietà dei serbatoi | Alto | L (≥ 8) | modello SIAN (categoria, origine, codici operazione) | Frantolio, Ad Hoc Oil (cartellini elettronici), IrideWEB | ✘ con la spec SIAN |

Nessuna funzione scelta ha bisogno di specifiche ufficiali. Due aspetti fiscali sono marcati **(da verificare)** ma non bloccano, perché non si emettono documenti fiscali:
- IVA della molitura;
- trattamento della molenda come permuta.

---

## 3. Convenzioni comuni

### 3.1 Unità e decimali (sempre `Decimal` con `quantize`; nelle API come stringhe)

| Grandezza | Campo | Decimali | Arrotondamento |
|---|---|---|---|
| kg di olive della pesata | `Weighing.net_kg` | 3 | — |
| kg di olive della partita | `QueueTicket.olives_kg` | 2 | HALF_UP |
| kg di olio, molenda, olio restituito | nuovi campi | 2 | HALF_UP |
| litri di olio | `MillingBatch.oil_liters` | 2 | HALF_UP |
| densità (kg/L) | nuovi campi | 4 | — |
| resa % | calcolata | 2 | HALF_UP |
| prezzo unitario (€/unità) | listino, `applied_price_per_kg` | 4 | — |
| importo (€) | per riga, poi somma delle righe | 2 | HALF_UP |

### 3.2 API e permessi
- I nuovi endpoint stanno in `BE/views/<modulo>.py`, ciascuno con i propri `urlpatterns`. WP0-BE li include in `CFG/urls.py` prima del router.
- I permessi sono dichiarativi: `permission_classes = [roles_required(...)]`, con i gruppi di `BE/permissions.py` (`ADMINS`, `STAFF`, `INTAKE`, `QUEUE_OPERATORS`, `CUSTOMER_READERS`). Mai `AllowAny` o `IsAuthenticated` con i controlli dentro i metodi. Fanno eccezione gli endpoint pubblici, che usano un permesso dedicato.
- Errori:
  - `{"detail": ...}`;
  - 400 per la validazione;
  - 409 per i conflitti di stato;
  - 403 per il ruolo.
- Ogni endpoint ha un test parametrizzato sui 6 ruoli più l'anonimo.

### 3.3 Audit, privacy, concorrenza
- **Audit**: ogni mutazione chiama `services.audit.record(..., actor=..., target=..., before=..., after=...)`. Nel payload e nei campi before/after non finiscono mai: PIN, CF, P.IVA, telefono, email, indirizzo, nome completo.
- **Endpoint pubblici**: usano allow-list in `BE/public_payloads.py`. Non espongono mai nome completo, CF, P.IVA, telefono, email, indirizzo o particelle catastali, nemmeno dopo l'inserimento del PIN.
- **Ordine dei lock**:
  1. capienza (`services.queue.lock_capacity`);
  2. pesate;
  3. ticket;
  4. batch;
  5. addebiti e consegna;
  6. botte.
- **Pubblicazione**: websocket solo con `realtime.publish_after_commit` (aggiunto da WP0-BE), che lavora in `on_commit`, con try/except, solo id, e senza push per default.

### 3.4 UI
- Solo componenti EUI. Ogni stringa passa da `t()`, con le chiavi nel namespace del pacchetto in it ed en.
- `data-test-subj` con il prefisso del pacchetto (§5.3).
- L'undo si registra dopo una risposta `ok`.
- Le fetch passano da `WEB/lib/api.js`.
- Controlli di ruolo lato UI solo con `can(user, capability)` di `WEB/routes.jsx`, che rispecchia `permissions.py`. È lo stesso helper introdotto dalla spec UX: le capability di questa spec si aggiungono alla sua mappa `CAPABILITIES` (§5.2).
- Preferenze del dispositivo in localStorage, senza dati personali: formato della ricevuta, unità dell'olio.

### 3.5 Test
- **pytest-django e factory_boy su Postgres**. Le factory dei nuovi modelli le scrive WP0-BE. Quelle aggiuntive di un pacchetto stanno nei suoi file di test.
- **E2E**:
  - un file per pacchetto;
  - i dati si creano via API con `E2E/helpers/fase2.js`, senza dipendere da partite del seed che altri spec modificano;
  - i clienti creati dagli spec hanno un numero con il prefisso del pacchetto (es. `F2OLIO01`), per non toccare gli intervalli C0006–C0060 riservati dalla spec UX;
  - lo stato globale modificato (listino, impostazioni, template) si ripristina in `afterAll`;
  - la UI E2E gira in inglese: le regex coprono entrambe le lingue (`/Ricevuta|Receipt/`);
  - i contesti anonimi si aprono con `storageState` vuoto.

---

## 4. Specifiche per funzione

### F1 — Olio in kg, densità e resa %

**Obiettivo**: registrare l'olio nell'unità legale (kg), ricavare i litri dalla densità configurata e calcolare la resa % sulle olive.

**Storie**
- *tablet, office*: registro l'olio in kg o in litri, come lo misuro, e vedo subito l'altra unità e la resa.
- *admin*: imposto la densità (default 0,9160 kg/L) e la resa attesa. Il cambio vale solo per le registrazioni successive.
- *office*: vedo kg, litri e resa sulle partite completate e nelle statistiche.
- *forklift, viewer*: nessun accesso, come oggi.

**Modello dati e backend** (WP0-BE). F1 è piccola ed è il prerequisito di F6, F7 e F8. Tocca `services/queue.py` e `views/queue.py`, che la spec UX assegna al suo WP1. Per questo modello, servizio e API di F1 si fanno in WP0-BE, e WP-OLIO cura solo UI ed E2E.

| Campo | Tipo | Null / default | Note |
|---|---|---|---|
| `MillingBatch.oil_kg` | Decimal(10,2) | null | |
| `MillingBatch.oil_density_kg_per_l` | Decimal(5,4) | null | densità usata (snapshot) |
| `MillingBatch.oil_measured_unit` | Char(2): `kg`, `l` | `db_default=""` | unità misurata davvero |
| `AppConfiguration.oil_density_kg_per_l` | Decimal(5,4) | `db_default=0.9160` | validata tra 0,8500 e 0,9500 |
| `AppConfiguration.expected_yield_percent` | Decimal(5,2) | null | |

Migrazioni:
- `0048_oil_kg_density`: AddField.
- `0049_backfill_oil_kg`: RunPython separata. Per i batch con litri > 0 imposta kg = litri × 0,9160 e unità `l`. Il reverse è `noop`, perché il reverse della 0048 elimina le colonne.

**Regole**
- Una richiesta porta una sola quantità misurata, `oil_kg` oppure `oil_liters`. Se arrivano entrambe: 400.
- Conversioni: L = kg / densità e kg = L × densità, con quantize a 0,01. La densità è quella della configurazione al momento della registrazione e resta salvata sul batch. Cambiarla non ricalcola i batch esistenti.
- La resa % è kg di olio / `olives_kg` × 100. Anche `oil_yield_l_per_kg` resta aggiornato, per compatibilità.
- 0 significa nessun olio: azzera kg, litri, resa e unità, come oggi per i litri.
- `MillingBatchViewSet` passa a `roles_required(*QUEUE_OPERATORS)`. Oggi usa `IsAuthenticated` con i controlli nei metodi.

**API**

| Metodo e path | Ruoli | Note |
|---|---|---|
| `PATCH /api/v1/milling-batches/{id}/` | QUEUE_OPERATORS | `{oil_kg \| oil_liters, notes}` |
| `POST /api/v1/queue-tickets/{id}/set-status/` | QUEUE_OPERATORS | con `completed` accetta anche `oil_kg` |
| `POST /api/v1/queue-tickets/advance-queue/` | QUEUE_OPERATORS | accetta anche `oil_kg` |
| `PATCH /api/v1/app-settings/` | ADMINS | `oil_density_kg_per_l`, `expected_yield_percent` |

Il batch in uscita espone come stringhe: `oil_kg`, `oil_liters`, `oil_density_kg_per_l`, `oil_measured_unit`, `yield_percent`, `oil_yield_l_per_kg`.

**UI** (WP-OLIO)
- Editor del batch nella coda (slot `OilQuantityField` e `OilSummary`, montati da WP0-FE in QueuePage; la spec UX li riusa nel suo dialog "Completa"):
  - selettore dell'unità: EuiButtonGroup kg/L (`oil-unit-toggle`);
  - campo: EuiFieldNumber, `queue-batch-liters` in modalità L e `queue-batch-kg` in modalità kg;
  - helpText con l'altra unità e la resa;
  - riepilogo `queue-batch-oil`: "52,40 L · 48,00 kg · resa 14,39 %";
  - EuiBadge warning `oil-yield-below` se la resa è sotto quella attesa.
- L'unità scelta si ricorda per dispositivo (`oilmill-oil-unit`). Il default è L, così `queues.spec.js` resta invariato.
- SettingsPage, sezione operativa: EuiFieldNumber per la densità (`settings-oil-density`, step 0,0001) e per la resa attesa (`settings-expected-yield`).

**Criteri di accettazione**
- pytest (`BE/tests/test_oil_kg.py`, scritto da WP0-BE):
  - 52,40 L su 333,50 kg con densità 0,9160 danno 48,00 kg e resa 14,39 %; 48,00 kg danno 52,40 L;
  - entrambe le quantità, una quantità negativa o una non numerica: 400; valore 0: campi azzerati;
  - dopo un cambio di densità il batch esistente resta invariato e la nuova registrazione usa la nuova densità;
  - `set-status completed` e `advance-queue` con `oil_kg`;
  - audit `milling.oil_recorded` con kg, L, densità e unità in before/after;
  - migrazione 0049: un batch da 41,25 L diventa 37,79 kg;
  - ruoli: superuser, admin, office e tablet 200; forklift e viewer 403; anonimo 403.
- E2E (`E2E/oil-kg.spec.js`, WP-OLIO):
  - **OLIO-1**: il tablet completa una partita e registra 48 kg in modalità kg. La card mostra 52,40 L e la resa, e i valori restano dopo il reload.
  - **OLIO-2**: l'admin porta la densità a 0,9200. Una nuova registrazione in litri usa il nuovo valore e la partita precedente non cambia. La densità torna al valore iniziale in `afterAll`.
  - **OLIO-3**: `queues.spec.js` passa senza modifiche (modalità L).

### F2 — Provenienza sulla pesata

**Obiettivo**: registrare per ogni conferimento:
- cultivar;
- data e metodo di raccolta;
- BIO, DOP o IGP;
- particelle catastali.

Serve alla tracciabilità, alla molitura separata di BIO e DOP, alle statistiche per cultivar e zona e, in futuro, al SIAN.

**Storie**
- *forklift, office*: alla pesata indico cultivar, BIO/DOP e particelle. Il sistema mi propone le particelle già usate dal cliente.
- *office*: non posso unire in una partita olive BIO con olive convenzionali, né olive DOP con olive non DOP.
- *tablet*: sulla card della partita vedo BIO o DOP, così la molisco separatamente.
- *admin*: gestisco l'elenco delle cultivar e correggo la provenienza anche dopo la molitura, con audit.
- *viewer*: nessun accesso.

**Modello dati** (WP0-BE)

| Campo | Tipo | Null / default | Note |
|---|---|---|---|
| `Cultivar` (nuovo) | `name` Char(80) unique; `is_active` Bool; `created_at` | `is_active` `db_default=True` | ordinate per nome |
| `Weighing.cultivar` | FK Cultivar PROTECT | null | |
| `Weighing.harvest_date` | Date | null | |
| `Weighing.harvest_method` | Char(12): `hand`, `mechanical`, `ground` | `db_default=""` | |
| `Weighing.is_organic` | Bool | `db_default=False` | |
| `Weighing.certification` | Char(3): `dop`, `igp` | `db_default=""` | |
| `Weighing.certification_name` | Char(120) | `db_default=""` | es. "Terra di Bari" |
| `WeighingParcel` (nuovo) | `weighing` FK CASCADE (`related_name="parcels"`); `comune_code` Char(6) ISTAT; `sezione` Char(4); `foglio` Char(8); `particella` Char(12); `created_at` | `sezione` blank | |
| indice `Weighing(occurred_at)` | | | per F7 |

Migrazioni:
- `0050_provenance`: schema e indice.
- `0051_seed_cultivars`: data migration. Il reverse elimina le cultivar seminate e non usate.

Elenco iniziale, da validare con `esperto-frantoio`: Coratina, Ogliarola barese, Cellina di Nardò, Peranzana, Leccino, Frantoio, Moraiolo, Pendolino, Carolea, Ottobratica, Nocellara del Belice, Biancolilla, Cerasuola, Tonda Iblea, Itrana, Ravece, Taggiasca, Bosana, Canino, Casaliva, Dritta, "Miscela / varie".

**Regole**
- **Chi può modificare la provenienza**:
  - INTAKE finché la pesata non è validata;
  - poi STAFF, finché la partita non entra in molitura;
  - dopo, solo ADMINS.

  Ogni modifica scrive l'audit `weighing.provenance_changed`, con before/after che includono le particelle.
- **Particelle**:
  - `comune_code` deve stare nel dataset ISTAT (`BE/istat_data.ISTAT_COMMUNES`);
  - foglio e particella sono obbligatori;
  - al massimo 20 particelle per pesata, senza duplicati.
- **Invariante della partita** (WP0-BE, in `services/partita._check`):
  - le pesate di una partita hanno gli stessi `is_organic`, `certification` e `certification_name`, altrimenti `PartitaError` 400;
  - suggerimenti e "accoda" raggruppano per (cliente, BIO, certificazione): un gruppo diventa una partita.
- **Pesata già in una partita in coda**: se cambia il flag BIO o la certificazione, l'invariante si ricontrolla sotto lock (409 se incompatibile).
- **Cultivar**: se è già usata non si elimina (409), si disattiva.
- **Codice catastale (Belfiore)**: non si salva ora. Si ricaverà dall'ISTAT per SIAN e fascicolo (Fase 4).
- **Pubblicazione**: le particelle non compaiono mai su endpoint pubblici, portale o websocket.

**API**

| Metodo e path | Ruoli | Note |
|---|---|---|
| `GET /api/v1/cultivars/` | CUSTOMER_READERS | `?active=1` |
| `POST /api/v1/cultivars/`, `PATCH /api/v1/cultivars/{id}/` | ADMINS | |
| `DELETE /api/v1/cultivars/{id}/` | ADMINS | 409 se usata |
| `GET`, `PUT /api/v1/weighings/{id}/provenance/` | INTAKE (regole sopra) | `{cultivar_id, harvest_date, harvest_method, is_organic, certification, certification_name, parcels: [{comune_code, sezione, foglio, particella}]}` |
| `GET /api/v1/provenance/customer-parcels/?customer_id=` | INTAKE | ultime 50 particelle distinte del cliente |
| `GET /api/v1/queue-tickets/suggestions/` | QUEUE_OPERATORS | più `group: {is_organic, certification}` (WP0-BE) |
| `POST /api/v1/queue-tickets/enqueue-weighings/` | QUEUE_OPERATORS | più `is_organic` e `certification` facoltativi (WP0-BE) |

Serializer in sola lettura (WP0-BE):
- pesata: `provenance {cultivar, harvest_date, harvest_method, is_organic, certification, certification_name, parcels_count}`;
- partita: `provenance {is_organic, certification, cultivars[]}`.

**UI**
- **WeighingsPage** (slot `useProvenanceActions`):
  - azione di riga `prov-open`, che apre un EuiFlyout (`prov-flyout`) con:
    - EuiComboBox cultivar (`prov-cultivar`); gli ADMINS possono creare una cultivar con `onCreateOption`;
    - EuiDatePicker per la data di raccolta (`prov-harvest-date`) ed EuiSelect per il metodo;
    - EuiSwitch BIO (`prov-organic`);
    - EuiSelect DOP/IGP con EuiFieldText per il nome;
    - editor delle particelle: EuiBasicTable, EuiComboBox del comune con ricerca su `/istat/communes/?search=`, EuiFieldText per sezione, foglio e particella, pulsante `prov-parcel-add`;
    - suggerimenti presi dal cliente (EuiSelectable `prov-parcel-suggestions`);
    - salvataggio `prov-save`, con undo che ripristina il payload precedente;
  - dopo una pesata manuale il flyout si apre da solo (`onWeighingCreated`);
  - la riga mostra i badge BIO, DOP/IGP e la cultivar.
- **QueuePage** (slot `QueueProvenanceBadges`): EuiBadge `prov-badge-organic` e `prov-badge-cert` sulle card e sui suggerimenti.

**Criteri di accettazione**
- pytest (`BE/tests/test_provenance.py`; l'invariante e i gruppi sono in `test_schema_pricing_portal_notices.py` di WP0-BE):
  - **permessi di modifica**:
    - forklift: PUT su pesata non validata 200, su pesata validata 403;
    - office: su pesata validata in una partita in coda 200, se la partita è in molitura 409;
    - admin: 200, con audit before/after;
  - **validazione delle particelle**: comune non ISTAT 400; foglio senza particella 400; 21 particelle 400;
  - **partita BIO con convenzionale**: 400 su `enqueue-weighings`, attach e `weighings/{id}/enqueue`;
  - **gruppi**: due suggerimenti per lo stesso cliente; "accoda" con il gruppo crea due partite;
  - **pesata in partita in coda**: cambiare il flag BIO rendendo la partita incompatibile dà 409;
  - **suggerimenti di particelle**: solo quelle del cliente;
  - **privacy**: il JSON di `public/links/<token>/` non contiene foglio né particella;
  - **cultivar in uso**: DELETE 409; matrice dei ruoli;
  - **audit della cancellazione**: lo snapshot di `weighing.deleted` contiene la provenienza.
- E2E (`E2E/provenance.spec.js`):
  - **PROV-1**: il mulettista crea una pesata manuale. Nel flyout sceglie Coratina, BIO e la particella Bari 12/345. La riga mostra BIO e Coratina.
  - **PROV-2**: due pesate dello stesso cliente, una BIO e una no: compaiono due suggerimenti e "accoda" crea due partite.
  - **PROV-3**: la pagina pubblica del QR di quella pesata non contiene "345".
  - **PROV-4**: il tablet vede il badge BIO sulla card in coda.

### F3 — Listino servizi e addebiti di partita

**Obiettivo**: un listino datato con:
- molitura a kg o a quintale, con prezzo per soci e non soci e un minimo;
- lavaggio, defogliazione, stoccaggio, contenitori.

Gli addebiti di ogni partita sono in parte automatici e in parte inseriti a mano, e si chiudono alla consegna. Nessuna IVA e nessun documento fiscale: arrivano con la Fase 3.

**Storie**
- *admin*: creo il listino 2026/27 valido dal 1/10, oppure copio il precedente. Molitura 13,50 €/q.le per i soci e 15,00 €/q.le per i non soci, con minimo di 2 q.li; lavaggio 1 €/q.le; latta da 5 L a 4 €.
- *office*: alla validazione il prezzo al kg viene dal listino. Sulla partita completata aggiungo 3 latte, vedo il totale e chiudo gli addebiti.
- *admin*: riapro addebiti chiusi per correggerli, con audit.
- *office*: nella pagina dei ricavi vedo anche le integrazioni al minimo e i servizi.
- *tablet, forklift, viewer*: non vedono prezzi.

**Modello dati** (WP0-BE)

| Campo | Tipo | Null / default | Note |
|---|---|---|---|
| `PriceList` (nuovo) | `name` Char(80); `valid_from` Date unique; `notes` Text; `molenda_mode` Char(8): `percent`, `value`; `molenda_percent` Decimal(5,2); `oil_value_per_kg` Decimal(8,2); `created_at`; `created_by` FK User SET_NULL | modo `db_default=""`, gli altri null | i parametri della molenda li usa F6 |
| `PriceListItem` (nuovo) | `price_list` FK CASCADE (`items`); `kind` Char(16): `milling`, `washing`, `defoliation`, `storage`, `container`, `other`; `code` Char(32); `name` Char(120); `unit` Char(10): `kg`, `quintal`, `hour`, `piece`, `flat`, `kg_month`; `price_member` e `price_non_member` Decimal(10,4); `minimum_quantity` Decimal(10,3); `minimum_amount` Decimal(10,2); `auto_apply` Bool; `is_active` Bool; `position` PositiveSmallInt | minimi null; `auto_apply` `db_default=False`; `is_active` `db_default=True` | vincoli: unique (`price_list`, `code`); unique parziale su `price_list` con `kind=milling` e `is_active` |
| `PartitaCharge` (nuovo) | `ticket` FK QueueTicket CASCADE (`charges`); `item` FK PriceListItem PROTECT; `description` Char(120); `unit` Char(10); `quantity` Decimal(10,3); `unit_price` Decimal(10,4); `amount` Decimal(10,2); `is_automatic`, `minimum_applied` e `settled_in_oil` Bool; `created_at`; `created_by` FK SET_NULL | i Bool con `db_default=False` | CASCADE: una partita si elimina solo prima della molitura e senza righe. Con righe o addebiti chiusi la rimozione dalla coda risponde 409 (anche con notifiche al cliente) |
| `QueueTicket.charges_closed_at` | DateTime | null | |
| `QueueTicket.charges_closed_by` | FK User SET_NULL, `related_name="+"` | null | |
| `Weighing.applied_price_per_kg` | AlterField da Decimal(8,2) a Decimal(10,4) | invariato | 13,50 €/q.le diventa esattamente 0,1350 €/kg |

Migrazione `0052_price_list_charges`. È reversibile: il reverse dell'AlterField arrotonda a 2 decimali. Non c'è data migration: senza listino valgono i prezzi di `AppConfiguration`, come oggi.

**Regole**
- **Listino applicabile**: quello con il `valid_from` più recente che sia ≤ della data della partita. La data della partita è la data locale della prima pesata, oppure la data di creazione per le partite manuali. Senza listino si usano i prezzi di `AppConfiguration` (solo molitura in €/kg, senza minimo).
- **Prezzo alla validazione**: `services.weighings.default_price` delega a `pricing.default_milling_price(customer, day)` (seam di WP0-BE, che crea `services/pricing.py` con il comportamento di oggi; WP-LIST lo completa). La funzione prende la voce di molitura attiva. Se l'unità è il quintale, il prezzo si divide per 100. Il prezzo per socio o non socio dipende da `Customer.is_member`.
- **Riga di molitura**: è la somma delle righe delle pesate (`net_kg × applied_price_per_kg`, arrotondate al centesimo come nei ricavi). Per una partita manuale è `olives_kg ×` prezzo.
- **Minimo**: genera una riga automatica "Integrazione al minimo".
  - Se `olives_kg` è sotto il minimo in quantità (convertito in kg), la riga vale (minimo − kg) × prezzo/kg.
  - Se l'importo della molitura è sotto il minimo in euro, la riga vale la differenza.
  - Se ci sono entrambi i minimi si applica l'integrazione più alta.
- **Voci `auto_apply`** (unità kg, q.le o forfait): diventano righe automatiche calcolate su `olives_kg`.
- **Righe manuali**: voce più quantità nell'unità della voce (contenitori a pezzi, stoccaggio in kg × mese, ore). L'importo è quantità × prezzo, al centesimo. Si aggiungono solo con la partita in `milling`, `completed` o `collected` e con gli addebiti aperti. Si eliminano, sempre con gli addebiti aperti, anche quando la partita è tornata in coda da una molitura senza olio: una partita con righe non si rimuove dalla coda (409), quindi prima si eliminano le righe.
- **Chiusura** (STAFF): materializza le righe automatiche con lo snapshot di prezzi e descrizioni e imposta `charges_closed_at`. Da quel momento le righe non si modificano.
  - Lo snapshot vale per i kg e i prezzi della partita: finché gli addebiti sono chiusi, la risposta è 409 `charges_closed` per l'aggiunta di pesate, le modifiche di peso, prezzo applicato o cliente delle sue pesate, la modifica di kg o cliente della partita, il ritorno da molitura a coda (anche con l'undo) e il riprezzamento dei ricavi che la tocca. Prima si riapre (integrazione dell'onda D).
  - Il listino di una partita chiusa è quello delle sue righe automatiche, non quello della prima riga manuale.
- **Riapertura**: solo ADMINS. Elimina le righe automatiche e mantiene quelle manuali.
- **Partita svuotata**: se l'ultima pesata di una partita in coda viene invalidata o eliminata, la partita verrebbe cancellata con le sue righe (CASCADE). La risposta è 409 `partita_has_charges` (o `partita_has_notices` con avvisi inviati), come per la rimozione dalla coda; con addebiti chiusi, 409 `charges_closed`.
- **Audit**: `charges.line_added`, `charges.line_removed`, `charges.closed`, `charges.reopened`, con before/after.
- **Listini già usati**: se un listino è usato da addebiti chiusi, le sue voci non si modificano (409). Per cambiare i prezzi lo si duplica con una nuova data.
- **IVA**: i prezzi sono "IVA esclusa" (solo etichetta). Le aliquote arrivano con la Fase 3 **(da verificare)**.
- **Ricavi** (`/revenue/customers/`):
  - ogni cliente aggiunge le `partita_lines` delle partite con data nel periodo, incluse in `amount_due` e nei totali. Sono tutte le righe di partita tranne la riga base di molitura, che è già rappresentata dalle pesate: quindi l'integrazione al minimo, le voci automatiche e quelle manuali;
  - **lacuna della specifica, corretta nell'onda D:** una partita manuale (kg inseriti a mano, senza pesate) non ha pesate che rappresentino la molitura. Per lei `partita_lines` comprende anche la riga di molitura (`kind: "milling"`, `olives_kg ×` prezzo), salvo un importo zero. Prima mancava dai ricavi;
  - il riprezzamento accetta 4 decimali. È tutto o niente: se una pesata del periodo è in una partita con addebiti chiusi, la risposta è 409 `charges_closed` con `weighing_ids` e `queue_ticket_ids` e nessuna pesata cambia prezzo;
  - **query:** un insieme fisso, mai una per cliente, pesata, partita o riga. Il listino si legge una volta (`pricing.PriceCatalog`): 9 query per `/revenue/customers/` con il controllo del ruolo.

**API**

| Metodo e path | Ruoli | Note |
|---|---|---|
| `GET /api/v1/price-lists/`, `GET /api/v1/price-lists/{id}/`, `GET /api/v1/price-lists/current/?date=` | STAFF | |
| `POST /api/v1/price-lists/` (anche con `copy_from`), `PATCH`, `DELETE` | ADMINS | DELETE: 409 se usato. L'audit di creazione e di eliminazione contiene le voci (`items`: codice, tipo, unità, prezzi, minimi, automatica, attiva) |
| `POST`, `PATCH`, `DELETE /api/v1/price-lists/{id}/items/[{item_id}/]` | ADMINS | 409 se il listino ha addebiti chiusi |
| `GET /api/v1/queue-tickets/{id}/charges/` | STAFF | `{price_list, lines, total, closed}` |
| `POST /api/v1/queue-tickets/{id}/charges/` | STAFF | `{item_id, quantity, note}`. Blocca il listino dopo la partita, come la chiusura e le modifiche del listino: durante un'eliminazione del listino o della voce aspetta e poi risponde 400 `invalid_item`; un errore di integrità residuo è 409 `price_list_changed`, mai 500 |
| `DELETE /api/v1/queue-tickets/{id}/charges/{line_id}/` | STAFF | solo righe manuali con addebiti aperti |
| `POST /api/v1/queue-tickets/{id}/charges/close/` | STAFF | |
| `POST /api/v1/queue-tickets/{id}/charges/reopen/` | ADMINS | |
| `GET /api/v1/revenue/customers/` | STAFF | più `partita_lines` |
| `PATCH /api/v1/revenue/customers/{id}/` | ADMINS | `price_per_kg` fino a 4 decimali |

Funzioni di servizio per gli altri pacchetti (`BE/services/pricing.py`):
- `applicable_price_list(day)`;
- `default_milling_price(customer, day)`;
- `summary(ticket) -> {lines, total, closed}`;
- `close(ticket, actor)`, idempotente;
- `reopen(ticket, actor)`.

**UI**
- **`PriceListPage`**: route `/price_list`, accessibile allo STAFF; le modifiche richiedono `can(user, 'price_list.write')`.
  - EuiSuperSelect del listino (`price-list-select`);
  - pulsanti nuovo e duplica (`price-list-new`, `price-list-copy`);
  - EuiBasicTable delle voci (`price-item-row-<code>`);
  - EuiFlyout della voce: EuiSelect per tipo e unità; EuiFieldNumber per i prezzi con append €/kg o €/q.le; minimi; EuiSwitch auto e attiva; salvataggio `price-item-save`;
  - EuiPanel della molenda con EuiRadioGroup e i campi (`price-molenda-*`);
  - EuiCallOut "IVA esclusa" e "listino in uso: duplicalo".
- **QueuePage** (slot `ChargesButton`): pulsante `charges-open` sulle partite in `milling`, `completed` e `collected`, e su quelle tornate in coda con righe (`ticket.has_charges`: righe presenti o addebiti chiusi, un booleano senza importi, calcolato con un `Exists` nel queryset della coda). Apre un EuiFlyout (`charges-flyout`) con:
  - le righe, con EuiBadge auto, minimo e olio;
  - EuiComboBox della voce (`charges-item`) ed EuiFieldNumber della quantità (`charges-qty`), più il pulsante `charges-add`; l'undo dell'aggiunta è un DELETE;
  - EuiStat del totale (`charges-total`);
  - `charges-close`, con EuiConfirmModal;
  - `charges-reopen`, solo per gli ADMINS.
- **RevenueTodayPage** (slot `RevenuePartitaLines`, montato da WP0-FE nella riga espansa del cliente; la pagina è della spec UX):
  - le righe di partita compaiono sotto il cliente (`revenue-partita-line`);
  - entrano nei totali a video e nel CSV senza toccare la pagina, perché sono già comprese nell'`amount_due` dell'API (il dettaglio riga per riga nel CSV lo aggiunge eventualmente il pacchetto UX che possiede la pagina);
  - il prezzo/kg arriva a 4 decimali.

**Criteri di accettazione**
- pytest (`test_pricing.py`, `test_charges.py`, `test_revenue_range.py`):
  - **listino in vigore**: con listini dal 1/10 e dal 1/12, una partita con prima pesata il 30/11 usa il primo; senza listino valgono i prezzi di `AppConfiguration`;
  - **prezzo alla validazione**: non socio a 15,00 €/q.le dà 0,1500 €/kg; socio a 13,50 dà 0,1350;
  - **minimi**:
    - 150 kg a 12 €/q.le con minimo di 2 q.li: molitura 18,00 + integrazione 6,00 = 24,00;
    - con minimo di 20 € l'integrazione vale 2,00;
    - con entrambi i minimi si applica 6,00;
  - **righe manuali**:
    - 3 latte × 4,00 = 12,00;
    - quantità negativa o non numerica: 400;
    - voce di un altro listino: 400;
  - **stati e chiusura**:
    - riga su una partita in coda: 409;
    - dopo la chiusura, POST e DELETE: 409;
    - riapertura: office 403, admin 200;
    - la chiusura salva lo snapshot: cambiare poi il listino non cambia gli importi;
  - **listino usato**: PATCH di una voce di un listino con addebiti chiusi 409; DELETE del listino usato 409;
  - **ricavi**:
    - totale del cliente = pesate + `partita_lines`, con decimali in stringa;
    - il seed E2E (senza righe di partita) dà gli stessi totali di prima;
  - **ruoli**: GET del listino 200 per office, 403 per tablet, forklift e viewer; POST 403 per office, 201 per admin;
  - **audit**: attore e before/after su ogni mutazione.
- E2E (`E2E/price-list.spec.js`, `E2E/charges.spec.js`):
  - **LIST-1**: l'admin crea un listino con molitura a quintale e minimo. L'ufficio lo vede senza pulsanti di modifica e il PATCH via API dà 403.
  - **LIST-2**: una pesata validata dopo aver creato il listino prende il prezzo dal listino (da €/q.le a €/kg). Il listino si elimina in `afterAll`.
  - **LIST-3**: su una partita completata (creata via helper) l'ufficio aggiunge 2 latte, vede il totale e chiude. "Aggiungi" sparisce e dopo il reload gli addebiti restano chiusi.
  - **LIST-4**: la pagina dei ricavi mostra la riga delle latte sotto il cliente, e il totale del cliente la include, sia a video sia nel CSV.

### F4 — Ricevuta di conferimento con QR e PIN

**Obiettivo**: una ricevuta stampabile (A4 e termica da 80 o 58 mm) per ogni conferimento, numerata per campagna, con il QR del portale e un PIN di 6 cifre. È un documento non fiscale.

La funzione introduce anche il motore PDF (reportlab), che verrà riusato in Fase 3 per cedolino e DDT.

**Storie**
- *forklift, office*: dopo la pesata stampo la ricevuta del cliente sulla termica. Il PIN è stampato e lo vedo anche a video.
- *office*: ristampo una ricevuta persa e il vecchio PIN smette di funzionare.
- *office*: stampo in A4 la copia frantoio, senza PIN, da archiviare.
- *tablet, viewer*: nessun accesso.

**Modello dati** (WP0-BE)

| Campo | Tipo | Null / default | Note |
|---|---|---|---|
| `DeliveryReceipt` (nuovo) | `weighing` OneToOne CASCADE (`receipt`); `campaign` FK PROTECT; `number` PositiveInt; `first_printed_at` (auto); `last_printed_at`; `print_count` | `last_printed_at` null; `print_count` `db_default=0` | unique (`campaign`, `number`) |
| `PublicLink.pin_hash` | Char(128) | `db_default=""` | `make_password` del PIN |
| `PublicLink.pin_issued_at` | DateTime | null | |

Migrazione `0053_delivery_receipt_pin`.

Inoltre, sempre WP0-BE:
- `PublicLink.reissue()` azzera anche il PIN;
- nasce `BE/services/pins.py` con `issue_pin(link) -> str`, `check_pin(link, pin)`, `portal_key(link)`, `verify_portal_key(link, key)`.

**Regole**
- **Numero**: si assegna alla prima stampa con `numbering.allocate("receipt:<campagna>")`. La campagna è `Campaign.for_date` della data locale della pesata. Le ristampe tengono il numero. I numeri possono avere buchi: se la pesata viene eliminata, il numero resta nell'audit `weighing.deleted` (seam di WP0-BE).
- **Copia cliente**: genera un nuovo PIN di 6 cifre con `secrets`, salva solo l'hash e azzera i tentativi di sblocco. Il PIN precedente non vale più.
- **Copia frantoio**: nessun PIN; porta la dicitura "Copia frantoio" e la riga per la firma del conferente.
- **Condizioni**: serve un cliente assegnato (altrimenti 409). La ricevuta si stampa anche se la pesata è da validare: lo stato compare sulla ricevuta.
- **Contenuto**:
  - logo e nome del frantoio;
  - "Ricevuta di conferimento olive n. 12 – campagna 2026/27", con data e ora;
  - numero cliente e nominativo: è un documento consegnato all'interessato da un endpoint autenticato;
  - lordo, cassette, tara e netto, con la fonte;
  - ID alibi, se la pesata viene dalla bilancia e `raw.alibi` è presente **(da verificare** con il verificatore metrico: l'indicatore memorizza solo le pesate stampate, vedi `socket_reader_service.py:160`**)**;
  - provenienza;
  - numero della partita, se è già in coda;
  - QR verso l'URL pubblico della pesata (`public_absolute_url`) e riquadro del PIN;
  - dicitura "Documento non fiscale".
- **Formati**: `a4`, `t80` e `t58` (larghezza in mm, altezza in base al contenuto). Font TTF Unicode (DejaVu Sans, nell'immagine). Lingua `lang=it|en`.
- **Audit** `receipt.printed`: `{weighing_id, number, campaign, copy, format, print_count}`, mai il PIN.

**API**

| Metodo e path | Ruoli | Note |
|---|---|---|
| `POST /api/v1/weighings/{id}/receipt/` | INTAKE | `{format, copy: customer\|mill, lang}`; risponde `application/pdf` con `X-Receipt-Number`, `X-Receipt-Pin` (solo per la copia cliente) e `Cache-Control: no-store` |
| `GET /api/v1/weighings/{id}/receipt/` | INTAKE | `{number, campaign, print_count, last_printed_at, pin_issued_at}` |

Funzione di servizio: `receipts.render_pdf(weighing, *, fmt, copy, lang, pin=None, masked=False) -> bytes`. F5 la usa con `copy="portal", masked=True`.

**UI** (WeighingsPage, slot `useReceiptActions`)
- Azione di riga `receipt-open`, che apre un EuiModal (`receipt-modal`) con:
  - EuiButtonGroup per il formato (`receipt-format`);
  - EuiRadioGroup per la copia (`receipt-copy`);
  - pulsante `receipt-print`, che apre il PDF in una nuova scheda con `lib/print.js`;
  - EuiCallOut con numero e PIN (`receipt-pin`).
- Dopo una pesata manuale compare un toast con "Stampa ricevuta". Con l'EuiSwitch `receipt-auto` il modale si apre da solo.
- Formato preferito e apertura automatica si ricordano per dispositivo.

**Criteri di accettazione**
- pytest (`BE/tests/test_receipts.py`):
  - **numerazione**:
    - la prima stampa prende il numero 1 della campagna e la pesata successiva il 2;
    - la ristampa tiene il numero e porta `print_count` a 2;
    - una pesata del 30/6 stampata il 1/7 appartiene alla campagna precedente;
  - **concorrenza**: stampe concorrenti di pesate diverse non duplicano i numeri;
  - **PIN**:
    - copia cliente: PIN di 6 cifre nell'header, hash diverso dal PIN, `check_pin` ok;
    - una ristampa genera un nuovo PIN e il vecchio fallisce;
    - la copia frantoio non cambia il PIN;
    - `reissue` azzera il PIN;
  - **PDF**:
    - inizia con `%PDF`;
    - con `pageCompression=0` contiene il numero, "Documento non fiscale" e il nome del cliente;
    - `t80` è largo 226,77 pt e `t58` 164,41 pt;
  - **audit**: il JSON dell'audit non contiene il PIN;
  - **alibi**: stampato solo per la sorgente bilancia con `raw.alibi`;
  - **errori e ruoli**: senza cliente 409; forklift e office 200; tablet e viewer 403; anonimo 403.
- E2E (`E2E/receipts.spec.js`):
  - **RIC-1**: il mulettista stampa la copia cliente da 80 mm dalla riga di una pesata. La risposta è un PDF e il modale mostra il numero e un PIN di 6 cifre.
  - **RIC-2**: la ristampa mostra lo stesso numero e un PIN diverso.
  - **RIC-3**: la copia frantoio A4 non cambia il PIN, verificato con `GET /receipt/` (`pin_issued_at` invariato).

### F5 — Portale cliente dal QR

**Obiettivo**: la pagina del QR (`/public/weighing?t=`) diventa il portale della partita.
- Chiunque vede la vista mascherata di oggi.
- Con il PIN della ricevuta si vedono stato, pesate, olio, addebiti e consegna, e si scarica la ricevuta.

**Storie**
- *cliente (anonimo)*: inquadro il QR della ricevuta, inserisco il PIN e vedo a che punto è la partita, quanto olio è uscito e quanto pago. Scarico la ricevuta.
- *office*: se il PIN del cliente è bloccato, rigenero il link e ristampo.
- *chi guarda la TV*: vede solo la vista mascherata, perché il PIN è sulla carta.

**Modello dati**: nessun campo nuovo. Usa `PublicLink`, `DeliveryReceipt`, `PartitaCharge` e `OilSettlement`.

**Regole**
- **Tentativi sul PIN**: si contano sugli stessi contatori dello sblocco con data di nascita (`unlock_failures`):
  - 5 errori bloccano per 1 ora;
  - 15 errori disattivano lo sblocco finché l'ufficio non rigenera il link.

  In più c'è il throttle per IP `PublicUnlockRateThrottle`. Un link senza PIN risponde 409.
- **Chiave del portale**: un PIN corretto restituisce una `portal_key` firmata (TimestampSigner con salt dedicato, sul link e su `pin_issued_at`), valida 30 minuti. Una ristampa con nuovo PIN o un `reissue` la invalidano.
- **Payload** (allow-list in `BE/public_payloads.py`):
  - branding;
  - partita: numero, campagna, stato, ETA pubbliche, kg;
  - cliente: numero cliente e nome mascherato;
  - ricevuta: numero e campagna;
  - pesate: data, lordo, tara, cassette, netto, cultivar, BIO, DOP/IGP, data di raccolta;
  - olio: kg, L, resa %, data di completamento;
  - addebiti: righe, totale, chiusi o aperti, "IVA esclusa";
  - consegna: molenda in kg, olio restituito in kg, importo da pagare in denaro, data.

  Non contiene mai nome completo, CF, P.IVA, telefono, email, indirizzo o particelle.
- **Risposte e audit**: `Cache-Control: no-store`. L'audit `public.portal_unlocked` (attore anonimo) si scrive solo per i successi.
- **Ricevuta dal portale**: `render_pdf(copy="portal", masked=True)`, cioè con il nome mascherato e senza PIN.
- **Rischio noto**: il token del QR compare anche sulla TV, quindi un estraneo può bruciare i tentativi di un cliente. La mitigazione è rigenerare il link dall'ufficio, e l'evento resta nell'audit. Un token separato per la ricevuta è un'alternativa da valutare (§7, D4).

**API**

| Metodo e path | Ruoli | Note |
|---|---|---|
| `POST /api/v1/public/links/<token>/pin/` | pubblico, con throttle | `{pin}`; risposte: 200 `{portal_key, expires_in}`, 403, 409, 410, 429 |
| `GET /api/v1/public/links/<token>/portal/` | pubblico + `PortalKeyRequired` (header `X-Portal-Key`) | link revocato o scaduto: 410, con qualsiasi chiave; senza chiave: 401 `{pin_required: true}` |
| `GET /api/v1/public/links/<token>/portal/receipt/` | pubblico + `PortalKeyRequired` | PDF |

**UI** (`PublicWeighingPage`)
- Resta la vista attuale, con in più un EuiForm per il PIN:
  - EuiFieldText `portal-pin` con `inputMode="numeric"` e massimo 6 caratteri;
  - pulsante `portal-unlock`;
  - EuiCallOut `portal-error` per gli errori.
- Dopo lo sblocco la pagina mostra:
  - lo stato con EuiStepsHorizontal (`portal-steps`);
  - olio e resa con EuiStat (`portal-oil`);
  - le tabelle delle pesate (`portal-weighings`), degli addebiti (`portal-charges`) e della consegna (`portal-delivery`);
  - il pulsante della ricevuta (`portal-receipt`) e "Esci".
- La chiave sta in sessionStorage (`oilmill-portal:<token>`). Con la partita in coda o in molitura la pagina si aggiorna ogni 60 secondi.

**Criteri di accettazione**
- pytest (`BE/tests/test_portal.py`):
  - **PIN**:
    - corretto: 200 con la chiave; errato: 403;
    - dopo 5 errori: 429 anche col PIN giusto; dopo 15: 429 fino al `reissue`;
    - link senza PIN: 409; link scaduto: 410;
    - i contatori sono condivisi con lo sblocco tramite data di nascita;
  - **chiave**:
    - mancante o alterata: 401;
    - scaduta dopo 31 minuti: 401;
    - dopo una ristampa con nuovo PIN: 401;
  - **privacy**: un test scorre il JSON e cerca i valori seminati per il cliente. Nessuna chiave o valore deve corrispondere a nome completo, nome, cognome, CF, P.IVA, telefono, cellulare, email, indirizzo, foglio o particella;
  - **contenuto**: addebiti e consegna compaiono solo se esistono; decimali in stringa; `no-store`;
  - **PDF del portale**: senza nome completo e senza PIN;
  - **audit**: `public.portal_unlocked` con `actor_type` anonymous.
- E2E (`E2E/portal.spec.js`, contesto anonimo):
  - **PORT-1**: senza PIN si vede la vista mascherata. Un PIN errato dà errore. Il PIN giusto, preso da una stampa fatta come admin, mostra lo stato e le pesate, senza nome completo né particella.
  - **PORT-2**: dopo la molitura con olio in kg, inserita via API, il portale mostra kg, litri e resa. Dopo la consegna con molenda mostra la molenda e l'olio restituito.
  - **PORT-3**: dopo 5 PIN errati compare il messaggio di blocco e anche il PIN giusto viene rifiutato.
  - **PORT-4**: "Scarica ricevuta" restituisce un PDF.
  - **PORT-5**: dopo una ristampa la sessione del portale chiede il nuovo PIN e il vecchio viene rifiutato.

### F6 — Molenda e consegna dell'olio

**Obiettivo**: alla consegna l'ufficio registra come si paga:
- in denaro;
- in olio (molenda), a percentuale o a controvalore.

Registra anche i kg trattenuti, l'olio restituito e il residuo da pagare. Poi chiude gli addebiti e passa la partita a "ritirata".

Restano fuori le restituzioni parziali e il conto deposito, che richiedono i lotti.

**Storie**
- *office*: il cliente paga la molitura in olio. Con molenda al 10 % su 37,79 kg trattengo 3,78 kg e ne consegno 34,01. Latte e lavaggio li paga in contanti.
- *office*: arrotondo la molenda a 4 kg e indico il motivo. Carico la molenda nella botte del frantoio.
- *office*: ho sbagliato, annullo la consegna e la partita torna "pronta".
- *admin*: imposto modo e parametri della molenda nel listino (F3).
- *tablet*: può ancora segnare "ritirato" senza saldo, come oggi. Nessun accesso alla consegna per tablet, forklift e viewer.

**Modello dati** (WP0-BE)

| Campo | Tipo | Null / default | Note |
|---|---|---|---|
| `OilSettlement` (nuovo) | `ticket` OneToOne QueueTicket PROTECT (`settlement`); `payment_mode` Char(8): `cash`, `oil`; `oil_produced_kg` Decimal(10,2); `molenda_mode` Char(8); `molenda_rate` Decimal(8,2); `molenda_kg_computed` e `molenda_kg` Decimal(10,2); `override_reason` Char(200); `oil_returned_kg`, `amount_total`, `amount_settled_in_oil`, `amount_due_cash` Decimal(10,2); `tank_movement` FK TankMovement SET_NULL; `delivered_at`; `delivered_by` FK SET_NULL; `notes` Text | `molenda_mode` `db_default=""`; `molenda_rate` null; kg della molenda e `amount_settled_in_oil` `db_default=0`; `tank_movement` null | |

Migrazione `0054_oil_settlement`.

Seam di WP0-BE in `services.queue.transition`: il passaggio `collected → completed` è rifiutato (409) se esiste una consegna. Vale anche per l'undo generico.

**Regole**
- **Quando si registra**:
  - su una partita `completed`, che passa a `collected` nella stessa transazione. L'evento è `queue.delivered`, quindi l'undo generico non lo annulla;
  - su una partita `collected` senza consegna: si registra soltanto.

  Se la consegna esiste già: 409.
- **Addebiti**: righe e totale vengono da `pricing.summary`; la consegna chiude gli addebiti con `pricing.close`.
- **Pagamento in denaro**: `amount_due_cash` = totale.
- **Pagamento in olio (molenda)**: richiede `oil_kg` > 0 e un modo nel listino applicabile.
  - `percent`: molenda = `oil_kg` × % / 100. Per default copre le righe di molitura, minimo compreso.
  - `value`: molenda = importo delle righe coperte / `oil_value_per_kg`. Per default copre tutte le righe.
  - Le righe coperte si possono scegliere (`covered_line_ids`) e ricevono `settled_in_oil=True`.
  - I kg si arrotondano a 0,01 (HALF_UP).
  - È ammesso un override con motivo (0 ≤ molenda ≤ olio prodotto). L'audit registra sia il valore calcolato sia quello applicato.
  - `oil_returned_kg` = `oil_kg` − molenda; `amount_due_cash` = totale − importo coperto.
- **Botte** (facoltativa, `tank_id`): si registra un carico di molenda kg / densità del batch, in litri a 0,01, con la nota "Molenda partita n/campagna". La botte viene bloccata e la capienza controllata (409 se viene superata).
- **Annulla consegna** (STAFF): possibile solo se la partita è ancora `collected` con quella consegna. Nella stessa transazione:
  1. lock della capienza, poi del ticket;
  2. eliminazione della consegna e del movimento creato;
  3. riapertura degli addebiti;
  4. `transition(..., COMPLETED, expect_status=COLLECTED)`.

  L'undo in UI si registra dopo la risposta ok.
- **Fiscale e SIAN**: IVA, permuta e documento della molenda arrivano con la Fase 3 **(da verificare con il commercialista)**. Il passaggio da conto terzi a conto proprio nel SIAN arriva con la Fase 4. I dati per farlo (kg, data, partita) restano salvati.
- **Collegamento con i pagamenti**: `amount_due_cash` è l'input della specifica sui pagamenti (§6).

**API** (STAFF)

| Metodo e path | Note |
|---|---|
| `GET /api/v1/queue-tickets/{id}/delivery/preview/?payment=oil&covered=1,2` | calcolo senza salvare |
| `POST /api/v1/queue-tickets/{id}/delivery/` | `{payment_mode, covered_line_ids?, molenda_kg?, override_reason?, tank_id?, notes?}` |
| `GET /api/v1/queue-tickets/{id}/delivery/` | |
| `POST /api/v1/queue-tickets/{id}/delivery/undo/` | |

Serializer della partita (WP0-BE): `settlement {payment_mode, molenda_kg, oil_returned_kg, amount_due_cash, delivered_at}`, oppure null. È null anche per chi non è STAFF (tablet, forklift, viewer), che non accede alla consegna. Con una consegna, `allowed_transitions` di una partita `collected` non contiene `completed`.

**UI** (QueuePage, slot `DeliveryButton`)
- Il pulsante `delivery-open` compare per lo STAFF sulle partite `completed` e su quelle `collected` senza consegna. Apre un EuiModal (`delivery-modal`) con:
  - olio prodotto in kg e L e resa, in un EuiDescriptionList;
  - EuiRadioGroup per il pagamento (`delivery-payment`);
  - EuiCheckboxGroup delle righe coperte (`delivery-covered`);
  - EuiStat della molenda (`delivery-molenda-kg`) e dell'olio da restituire (`delivery-returned-kg`);
  - override e motivo (`delivery-override`, `delivery-override-reason`);
  - EuiSelect della botte (`delivery-tank`);
  - EuiStat dell'importo in denaro (`delivery-cash-due`);
  - pulsante di conferma `delivery-confirm`.
- Una card `collected` con consegna mostra il badge `delivery-badge` e il pulsante `delivery-undo`.

**Criteri di accettazione**
- pytest (`BE/tests/test_molenda.py`):
  - **percentuale**: 10 % su 37,79 kg dà 3,78 kg, con 34,01 kg restituiti. Copre la molitura da 55,00 €, quindi il dovuto è totale − 55,00;
  - **controvalore**: righe per 55,00 € a 9,00 €/kg danno 6,11 kg;
  - **override**:
    - 4,00 kg con motivo: ok, con audit che registra 3,78 calcolato e 4,00 applicato;
    - senza motivo: 400;
    - oltre l'olio prodotto: 400;
  - **precondizioni**: pagamento in olio senza `oil_kg` o senza modo nel listino: 400; pagamento in denaro senza `oil_kg`: ok;
  - **stati**:
    - la consegna porta `completed` a `collected`, chiude gli addebiti e marca `settled_in_oil` le righe coperte;
    - seconda consegna: 409; partita in coda: 409;
  - **undo**:
    - la partita torna `completed`, consegna e movimento spariscono, gli addebiti si riaprono;
    - `set-status` da `collected` a `completed` con una consegna presente: 409;
  - **botte**: il movimento di carico vale kg / densità in litri; oltre la capienza: 409;
  - **concorrenza**: di due consegne simultanee ne riesce una sola;
  - **ruoli**: office e admin 200; tablet, forklift e viewer 403.
- E2E (`E2E/molenda.spec.js`). La partita completata si crea con l'helper: 275 kg di un non socio, 41,25 L, cioè 37,79 kg. Si usa la molenda del listino E2E, al 10 %:
  - **MOL-1**: il modale mostra 3,78 kg di molenda e 34,01 kg da restituire. Dopo la conferma la card è "ritirata" con il badge della molenda.
  - **MOL-2**: "Annulla consegna" riporta la partita a "pronta" e "Ritirato" è di nuovo disponibile.
  - **MOL-3**: con pagamento in denaro e 2 latte, il modale mostra l'importo dovuto. Dopo la conferma la partita è ritirata.
  - **MOL-4**: il tablet non vede "Consegna".

### F7 — Statistiche di campagna

**Obiettivo**: confrontare le campagne, anche alla stessa data, e analizzarle per cliente, zona e cultivar, con esportazione CSV.

**Storie**
- *admin, office*: a metà novembre confronto la campagna con la precedente alla stessa data: kg conferiti, olio, resa, clienti, ricavi.
- *office*: vedo i clienti che hanno conferito meno dell'anno scorso.
- *admin*: vedo la resa per comune di provenienza e per cultivar.
- *tablet, forklift, viewer*: nessun accesso.

**Modello dati**: nessun campo nuovo. L'indice su `Weighing.occurred_at` lo crea WP0-BE.

**Definizioni**
- **Campagna**: è la `Campaign` (1/7-30/6).
  - Pesate: si filtrano per intervallo di datetime da inizio 00:00 a fine+1 00:00, Europe/Rome. Non si usa `__date`, così l'indice resta utilizzabile. Si contano solo le pesate validate.
  - Partite: si filtrano per `QueueTicket.campaign`.
- **KPI**:
  - kg conferiti e numero di conferimenti;
  - clienti e quota in kg dei soci;
  - partite e kg moliti;
  - olio in kg e in L;
  - resa ponderata: Σ kg di olio / Σ kg di olive delle partite con olio registrato;
  - kg medi per partita;
  - kg di molenda;
  - ricavi, calcolati con `analytics.revenue_by_customer` sull'intervallo (includono le righe di partita quando c'è F3);
  - delta % rispetto alla campagna di confronto (null se il valore precedente è 0).
- **"A pari data"** (`as_of=MM-GG`, default oggi per la campagna corrente): entrambe le campagne si troncano allo stesso giorno.
- **Serie giornaliera**: kg conferiti, kg moliti, kg di olio e cumulati. La chiave `day_of_campaign` (giorni dal 1/7) permette di sovrapporre le campagne.
- **Zone**:
  - comune del cliente (`Customer.comune_code`);
  - provincia del cliente;
  - comune di provenienza, preso dalla prima particella. Senza particelle la zona è "Non indicato".

  I nomi vengono dal dataset ISTAT.
- **Cultivar**: kg per cultivar della pesata. La resa si calcola solo sulle partite mono-cultivar; le altre finiscono in "Miscela".
- **Prestazioni**: aggregati in SQL, al massimo 8 query per endpoint.
  - Eccezione (onda D): i KPI di `/stats/campaigns/` includono i ricavi calcolati come la pagina dei ricavi, con le righe di partita di F3. Costano 11 query per una campagna e 4 in più per la campagna di confronto (15 con due). Configurazione e listini si leggono una volta per tutte le campagne. Il conto è costante: il test "never grows" verifica che non cresca con clienti, pesate, partite e righe.

**API** (STAFF)

| Metodo e path | Note |
|---|---|
| `GET /api/v1/campaigns/` | elenco delle campagne |
| `GET /api/v1/stats/campaigns/?ids=3,2&as_of=11-12` | KPI e delta |
| `GET /api/v1/stats/campaigns/{id}/daily/` | serie giornaliera |
| `GET /api/v1/stats/campaigns/{id}/customers/?compare={id}&order=-weighed_kg&limit=50&offset=0` | `limit` massimo 500 |
| `GET /api/v1/stats/campaigns/{id}/zones/?by=customer_comune\|customer_province\|origin_comune` | |
| `GET /api/v1/stats/campaigns/{id}/cultivars/` | |

**UI** (StatsPage)
- EuiTabs "Operatività", con il contenuto attuale, e "Campagne" (`cstats-tab`).
- EuiSuperSelect per campagna e confronto (`cstats-campaign`, `cstats-compare`) ed EuiSwitch "a pari data" (`cstats-as-of`).
- EuiStat per ogni KPI con EuiBadge del delta (`cstats-kpi-<nome>`).
- LineSeries cumulata sovrapposta (`cstats-chart`).
- Tabelle `DataTable` dei clienti, delle zone (con EuiButtonGroup per il tipo di zona) e delle cultivar (`cstats-customers`, `cstats-zones`, `cstats-cultivars`).
- CSV con `toCsv` (`cstats-export-<tabella>`).

**Criteri di accettazione**
- pytest (`BE/tests/test_campaign_stats.py`):
  - **perimetro e fuso**: si contano solo le pesate validate; una pesata alle 23:30 del 30/6 (ora italiana) appartiene alla campagna che si chiude; una all'00:30 del 1/7 alla nuova;
  - **resa ponderata**: con due partite, 100 kg → 15 kg e 300 kg → 36 kg, vale 12,75 %;
  - **confronto**:
    - "a pari data" tronca la campagna precedente;
    - delta con valore precedente 0: null;
  - **tabelle**:
    - per cliente: ordinamento, `compare`, `limit`;
    - zone dalla prima particella, "Non indicato" se mancano le particelle;
    - resa per cultivar solo sulle partite mono-cultivar;
  - **prestazioni e ruoli**: `django_assert_max_num_queries(8)`; STAFF 200, tablet, forklift e viewer 403.
- E2E (`E2E/campaign-stats.spec.js`):
  - **STAT-1**: l'ufficio legge i kg conferiti della campagna corrente, crea via API una pesata validata da 100 kg e ricarica. Il KPI cresce esattamente di 100 kg.
  - **STAT-2**: dopo aver creato via API due pesate validate datate un anno fa, il confronto mostra la campagna precedente e i delta.
  - **STAT-3**: la tabella dei clienti è ordinata per kg. Il CSV esportato ha BOM e separatore ";".
  - **STAT-4**: per il tablet la pagina non è accessibile e l'API risponde 403.

### F8 — Avvisi "olio pronto" con template e consenso

**Obiettivo**: messaggi email e SMS configurabili in it ed en, con segnaposto per kg, litri, resa e link. Il consenso viene registrato e l'invio è asincrono con Celery, con esito visibile. L'invio è singolo oppure "avvisa tutti i pronti". In questa onda non c'è invio automatico (§7, D10).

**Storie**
- *admin*: scrivo l'SMS "olio pronto" con `{oil_kg}` e `{portal_url}` e ne vedo l'anteprima su una partita vera.
- *office*: registro il consenso del cliente agli avvisi via SMS o email e la sua lingua.
- *office*: sulla partita pronta premo SMS e vedo "in invio", poi "inviato" oppure il motivo dell'errore.
- *office*: a fine giornata avviso tutti i clienti con olio pronto non ancora avvisati.
- *tablet, forklift, viewer*: nessun accesso.

**Modello dati** (WP0-BE)

| Campo | Tipo | Null / default | Note |
|---|---|---|---|
| `NotificationTemplate` (nuovo) | `event` Char(32), senza choices; `channel` Char(8): `email`, `sms`; `language` Char(2); `subject` Char(150); `body` Text; `is_active` Bool; `updated_at`; `updated_by` FK SET_NULL | `language` `db_default="it"`; `is_active` `db_default=True` | unique (`event`, `channel`, `language`); gli eventi si validano nel servizio, così uno nuovo non richiede una migrazione; per ora c'è solo `oil_ready` |
| `CustomerNotification` (nuovo) | `ticket` FK CASCADE (`notifications`); `template` FK SET_NULL; `event`; `channel`; `language`; `status`: `queued`, `sent`, `failed`, `skipped`; `error_code` Char(40); `requested_by` FK SET_NULL; `created_at`; `sent_at` | `sent_at` null | non salva né il testo né il recapito |
| `Customer.consent_email`, `Customer.consent_sms` | Bool | `db_default=False` | |
| `Customer.consent_updated_at` | DateTime | null | |
| `Customer.preferred_language` | Char(2) | `db_default="it"` | |

Migrazioni:
- `0055_notifications_consent`: schema.
- `0056_seed_notification_templates`: data migration con 4 template (it/en × email/sms). Il reverse li elimina.

**Regole**
- **Segnaposto ammessi**: `{mill_name}`, `{customer_number}`, `{first_name}`, `{queue_number}`, `{campaign}`, `{oil_kg}`, `{oil_liters}`, `{yield_percent}`, `{completed_at}`, `{portal_url}`.
  - Al salvataggio sono rifiutati con 400 i campi sconosciuti, gli accessi ad attributi o indici (`{x.y}`, `{x[0]}`) e le format spec.
  - I valori arrivano già formattati nella lingua del cliente.
  - Un SMS oltre 480 caratteri genera un avviso, non un errore.
- **Controlli prima dell'invio**, per ogni canale e in quest'ordine:
  1. template attivo nella lingua del cliente, con fallback su it;
  2. consenso;
  3. recapito presente;
  4. canale abilitato in Amministrazione.

  Se un controllo fallisce, l'avviso diventa `skipped` con un `error_code`: `no_template`, `no_consent`, `no_contact`, `channel_disabled`.
- **Invio**: se i controlli passano, l'avviso diventa `queued` e il task Celery parte in `transaction.on_commit`, protetto da try/except. Con il broker irraggiungibile diventa `failed` con `broker_unavailable`, senza mai un 500.
- **Task**:
  - idempotente: lavora solo sugli avvisi `queued`;
  - timeout di 10 s e 3 tentativi con backoff sugli errori di rete;
  - esito `sent` oppure `failed` con `smtp_error` o `sms_http_<codice>`; non salva mai il testo dell'errore, che può contenere il recapito;
  - pubblica `customer_notification.updated` (id e stato) con `publish_after_commit`, senza push.
- **Partite ammesse e invio in blocco**: solo partite `completed` o `collected`, come oggi. "Avvisa i pronti" considera le partite `completed` senza un avviso `sent` o `queued` per l'evento, e restituisce i conteggi per stato.
- **Compatibilità**: `subject` e `message` nella richiesta non sono più accettati, perché il testo viene dal template.
- **Consenso**: per un avviso di servizio la base giuridica potrebbe essere il contratto e non il consenso **(da verificare con il consulente privacy)**. Il campo registra comunque la preferenza di contatto. Per i clienti esistenti il consenso parte spento, finché l'ufficio non lo registra.
- **Audit**:
  - `customer.consent_changed`, con before/after dei booleani e della lingua;
  - `customer.notification_requested`, con ticket, canali e stati;
  - `notification_template.updated`.

**API**

| Metodo e path | Ruoli | Note |
|---|---|---|
| `GET`, `POST /api/v1/notification-templates/`; `GET`, `PATCH /api/v1/notification-templates/{id}/` | ADMINS | |
| `POST /api/v1/notification-templates/{id}/preview/` | ADMINS | `{ticket_id?}` → `{subject, body, warnings}` |
| `POST /api/v1/notifications/customer/` | STAFF | stesso contratto di oggi `{ticket_id, channels}`; risponde 202 `{results: {canale: {ok, status, notification_id, detail}}}`, dove `ok` significa "accettato" |
| `POST /api/v1/notifications/oil-ready/bulk/` | STAFF | `{channels}` → `{queued, skipped, by_reason}` |
| `GET /api/v1/customer-notifications/?ticket_id=` | STAFF | |
| `PUT /api/v1/customers/{id}/notification-consent/` | STAFF | `{consent_email, consent_sms, preferred_language}` |

**UI**
- **`NotificationTemplatesPage`** (route `/notification_templates`, ADMINS):
  - EuiBasicTable dei template (`notice-template-row-<evento>-<canale>-<lingua>`);
  - EuiFlyout di modifica con oggetto, EuiTextArea per il testo (`notice-template-body`), EuiBadge cliccabili per i segnaposto (`notice-placeholder-<nome>`), EuiSwitch "attivo";
  - EuiCallOut con anteprima ed errori (`notice-preview`), e uno che avvisa se il canale non è configurato.
- **QueuePage**:
  - `NotifyActions`: i pulsanti di oggi (`queue-notify-email`, `queue-notify-sms`), con EuiToolTip del motivo quando l'invio non è possibile ed EuiBadge dell'ultimo esito (`notice-status`);
  - `QueueNoticeToolbar`: pulsante `notice-bulk` con EuiConfirmModal e riepilogo.
- **CustomersPage** (slot `ConsentPanel`, solo per i clienti esistenti): EuiSwitch `notice-consent-email` e `notice-consent-sms`, EuiSelect della lingua, data dell'ultimo aggiornamento, pulsante `notice-consent-save`. Il salvataggio usa l'endpoint dedicato e registra l'undo dopo l'ok.

**Criteri di accettazione**
- pytest (`BE/tests/test_notices.py`):
  - **template**:
    - modifica: admin 200, office 403;
    - segnaposto sconosciuto, `{first_name.__class__}` e `{oil_kg:.2f}`: 400;
    - rendering: "37,79" in it e "37.79" in en; senza template en si usa quello it;
  - **controlli prima dell'invio**:
    - senza consenso: `skipped/no_consent`;
    - senza email: `skipped/no_contact`;
    - canale spento: `skipped/channel_disabled`;
  - **invio email**: con tutto in regola diventa `queued`, poi `sent` (eager), con 1 messaggio in `mail.outbox` che contiene "37,79";
  - **invio SMS**: webhook mockato 200 → `sent`; 500 → `failed/sms_http_500`;
  - **robustezza**:
    - `delay` che solleva: risposta 202 e `failed/broker_unavailable`;
    - eseguire il task una seconda volta non reinvia;
  - **invio in blocco**: solo le partite completate non già avvisate, con i conteggi;
  - **privacy**: audit e `CustomerNotification` senza email, telefono né testo (asserzione sul JSON);
  - **consenso**: office 200 con audit before/after; forklift 403;
  - **stato della partita**: partita in coda → 400.
- E2E (`E2E/notices.spec.js`):
  - **AVV-1**: l'admin modifica il template SMS e inserisce `{oil_kg}` dal badge. L'anteprima mostra i kg; un segnaposto inventato dà errore. Il template si ripristina in `afterAll`.
  - **AVV-2**: senza consenso il pulsante SMS della partita pronta è disabilitato e mostra il motivo. Dopo che l'ufficio registra il consenso dalla scheda cliente, il pulsante si abilita.
  - **AVV-3**: con l'email abilitata verso un SMTP irraggiungibile (`127.0.0.1:1`, impostato via API), l'avviso passa da "in invio" a "non inviato" e la pagina non mostra errori.
  - **AVV-4**: "Avvisa i pronti" mostra il riepilogo di accodati e saltati.

---

## 5. Pacchetti di lavoro

### 5.1 Regole per gli agenti
1. **Branch e worktree**:
   - ogni pacchetto ha un branch `fase-2/c-<id>` in un worktree proprio, creato con `git worktree add ../oilmill-c-<id> -b fase-2/c-<id> fase-2/base`. Il prefisso `c-` distingue questi pacchetti dai `wpN` della spec UX;
   - i pacchetti dell'onda 2 partono da `fase-2/integrazione`, dopo i merge delle loro dipendenze.
2. **Confini dei file**: il pacchetto tocca solo i file della sua riga nel §5.4.
   - Se gli serve altro (un campo, una migrazione, un file condiviso), si ferma e apre una *richiesta di fondamenta* all'orchestratore. L'orchestratore la committa su `fase-2/base` e il pacchetto fa rebase.
   - Prima del merge l'orchestratore controlla `git diff --name-only fase-2/integrazione...HEAD` rispetto al §5.4.
3. **File riservati**:
   - nessun pacchetto d'onda modifica `models.py`, `migrations/`, `serializers.py`, `permissions.py`, `CFG/urls.py`, `routes.jsx`, `main.jsx`, `WEB/lib/*`, `factories.py`, `seeding.py`, `pyproject.toml`, `uv.lock`, il Dockerfile, `E2E/helpers/fase2.js` o `CLAUDE.md`;
   - nessuno tocca i file che la spec UX assegna ai suoi pacchetti (§6.1);
   - `makemigrations --check` deve restare pulito.
4. **i18n**:
   - le chiavi vanno solo nel namespace del pacchetto (§5.3), identiche in `it` ed `en`;
   - si inseriscono *subito dopo la riga di apertura del blocco*, come prescrive anche la spec UX. WP0-FE crea ogni blocco nuovo con la sola chiave `"_owner"`, che resta l'ultima: ogni inserimento aggiunge righe senza modificarne, e git le unisce senza conflitti;
   - non si cambiano chiavi di altri namespace, e `common` è congelato. Per cambiare un testo esistente si crea una chiave nuova nel proprio namespace.
5. **Slot e seam**: non si spostano né si rinominano. Le props sono fissate nel §5.5.
6. **Test**:
   - pytest su servizi e API, con la matrice dei ruoli;
   - vitest sugli helper puri;
   - uno spec E2E proprio, con i dati creati via helper;
   - prima del merge passano l'intera suite backend, vitest e l'intera suite E2E, non solo i test del pacchetto.
7. **Stack isolati**:
   - test backend: `docker compose -p oilmill-c-<id> --profile test run --rm backend-test`;
   - E2E: `E2E_PROJECT=oilmill-c-<id>-e2e dev/e2e/run.sh tests/e2e/<spec>`;
   - niente stack di sviluppo con porte pubblicate in parallelo.
8. **Sequenza dentro il pacchetto**:
   1. backend con l'agente `backend-django`;
   2. frontend con `frontend-eui`;
   3. E2E con `e2e-playwright`;
   4. `/verifica`;
   5. review del `revisore`;
   6. commit in Conventional Commits.

   Per WP-PROV e WP-MOL serve prima un parere breve di `esperto-frantoio` (regole BIO/DOP e cultivar; modi della molenda), allegato al commit.
9. **Remoto**: niente push e niente PR. I merge su `fase-2/base` (fondamenta) e su `fase-2/integrazione` (onde) li fa l'orchestratore in locale, con `--no-ff`. Il remoto si tocca solo su conferma dell'utente.

### 5.2 Fondamenta (onda 0, in parallelo)

**WP0-BE** (backend-django, 3,5 gg)
1. **Modelli e migrazioni** dal `0048` al `0056`, come al §4:
   - `0048_oil_kg_density`;
   - `0049_backfill_oil_kg` (dati);
   - `0050_provenance` (con indice);
   - `0051_seed_cultivars` (dati);
   - `0052_price_list_charges`;
   - `0053_delivery_receipt_pin`;
   - `0054_oil_settlement`;
   - `0055_notifications_consent`;
   - `0056_seed_notification_templates` (dati).

   I numeri sono indicativi: si parte dal primo libero. La migrazione della spec UX viene dopo queste, nella stessa catena.
2. **Backend di F1**, completo:
   - `services/oil.py` per conversioni, resa e normalizzazione;
   - `record_oil`, `transition` e `advance` accettano `oil_kg`;
   - `_oil_inputs` in `views/queue.py`;
   - `MillingBatchViewSet` con `roles_required(*QUEUE_OPERATORS)`;
   - `test_oil_kg.py`, con i criteri di F1.
3. **Serializer**:
   - in sola lettura: campi olio del batch, `provenance` di pesata e partita, `receipt_number`, `charges_closed_at`, `settlement`, consenso del cliente;
   - scrivibili: densità e resa attesa in `AppConfigurationSerializer`;
   - `applied_price_per_kg` a (10,4) anche nei serializer della pesata manuale.
4. **Seam**:
   - `services/weighings.delete`: lo snapshot include provenienza e numero di ricevuta;
   - `services/weighings.default_price` delega a `services/pricing.default_milling_price`. Il file `pricing.py` si crea con il comportamento di oggi;
   - `services/queue.transition`: blocco del passaggio `collected → completed` con una consegna presente;
   - `services/partita._check`: invariante BIO/DOP più `partita_group_key(weighing)`;
   - `free_weighings(customer, group=None)`;
   - `views/queue.py`: `suggestions` con `group` ed `enqueue-weighings` per gruppo;
   - `services/notices.py` con il task Celery `send_notification_task(notification_id)` vuoto, importato in `tasks.py` perché il worker lo registri;
   - `PublicLink.reissue` azzera il PIN;
   - `realtime.publish_after_commit(groups, payload, push=False)`.
5. **PIN e chiave del portale**: `services/pins.py` e `permissions.PortalKeyRequired`, implementati e testati.
6. **Moduli vuoti** con `urlpatterns = []`, inclusi in `CFG/urls.py` prima del router: `views/{provenance,pricing,receipts,portal,molenda,campaign_stats,notices}.py`.
7. **Seed e dati di test**:
   - `factories.py`: factory di tutti i nuovi modelli;
   - `oilmill_dev/seeding.py` (`wipe_operational_data`) e reset di debug (`oilmill_dev/views.py`; la gestione utenti è in `views/users.py`): l'ordine delle cancellazioni mette consegne, addebiti, notifiche, ricevute e particelle prima di partite, pesate e campagne, e comprende i listini;
   - `seed_e2e`:
     - aggiunge il "Listino E2E", valido dall'inizio della campagna corrente, con le voci:
       - `MOL`: molitura a kg, 0,1500/0,2000 €/kg (i prezzi attuali del seed);
       - `LAV`: lavaggio, 1,0000/1,5000 €/q.le;
       - `LAT5`: latta da 5 L, 4,0000 € al pezzo;
       - `STO`: stoccaggio, 0,0500 €/kg al mese;
     - imposta la molenda del listino al 10 %, con olio valorizzato a 9,00 €/kg;
     - mette l'olio in kg sui batch seminati (41,25 L → 37,79 kg).
8. **Dipendenze**: `reportlab` in `pyproject.toml` e `uv.lock`; nel Dockerfile `fonts-dejavu-core`.
9. **Test di Fase 1 da aggiornare** per i prezzi a 4 decimali: `test_weighing_lifecycle.py`, `test_revenue_range.py`, `test_weighing_price.py`, `test_seeding.py`.
10. **Test nuovi** (`test_schema_pricing_portal_notices.py`, `test_pins.py`):
    - vincoli e unicità;
    - migrazioni indietro fino all'ultima di Fase 1 (oggi `0047`) e di nuovo avanti; backfill e seed;
    - campi esposti dai serializer;
    - seam;
    - PIN e chiave del portale.
11. **`CLAUDE.md`, sezione Mappa**: aggiunge `oilmill/views/<funzione>.py` con i propri `urlpatterns` e `src/features/<pacchetto>/`.

**WP0-FE** (frontend-eui, 1,5 gg)
1. **`routes.jsx`**:
   - route `price_list` (STAFF) e `notification_templates` (ADMINS);
   - capability nella mappa `CAPABILITIES`, letta da `can(user, capability)`. L'helper è quello del WP0 della spec UX; se quella spec non procede, lo introduce WP0-FE.
     - ADMINS: `price_list.write`, `charges.reopen`, `cultivars.write`, `notice_templates.write`;
     - STAFF: `charges.edit`, `delivery.record`, `campaign_stats.read`;
     - INTAKE: `receipt.print`, `provenance.edit`;
     - invio degli avvisi e consenso riusano `queue.notify_customer` e `customers.manage` della spec UX.
2. **Segnaposto**:
   - pagine `PriceListPage` e `NotificationTemplatesPage`, con un EuiEmptyPrompt;
   - moduli in `WEB/features/` che restituiscono valori neutri, oppure il comportamento di oggi (§5.5).
3. **Montaggio degli slot**:
   - QueuePage:
     - `OilQuantityField` e `OilSummary` nell'editor del batch; finché WP-OLIO non li completa mostrano il campo litri e il testo di oggi;
     - `ChargesButton`, `DeliveryButton` e `QueueNoticeToolbar`;
     - `QueueProvenanceBadges` su card e suggerimenti; `enqueueSuggestion` passa il `group`;
     - `NotifyActions`, con il codice di notifica di oggi spostato senza cambiarne il comportamento;
   - WeighingsPage: gli hook delle ricevute e della provenienza, con `onWeighingCreated`. In `PriceEditor` step 0,0001 e visualizzazione normalizzata (0,1500 diventa 0,15);
   - CustomersPage: `ConsentPanel` nella modifica;
   - RevenueTodayPage: `RevenuePartitaLines` nella riga espansa del cliente.
4. **`lib/api.js`**: `apiFetchBlob(path, {method, body, headers}) -> {blob, headers}`. In `lib/print.js` c'è `openPdf(blob)`. Entrambi con test.
5. **i18n**:
   - chiavi `nav.price_list` e `nav.notification_templates`;
   - blocchi `oil`, `provenance`, `price_list`, `receipts`, `portal`, `molenda`, `campaign_stats`, `notices`, `fase2`, ciascuno con la sola chiave `"_owner": "<pacchetto>"`, in it ed en.
6. **Helper E2E** in `E2E/helpers/fase2.js`:
   - `api(page)`, con CSRF;
   - `createCustomer(prefix)`;
   - `createValidatedWeighing`;
   - `createCompletedPartita({customerNumber, grossKg, oilLiters|oilKg})`;
   - `printReceipt` → `{number, pin, token}`;
   - `anonymousContext(browser)`.
7. **Smoke E2E** in `E2E/fase2-scaffold.spec.js`: l'admin vede le due nuove voci di menu e il tablet no. Il resto della suite resta verde, con lo stesso numero di test.

### 5.3 Pacchetti

| ID | Funzione | Onda | Dipende da | Stima (gg) | Namespace i18n | Prefisso `data-test-subj` | Agenti |
|---|---|---|---|---|---|---|---|
| WP0-BE | fondamenta backend, più il backend di F1 | 0 | — | 3,5 | — | — | backend-django |
| WP0-FE | fondamenta frontend | 0 | contratti di questo documento | 1,5 | `fase2`, `nav` | — | frontend-eui |
| WP-OLIO | F1, UI ed E2E | 1 | WP0 | 1 | `oil` | `oil-`, `queue-batch-` | frontend, e2e |
| WP-PROV | F2 | 1 | WP0 | 3 | `provenance` | `prov-` | esperto-frantoio, poi backend, frontend, e2e |
| WP-LIST | F3 | 1 | WP0 | 4 | `price_list` | `price-`, `charges-`, `revenue-partita-` | backend, frontend, e2e |
| WP-RIC | F4 | 1 | WP0 | 3 | `receipts` | `receipt-` | backend, frontend, e2e |
| WP-STAT | F7 | 1 | WP0 | 3 | `campaign_stats` | `cstats-` | backend, frontend, e2e |
| WP-AVV | F8 | 1 | WP0 | 3 | `notices` | `notice-` | backend, frontend, e2e |
| WP-MOL | F6 | 2 | WP-LIST | 2,5 | `molenda` | `delivery-` | esperto-frantoio, poi backend, frontend, e2e |
| WP-PORT | F5 | 2 | WP-RIC, WP-LIST (legge i dati di WP-MOL, se c'è) | 2,5 | `portal` | `portal-` | backend, frontend, e2e |
| WP-INT | integrazione | 3 | tutti | 1,5 | — | — | e2e-playwright, revisore |

### 5.4 Proprietà dei file
I percorsi di `features/` sono relativi a `WEB/features/`. "Segnaposto" indica un file creato da WP0 che il pacchetto poi completa.

| Pacchetto | Crea (file solo suoi) | Modifica in esclusiva |
|---|---|---|
| WP0-BE | `BE/migrations/0048…0056_*`; `BE/services/{oil,pins}.py`; i segnaposto `BE/services/{pricing,notices}.py` e `BE/views/{provenance,pricing,receipts,portal,molenda,campaign_stats,notices}.py`; `BE/tests/{test_schema_pricing_portal_notices,test_pins,test_oil_kg}.py` | `BE/models.py`; `BE/serializers.py`; `BE/permissions.py`; `CFG/urls.py`; `BE/services/{weighings,queue,partita}.py`; `BE/views/queue.py`; `BE/tasks.py` (solo l'import); `BE/realtime.py`; `apps/backend/oilmill_dev/{seeding,views}.py`; `BE/tests/factories.py`; i test di Fase 1 del §5.2, punto 9; `apps/backend/{pyproject.toml,uv.lock,Dockerfile}`; `CLAUDE.md` |
| WP0-FE | i segnaposto `WEB/pages/{PriceListPage,NotificationTemplatesPage}.jsx` e `WEB/features/**`; `WEB/lib/print.js`; `E2E/helpers/fase2.js`; `E2E/fase2-scaffold.spec.js` | `WEB/routes.jsx`; `WEB/pages/{QueuePage,WeighingsPage,CustomersPage,RevenueTodayPage}.jsx` (solo il montaggio); `WEB/lib/api.js`; `WEB/lib/__tests__/api.test.js`; `WEB/locales/{it,en}/translation.json` (blocchi nuovi e `nav`); `E2E/weighings-price.spec.js` (solo se cambia la visualizzazione) |
| WP-OLIO | `E2E/oil-kg.spec.js` | i segnaposto `features/oil/**` (`OilQuantityField`, `OilSummary`); `WEB/pages/SettingsPage.jsx` |
| WP-PROV | `BE/services/provenance.py`; `BE/tests/test_provenance.py`; `E2E/provenance.spec.js` | i segnaposto `BE/views/provenance.py` e `features/provenance/**` |
| WP-LIST | `BE/tests/{test_pricing,test_charges}.py`; `E2E/{price-list,charges}.spec.js` | i segnaposto `BE/services/pricing.py`, `BE/views/pricing.py`, `WEB/pages/PriceListPage.jsx` e `features/pricing/**` (con `RevenuePartitaLines`); `BE/services/analytics.py`; `BE/views/settings_dashboard.py` (solo il riprezzamento); `BE/tests/test_revenue_range.py` |
| WP-RIC | `BE/services/receipts.py`; `BE/tests/test_receipts.py`; `E2E/receipts.spec.js` | i segnaposto `BE/views/receipts.py` e `features/receipts/**` |
| WP-STAT | `BE/services/campaign_stats.py`; `BE/tests/test_campaign_stats.py`; `features/campaign-stats/**`; `E2E/campaign-stats.spec.js` | il segnaposto `BE/views/campaign_stats.py`; `WEB/pages/StatsPage.jsx`; `WEB/pages/__tests__/StatsPage.test.jsx` |
| WP-AVV | `BE/tests/test_notices.py`; `E2E/notices.spec.js` | i segnaposto `BE/services/notices.py`, `BE/views/notices.py`, `WEB/pages/NotificationTemplatesPage.jsx` e `features/notifications/**`; `BE/views/profile_public.py` (solo `send_customer_notification`) |
| WP-MOL | `BE/services/molenda.py`; `BE/tests/test_molenda.py`; `E2E/molenda.spec.js` | i segnaposto `BE/views/molenda.py` e `features/molenda/**` |
| WP-PORT | `BE/services/portal.py`; `BE/tests/test_portal.py`; `features/portal/**`; `E2E/portal.spec.js` | il segnaposto `BE/views/portal.py`; `BE/public_payloads.py`; `WEB/pages/PublicWeighingPage.jsx`; `WEB/pages/__tests__/PublicWeighingPage.test.jsx` |
| WP-INT | `E2E/fase2-journey.spec.js`; `docs/release-notes/<data>-fase-2-competitor.md` | `docs/ROADMAP.md` (stato e copertura); correzioni di integrazione concordate con l'orchestratore |

Controllo dei conflitti:
- **Onda 1**: ogni file esistente ha un solo proprietario, anche contando i pacchetti della spec UX (§6.1).
- **WP0 lavora prima dei proprietari**: modifica `services/{queue,weighings}.py`, `views/queue.py`, `serializers.py`, `tasks.py`, `seeding.py`, `lib/api.js`, `routes.jsx` e le pagine riprogettate prima che partano i pacchetti UX che li possiedono (WP1, WP3, WP4, WP5-WP8).
- **WP-MOL e WP-PORT** non modificano file esistenti. Importano soltanto:
  - `services.queue.lock_capacity` e `transition`;
  - `services.pricing`;
  - `services.receipts.render_pdf`;
  - `services.pins`.

### 5.5 Contratti condivisi

**Slot frontend**:
- li crea WP0-FE e li completa il proprietario;
- il componente decide da solo la propria visibilità, con `can(user, …)` e lo stato della partita;
- i pacchetti UX che riprogettano le pagine (WP5-WP8) conservano questi montaggi con le stesse props.

| Modulo (`WEB/features/…`) | Proprietario | Contratto |
|---|---|---|
| `oil/OilQuantityField.jsx` | WP-OLIO | `{ticket, batch, value, unit, onChange({value, unit}), isInvalid, error, autoFocus}`. Rende campo e unità; il chiamante invia `oil_kg` oppure `oil_liters` |
| `oil/OilSummary.jsx` | WP-OLIO | `{ticket, batch}`: kg, L e resa, più il badge di resa bassa |
| `receipts/useReceiptActions.js` | WP-RIC | `({user, onChanged}) → {actions: EuiTableAction[], element, onWeighingCreated(weighing)}` |
| `provenance/useProvenanceActions.js` | WP-PROV | stesso contratto |
| `provenance/QueueProvenanceBadges.jsx` | WP-PROV | `{provenance}`, con la forma di `ticket.provenance` o di `suggestion.group` |
| `pricing/ChargesButton.jsx` | WP-LIST | `{ticket, user, onChanged}` |
| `pricing/RevenuePartitaLines.jsx` | WP-LIST | `{lines}`, cioè `row.partita_lines` dell'API dei ricavi |
| `molenda/DeliveryButton.jsx` | WP-MOL | `{ticket, user, onChanged}` |
| `notifications/NotifyActions.jsx` | WP-AVV | `{ticket, user}` (il codice di oggi, spostato da WP0-FE) |
| `notifications/QueueNoticeToolbar.jsx` | WP-AVV | `{user, onChanged}` |
| `notifications/ConsentPanel.jsx` | WP-AVV | `{customer, user, onChanged}` |

**Servizi backend**:
- `oil.normalize(...)`, usato da `record_oil`, `transition` e `advance`: WP0-BE.
- `pricing.default_milling_price(customer, day)`: lo crea WP0-BE con il comportamento di oggi, lo completa WP-LIST.
- `pricing.summary(ticket)`, `pricing.close(ticket, actor)`, `pricing.reopen(ticket, actor)`: WP-LIST.
- `receipts.render_pdf(...)`: WP-RIC.
- `pins.issue_pin`, `pins.check_pin`, `pins.portal_key`, `pins.verify_portal_key`: WP0-BE.
- `notices.send_notification_task(notification_id)`: lo crea WP0-BE vuoto, lo completa WP-AVV.
- `queue.lock_capacity()` e `queue.transition(..., event_type=..., expect_status=...)`: esistono già.

Le firme sono quelle del §4. Cambiarle richiede una richiesta di fondamenta.

### 5.6 Ordine, calendario, merge

Prerequisito: le modifiche in corso su `fase-1/stabilizzazione` sono committate, e `fase-2/base` nasce da quel commit. È il passo G0 anche della spec UX. In alternativa `fase-2/base` può nascere da `main` dopo il merge della Fase 1, se l'utente lo autorizza.

| Giorni | Attività |
|---|---|
| 1-4 | WP0-BE (3,5 gg) in parallelo con WP0-FE (1,5 gg), insieme al WP0 della spec UX se procede. Merge su `fase-2/base` dopo l'intera suite verde. Da qui nasce `fase-2/integrazione` |
| 5-8 | Onda 1, 6 agenti in parallelo, mentre la spec UX lavora alla sua onda 1. Merge su `fase-2/integrazione` appena verdi: WP-OLIO (giorno 5), poi WP-STAT, WP-PROV, WP-RIC e WP-AVV (giorno 7), poi WP-LIST (giorno 8) |
| 9-11 | Onda 2: WP-MOL (dopo LIST) in parallelo con WP-PORT (dopo RIC e LIST) |
| 12-13 | WP-INT, con l'E2E del percorso completo **INT-1**: pesata BIO con provenienza → ricevuta con PIN → validazione e coda → molitura in kg → latte → consegna con molenda → portale con olio, addebiti e molenda → KPI di campagna aumentati → avviso "olio pronto" accodato, o saltato con motivo. Poi revisione complessiva, release notes e ROADMAP aggiornata |

Totale: circa 29 giorni-agente, circa 13 giorni di calendario, con un picco di 6 agenti contemporanei per questa spec.

Prima di ogni merge, nel worktree del pacchetto:
1. rebase su `fase-2/integrazione`;
2. intera suite backend, vitest e intera suite E2E;
3. `/verifica`;
4. `revisore`.

I file di traduzione si fondono senza conflitti, per la regola del §5.1, punto 4.

### 5.7 Definition of done (per pacchetto)
- **Backend**: `ruff`, `makemigrations --check` pulito, pytest dell'intera suite verde. I test coprono i criteri del §4 e la matrice dei ruoli.
- **Frontend**: `lint`, `vitest` e `build` verdi. Nessuna stringa senza `t()`, chiavi presenti in it ed en, `data-test-subj` su ogni elemento interattivo.
- **E2E**: gli scenari del §4, con i loro ID nei titoli dei test, più l'intera suite verde sullo stack isolato.
- **Invarianti**:
  - nessun dato personale su endpoint pubblici, websocket, audit o localStorage;
  - audit con attore su ogni mutazione;
  - `Decimal` e stringhe nelle API;
  - lock nell'ordine del §3.3.
- **Proprietà dei file**: `git diff --name-only` del pacchetto è dentro la sua riga del §5.4.

---

## 6. Coordinamento con le altre specifiche di Fase 2

### 6.1 UX e offline (`fase-2-ux-offline.md`)
Quella spec ha questi pacchetti:
- WP0, preparazione: dopo di lui `routes.jsx` e `main.jsx` sono congelati;
- WP1, backend: nella sua matrice "`apps/backend/**` tranne il seed";
- WP3, offline e `lib/api.js`;
- WP4, seed e infrastruttura E2E;
- WP5-WP8, pagine di coda, pesate e clienti e le altre liste, ricavi compresi;
- WP9, shell e namespace `nav`.

Perché le due spec possano procedere in parallelo, valgono queste regole.
- **Fondamenta uniche**: il WP0 UX, WP0-BE e WP0-FE formano un'unica preparazione, prima delle onde di entrambe le spec. La catena di migrazioni è una sola: prima la `0048`-`0056` di questa spec, poi la `versions_and_idempotency` del WP1 UX.
- **Backend**:
  - il WP1 UX possiede solo i file che elenca: `models.py` e la sua migrazione, `idempotency.py`, `preconditions.py`, `services/{queue,weighings,customers,audit}.py`, `serializers.py`, `views/{queue,weighings,customers}.py`, `tasks.py`, `config/settings.py`;
  - le modifiche che questa spec deve fare in quei file sono tutte in WP0-BE (backend di F1, seam, task segnaposto), quindi non si sovrappongono;
  - gli altri file backend citati qui restano ai pacchetti di questa spec: `analytics.py`, `settings_dashboard.py`, `profile_public.py`, `public_payloads.py` e i moduli nuovi;
  - la riga "`apps/backend/**`" della matrice UX va ristretta di conseguenza.
- **Pagine riprogettate**:
  - `QueuePage` (WP5), `WeighingsPage` (WP6), `CustomersPage` (WP7) e `RevenueTodayPage` (WP8) sono della spec UX. Questa spec le tocca solo in WP0-FE, per il montaggio degli slot, prima che partano quei pacchetti;
  - WP5-WP8 conservano i montaggi del §5.5. In particolare `OilQuantityField` entra nel dialog "Completa" della bacheca: il completamento resta una sola chiamata `set-status`, con `oil_kg` oppure `oil_liters`.
- **File congelati nella spec UX**: `StatsPage`, `SettingsPage` e `PublicWeighingPage` lì sono congelati, qui appartengono a WP-STAT, WP-OLIO e WP-PORT. L'elenco dei file congelati va aggiornato con queste eccezioni.
- **File condivisi assegnati alla spec UX**: `lib/api.js` (WP3), `seeding.py` e `test_seeding.py` (WP4), namespace `nav` (WP9), `queues.spec.js` (WP5), `weighings-price.spec.js` (WP6), `revenue-today.spec.js` (WP8), `public-access.spec.js` (WP9). Le aggiunte di questa spec a quei file stanno tutte in WP0; i pacchetti d'onda scrivono spec E2E propri.
- **Capability e i18n**: un solo helper `can(user, capability)` e una sola regola d'inserimento delle chiavi (§5.1, punto 4).
- **E2E**:
  - clienti con il prefisso del pacchetto (§3.5);
  - helper in `E2E/helpers/fase2.js`, distinti dagli `helpers/<area>.js` UX;
  - progetti compose distinti, `oilmill-c-<id>-e2e` e `oilmill-wpN-e2e`.
- **Offline**:
  - ricevuta e PIN richiedono il server, perché PDF e hash li genera il backend: senza rete la stampa resta in coda;
  - le scritture ripetibili di questa spec (olio, provenienza, consegna, righe di addebito) adotteranno la chiave di idempotenza del WP1 UX quando sarà fusa. Fino ad allora i doppioni vengono rifiutati con 409.
- **Ordine**: dopo le fondamenta uniche, le onde 1 delle due spec vanno in parallelo. Anche l'onda 2 UX (le pagine) può procedere in parallelo alle onde di questa spec: i componenti stanno in `features/` e i montaggi sono già nelle pagine.

### 6.2 Pagamenti e limiti (`fase-2-pagamenti-e-limiti.md`)
Alla data di questa spec non è ancora scritta. Confini proposti:
- **Debito e pagamento in natura**: li possiede questa spec, cioè listino e `PartitaCharge` per il debito e `OilSettlement` con `amount_due_cash` per la molenda.
- **Incassi**: li possiede la spec sui pagamenti, cioè acconti, saldi, crediti, estratto conto, avvisi di pagamento e chiusura di cassa. Legge `pricing.summary(ticket)` e `OilSettlement` e non crea un secondo modello di addebito.
- **Avvisi di pagamento**: riusano `NotificationTemplate` (`event` senza choices) e `services/notices.py`, in un pacchetto loro che parte dopo WP-AVV.
- **Limiti normativi**: se gli avvisi richiedono campi su pesata o partita, vanno concordati con F1 e F2.
- **Migrazioni**: confluiscono nelle stesse fondamenta uniche del §6.1.

## 7. Decisioni da confermare e punti da verificare
- **D1, prezzo di molitura**: il listino diventa la fonte del prezzo e `applied_price_per_kg` passa a 4 decimali, per i prezzi a quintale. Per alcuni test di Fase 1 cambia la stringa, non il valore (0,15 diventa "0.1500").
- **D2, addebiti**: sono per partita e si chiudono alla consegna. I ricavi includono le righe di partita (integrazione al minimo e servizi), attribuite alla data della prima pesata.
- **D3, molenda**:
  - due modi, a percentuale e a controvalore;
  - arrotondamento a 0,01 kg;
  - override ammesso con motivo;
  - solo restituzione totale: le restituzioni parziali e il conto deposito arrivano con i lotti.
- **D4, PIN**:
  - ogni stampa della copia cliente genera un nuovo PIN;
  - i contatori dei tentativi sono condivisi con lo sblocco tramite data di nascita, che resta attivo: va deciso se spegnerlo quando il PIN è in uso;
  - un token separato per la ricevuta, che non compaia sulla TV, eviterebbe che estranei blocchino il PIN.
- **D5, ricevuta**: non fiscale, numerata per campagna, con buchi ammessi.
- **D6, densità**: default 0,9160 kg/L, con valori tipici tra 0,910 e 0,920 a 15-20 °C **(da verificare)**.
- **D7, consenso**: per i clienti esistenti parte spento **(da verificare con il consulente privacy**: per un avviso di servizio può bastare il contratto**)**.
- **D8, IVA**: prezzi IVA esclusa, senza aliquote fino alla Fase 3. Anche la permuta della molenda è **(da verificare con il commercialista)**.
- **D9, stampa termica**: PDF da 80 o 58 mm stampato dal browser con il driver della stampante, niente ESC/POS.
- **D10, avvisi automatici**: per ora l'avviso "olio pronto" è manuale o in blocco. L'invio automatico al completamento richiede un hook nella coda e un'impostazione: è per l'onda successiva. WhatsApp sarà un canale dello stesso motore, con il fornitore da scegliere.
- **D11, accesso alle statistiche**: solo STAFF. Il viewer resta escluso, coerente con la matrice attuale.
- **D12, dati di riferimento**: l'elenco iniziale delle cultivar e i metodi di raccolta vanno validati con `esperto-frantoio`. Il codice catastale (Belfiore) non si salva ora.
- **D13, onda successiva**: prenotazione (che usa F5 e F8), lotti e proprietà dei serbatoi (con la spec SIAN), qualità e analisi.
