# Amministrazione e SIAN — pacchetti implementabili (ondate E ed F)

- **Data**: 2026-11-13. **Stato**: specifica per gli agenti implementatori. **Autore**: orchestratore, sull'analisi dell'agente `esperto-frantoio`.
- **Base di codice**: `fase-2/integrazione` a `3b119cf`. L'ultima migrazione committata è `0058_versions_and_idempotency`; la `0059` è riservata alla pulizia (`fase-2/pulizia`). L'ondata D (F2, F3, F4, F7, F8) non aggiunge migrazioni: il suo schema è già nelle `0050`–`0056`.
- **Fonti**:
  - [amministrazione-sian.md](amministrazione-sian.md): norme con le fonti, principi (§3), pacchetti ADM-1…ADM-6 (§4), decisioni del titolare, domande aperte (§7). Le regole di dominio vengono da lì;
  - [fase-2-pagamenti-e-limiti.md](fase-2-pagamenti-e-limiti.md): WP-LIM (§1), WP-PAG e WP-NOT (§2), mappatura SIAN (§3), criteri (§4);
  - [fase-2-funzioni-competitor.md](fase-2-funzioni-competitor.md): F2, F3, F4, F5, F6, F8, convenzioni (§3), regole per gli agenti (§5.1);
  - [fase-2-piano.md](fase-2-piano.md): ondate e piano del 13/11/2026;
  - [fase-2-ux-offline.md](fase-2-ux-offline.md) §5.2–§5.4: regole comuni dei pacchetti e matrice di proprietà;
  - `CLAUDE.md`: invarianti.
- **Percorsi abbreviati**: `BE/` = `apps/backend/oilmill/`, `CFG/` = `apps/backend/config/`, `WEB/` = `apps/web-ui/src/`, `E2E/` = `tests/e2e/`.
- **Testo prevalente**: per i pacchetti delle ondate E ed F prevale questo documento. Il §12 dice cosa sostituisce o estende nelle specifiche precedenti; dove questo documento tace, valgono quelle.

---

## 0. Sintesi

| ID | Ondata | Contenuto | Dipende da | Migrazioni | Namespace i18n | Prefissi `data-test-subj` | Stima (gg-agente) |
|---|---|---|---|---|---|---|---|
| **E0** | E, prima | fondamenta: schema dell'ondata, politiche, seam, slot, route | ondata D fusa | scrive `0060`–`0067` | `admin_policies`, `nav` | `admin-policies-` | 2 |
| **ADM-1** | E | posizione del cliente, tetto di autoconsumo, previsione prudente, correzione dell'olio con quattro occhi, vista Autoconsumo; assorbe WP-LIM | E0 | `0062` | `compliance` | `compliance-`, `selfuse-`, `oilcorr-`, `custdoc-` | 4 |
| **F6+ADM-2** | E | consegna e molenda; T0A/T0B; giacenze per botte e proprietario; movimenti immutabili; conto deposito | E0, F3 | `0063`, `0064` | `molenda`, `stock`, `tanks` | `delivery-`, `stock-`, `tanks-` | 5,5 |
| **WP-PAG+ADM-5** | E | crediti e incassi, documenti fiscali, riconciliazione per partita | E0, F3 | `0065` | `credits`, `reconciliation` | `credits-`, `payment-`, `fiscal-`, `recon-` | 6 |
| **F5** | E | portale cliente dal QR | E0, F3, F4 | — | `portal` | `portal-` | 2,5 |
| **WP-NOT** | E | notifiche all'ufficio (gruppo `staff`), riepilogo giornaliero, solleciti manuali | E0, F8 | `0066`, `0067` | `staff_alerts`, `notices`, `notification_events`, `notifications_panel` | `reminder-`, `staff-alert-` | 3 |
| **F0** | F, prima | fondamenta dell'ondata F | ondata E fusa | scrive `0079`–`0083` | `admin_policies`, `nav` | — | 1,5 |
| **ADM-3** | F | formati, richiesta di confezionamento, TL con lotto unico, DDT, quadratura TL/T9 | F0, ADM-2, F4 | `0079`, `0080` | `bottling` | `bottling-`, `format-`, `ddt-` | 5 |
| **ADM-4** | F | registro SIAN: bozze, controlli, revisione, conferma, export con adattatore, esiti, rettifiche, scadenzario | F0, ADM-1, ADM-2; ADM-3 tramite hook | `0081`, `0082` | `sian` | `sian-` | 7 |
| **ADM-6** | F | nocciolino: articolo, giacenza dei sacchi, vendita con documento fiscale | F0, F3, WP-PAG | `0083` | `byproducts` | `byprod-` | 2,5 |

Ogni ondata chiude con un'integrazione (WP-INT-E, WP-INT-F: §14). Al massimo cinque agenti in parallelo.

**Scelte di progetto**
1. **Fondamenta per ondata (E0, F0)**, come WP0-BE/WP0-FE. ADM-1 e WP-PAG condividono `RegulatoryThreshold`; ADM-1, F6+ADM-2 e WP-PAG toccano gli stessi modelli (`MillingBatch`, `Customer`, `AdminPolicy`) e gli stessi file di servizio (`services/queue.py`, `serializers.py`). Se ognuno scrivesse il proprio schema, i pacchetti paralleli modificherebbero gli stessi file. Perciò E0 scrive tutto lo schema dell'ondata, in una sola catena con un numero di migrazione per pacchetto, più seam, segnaposto, route e capability. I pacchetti completano solo file loro.
2. **Politiche configurabili in un solo modello** `AdminPolicy` (una riga), diviso in sezioni: ogni pacchetto possiede l'endpoint e il pannello della propria sezione. I ruoli configurabili scelgono solo tra due gruppi chiusi (`admins`, `staff`). Lato server li applica `permissions.policy_roles(<campo>)`, lato UI `can()`.
3. **Nessun valore libero "da registrare".** I quantitativi delle bozze SIAN vengono sempre dalla fonte: olio misurato, movimenti di botte, lotti. Cambiano solo con la correzione dell'olio (ADM-1) o con uno storno (ADM-2). Le perdite reali sono movimenti TP1.
4. **Hook verso il SIAN** (`services/sian_hooks.py`): no-op nell'ondata E, implementati da ADM-4. Le bozze dei fatti avvenuti prima si creano con `rebuild`.
5. **Movimenti di botte immutabili**, in kg e litri, con il proprietario (cliente o frantoio). La giacenza per (botte, proprietario) non scende mai sotto zero, sotto lock.
6. **Documento fiscale come entità** (`FiscalDocument`), collegata a incassi e crediti. Un incasso senza documento è un'eccezione motivata che apre un punto di riconciliazione, mai una categoria ordinaria.
7. **Riconciliazione come punti aperti ricalcolati** (`ReconciliationItem`). Si chiudono da soli quando la causa sparisce, oppure a mano con un motivo. I controlli fiscali non leggono mai il SIAN, e i controlli SIAN non leggono mai incassi e documenti.
8. **Export SIAN tramite adattatore sostituibile.** Il primo, `provisional_csv_v0`, è documentato e dichiarato non ufficiale; il tracciato S-AGE-ABAA-C3-11002 entrerà come nuovo adattatore senza toccare bozze e revisione.

---

## 1. Convenzioni comuni

### 1.1 Unità, decimali, date
- Vale il §3.1 della spec dei concorrenti. In più:

  | Grandezza | Decimali | Note |
  |---|---|---|
  | kg di olio di movimenti, lotti e bozze SIAN | 2, HALF_UP | lo sfuso al SIAN va in kg |
  | litri del confezionato (lotto, DDT, T9) | 2 | unità × capacità del formato; mai kg / densità (guida §8.17) |
  | capacità di un formato | 3 | |
  | densità implicita del confezionamento | 4 | kg scaricati / litri ottenuti |
  | scostamento % di una correzione | 2, HALF_UP | sui kg: \|dopo − prima\| / prima × 100 |
  | importi di incassi, documenti, vendite | 2, HALF_UP | |
  | sacchi di nocciolino | interi | |
- **Date**:
  - la data di un'operazione è la data locale del fatto, `timezone.localtime(x).date()`;
  - la campagna è `Campaign.for_date(data)`;
  - "oggi" è `timezone.localdate()`.
- **Campagna dell'olio**: l'olio di un cliente conta nella campagna della data di `MillingBatch.completed_at`, non in quella del ticket (amministrazione-sian.md §6).
- **API**: decimali in uscita come stringhe. In ingresso sono ammessi stringa o numero; più decimali della colonna danno 400 `invalid_decimal`.

### 1.2 Errori e avvisi
- **Corpo d'errore**: `{"detail": "<testo in italiano>", "code": "<codice stabile>", …dati}`, con solo id, numeri, kg, importi e codici. Il client traduce `code` con la chiave `<namespace>.errors.<code>`.
- **Stati HTTP**:
  - 400 validazione;
  - 403 ruolo;
  - 404;
  - 405 metodo non ammesso (modifica o cancellazione di movimenti, incassi, documenti, righe SIAN inviate);
  - 409 conflitto di stato o di regola;
  - 412 `version_mismatch` sugli oggetti con `version` e `If-Match`.
- **Avvisi da confermare**, una sola regola per tutti i pacchetti: 409 `{"code": "confirmation_required", "warnings": [{"code", …}]}`. La richiesta si ripete con `acknowledge: [<codici>]` e, dove indicato, con `reason`.
- **Avvisi informativi**: 200 o 201 con `warnings: [{"code", "severity", …}]`.
- **Idempotenza**: accettano `Idempotency-Key` (`@idempotent` del WP1 UX), con proiezioni senza dati personali, le scritture di:
  - incassi, documenti, consegne;
  - movimenti e storni;
  - correzioni dell'olio;
  - TL e DDT;
  - conferme ed esiti SIAN.

### 1.3 Politiche configurabili (`AdminPolicy`)
- **Il modello**: una riga, `AdminPolicy.get_current()` (con `get_or_create(pk=1)`). I campi sono divisi in sezioni, una per pacchetto (tabelle dei pacchetti). Valori predefiniti con `db_default`.
- **Endpoint**: `GET /api/v1/admin-policy/<sezione>/` (STAFF) e `PATCH` (ADMINS), nel modulo di view del pacchetto proprietario della sezione.
  - Il PATCH blocca la riga con `select_for_update`, valida solo i campi della sezione (400 `invalid_policy` con errori per campo) e scrive l'audit `policy.changed {section, before, after}`.
  - Un campo di un'altra sezione nel corpo dà 400.
- **Ruoli configurabili**: un campo `*_roles` vale `admins` oppure `staff`.
  - Server: `permission_classes = [policy_roles("oil_correction_roles")]`, in `permissions.py` (E0). La classe legge la politica e confronta il ruolo con `ADMINS` o `STAFF`.
  - `/api/v1/me/` espone `policy_roles: {campo: "admins"|"staff"}` (in `UserProfileSerializer`, E0).
  - UI: in `CAPABILITIES` una capability di politica è `{ policy: '<campo>' }`. `can(user, cap)` la risolve con `user.policy_roles` e usa `admins` se il valore manca.
- **Soglie normative**: `RegulatoryThreshold` (pagamenti §2.3) resta separata dalle politiche. È il valore di legge, con fonte e periodo di validità, e la modifica solo il superuser. Una politica può essere più prudente della legge, mai meno: per esempio `self_use_cap_kg` ≤ `FASCICOLO_SELF_USE_MAX`.

### 1.4 Audit, privacy, realtime, lock
- **Audit**:
  - ogni mutazione chiama `services.audit.record(..., actor=..., target=..., before=..., after=...)` con l'attore esplicito;
  - nel payload solo id, `customer_number`, kg, litri, importi, codici e stati;
  - i motivi liberi (`reason`, al massimo 300 caratteri) stanno nel payload. La UI mostra sotto ogni campo motivo l'aiuto "Non inserire dati personali".
- **Mai** nome completo, CF/CUAA, P.IVA, recapiti, indirizzo o particelle in:
  - endpoint pubblici, portale compreso;
  - websocket e push;
  - localStorage;
  - audit;
  - nomi dei file esportati.
- **File SIAN**: contiene per forza CUAA e denominazioni. Si scarica solo da un endpoint autenticato con `Cache-Control: no-store` e si conserva nel database, mai sotto `MEDIA_ROOT`: `/media/` è servito senza autenticazione (`CFG/urls.py`).
- **Gruppo websocket `staff`** (E0):
  - `StaffEventsConsumer` con `allowed_roles = STAFF`, sul path `ws/staff/`;
  - `realtime.EVENT_KEYS` riceve anche `count`;
  - `services/staff_alerts.publish(event, **ids)` chiama `realtime.publish_after_commit("staff", {...}, push=False)`. WP-NOT aggiunge il push filtrato.
- **Ordine dei lock** (estende il §3.3 della spec dei concorrenti). Si prendono sempre in quest'ordine, saltando quelli che non servono:
  1. cliente, `FOR NO KEY UPDATE` (`credits.lock_customer`), per id crescente se più d'uno: incasso e termini di pagamento, generazione della fattura elettronica (dopo la riga della sua bozza, che è l'oggetto della chiamata), documento dell'RT, vendita dei sottoprodotti, storno di un documento fiscale (i clienti del documento e dei suoi incassi, prima della vendita al banco). Viene prima di ticket, botti e incassi, come in `record_payment`, che blocca il cliente e poi i suoi crediti;
  2. registro della sansa (`pomace.lock_ledger`): uscite, ritiri, inventari, storni, giacenze iniziali e proprietà della sansa (`set_ownership`, che dopo il registro blocca la partita);
  3. capienza (`queue.lock_capacity`);
  4. pesate;
  5. ticket, solo la riga della partita (`of=("self",)`, anche quando si legge il cliente con `select_related`);
  6. batch;
  7. correzioni dell'olio;
  8. addebiti e consegna;
  9. botti, per id crescente;
  10. incasso, poi crediti per id crescente. Chi parte da un incasso o da un documento (storno, imputazione e sua rimozione, documento collegato dopo, storno del documento e dell'RT) prende l'incasso e poi le partite dei suoi crediti e dei collegamenti del documento, tutte insieme per id, prima dei crediti. Ogni percorso che blocca un incasso e poi attende una partita blocca prima il cliente dell'incasso: per questo la generazione della fattura, che dopo il cliente prende le partite e poi gli incassi, non incrocia questi percorsi. La coda, che tiene la partita, prende gli anticipi con `SKIP LOCKED` e non attende mai un incasso;
  11. documenti fiscali;
  12. punti di riconciliazione;
  13. ordini e lotti di confezionamento, DDT;
  14. righe SIAN, per id crescente;
  15. contatori (`numbering.allocate`), sempre per ultimi. Eccezione innocua: `record_run` e l'emissione del DDT prendono il loro contatore prima delle righe SIAN del fatto nuovo, che nessun'altra transazione può ancora tenere (documentato in `services/bottling.py`).
- **Righe che citano una botte** (correzione dell'ondata G). Le FK di Django su Postgres sono `DEFERRABLE INITIALLY DEFERRED`: chi scrive una riga che cita una botte (una riga SIAN, un movimento, un ordine con la botte preferita) prende `FOR KEY SHARE` sulla botte **al COMMIT**. Chi tiene altre righe e scrive una riga che cita una botte deve quindi bloccare prima la botte, anche se non la modifica; altrimenti va in deadlock con chi tiene la botte `FOR UPDATE` e aspetta quelle righe (etichettatura contro storno del TL, rettifica SIAN contro storno, DDT contro storno del ritiro).
- **Righe che citano un cliente o una partita** (revisione finale dell'ondata G). Vale la stessa regola:
  - **partita**: chi tiene il registro della sansa e scrive un movimento che cita la partita (ritiro del cliente, storno) prende la partita `FOR KEY SHARE` al COMMIT. Per questo `set_ownership` prende il registro prima della partita: prima la prendeva dopo, e il cambio di proprietà andava in deadlock con un ritiro;
  - **cliente**: moltissime righe lo citano (il credito del ritiro, un `FiscalDocument`, una voce di riconciliazione, una riga SIAN, un movimento di botte) e le scrivono percorsi che tengono una partita, un credito o un incasso. Chi blocca il cliente per serializzarne incassi e documenti lo blocca per primo e `FOR NO KEY UPDATE` (`credits.lock_customer`), che non è in conflitto con `FOR KEY SHARE`. Con `FOR UPDATE` la generazione della fattura andrebbe in deadlock con il ritiro della sua partita, e l'incasso con la generazione, con lo storno dell'RT e con il documento nuovo di un incasso. Così anche la vendita dei sottoprodotti, che dopo il cliente attende articoli, il documento fiscale esistente e la riconciliazione: lo storno del documento (`credits.void_document`) tiene incassi, crediti e documento e apre una voce di riconciliazione che cita il cliente, e con il cliente `FOR UPDATE` i due andavano in deadlock (così la scansione della riconciliazione, che tiene le voci che la vendita attende e ne apre di nuove che citano il cliente). Ora la vendita prende il cliente `FOR NO KEY UPDATE` come gli altri. Per lo stesso motivo il lock della partita nella coda non blocca più il suo cliente (`queue._ticket_for_update`, `queue.remove`: `of=("self",)`, come molenda, prezzi e botti);
  - **fuori da crediti e fatturazione**: anagrafica (modifica e cancellazione), consensi e opposizione ai solleciti, profilo di conformità e codice soggetto SIAN bloccano ancora il cliente `FOR UPDATE`, sempre per primo. Dopo il cliente non attendono righe che un detentore del cliente in `FOR NO KEY UPDATE` o `FOR KEY SHARE` possa tenere: anagrafica, consensi e codice SIAN scrivono solo il cliente; il profilo di conformità attende il proprio profilo, che scrive solo lui sotto il cliente, e al COMMIT la campagna in `FOR KEY SHARE`, che `FOR UPDATE` tiene solo la resa prudente della campagna, che non blocca clienti. Non vanno in deadlock; vanno portati a `lock_customer` quando cambiano (la cancellazione resta `FOR UPDATE`: il `DELETE` lo richiede).

### 1.5 Seam e hook tra pacchetti
E0 e F0 creano questi moduli con le firme definitive e un comportamento neutro; il proprietario li completa. Cambiare una firma richiede una *richiesta di fondamenta* all'orchestratore (competitor §5.1, punto 2).

| Modulo | Funzione | Chiamante | Comportamento del segnaposto | Proprietario |
|---|---|---|---|---|
| `services/thresholds.py` | `value(code, *, on=None) -> Decimal`; solleva `ThresholdMissing` | ADM-1, WP-PAG, ADM-4, ADM-6 | completo (E0) | E0 |
| `services/compliance.py` | `guard_milling_start(ticket, *, actor, reason=None) -> list[dict]`; solleva `ComplianceError(status, code, **extra)` | `queue.transition` (→ `milling`), `queue.advance` | `[]` | ADM-1 |
| | `oil_edit_allowed(batch) -> tuple[bool, str]` (permesso, codice) | `queue.record_oil`, `queue.transition` (`completed` → `milling`) | `(True, "")` | ADM-1 |
| | `badges(customer_ids, *, campaign=None) -> dict[int, list[dict]]` | view di pesate e coda (solo STAFF) | `{}` | ADM-1 |
| | `advisories_for_oil_transfer(customer, *, kind) -> list[dict]`, con `kind` in `molenda`, `oil_payment` | `services/molenda.py`, `services/credits.py` | `[]` | ADM-1 |
| `services/stock.py` | `on_milling_completed(batch, *, destination=None, tank_id=None, actor)` | `queue.transition`, `queue.advance` | nessun effetto | F6+ADM-2 |
| | `on_milling_reopened(batch, *, actor)` | `queue.transition` (`completed` → `milling`) | nessun effetto | F6+ADM-2 |
| | `on_oil_corrected(batch, correction, *, actor)` | `services/compliance.py` | nessun effetto | F6+ADM-2 |
| | `move(...)`, `reverse(...)`, `balance(...)` (§4.3) | `services/molenda.py`, ADM-3 | `NotImplementedError` | F6+ADM-2 |
| `services/credits.py` | `on_delivered(settlement, *, actor)`, `on_collected(ticket, *, actor)`, `on_amount_changed(ticket, *, actor)`, `on_delivery_undone(ticket, *, actor)` (può sollevare 409 `credit_has_payments`) | `services/molenda.py`, `queue.transition` (→ `collected`), `pricing.close`/`reopen` | nessun effetto | WP-PAG+ADM-5 |
| | `pickup_warnings(ticket, *, user) -> list[dict]` | view `set-status` (→ `collected`) | `[]` | WP-PAG+ADM-5 |
| | `summaries(customer_ids) -> dict[int, dict]` | view di pesate e coda (solo STAFF) | `{}` | WP-PAG+ADM-5 |
| `services/reconciliation.py` | `refresh(*, ticket=None, payment=None, document=None, sale=None)` | credits, molenda, compliance, sian, byproducts | nessun effetto | WP-PAG+ADM-5 |
| | `delivery_blockers(ticket) -> list[dict]` | `services/molenda.py` | `[]` | WP-PAG+ADM-5 |
| | `count_open(*, older_than_days) -> int` | `staff_alerts.daily_digest` | `0` | WP-PAG+ADM-5 |
| | task `nightly_scan()` | Celery beat, 06:45 | nessun effetto | WP-PAG+ADM-5 |
| `services/reconciliation_sian.py` | `detect(tickets) -> list[Finding]`; `oil_registered(ticket_ids) -> dict[int, dict]`; `AVAILABLE` | `services/reconciliation.py` | `[]`, `{}`, `False` | ADM-4 |
| `services/staff_alerts.py` | `publish(event, **ids)`; task `daily_digest()` | tutti; Celery beat, 07:30 | `publish` completo; `daily_digest` vuoto | WP-NOT |
| `services/sian_hooks.py` | `on_milling_completed`, `on_milling_reopened`, `on_destination_changed` (batch); `on_oil_corrected(batch, correction)`; `on_tank_movement(movement)`; `on_movement_reversed(movement, reversal)`; `on_delivery(settlement)`; `on_delivery_undone(ticket)`; tutte con `*, actor` | queue, compliance, stock, molenda | nessun effetto | ADM-4 |
| | `due_counts(day) -> {"due_soon", "overdue"}`; `AVAILABLE` | `staff_alerts.daily_digest` | `{0, 0}`, `False` | ADM-4 |
| | (F0) `on_bottling_run`, `on_bottling_run_reversed` (run); `on_delivery_note`, `on_delivery_note_voided` (note) | ADM-3 | nessun effetto | ADM-4 |
| `services/byproducts.py` (F0) | `detect_items() -> list[Finding]` | `services/reconciliation.py` | `[]` | ADM-6 |
| `PartitaCredit.objects` (E0) | `with_residual()`, `open()`, `overdue(day)` | credits, staff_alerts, reconciliation | completo, con test | E0 |

**Contratto degli hook SIAN**:
- si chiamano dentro la transazione del chiamante, dopo le sue scritture;
- non sollevano per dati incompleti: creano la bozza con i controlli falliti;
- possono sollevare solo per errori di programmazione;
- non pubblicano direttamente, usano `staff_alerts.publish`.

**Contratto di `Finding`**: `{"code", "subject": ("ticket"|"payment"|"document"|"sale", id), "customer_id", "campaign_id", "details": {…}}`, con nei `details` solo id, importi e kg.

### 1.6 Test ed E2E
- **pytest-django e factory_boy su Postgres**:
  - tempo fissato in Europe/Rome; importi e kg confrontati come stringhe;
  - per ogni endpoint, la matrice dei 6 ruoli più l'anonimo;
  - per ogni lista, un test sul numero di query con 1 e con 20 righe.
- **Factory**: quelle dei nuovi modelli le scrivono E0 ed F0 in `BE/tests/factories.py`; quelle in più di un pacchetto stanno nei suoi file di test.
- **E2E**:
  - uno spec per pacchetto, più un helper proprio `E2E/helpers/<pacchetto>.js` che importa `api` da `E2E/helpers/fase2.js`. `fase2.js` non si modifica;
  - prefissi dei clienti: `F2ADM1`, `F2MOL`, `F2PAG`, `F2REC`, `F2PORT`, `F2NOT`, `F2ADM3`, `F2ADM4`, `F2ADM6`;
  - politiche, soglie e listini modificati si ripristinano in `afterAll`;
  - UI in inglese, con regex che coprono entrambe le lingue;
  - stack `E2E_PROJECT=oilmill-<id>-e2e`, con le esecuzioni serializzate da `flock /tmp/oilmill-e2e.lock`.
- **Parere di dominio**: prima di ADM-1, F6+ADM-2, ADM-3, ADM-4 e ADM-6 l'agente `esperto-frantoio` dà un parere breve sulle regole del pacchetto, allegato al commit.

---

## 2. Fondamenta

### E0 — Fondamenta dell'ondata E
**Agenti e branch**: `backend-django` (E0-BE, 1,5 gg) e `frontend-eui` (E0-FE, 0,5 gg), in parallelo, sul branch `fase-2/e0-fondamenta` creato da `fase-2/integrazione` dopo il merge dell'ondata D. Si fonde prima che partano i pacchetti.

**Backend**
1. **Migrazioni**, una catena sola. Il contenuto è nelle tabelle dei pacchetti (§3–§7). Se la pulizia non usa la `0059`, i numeri restano questi: Django ordina per dipendenze, non per numero.

   | Migrazione | Pacchetto | Tipo | Contenuto |
   |---|---|---|---|
   | `0060_e0_policy_thresholds` | E0 | schema | `AdminPolicy` (solo `updated_at`, `updated_by`), `RegulatoryThreshold` |
   | `0061_e0_seed_thresholds` | E0 | dati | soglie iniziali (sotto) |
   | `0062_adm1_compliance` | ADM-1 | schema | §3.2 |
   | `0063_adm2_stock` | F6+ADM-2 | schema | §4.2 |
   | `0064_adm2_backfill_movements` | F6+ADM-2 | dati | §4.2 |
   | `0065_pag_credits_fiscal` | WP-PAG+ADM-5 | schema | §5.2 |
   | `0066_not_policy` | WP-NOT | schema | §7.2 |
   | `0067_not_seed_reminders` | WP-NOT | dati | §7.2 |

   Soglie iniziali (`0061`). È la tabella di pagamenti §2.3, **senza `OIL_DENSITY`**: la densità ha una sola fonte, `AppConfiguration.oil_density_kg_per_l` di F1.

   | Codice | Valore | Unità | Periodo | `valid_from` | Note |
   |---|---|---|---|---|---|
   | `CASH_LIMIT` | 5000 | EUR | operation | 2023-01-01 | D.Lgs. 231/2007 art. 49 c. 3-bis |
   | `FASCICOLO_SELF_USE_MAX` | 350 | KG | campaign | 2016-08-25 | L. 9/2013 art. 16 c. 3-bis (data di vigore della L. 154/2016 da verificare) |
   | `MONTHLY_REG_MAX` | 700 | KG | campaign | 2014-01-01 | da verificare (pagamenti R3) |
   | `AGRI_EXEMPT_TURNOVER` | 7000 | EUR | year | 2014-01-01 | art. 34 c. 6 DPR 633/72; dal 2027 TU IVA art. 133 c. 5 |
   | `SIAN_REG_DAYS` | 6 | DAYS | operation | 2014-01-01 | DM 23/12/2013 art. 5 c. 4 |
   | `B2B_TERMS_DAYS` | 30 | DAYS | operation | 2013-01-01 | D.Lgs. 231/2002 art. 4 c. 2 |
   | `B2B_TERMS_AGREEMENT_OVER` | 60 | DAYS | operation | 2013-01-01 | art. 4 c. 3 |

   Il reverse elimina queste righe.
2. **Modelli** in `BE/models.py`, come nelle tabelle dei pacchetti, con i manager di `PartitaCredit` (§1.5) e `AdminPolicy.get_current()`.
3. **`services/thresholds.py`**, completo:
   - `value(code, on=None)` restituisce il `Decimal` della riga con il `valid_from` più recente ≤ `on`, con `on` uguale a oggi se manca;
   - un codice assente solleva `ThresholdMissing`, senza default silenziosi.
4. **Permessi**:
   - `permissions.policy_roles(field)`;
   - in `serializers.py`, `UserProfileSerializer.policy_roles`.
5. **Segnaposto** con le firme del §1.5:
   - `BE/services/{compliance,stock,credits,reconciliation,reconciliation_sian,sian_hooks}.py`;
   - `BE/services/staff_alerts.py`, con `publish` completo e `daily_digest` vuoto;
   - moduli di view `BE/views/{compliance,stock,credits,reconciliation,reminders}.py` con `urlpatterns = []`, aggiunti a `FEATURE_URL_MODULES` in `CFG/urls.py`.
6. **Spostamento delle botti, senza cambiare comportamento**:
   - `StorageTankViewSet` e `TankMovementViewSet` passano da `BE/views/queue.py` a `BE/views/tanks.py`;
   - `StorageTankSerializer` e `TankMovementSerializer` passano da `serializers.py` allo stesso modulo;
   - la registrazione nel router di `CFG/urls.py` importa da lì;
   - i test esistenti delle botti restano verdi senza modifiche.
7. **Seam nei file esistenti**:
   - **`BE/services/queue.py`**:
     - `transition` accetta `override_reason`, `destination` e `tank_id`;
     - → `milling`: `compliance.guard_milling_start`;
     - `milling` → `completed`: `stock.on_milling_completed` e `sian_hooks.on_milling_completed`;
     - `completed` → `milling`: `compliance.oil_edit_allowed`, che se nega dà 409 con il suo codice, poi `stock.on_milling_reopened` e `sian_hooks.on_milling_reopened`;
     - → `collected`: `credits.on_collected`;
     - `record_oil`: chiama `compliance.oil_edit_allowed`;
     - `advance`: applica la guardia per ogni partita da avviare. Una partita rifiutata dalla guardia resta in coda e finisce in `skipped: [{ticket_id, code}]`.
   - **`BE/views/queue.py`**:
     - `set-status` legge `override_reason`, `destination` e `tank_id`;
     - mappa `ComplianceError` su `{detail, code, …}` con il suo stato;
     - aggiunge `warnings`, cioè la guardia più `credits.pickup_warnings`;
     - `advance-queue` restituisce `skipped`.
   - **`BE/services/pricing.py`**: `close` e `reopen` chiamano `credits.on_amount_changed`.
   - **`BE/serializers.py`**:
     - `compliance` e `customer_credit` su `WeighingSerializer` e `QueueTicketSerializer`, letti da mappe nel contesto e omessi per chi non è STAFF;
     - `customer_document {number, date}` su `WeighingSerializer`.
   - **`BE/views/weighings.py`** e **`BE/views/queue.py`**: per lo STAFF calcolano una sola volta per pagina `compliance.badges(...)` e `credits.summaries(...)` e li passano nel contesto del serializer.
   - **`BE/services/weighings.py`**: lo snapshot di `weighing.deleted` include `customer_document_number` e `customer_document_date`.
   - **`BE/consumers.py`** e **`BE/routing.py`**: `StaffEventsConsumer`.
   - **`BE/realtime.py`**: `count` in `EVENT_KEYS`.
   - **`BE/tasks.py`**: importa `staff_alerts.daily_digest` e `reconciliation.nightly_scan`. **`CFG/settings.py`**: le due voci in `CELERY_BEAT_SCHEDULE`, alle 07:30 e alle 06:45 Europe/Rome.
   - **`apps/backend/oilmill_dev/seeding.py`** (`wipe_operational_data`) e **`apps/backend/oilmill_dev/views.py`** (reset di debug; la gestione utenti, che stava nello stesso file, è in `BE/views/users.py`): l'ordine delle cancellazioni mette prima punti di riconciliazione, imputazioni, incassi, collegamenti e documenti, crediti, correzioni, profili di campagna e movimenti, poi consegne, ticket, batch, botti e clienti. `seed_e2e` assegna `sian_code` `S1` e `S2` alle botti del seed.
   - **`BE/tests/factories.py`**: factory di tutti i nuovi modelli.
8. **Test**:
   - `test_schema_credits_stock_compliance.py`: vincoli; seed `0061` e `0067`; le migrazioni indietro fino alla `0059` (o alla `0058`) e di nuovo avanti, con il backfill `0064` (§4.6, P18), in `migrations/test_credits_stock_compliance.py`;
   - `test_thresholds.py`: AC-08 di pagamenti §4.1;
   - `test_policy_roles.py`: `admins` e `staff`, la matrice dei ruoli, `policy_roles` in `/me/`;
   - `test_hooks_credits_stock_compliance.py`: con i segnaposto il comportamento di oggi non cambia. `set-status` con `override_reason` dà 200; `advance-queue` non ha `skipped`; i campi `compliance` e `customer_credit` ci sono per office e mancano per forklift; nessun evento sul gruppo `staff` dalle operazioni di coda.

**Frontend**
1. **`WEB/capabilities.js`**: le capability dei pacchetti (tabelle §3.4–§7.4), comprese quelle di politica; `can()` risolve `{ policy }`. Test in `WEB/__tests__/capabilities.test.js`.
2. **`WEB/routes.jsx`**:
   - route `self_use` (STAFF, "Autoconsumo"), `reconciliation` (STAFF, "Riconciliazione") e `admin_policies` (ADMINS, "Regole amministrative");
   - chiavi `nav.*`.
3. **`WEB/config.js`**: `websocket.staff = '/ws/staff/'`.
4. **`WEB/notifications/NotificationProvider.jsx`**:
   - per lo STAFF apre anche il socket `staff` e inoltra gli eventi a `onDataChanged`, senza toast;
   - `WEB/notifications/notificationTypes.js` diventa l'unico elenco dei tipi e dei default per ruolo, importato da `SettingsPage.jsx` e dal provider. Nessun cambio visibile.
5. **Segnaposto** che restituiscono `null` o valori neutri, con il contratto nel commento di testa come gli slot di WP0-FE:
   - pagine `WEB/pages/{SelfUsePage,ReconciliationPage}.jsx` (EuiEmptyPrompt);
   - `WEB/pages/AdminPoliciesPage.jsx`, completa: EuiTabs `admin-policies-tab-<sezione>` per `compliance`, `stock`, `credits` e `notifications`, ognuna con il pannello del pacchetto;
   - `features/compliance/{OilCorrectionAction.jsx, CompliancePolicyPanel.jsx, ThresholdsPanel.jsx, useCustomerDocumentActions.js}`;
   - `features/stock/{MillingDestinationField.jsx, DestinationBadge.jsx, CustomerStockPanel.jsx, StockPolicyPanel.jsx}`, con `customerStockTab()`;
   - `features/credits/CreditsPolicyPanel.jsx`;
   - `features/notifications/{PaymentReminderAction.jsx, StaffAlertsPolicyPanel.jsx}`.
6. **Montaggi**:

   | Slot | Dove | Contratto |
   |---|---|---|
   | `OilCorrectionAction` | azioni della card della coda (`completed`, `collected`) | `{ticket, user, onChanged}`; restituisce un EuiFlexItem o null |
   | `DestinationBadge` | card della coda (`completed`, `collected`) | `{ticket, user, onChanged}` |
   | `MillingDestinationField` | dialog "Completa", accanto a `OilQuantityField` | `{ticket, value: {destination, tank_id}, onChange, user, isInvalid, error}`; il valore entra nel corpo di `set-status` |
   | `customerStockTab` / `CustomerStockPanel` | schede del flyout del cliente (`CustomersPage`), dopo `compliance` | come `customerAccountTab` |
   | `useCustomerDocumentActions` | azioni di riga delle pesate (`WeighingsPage`) | come `useProvenanceActions` |
   | `useMillingStartGuard` | coda | il contratto diventa `({user}) -> {beforeStart(ticket), onStartRefused(ticket, response) -> Promise<{retry, body}>, element}`: la pagina chiama `onStartRefused` su un 409 `fascicolo_required` e, se `retry`, ripete la richiesta con `body` |

   Dopo l'ondata C i file di card e dialog sono quelli della bacheca (`pages/queue/**` di WP5). E0 vi aggiunge solo i montaggi.
7. **Traduzioni**:
   - blocchi nuovi `stock`, `reconciliation`, `staff_alerts` e `admin_policies`, ognuno con la sola chiave `"_owner"`, in it ed en;
   - `_owner` dei blocchi esistenti: `compliance` → `ADM-1`, `credits` → `WP-PAG+ADM-5`, `molenda` → `F6+ADM-2`, `portal` → `F5`, `notices` → `WP-NOT`;
   - chiavi `nav.self_use`, `nav.reconciliation`, `nav.admin_policies`.
8. **E2E `E2E/wave-e-scaffold.spec.js`**: l'admin vede le tre voci nuove, il tablet no. Il resto della suite resta verde con lo stesso numero di test.

**Accettazione**:
- `/verifica` verde;
- nessun cambio visibile oltre alle voci di menu e ai segnaposto;
- `git diff --name-only` dentro la riga E0 del §11.

### F0 — Fondamenta dell'ondata F
**Agenti e branch**: `backend-django` (1 gg) e `frontend-eui` (0,5 gg) sul branch `fase-2/f0-fondamenta`, creato dopo WP-INT-E.

**Backend**
1. **Migrazioni**:

   | Migrazione | Pacchetto | Tipo | Contenuto |
   |---|---|---|---|
   | `0079_adm3_bottling` | ADM-3 | schema | §8.2 |
   | `0080_adm3_seed_formats` | ADM-3 | dati | formati iniziali (§8.2) |
   | `0081_adm4_sian_registry` | ADM-4 | schema | §9.2 |
   | `0082_adm4_seed_operation_codes` | ADM-4 | dati | codici della guida v6, con `verified=False` (§9.2) |
   | `0083_adm6_byproducts` | ADM-6 | schema | §10.2 |
2. **Modelli, factory e ordine delle cancellazioni** in seed e reset, come in E0.
3. **`BE/services/pdf.py`**, estratto da `BE/services/receipts.py` senza cambiare l'output delle ricevute (`test_receipts.py` verde):
   - registrazione dei font DejaVu;
   - `page_size(fmt)`;
   - `mill_header(canvas, config, *, title)`;
   - `draw_table(canvas, rows, *, x, y, widths)`.
4. **Hook e provider**:
   - in `BE/services/sian_hooks.py` gli hook di ondata F (§1.5);
   - segnaposto `BE/services/{bottling,delivery_notes,byproducts}.py`; `byproducts.detect_items` è vuoto;
   - in `BE/services/reconciliation.py` il provider `byproducts.detect_items`, aggiunto all'elenco dei provider: è la sola riga che F0 tocca in quel file.
5. **View**: moduli `BE/views/{bottling,sian,byproducts}.py` vuoti, aggiunti a `FEATURE_URL_MODULES`.
6. **Task**: `sian.deadline_refresh` (06:30) in `CELERY_BEAT_SCHEDULE`, con il segnaposto in `services/sian_hooks.py`.
7. **Permessi e serializer**: `policy_roles` riceve `sian_confirm_roles`.
8. **Test**: `test_schema_bottling_sian_byproducts.py` (vincoli, seed), `migrations/test_bottling_sian_byproducts.py` (migrazioni avanti e indietro fino alla `0067`) e `test_pdf.py`.

**Frontend**
1. **Capability e route**:
   - capability di §8.4, §9.4 e §10.4;
   - route `bottling` (STAFF, "Confezionamento"), `sian_registry` (STAFF, "Registro SIAN") e `byproducts` (STAFF, "Sottoprodotti").
2. **Segnaposto**:
   - pagine `WEB/pages/{BottlingPage,SianRegistryPage,ByProductsPage}.jsx`;
   - `features/bottling/{StockBottlingAction.jsx, BottlingPolicyPanel.jsx}`;
   - `features/sian/{SianDeadlinesPanel.jsx, SianPolicyPanel.jsx}`;
   - in `AdminPoliciesPage` le schede `bottling` e `sian`.
3. **Montaggi**:
   - `SianDeadlinesPanel` in `Dashboard.jsx`, per lo STAFF;
   - `StockBottlingAction` in `features/stock/CustomerStockPanel.jsx`, solo il montaggio.
4. **Traduzioni**: blocchi `bottling`, `sian` e `byproducts` con `_owner`; chiavi `nav.*`.
5. **E2E**: `E2E/wave-f-scaffold.spec.js`.

---

## 3. ADM-1 — Posizione del cliente, tetto di autoconsumo, correzione dell'olio
Assorbe WP-LIM (pagamenti §1.2 R1–R3, R8, R9, R12). Sostituisce il file Excel dell'ufficio. Agenti: `esperto-frantoio` (parere), poi `backend-django`, `frontend-eui`, `e2e-playwright`. Branch `fase-2/adm1-autoconsumo`.

### 3.1 Obiettivo e storie
**Obiettivo**: sapere in ogni momento, per ogni produttore (CUAA) e campagna, quanto olio ha ottenuto e quanto ne otterrà; fermare con un avviso o un blocco la molitura di chi supera il tetto senza fascicolo; correggere l'olio misurato in modo tracciato.

**Storie**
- *office*: alla prima pesata della campagna registro destinazione dell'olio, fascicolo (con data), CUAA se diverso dal codice fiscale, e olio molito altrove (P-5).
- *office*: nella vista "Autoconsumo" vedo per ogni cliente kg caricati, previsione, totale, residuo e stato verde, giallo o rosso. Filtro ed esporto in CSV.
- *tablet*: avvio la molitura di un cliente senza fascicolo oltre la soglia. Con la politica "conferma motivata" scrivo il motivo, che va nell'audit; con "blocco" la molitura non parte.
- *admin*: correggo l'olio di una molitura (41,25 L → 39,80 L) con un motivo. Se lo scostamento supera la soglia dei quattro occhi, un secondo amministratore conferma.
- *admin*: configuro tetto, preavviso, politica, resa prudente (per campagna e per cliente), ruoli della correzione e soglia dei quattro occhi.
- *superuser*: aggiorno una soglia di legge con una nuova versione datata.
- *forklift, viewer*: nessun accesso. Il forklift non vede badge né campi di conformità.

### 3.2 Modello dati (migrazione `0062_adm1_compliance`, scritta da E0)

| Modello / campo | Tipo | Null / default | Vincoli e note |
|---|---|---|---|
| `CustomerCampaignProfile` (nuovo) | `customer` FK Customer CASCADE (`campaign_profiles`); `campaign` FK Campaign PROTECT | — | unique (`customer`, `campaign`) |
| ↳ `oil_destination` | Char(16): `unknown`, `self_use`, `sale_own`, `sold_to_mill`, `mixed` | `db_default="unknown"` | |
| ↳ `fascicolo_status` | Char(16): `unknown`, `absent`, `present`, `verified`, `exempt_declared` | `db_default="unknown"` | `exempt_declared` = il cliente dichiara solo autoconsumo; ai fini del calcolo vale come assenza di fascicolo |
| ↳ `fascicolo_checked_on` | Date | null | data del fascicolo o della verifica |
| ↳ `external_oil_kg` | Decimal(10,2) | `db_default=0` | CHECK ≥ 0; olio dichiarato molito altrove nella campagna |
| ↳ `forecast_yield_percent` | Decimal(5,2) | null | resa prudente del cliente; CHECK 0 < x ≤ 60 |
| ↳ `collected_at`, `collected_by` | DateTime; FK User SET_NULL | null | prima raccolta dei dati |
| ↳ `updated_at`, `updated_by`; `notes` | auto; FK SET_NULL; Text | `notes` `db_default=""` | |
| `Customer.cuaa` | Char(16) | `db_default=""` | CUAA quando differisce da CF e P.IVA; dato personale: mai in audit, eventi, export pubblici |
| `Campaign.forecast_yield_percent` | Decimal(5,2) | null | resa prudente della campagna |
| `Weighing.customer_document_number` | Char(40) | `db_default=""` | DDT del cliente (R12) |
| `Weighing.customer_document_date` | Date | null | |
| `OilCorrection` (nuovo) | `batch` FK MillingBatch PROTECT (`oil_corrections`); `status` Char(10): `pending`, `applied`, `rejected`, `cancelled`; `reason` Char(300); `measured_unit` Char(2): `kg`, `l`; `before_kg`, `before_liters` Decimal(10,2); `before_unit` Char(2); `density` Decimal(5,4); `after_kg`, `after_liters` Decimal(10,2); `deviation_percent` Decimal(7,2); `requires_second_approval` Bool; `requested_by` FK User SET_NULL; `requested_by_username` Char(150); `requested_at` auto; `decided_by` FK SET_NULL; `decided_at` DateTime; `decision_note` Char(300) | `status` `db_default="pending"`; `decided_*` null; `decision_note` `db_default=""` | unique (`batch`) con `status="pending"`; CHECK `after_kg > 0`; CHECK `requires_second_approval = false OR decided_by IS NULL OR decided_by <> requested_by` |
| `AdminPolicy`, sezione `compliance` | `self_use_cap_kg` Decimal(8,2) null (null = soglia di legge); `self_use_prewarning_ratio` Decimal(3,2) `db_default=0.80`; `self_use_policy` Char(8): `warn`, `confirm`, `block`, `db_default="confirm"` (P-4); `forecast_yield_mode` Char(8): `history`, `manual`, `db_default="history"`; `forecast_yield_percent` Decimal(5,2) null; `forecast_yield_fallback_percent` Decimal(5,2) `db_default=20.00`; `oil_correction_roles` Char(8) `db_default="admins"`; `oil_correction_four_eyes_percent` Decimal(5,2) `db_default=2.00`, null = mai; `oil_edit_lock` Char(10): `delivery`, `completion`, `db_default="delivery"` | | CHECK ratio tra 0,50 e 0,99 |

### 3.3 Regole (`BE/services/compliance.py`)
**CUAA e gruppo**
- **CUAA effettivo** di un cliente: `cuaa`, oppure `tax_code`, oppure `vat_number`, maiuscolo e senza spazi. Se sono tutti vuoti il cliente non ha un CUAA effettivo.
- **Gruppo**: i clienti con lo stesso CUAA effettivo, perché la soglia vale per produttore (amministrazione-sian.md §1.2). Senza CUAA il gruppo è il solo cliente.
- Tutti i totali si calcolano sul gruppo.

**Totale di campagna**
- `caricato_kg` = Σ `oil_kg` dei batch del gruppo con `completed_at` nella campagna. Per i batch senza kg vale `oil_liters` × la densità del batch, oppure × quella configurata.
- `altrove_kg` = Σ `external_oil_kg` dei profili della campagna.
- `previsione_kg`, solo per la campagna corrente = (Σ `olives_kg` delle partite del gruppo in `registered`, `accepted`, `queued`, `milling` + Σ `net_kg` delle pesate validate non ancora in partita) × resa prudente / 100.
- `totale_kg` = caricato + altrove + previsione.
- `soglia_kg` = `self_use_cap_kg`, se impostata, altrimenti `thresholds.value("FASCICOLO_SELF_USE_MAX", on=min(oggi, fine campagna))`.
- `residuo_kg` = soglia − totale, anche negativo.
- Una correzione in attesa non conta: vale l'olio applicato.

**Resa prudente**, la prima disponibile in quest'ordine. Serve solo all'avviso e non va mai al SIAN:
1. `CustomerCampaignProfile.forecast_yield_percent`;
2. `Campaign.forecast_yield_percent`;
3. con la modalità `history`:
   - la resa massima del gruppo nelle ultime due campagne, se ha almeno 2 batch;
   - altrimenti il 90° percentile delle rese del frantoio nelle ultime due campagne, se ci sono almeno 20 batch;
4. `forecast_yield_percent` della politica;
5. `forecast_yield_fallback_percent`.

Un valore manuale (punti 1, 2, 4) più basso della resa storica del punto 3 è ammesso, ma il PATCH risponde con l'avviso `forecast_below_history`.

**Stato e codici**, valutati in quest'ordine:

| Condizione | Codice | Severità | Stato |
|---|---|---|---|
| fascicolo `present` o `verified` | — | — | verde, "Fascicolo presente" |
| destinazione `sale_own`, `sold_to_mill` o `mixed` | `FASCICOLO_REQUIRED` (motivo `destination`) | danger | rosso |
| totale > soglia | `FASCICOLO_REQUIRED` (motivo `threshold`) | danger | rosso |
| totale ≥ soglia × preavviso | `FASCICOLO_NEAR_LIMIT` | warning | giallo |
| altrimenti | — | — | verde |

Si aggiungono, a prescindere dallo stato:
- `COMPLIANCE_PROFILE_MISSING` (info): destinazione o fascicolo `unknown` per un cliente con almeno una pesata validata nella campagna (P-5);
- `CUSTOMER_REGISTER_REQUIRED` (info, R2): destinazione `sale_own` o `mixed`;
- `MONTHLY_REGISTRATION_EXCEEDED` (info, R3): destinazione `sale_own` e caricato + altrove > `MONTHLY_REG_MAX`.

Il messaggio di `FASCICOLO_REQUIRED` è "Fascicolo richiesto prima della molitura". L'interfaccia dice sempre "presso questo frantoio" per l'olio caricato.

**Avvisi sui trasferimenti di olio** (`advisories_for_oil_transfer`), restituiti a molenda e incassi in olio:
- `SELF_INVOICE_REQUIRED` (R8): `Customer.vat_regime = agri_exempt`;
- `OIL_PAYMENT_DOCUMENT` (R9): sempre;
- `FASCICOLO_NO_SALE` (warning): fascicolo né `present` né `verified`.

**Guardia all'avvio della molitura** (`guard_milling_start`)
- È l'unico punto che blocca; pesate, coda e profilo mostrano solo i badge (§12, WP-LIM).
- Con `FASCICOLO_REQUIRED` la politica decide:
  - `warn`: la molitura parte. La risposta contiene `warnings: [{code: "FASCICOLO_REQUIRED"}]` e l'audit `compliance.milling_warned`;
  - `confirm`: senza un motivo valido (almeno 10 caratteri dopo il trim, al massimo 200) la risposta è 409 `fascicolo_required` con `{reason_required: true, overridable: true, total_kg, forecast_kg, threshold_kg, policy}`. Con il motivo la molitura parte, con l'audit `compliance.override {ticket_id, customer_number, codes, total_kg, threshold_kg, policy, reason}` e `staff_alerts.publish("compliance.override", ticket_id=…)`;
  - `block`: 409 `fascicolo_required` con `overridable: false`, anche con un motivo. Si sblocca solo aggiornando il profilo.
- `advance-queue` non avvia mai una partita fermata dalla guardia: la elenca in `skipped` con il codice.

**Correzione dell'olio misurato** (decisione del titolare, amministrazione-sian.md §4.1)
- **Blocco della modifica libera** (`oil_edit_allowed`). Il PATCH dell'olio dell'operatore (`PATCH /milling-batches/{id}/`) e la riapertura `completed` → `milling` rispondono 409 `oil_locked` quando vale una di queste condizioni:
  - la partita è `collected`;
  - esiste una consegna (`OilSettlement`);
  - il batch ha movimenti di botte non stornati (T0B);
  - la politica è `completion` e la partita è `completed`.

  Con una correzione in attesa la risposta è 409 `correction_pending`. Prima del blocco l'operatore corregge come oggi, con l'audit `milling.oil_recorded`.
- **Richiesta**: `POST /milling-batches/{id}/oil-corrections/` con `oil_kg` oppure `oil_liters` e `reason`, entrambi obbligatori.
  - Errori:
    - partita non `completed` né `collected`, o batch senza olio: 409 `correction_not_allowed`;
    - motivo di meno di 10 caratteri o di più di 300: 400 `reason_required`;
    - kg e litri uguali agli attuali: 400 `same_value`;
    - valore ≤ 0: 400 `invalid_oil`;
    - un'altra correzione in attesa: 409 `correction_pending`.
  - La conversione usa la densità **del batch** (`oil_density_kg_per_l`; se è null, quella configurata). L'unità misurata è quella indicata.
  - `deviation_percent` = |after_kg − before_kg| / before_kg × 100.
  - `requires_second_approval` = soglia non null e scostamento > soglia. Con soglia 0 ogni correzione richiede la seconda conferma.
- **Applicazione** (subito, oppure alla seconda conferma), sotto lock: ticket, batch, correzione, poi botti.
  1. `oil.apply(batch, …)`;
  2. audit `milling.oil_corrected {batch_id, ticket_id, correction_id, deviation_percent, reason}`, con before e after di `oil.snapshot`;
  3. `stock.on_oil_corrected` (con T0B, ADM-2 registra il movimento di rettifica in botte; 409 `stock_negative` annulla tutto);
  4. `sian_hooks.on_oil_corrected`: la bozza segue il valore corretto, dopo l'invio nasce una rettifica (ADM-4);
  5. `reconciliation.refresh(ticket=…)`;
  6. pubblicazione di `queue.updated` per il ticket e, sul gruppo staff, di `oil_correction.decided {id, status, ticket_id}`.
  - Se la partita ha una consegna, la consegna non si ricalcola: la risposta contiene `warnings: [{code: "settlement_unchanged"}]`.
- **Seconda conferma**:
  - `approve`: ruolo di politica; utente diverso dal richiedente (altrimenti 409 `four_eyes_same_user`); correzione `pending` (altrimenti 409 `correction_not_pending`); olio del batch invariato dalla richiesta (altrimenti 409 `correction_stale`);
  - `reject` con motivo;
  - `cancel`, del richiedente o degli ADMINS.
  - Audit: `oil_correction.requested`, `.approved`, `.rejected`, `.cancelled`.
  - Una richiesta che attende la seconda conferma pubblica `oil_correction.requested {id, batch_id, ticket_id}` sul gruppo staff.
- **Storico**: le correzioni non si cancellano. L'originale resta in `before_*` della prima correzione e nell'audit.

**DDT del cliente sulla pesata** (R12). `PUT /weighings/{id}/customer-document/` con `{number, date}`:
- la data non è futura e non è più vecchia di 365 giorni;
- chi può modificare: INTAKE prima della validazione, STAFF dopo, solo ADMINS dopo la molitura (stesse regole della provenienza F2);
- audit `weighing.customer_document_changed`.

**Profilo**:
- il PATCH crea il profilo della campagna se manca;
- audit `compliance.profile_changed`: before e after dei campi, con `cuaa` sostituito da `cuaa_changed: true`;
- pubblica `compliance.updated {customer_id, campaign_id}` sul gruppo staff.

### 3.4 API e permessi (`BE/views/compliance.py`)

| Metodo e path | Ruoli | Note ed errori |
|---|---|---|
| `GET /api/v1/compliance/self-use/?campaign=&status=green\|yellow\|red&fascicolo=&destination=&q=&ordering=&page=` | STAFF | una riga per cliente: `customer_id`, `customer_number`, `display_name`, `group_size`, destinazione, fascicolo, `loaded_kg`, `external_kg`, `forecast_kg`, `total_kg`, `threshold_kg`, `residual_kg`, `status`, `codes`; query costanti |
| `GET /api/v1/compliance/self-use/export.csv?…` | STAFF | stesse colonne, senza CF né CUAA; audit `compliance.exported {filters, rows}` |
| `GET`, `PATCH /api/v1/customers/{id}/compliance/?campaign=` | STAFF | profilo, valutazione e fonti delle soglie; PATCH 400 `invalid_profile` |
| `PUT /api/v1/weighings/{id}/customer-document/` | INTAKE (regole del §3.3) | 400 `invalid_document`; 403/409 come la provenienza F2 |
| `POST /api/v1/milling-batches/{id}/oil-corrections/` | politica `oil_correction_roles` | 201 `{correction, applied: bool, warnings}` |
| `GET /api/v1/oil-corrections/?status=&batch_id=&ticket_id=` | STAFF | |
| `POST /api/v1/oil-corrections/{id}/approve/`, `…/reject/` (`{reason}`) | politica `oil_correction_roles` | 409 `four_eyes_same_user`, `correction_not_pending`, `correction_stale` |
| `POST /api/v1/oil-corrections/{id}/cancel/` | il richiedente, o ADMINS | |
| `GET`, `PATCH /api/v1/admin-policy/compliance/` | GET STAFF, PATCH ADMINS | 400 `invalid_policy`, `cap_above_legal`; avviso `forecast_below_history` |
| `PATCH /api/v1/compliance/campaigns/{id}/` | ADMINS | `{forecast_yield_percent}` |
| `GET /api/v1/regulatory-thresholds/` | ADMINS | soglie con fonte e validità |
| `POST /api/v1/regulatory-thresholds/` | superuser | nuova versione `{code, value, valid_from, source_title, source_url, notes}`; audit `threshold.changed` |
| `PATCH /api/v1/regulatory-thresholds/{id}/` | superuser | `value` solo se `valid_from` > oggi (altrimenti 409 `threshold_in_force`); fonte e note sempre |
| `POST /api/v1/queue-tickets/{id}/set-status/` (esistente) | QUEUE_OPERATORS | più `override_reason`; 409 `fascicolo_required` |

**Capability** (E0): `compliance.read` e `compliance.write` STAFF; `compliance.policy` ADMINS; `thresholds.write` superuser (esiste già); `oil.correct` `{policy: 'oil_correction_roles'}`; `customer_document.edit` INTAKE.

### 3.5 UI (namespace `compliance`)
- **`SelfUsePage`**, route `/self_use`:
  - EuiStat dei clienti rossi, gialli e verdi (`selfuse-stats`);
  - filtri: EuiSuperSelect della campagna (`selfuse-filter-campaign`), chip dello stato (`selfuse-filter-status`), EuiSelect di fascicolo e destinazione (`selfuse-filter-fascicolo`, `selfuse-filter-destination`), ricerca (`selfuse-search`), con il modello di lista unico di WP2 (`DataTable`);
  - tabella `selfuse-table` con righe `selfuse-row-<customerId>`. Le colonne mostrano EuiHealth dello stato (`selfuse-status-<customerId>`), EuiProgress verso la soglia ed EuiBadge "stesso CUAA" quando il gruppo ha più clienti;
  - azione di riga `selfuse-open-customer`, che apre il cliente sulla scheda Conformità;
  - EuiButton `selfuse-export` per il CSV;
  - aggiornamento con `onDataChanged(['queue.', 'compliance.'])`.
- **`CustomerCompliancePanel`**, scheda `compliance-tab`:
  - selettore della campagna (`compliance-campaign`);
  - EuiStat di caricato, altrove, previsione, totale e soglia (`compliance-total`);
  - EuiProgress verso la soglia (`compliance-progress`), e verso i 700 kg se la destinazione è `sale_own`;
  - EuiCallOut danger `compliance-callout-required`;
  - form: destinazione (`compliance-destination`), fascicolo (`compliance-fascicolo`), data (`compliance-fascicolo-date`), CUAA (`compliance-cuaa`, con l'aiuto "vuoto = codice fiscale"), olio altrove (`compliance-external-kg`), resa prudente (`compliance-forecast-yield`), note, salvataggio `compliance-save`. L'undo, cioè il PATCH con i valori precedenti, si registra dopo l'ok;
  - EuiDescriptionList degli avvisi con la fonte (`compliance-warnings`).
- **`ComplianceBadges`**: EuiBadge `compliance-badge-<CODE>` (danger, warning o hollow) con EuiToolTip, nei contesti `weighing` e `queue`.
- **`useMillingStartGuard`** (contratto esteso da E0): su 409 `fascicolo_required` apre un EuiModal `compliance-override-modal`:
  - con `overridable`: EuiTextArea `compliance-override-reason` e conferma `compliance-override-confirm`;
  - senza: EuiCallOut `compliance-blocked-callout` e solo "Chiudi".

  Annullare lascia la partita in coda.
- **`OilCorrectionAction`**:
  - EuiButtonEmpty `oilcorr-open`, oppure EuiBadge `oilcorr-badge-pending` quando c'è una correzione in attesa;
  - EuiFlyout `oilcorr-flyout` con:
    - i valori attuali;
    - EuiButtonGroup dell'unità (`oilcorr-unit`) ed EuiFieldNumber (`oilcorr-value`);
    - anteprima dello scostamento (`oilcorr-deviation`), calcolata dal client solo per la vista;
    - EuiTextArea `oilcorr-reason` e invio `oilcorr-submit`;
    - con una correzione in attesa: EuiCallOut `oilcorr-pending` con `oilcorr-approve`, `oilcorr-reject` (con motivo) e `oilcorr-cancel`;
    - storico `oilcorr-history`.
  - Nessun undo: una correzione si corregge con un'altra correzione.
- **`useCustomerDocumentActions`**: azione di riga `custdoc-open`, che apre un EuiModal con `custdoc-number`, `custdoc-date` e `custdoc-save`. Undo dopo l'ok.
- **`CompliancePolicyPanel`** (scheda `admin-policies-tab-compliance`):
  - tetto (`policy-selfuse-cap`, con la soglia di legge come placeholder), preavviso (`policy-selfuse-ratio`);
  - EuiRadioGroup della politica (`policy-selfuse-mode`);
  - modalità della resa, valore manuale e ripiego (`policy-forecast-*`), più una tabella delle rese per campagna;
  - ruoli della correzione (`policy-oilcorr-roles`), quattro occhi (`policy-oilcorr-four-eyes`), blocco dell'olio (`policy-oil-lock`);
  - salvataggio `policy-compliance-save`.
- **`ThresholdsPanel`**, nella stessa scheda: EuiBasicTable `thresholds-table` con righe `thresholds-row-<code>`. Il superuser ha "Nuova versione" (`thresholds-new`) in un EuiFlyout.

### 3.6 Criteri di accettazione
**pytest**: `test_compliance.py`, `test_milling_guard.py`, `test_oil_corrections.py`, `test_self_use_api.py`, `test_customer_document.py`.
- **ADM1-P01 conversione**: un batch da 100,00 L senza kg, con densità 0,9160, conta 91,60 kg. Con `oil_kg` 50,00 contano i kg.
- **ADM1-P02 campagna**: una partita creata il 2026-06-30 e completata il 2026-07-01 alle 00:30 Europe/Rome conta nel 2026/27.
- **ADM1-P03 soglia di legge 350**, autoconsumo, fascicolo `unknown`:
  - 279,99 kg → verde;
  - 280,00 → `FASCICOLO_NEAR_LIMIT`;
  - 350,00 → solo il preavviso;
  - 350,01 → `FASCICOLO_REQUIRED`.
- **ADM1-P04 tetto configurato**:
  - con `self_use_cap_kg` 250,00: 200,00 → preavviso; 250,01 → richiesto;
  - un PATCH a 351,00 → 400 `cap_above_legal`;
  - con `FASCICOLO_SELF_USE_MAX` versionata (300 fino al 2026-08-31, 350 dal 2026-09-01) la soglia segue la data.
- **ADM1-P05 destinazione**: `sale_own` con 10 kg → richiesto e `CUSTOMER_REGISTER_REQUIRED`. Con fascicolo `present` o `verified` nessun codice sul fascicolo, per qualsiasi quantità.
- **ADM1-P06 resa prudente**, su una partita aperta da 1.000,00 kg:
  - con le rese del cliente 15,20 % e 18,40 % → previsione 184,00;
  - con un solo batch del cliente e meno di 20 nel frantoio, manuale 19,00 → 190,00;
  - senza nulla → ripiego 20,00 → 200,00;
  - una resa di campagna 17,50 prevale sullo storico e ne dà l'avviso `forecast_below_history`;
  - una resa del cliente 21,00 prevale su tutto.
- **ADM1-P07 CUAA**: due clienti con lo stesso codice fiscale, con 200,00 e 160,00 kg, mostrano entrambi 360,00 e `FASCICOLO_REQUIRED`. Un `cuaa` diverso li separa.
- **ADM1-P08 olio altrove**: `external_oil_kg` 50,00 si somma; un valore negativo dà 400.
- **ADM1-P09 guardia "conferma"** (criterio di amministrazione-sian.md): cliente senza fascicolo, 300,00 kg caricati e una partita in coda da 500,00 kg con resa del cliente 18,00 (previsione 90,00, totale 390,00).
  - `set-status milling` senza motivo → 409 `fascicolo_required`, `reason_required: true`, `total_kg: "390.00"`; la partita resta `queued`.
  - Con un motivo di 12 caratteri → 200, audit `compliance.override` con attore e motivo, nessun nome né CF nel JSON, evento staff.
- **ADM1-P10 guardia "blocco" e "avviso"**: con `block` il motivo non basta, 409 `overridable: false`. Con `warn` → 200, `warnings` e audit `compliance.milling_warned`.
- **ADM1-P11 advance-queue**: con `confirm`, la partita del P09 resta in coda ed è in `skipped`; la successiva parte.
- **ADM1-P12 R3**: `sale_own` con 700,00 → nessun R3; con 700,01 → `MONTHLY_REGISTRATION_EXCEEDED`.
- **ADM1-P13 correzione immediata**: 41,25 L → 40,65 L (37,79 → 37,24 kg, 1,46 %), con soglia 2,00, si applica subito.
  - Il batch ha 40,65 L, 37,24 kg, unità `l` e densità 0,9160 anche se la configurazione è cambiata;
  - audit `milling.oil_corrected` con before, after e motivo;
  - il totale di autoconsumo scende di 0,55 kg;
  - `stock.on_oil_corrected` e `sian_hooks.on_oil_corrected` vengono chiamati una volta (mock).
- **ADM1-P14 quattro occhi** (criterio di amministrazione-sian.md): 41,25 L → 39,80 L (36,46 kg, 3,52 %) con soglia 2,00.
  - La correzione resta `pending` e il batch invariato;
  - l'approvazione dello stesso utente → 409 `four_eyes_same_user`;
  - un secondo admin → `applied`, con il batch a 39,80 L e `decided_by` del secondo;
  - dopo, un PATCH dell'operatore → 409 `oil_locked` se la partita è consegnata.
- **ADM1-P15 errori della correzione**: senza motivo 400; stesso valore 400; seconda richiesta con una in attesa 409; partita in coda 409; office con politica `admins` 403, con politica `staff` 201.
- **ADM1-P16 blocco dell'olio**: con `delivery`, il PATCH su una partita `completed` senza consegna dà 200; con una consegna 409 `oil_locked`; con `completion` 409 già a `completed`. La riapertura `completed` → `milling` di una partita bloccata dà 409.
- **ADM1-P17 badge e privacy**:
  - la lista delle pesate per forklift non contiene `compliance`, per office sì, con lo stesso numero di query per 1 e per 20 righe;
  - coda pubblica, link pubblici e portale non contengono `compliance`, `cuaa`, `fascicolo` (snapshot delle chiavi).
- **ADM1-P18 vista e CSV**: filtri e ordinamento per residuo; il CSV ha l'intestazione attesa, nessun CF e l'audit `compliance.exported`; tablet, forklift e viewer 403.
- **ADM1-P19 profilo**: PATCH office 200 con audit, in cui il valore del CUAA non compare; forklift 403.
- **ADM1-P20 DDT del cliente**: forklift su una pesata validata 403; office 200; data futura 400; lo snapshot di `weighing.deleted` contiene il DDT.
- **ADM1-P21 soglie**: admin POST 403, superuser 201; PATCH del valore di una soglia in vigore 409 `threshold_in_force`.
- **ADM1-P22 politica**: PATCH office 403; admin 200 con `policy.changed`; un campo di un'altra sezione nel corpo 400.

**E2E** (`E2E/compliance.spec.js`, helper `E2E/helpers/compliance.js`, clienti `F2ADM1*`)
- **ADM1-1**: con dati via API come nel P09, l'ufficio apre "Autoconsumo", filtra i rossi e vede `F2ADM101` con 300,00 kg caricati, 90,00 di previsione e lo stato "Fascicolo richiesto".
- **ADM1-2**: il tablet avvia la molitura di quella partita. Il modale chiede il motivo; annullare lascia la partita in coda; con il motivo la partita è in molitura.
- **ADM1-3**: l'ufficio imposta il fascicolo "presente" nella scheda Conformità. Dopo il reload la riga è verde con "Fascicolo presente" e il badge sparisce dalla card.
- **ADM1-4**: l'admin chiede la correzione 41,25 → 39,80 L con il motivo e vede "In attesa di seconda conferma". Il superuser la approva e la card mostra 39,80 L.
- **ADM1-5**: con la politica `block` (ripristinata in `afterAll`) il modale mostra solo il blocco. L'export CSV scarica un file con l'intestazione attesa.

### 3.7 Proprietà dei file
- **Crea**: `BE/tests/{test_compliance,test_milling_guard,test_oil_corrections,test_self_use_api,test_customer_document}.py`; `E2E/compliance.spec.js`; `E2E/helpers/compliance.js`.
- **Completa i segnaposto**: `BE/services/compliance.py`; `BE/views/compliance.py`; `WEB/features/compliance/**`; `WEB/pages/SelfUsePage.jsx`.
- **Traduzioni**: namespace `compliance`.

## 4. F6 + ADM-2 — Consegna e molenda, T0A/T0B, giacenze per proprietario
F6 resta come nella spec dei concorrenti (§4, F6) con le modifiche di questa sezione. ADM-2 aggiunge giacenze per proprietario, movimenti immutabili e conto deposito. Agenti: `esperto-frantoio` (parere su molenda e T0B), poi `backend-django`, `frontend-eui`, `e2e-playwright`. Branch `fase-2/f6-adm2-giacenze`.

### 4.1 Obiettivo e storie
**Obiettivo**:
- a fine molitura si sceglie la destinazione: T0A, restituzione immediata, oppure T0B, stoccaggio in una botte;
- ogni litro e ogni kg in botte ha un proprietario, il cliente oppure il frantoio;
- la giacenza non diventa mai negativa;
- un errore si storna e non si cancella;
- la consegna registra molenda, olio restituito e olio lasciato in deposito.

**Storie**
- *tablet*: completo la molitura con "In deposito" e scelgo la botte S1. La card mostra "T0B · S1".
- *office*: alla consegna di una partita in deposito trattengo la molenda, che passa al frantoio, e il cliente ritira 10 kg. Il resto resta in deposito.
- *office*: registro un ritiro parziale dal deposito (T6) e vedo l'estratto conto del cliente.
- *admin*: storno un movimento sbagliato con un motivo; registro una perdita reale (TP1) o una giacenza iniziale.
- *office*: alla consegna con molenda vedo gli avvisi R8/R9 e "molenda senza recipiente".
- *tablet, forklift, viewer*: il tablet sceglie destinazione e botte, senza vedere i proprietari. Forklift e viewer non hanno accesso.

### 4.2 Modello dati (migrazioni `0063_adm2_stock` e `0064_adm2_backfill_movements`, scritte da E0)

| Modello / campo | Tipo | Null / default | Vincoli e note |
|---|---|---|---|
| `StorageTank.sian_code` | Char(20) | `db_default=""` | codice del recipiente (ANAGSILO) |
| `StorageTank.retired_at` | DateTime | null | una botte ritirata non riceve carichi |
| `TankMovement.kind` | Char(20): `legacy`, `milling_load`, `molenda_unload`, `molenda_load`, `return_bulk`, `transfer_out`, `transfer_in`, `loss`, `opening_balance`, `correction`, `reversal`, `bottling_unload` | `db_default="legacy"` | `bottling_unload` lo usa ADM-3 |
| `TankMovement.direction` | SmallInt: 1, −1 | `db_default=1` | CHECK in (1, −1) |
| `TankMovement.owner` | FK Customer PROTECT (`tank_movements`) | null = frantoio | |
| `TankMovement.kg` | Decimal(10,2) | null solo per `legacy` | |
| `TankMovement.density_kg_per_l` | Decimal(5,4) | null | densità usata per i litri |
| `TankMovement.ticket` | FK QueueTicket PROTECT (`tank_movements`) | null | partita d'origine |
| `TankMovement.settlement` | FK OilSettlement SET_NULL (`movements`) | null | la consegna resta eliminabile dall'annullamento (§4.3) |
| `TankMovement.correction` | FK OilCorrection PROTECT | null | per `kind=correction` |
| `TankMovement.reverses` | OneToOne self PROTECT (`reversed_by`) | null | CHECK `kind <> 'reversal' OR reverses IS NOT NULL` |
| `TankMovement.pair` | FK self SET_NULL | null | collega `transfer_out` e `transfer_in` |
| `TankMovement.reason` | Char(200) | `db_default=""` | |
| `TankMovement.document_ref` | Char(60) | `db_default=""` | riferimento libero (DDT dall'ondata F) |
| `TankMovement.created_by`; `created_at` | FK User SET_NULL; DateTime | null; `db_default=Now()` | |
| vincolo | — | — | CHECK `kind = 'legacy' OR (kg > 0 AND liters >= 0)`; indici (`storage_tank`, `owner`) e (`owner`, `moved_at`) |
| `MillingBatch.sian_mode` | Char(3): `""`, `t0a`, `t0b` | `db_default=""` | `""` = batch precedenti, letti come T0A |
| `MillingBatch.storage_tank` | FK StorageTank PROTECT (`milling_batches`) | null | CHECK `sian_mode <> 't0b' OR storage_tank_id IS NOT NULL` |
| `OilSettlement.oil_kept_in_stock_kg` | Decimal(10,2) | `db_default=0` | CHECK ≥ 0 |
| `AdminPolicy`, sezione `stock` | `default_milling_destination` Char(3), `db_default="t0a"`; `multi_owner_tank_policy` Char(5): `warn`, `block`, `db_default="warn"`; `stock_adjustment_roles` Char(8), `db_default="admins"`; `molenda_tank_required` Bool, `db_default=False` | | |

- `movement_type` e `liters` restano. Per i movimenti nuovi `movement_type` vale `load` se la direzione è 1, `unload` se è −1, e `liters` è sempre ≥ 0.
- **`0064` (dati)**. Per ogni movimento `legacy`:
  - `adjustment` con litri negativi → direzione −1 e litri in valore assoluto;
  - `unload` → direzione −1;
  - `kg` = litri × la densità del batch collegato, oppure × 0,9160;
  - `owner` e `ticket` presi dal batch, se c'è.

  Il reverse ripristina i litri con il segno e azzera kg, proprietario e ticket. Le giacenze negative dei dati vecchi non si correggono: compaiono come avviso `stock_negative_legacy`.

### 4.3 Regole
**Unico punto di scrittura dei movimenti**: `stock.move(*, kind, tank, owner, kg, liters=None, density=None, actor, ticket=None, settlement=None, correction=None, reason="", document_ref="", occurred_at=None, reverses=None) -> (movement, warnings)`. Nessun'altra via crea `TankMovement`: le API generiche rispondono 405 `movement_immutable`.

Sotto lock delle botti coinvolte (per id crescente), `move` controlla in quest'ordine:
1. **Botte ritirata**: nessun carico, 409 `tank_retired`.
2. **Quantità**: `kg` > 0. I litri, se mancano, valgono kg / densità. La densità è quella data, oppure quella del batch, oppure quella configurata, ed è annotata sul movimento: serve solo al volume della botte, mai al SIAN del confezionato.
3. **Giacenza**: dopo il movimento la giacenza in kg per (botte, proprietario) è ≥ 0, altrimenti 409 `stock_negative {tank_id, available_kg}`.
4. **Capienza**: Σ litri con segno + litri in entrata ≤ `capacity_liters`, altrimenti 409 `tank_capacity_exceeded {tank_id, free_liters}`.
5. **Più proprietari**: dopo un carico, se la botte ha più proprietari con giacenza > 0 (guida §8.13.6, T16), con la politica `warn` c'è l'avviso `tank_multiple_owners`; con `block`, 409 per un carico di un proprietario diverso.
6. **Origine mista**: avviso `tank_mixed_origin` se la provenienza F2 della partita in entrata (BIO, DOP/IGP) differisce da quella dell'olio presente.

Poi:
- audit `stock.movement_recorded {movement_id, kind, tank_id, customer_number|null, kg, liters, ticket_id}`;
- `sian_hooks.on_tank_movement`;
- `staff_alerts.publish("stock.updated", tank_id=…, movement_id=…)`.

**Giacenza**: `balance(tank=None, owner=…, on=None)` = Σ `kg × direction` dei movimenti, compresi gli storni.

**Storno** (`reverse(movement, *, reason, actor)`):
- ruolo di politica `stock_adjustment_roles`; motivo di almeno 10 caratteri;
- crea un `reversal` con la direzione opposta, la stessa botte, lo stesso proprietario e gli stessi kg e litri, sotto gli stessi controlli (409 `stock_negative`);
- un movimento già stornato → 409 `already_reversed`; lo storno di uno storno → 409 `not_reversible`;
- i movimenti generati da molitura, consegna, correzione o confezionamento non si stornano direttamente: 409 `use_source_action`, con l'azione da usare (cambio di destinazione, annullamento della consegna, nuova correzione, storno del lotto);
- `sian_hooks.on_movement_reversed`.

**Destinazione della molitura**
- **Al completamento** (`stock.on_milling_completed`):
  - la destinazione è quella del corpo, oppure `default_milling_destination`;
  - `t0b` senza `tank_id` → 400 `tank_required`;
  - con `t0b`: `move(kind=milling_load, owner=cliente, kg=oil_kg, liters=oil_liters, ticket)`;
  - `MillingBatch.sian_mode` e `storage_tank` salvati;
  - una molitura senza olio non crea movimenti.
- **Cambio** con `PUT /milling-batches/{id}/destination/`:
  - ammesso solo per partite `completed`, senza consegna e senza correzione in attesa, altrimenti 409 `destination_locked`;
  - `t0a` → `t0b` crea il carico; `t0b` → `t0a` storna il carico con il motivo "Destinazione cambiata"; un cambio di botte storna e ricarica;
  - `sian_hooks.on_destination_changed`.
- **Riapertura** `completed` → `milling` (`stock.on_milling_reopened`): storna il carico T0B con il motivo "Molitura riaperta". Il blocco `oil_locked` di ADM-1 vale prima.
- **Correzione dell'olio** (`stock.on_oil_corrected`): con T0B registra un movimento `correction` del delta in kg e litri, con direzione secondo il segno e la correzione collegata.

**Consegna (F6)**. Valgono le regole F6 della spec dei concorrenti (modi della molenda, righe coperte, override con motivo, chiusura degli addebiti, `collected` nella stessa transazione, 409 se la consegna esiste già), con queste aggiunte:
- **Blocchi**: prima di scrivere, `reconciliation.delivery_blockers(ticket)`. Se non è vuoto → 409 `reconciliation_open {item_ids}`.
- **Avvisi**: `compliance.advisories_for_oil_transfer(customer, kind="molenda")` se la molenda è > 0. `molenda_without_tank` se la molenda è > 0 senza botte: è un 400 `molenda_tank_required` se la politica lo richiede.
- **Partita T0A** (oppure `sian_mode` vuoto): restituzione totale come in F6. Con `tank_id` la molenda si carica nella botte del frantoio con `move(kind=molenda_load, owner=None, kg=molenda_kg)`.
- **Partita T0B**:
  - `withdraw_kg` è facoltativo e vale per default olio − molenda;
  - `oil_kept_in_stock_kg` = olio − molenda − ritiro, ≥ 0, altrimenti 400 `invalid_withdrawal`;
  - movimenti, tutti collegati alla consegna e alla partita:
    1. `molenda_unload` (proprietario il cliente, botte del batch, kg della molenda);
    2. `molenda_load` (proprietario il frantoio, botte `tank_id`, oppure la stessa botte, con l'avviso `tank_multiple_owners`);
    3. `return_bulk` (proprietario il cliente, kg del ritiro), se il ritiro è > 0.
  - Il ritiro esce dalla giacenza del cliente nella botte del batch, anche se contiene olio di partite precedenti.
  - `OilSettlement.oil_returned_kg` = ritiro.
- **Dopo la scrittura**: `credits.on_delivered`, `sian_hooks.on_delivery`, `reconciliation.refresh(ticket=…)`.
- **Annulla consegna**, nella stessa transazione, rispettando l'ordine dei lock:
  1. `credits.on_delivery_undone`, che può rispondere 409 `credit_has_payments`;
  2. storno di ogni movimento della consegna, con il motivo "Annullamento consegna". Se la molenda del frantoio è già stata usata, lo storno risponde 409 `stock_negative` e la consegna resta;
  3. eliminazione di `OilSettlement`: i movimenti restano, con `settlement` a null e `ticket` valorizzato;
  4. riapertura degli addebiti;
  5. `transition(..., COMPLETED, expect_status=COLLECTED)`;
  6. `sian_hooks.on_delivery_undone`;
  7. audit `delivery.undone`, con lo snapshot della consegna.

  **Cambia F6**: i movimenti di botte non si eliminano più.

**Ritiri e altri movimenti dal deposito**:
- **ritiro** (T6): kg o litri del cliente da una botte, con data facoltativa (non futura, al massimo 6 giorni indietro, altrimenti 400 `invalid_date`), riferimento del documento e note;
- **travaso**: `transfer_out` e `transfer_in` collegati, con lo stesso proprietario e il motivo;
- **perdita** (TP1, ruolo di politica): motivo obbligatorio;
- **giacenza iniziale** (ruolo di politica): motivo obbligatorio. Serve all'avvio del registro ed è esclusa dalle bozze SIAN (§9.3).

**Estratto del conto deposito** per cliente e campagna:
- movimenti ordinati per data, con il saldo progressivo per botte;
- totali per tipo: caricato, molenda, ritirato, confezionato (ondata F), perdite, rettifiche, saldo.

### 4.4 API e permessi
**`BE/views/molenda.py`**: la consegna F6, con i path e le regole della spec dei concorrenti. In `POST /queue-tickets/{id}/delivery/` il corpo accetta in più `withdraw_kg` e `acknowledge`. La risposta è `{settlement, movements, warnings}`.

**`BE/views/tanks.py`** e **`BE/views/stock.py`**:

| Metodo e path | Ruoli | Note ed errori |
|---|---|---|
| `GET /api/v1/storage-tanks/` | STAFF; tablet in forma ridotta | STAFF: `current_liters`, `current_kg`, `free_liters`, `fill_percent` (stringhe), `sian_code`, `retired_at`, `owners: [{customer_id\|null, customer_number\|null, kg, liters}]`, `warnings`. Tablet: solo `id, code, name, free_liters`, senza ritirate |
| `POST`, `PATCH /api/v1/storage-tanks/{id}/` | STAFF | `retired_at` solo ADMINS; DELETE 409 se ci sono movimenti (come oggi) |
| `GET /api/v1/tank-movements/?tank=&owner=&kind=&ticket=&date_from=&date_to=` | STAFF | paginato; decimali in stringa |
| `POST`, `PUT`, `PATCH`, `DELETE /api/v1/tank-movements/[{id}/]` | — | 405 `movement_immutable` |
| `POST /api/v1/tank-movements/{id}/reverse/` | politica `stock_adjustment_roles` | `{reason}`; 409 `already_reversed`, `not_reversible`, `use_source_action`, `stock_negative` |
| `POST /api/v1/stock/withdrawals/` | STAFF | `{customer_id, tank_id, kg\|liters, occurred_at?, document_ref?, notes?}`; 409 `stock_negative` |
| `POST /api/v1/stock/transfers/` | STAFF | `{from_tank_id, to_tank_id, customer_id\|null, kg\|liters, reason}` |
| `POST /api/v1/stock/losses/` | politica `stock_adjustment_roles` | `{tank_id, customer_id\|null, kg, reason}` |
| `POST /api/v1/stock/opening-balances/` | politica `stock_adjustment_roles` | `{tank_id, customer_id\|null, kg, liters?, reason}` |
| `GET /api/v1/customers/{id}/stock-statement/?campaign=&tank=` | STAFF | movimenti, saldo progressivo, totali per tipo |
| `PUT /api/v1/milling-batches/{id}/destination/` | QUEUE_OPERATORS | `{sian_mode, tank_id?}`; 400 `tank_required`; 409 `destination_locked`, `tank_retired`, `tank_capacity_exceeded` |
| `POST /api/v1/queue-tickets/{id}/set-status/`, `/advance-queue/` (esistenti) | QUEUE_OPERATORS | più `destination` e `tank_id` al completamento |
| `GET`, `PATCH /api/v1/admin-policy/stock/` | GET STAFF, PATCH ADMINS | |

I serializer delle botti e dei movimenti stanno in `views/tanks.py`, con i decimali in stringa: i float di oggi spariscono.

**Capability** (E0): `stock.read` STAFF; `stock.move` STAFF; `stock.adjust` `{policy: 'stock_adjustment_roles'}`; `milling.destination` QUEUE_OPERATORS; `delivery.record` STAFF (esiste già).

### 4.5 UI (namespace `molenda`, `stock`, `tanks`)
- **`DeliveryButton`**: l'interfaccia F6 della spec dei concorrenti (`delivery-*`), più:
  - per le partite T0B, un EuiCallOut "Olio in deposito nella botte S1" (`delivery-deposit-callout`);
  - EuiFieldNumber `delivery-withdraw-kg`, con default olio − molenda;
  - EuiStat `delivery-kept-kg`;
  - EuiCallOut degli avvisi `delivery-warnings`, con la conferma che invia `acknowledge`;
  - errori con `delivery-error-<code>`.
- **`MillingDestinationField`**, nel dialog "Completa":
  - EuiButtonGroup `stock-destination` ("Restituzione immediata", "In deposito");
  - EuiSuperSelect `stock-destination-tank` con codice, nome e litri liberi;
  - il default viene dalla politica, letto da `GET /admin-policy/stock/`.
- **`DestinationBadge`** sulle card `completed` e `collected`:
  - EuiBadge `stock-destination-badge` ("T0A", oppure "T0B · S1");
  - per QUEUE_OPERATORS, su una partita `completed` senza consegna, il click apre un EuiModal `stock-destination-modal` con `stock-destination-save`.
- **`TanksPage`**, riscritta sul modello di lista di WP2:
  - tabella `tanks-table` con righe `tanks-row-<code>`, EuiProgress di riempimento ed EuiBadge `tanks-badge-multi-owner`;
  - flyout della botte `tanks-detail-<code>`:
    - giacenze per proprietario (`tanks-owner-row-<customerNumber|mill>`);
    - movimenti (`tanks-movements`, righe `tanks-movement-row-<id>`), con EuiBadge `tanks-movement-reversed`;
    - azione `tanks-reverse-movement`, con EuiConfirmModal e motivo (`tanks-reverse-reason`);
  - pulsanti: `tanks-new` (nuova botte; restano i subj `tanks-form-*`), `tanks-new-withdrawal`, `tanks-new-transfer`, `tanks-new-loss`, `tanks-new-opening` e `tanks-retire`;
  - flyout del ritiro con `stock-withdrawal-customer`, `stock-withdrawal-tank`, `stock-withdrawal-kg`, `stock-withdrawal-date`, `stock-withdrawal-doc`, `stock-withdrawal-save`;
  - spariscono `tanks-new-movement` e `tanks-delete-movement`;
  - aggiornamento con `onDataChanged(['stock.', 'queue.'])`.
- **`CustomerStockPanel`**, scheda `stock-tab` "Conto deposito":
  - selettore della campagna;
  - EuiStat del saldo totale e per botte;
  - estratto `stock-statement` con righe `stock-statement-row-<id>`;
  - pulsante `stock-statement-withdraw`, che apre il ritiro già compilato.
- **`StockPolicyPanel`**: `policy-stock-default-destination`, `policy-stock-multi-owner`, `policy-stock-adjust-roles`, `policy-stock-molenda-tank`, `policy-stock-save`.
- **Undo**: storni, ritiri e consegne non hanno undo (si stornano). Il cambio di destinazione registra l'undo, cioè il cambio inverso, dopo l'ok.

### 4.6 Criteri di accettazione
**pytest**: `test_molenda.py`, `test_stock.py`, `test_tanks_api.py`, `test_destination.py`.
- **ADM2-P01 F6 invariata**: i criteri di `test_molenda.py` della spec dei concorrenti (percentuale 3,78 su 37,79; controvalore 6,11; override con motivo; precondizioni; stati; concorrenza; ruoli) passano su una partita T0A.
- **ADM2-P02 annullamento senza cancellazioni**: dopo "annulla consegna" di una consegna T0A con molenda in botte, il conteggio dei movimenti è aumentato di 1 (lo storno), quello originale c'è ancora con `settlement` null, la giacenza del frantoio torna com'era e la partita è `completed`. Con incassi imputati → 409 `credit_has_payments` (mock di credits).
- **ADM2-P03 carico T0B**: un completamento con `t0b` e S1 di 41,25 L / 37,79 kg crea un `milling_load` del cliente A con 37,79 kg e 41,25 L; la giacenza A@S1 è 37,79.
- **ADM2-P04 destinazione non valida**: `t0b` senza botte → 400; botte ritirata → 409; capienza superata → 409 `tank_capacity_exceeded` con `free_liters`.
- **ADM2-P05 giacenza negativa** (criterio di amministrazione-sian.md, qui con un ritiro): con 500,00 kg di A in S1, un ritiro di 501,00 → 409 `stock_negative`, `available_kg: "500.00"`; uno di 500,00 → 201 e saldo 0,00.
- **ADM2-P06 storno**:
  - storno di un ritiro → saldo ripristinato, `stock.movement_recorded` con attore;
  - un secondo storno → 409; lo storno di uno storno → 409;
  - lo storno di un `milling_load` → 409 `use_source_action`;
  - office con politica `admins` → 403.
- **ADM2-P07 immutabilità**: PUT, PATCH, DELETE e POST generico sui movimenti → 405.
- **ADM2-P08 più proprietari e origine**: caricare B in S1 che contiene A dà l'avviso `tank_multiple_owners`, e con `block` 409. Olio BIO in una botte con olio convenzionale dà `tank_mixed_origin`.
- **ADM2-P09 consegna T0B**, molenda al 10 % su 37,79:
  - `molenda_unload` di A 3,78 e `molenda_load` del frantoio 3,78;
  - con `withdraw_kg` 10,00: `return_bulk` 10,00 e `oil_kept_in_stock_kg` 24,01;
  - saldo A@S1 = 24,01;
  - `withdraw_kg` 40,00 → 400 `invalid_withdrawal`.
- **ADM2-P10 annullamento T0B**: con la molenda del frantoio già ritirata da un altro movimento, l'annullamento → 409 `stock_negative` e la consegna resta.
- **ADM2-P11 cambio di destinazione**: `t0a` → `t0b` crea il carico; `t0b` → `t0a` lo storna; dopo la consegna → 409 `destination_locked`. La riapertura della molitura di una partita T0B senza consegna storna il carico.
- **ADM2-P12 correzione T0B**: `on_oil_corrected` con −1,33 kg crea un `correction` con direzione −1, collegato alla correzione.
- **ADM2-P13 blocchi della riconciliazione**: con `delivery_blockers` che restituisce un punto (mock) → 409 `reconciliation_open` e nessuna scrittura.
- **ADM2-P14 avvisi**: molenda > 0 senza botte → `molenda_without_tank`; con la politica → 400. `advisories_for_oil_transfer` restituito (mock).
- **ADM2-P15 concorrenza**: di due ritiri simultanei da 300,00 su 500,00 (`transaction=True`, due thread) ne riesce uno solo.
- **ADM2-P16 estratto**: carico, molenda, ritiro e storno compaiono con il saldo progressivo; il filtro di campagna usa la data locale del movimento.
- **ADM2-P17 serializer e ruoli**: le botti hanno decimali in stringa (`"41.25"`). Il tablet vede la forma ridotta, senza `owners`. Forklift e viewer 403 su botti, movimenti e stock.
- **ADM2-P18 backfill `0064`**: un `load` da 12,50 L → 11,45 kg, direzione 1, frantoio; un `adjustment` da −5,00 L → direzione −1 e 5,00 L; un movimento con batch → proprietario il cliente del batch. Il reverse ripristina −5,00.

**E2E** (`E2E/molenda.spec.js`, `E2E/stock.spec.js`, helper `E2E/helpers/stock.js`, clienti `F2MOL*`; `E2E/tanks.spec.js` aggiornato)
- **MOL-1…MOL-4**: come nella spec dei concorrenti, su partite T0A.
- **ADM2-1**: il tablet completa una partita con "In deposito" e la botte S1. La card mostra "T0B · S1"; in Botti la riga del cliente `F2MOL02` in S1 vale 37,79 kg.
- **ADM2-2**: l'ufficio registra un ritiro di 501 kg da un deposito di 500 e vede l'errore di giacenza insufficiente. Con 10 kg il saldo diventa 490,00.
- **ADM2-3**: l'admin storna il ritiro con il motivo. La riga mostra "Stornato" e non c'è alcun pulsante di eliminazione.
- **ADM2-4**: nella scheda "Conto deposito" del cliente l'estratto mostra carico, ritiro, storno e saldo.
- **ADM2-5**: la consegna di una partita T0B con molenda al 10 % e ritiro di 10 kg mostra 24,01 kg in deposito; dopo la conferma la card è "ritirata".
- **`tanks.spec.js`**: la creazione della botte resta; il test "si può eliminare" diventa "si storna con motivo".

### 4.7 Proprietà dei file
- **Crea**: `BE/services/molenda.py`; `BE/tests/{test_molenda,test_stock,test_tanks_api,test_destination}.py`; `E2E/{molenda,stock}.spec.js`; `E2E/helpers/stock.js`.
- **Completa i segnaposto**: `BE/services/stock.py`; `BE/views/{molenda,stock,tanks}.py`; `WEB/features/molenda/**`; `WEB/features/stock/**`.
- **Modifica in esclusiva**: `WEB/pages/TanksPage.jsx` e i suoi test; `E2E/tanks.spec.js`.
- **Traduzioni**: namespace `molenda`, `stock` e `tanks`.

## 5. WP-PAG + ADM-5 — Crediti, incassi, documenti fiscali, riconciliazione
WP-PAG resta come in pagamenti §2 con le modifiche di questa sezione. ADM-5 aggiunge il documento fiscale come entità e la riconciliazione per partita. Agenti: `backend-django`, `frontend-eui`, `e2e-playwright`. Sequenza interna: BE1 (crediti e incassi), BE2 (documenti e riconciliazione), FE, E2E. Branch `fase-2/pag-adm5-riconciliazione`.

### 5.1 Obiettivo e storie
**Obiettivo**:
- ogni partita ha il suo credito e ogni incasso ha il suo documento fiscale;
- per ogni partita sono visibili, uno accanto all'altro, olive e olio misurato, olio registrato al SIAN (dall'ondata F), dovuto, incassato e certificato;
- ogni differenza è un punto aperto, finché un'azione non la risolve o qualcuno non la chiude con un motivo.

**Storie**
- *office*: registro un incasso in contanti di 27,00 € con il numero del documento commerciale stampato dal registratore telematico.
- *office*: lo scontrino non è uscito. Registro l'incasso con "documento da emettere" e il motivo; si apre un punto "incasso senza documento". Il giorno dopo collego lo scontrino e il punto si chiude da solo.
- *office*: registro la fattura di Fatture in Cloud per la partita di un'impresa e la collego al credito. Il bonifico, quando arriva, si collega alla fattura.
- *office*: nella vista di riconciliazione filtro le partite con punti aperti e risolvo con l'azione proposta.
- *admin*: chiudo un punto che non richiede azioni scrivendo il motivo; configuro chi chiude, cosa blocca la consegna, i promemoria.
- *tablet, forklift, viewer*: nessun importo, nessun credito, nessun documento.

### 5.2 Modello dati (migrazione `0065_pag_credits_fiscal`, scritta da E0)
Si parte da pagamenti §2.3, con queste differenze.

| Modello / campo | Campi e tipi | Vincoli e note |
|---|---|---|
| `PartitaCredit` (nuovo) | come pagamenti §2.3, **senza** `document_type`, `document_number` e `document_date`: il documento sta in `FiscalDocumentCredit` | CHECK `amount_due >= 0`; indici (`customer`, `status`) e (`status`, `due_date`) |
| `Payment` (nuovo) | come pagamenti §2.3, con `fiscal_document` FK FiscalDocument PROTECT null (`payments`) **al posto di** `fiscal_document_number`, e in più `document_pending_reason` Char(200) `db_default=""` | CHECK `amount > 0`; CHECK sui campi dell'olio come in pagamenti; 405 su PUT e DELETE |
| `PaymentAllocation` (nuovo) | come pagamenti §2.3 | unique (`payment`, `credit`); CHECK `amount > 0` |
| `FiscalDocument` (nuovo) | `kind` Char(12): `commercial` (documento commerciale del registratore telematico), `invoice`, `other`; `number` Char(40); `rt_serial` Char(20) `db_default=""` (matricola del registratore); `issued_on` Date; `amount` Decimal(10,2); `customer` FK Customer PROTECT null (`fiscal_documents`); `source` Char(12): `manual`, `fic_import`, `db_default="manual"`; `external_id` Char(64) `db_default=""`; `notes` Text `db_default=""`; `created_by` FK SET_NULL; `created_at` auto; `voided_at` null; `voided_by` FK SET_NULL null; `void_reason` Char(200) `db_default=""` | CHECK `amount > 0`; unique (`kind`, `rt_serial`, `number`, `issued_on`) con `voided_at IS NULL`; indice (`customer`, `issued_on`) |
| `FiscalDocumentCredit` (nuovo) | `document` FK PROTECT (`credit_links`); `credit` FK PartitaCredit PROTECT (`document_links`); `amount` Decimal(10,2); `created_by` FK SET_NULL; `created_at` | CHECK `amount > 0`; unique (`document`, `credit`) |
| `ReconciliationItem` (nuovo) | `code` Char(40); `status` Char(10): `open`, `resolved`, `closed`, `db_default="open"`; `severity` Char(8): `warning`, `block`, `db_default="warning"`; `subject_key` Char(64) (es. `payment:12`); `campaign` FK PROTECT; `customer` FK PROTECT null; `ticket` FK QueueTicket PROTECT null; `payment` FK PROTECT null; `document` FK FiscalDocument PROTECT null; `details` JSON `db_default={}`; `detected_at` auto; `resolved_at`, `closed_at` null; `closed_by` FK SET_NULL null; `close_reason` Char(200) `db_default=""`; `last_reminded_at` null | unique (`code`, `subject_key`) con `status='open'`; indice (`status`, `code`), (`customer`, `status`). L'ondata F aggiunge `sian_operation` e `sale` |
| `Customer` | `payment_terms_days`, `payment_terms_agreement`, `vat_regime`, `vat_regime_checked_at`, come pagamenti §2.3 | `vat_regime` `db_default="unknown"` |
| `AdminPolicy`, sezione `credits` | `payment_terms_b2b_days` (30); `payment_terms_private_days` (0, P-1); `member_due_rule` Char(12): `same`, `days`, `campaign_end`, `db_default="campaign_end"` (P-2); `member_payment_terms_days` null; `pickup_open_balance_policy` Char(12): `warn`, `block_tablet`, `db_default="warn"` (P-3); `cash_split_window_days` (7); `payment_document_policy` Char(8): `require`, `warn`, `db_default="require"`; `reconciliation_close_roles` Char(8) `db_default="admins"`; `reconciliation_item_policies` JSON `db_default={}` (`{codice: "warn"\|"block_delivery"}`); `reconciliation_reminder_days` (3); `document_unmatched_grace_days` (7) | tutti con `db_default` |

I campi che pagamenti §2.3 metteva su `AppConfiguration` stanno qui in `AdminPolicy`.

### 5.3 Regole
**Crediti e incassi** (`BE/services/credits.py`). Valgono pagamenti §2.2, §2.4 e §2.5:
- nascita del credito alla consegna, credito provvisorio al ritiro senza consegna, hook verso F3 e F6;
- residuo, scadenze (R11), imputazione automatica e manuale, storno solo ADMINS, saldi per campagna;
- contante (R6), incasso in olio (R8, R9), concorrenza e lock;
- nella stessa transazione, ogni scrittura chiama `reconciliation.refresh(...)`.

Le differenze:
- **Base della scadenza B2B**: la data della prima fattura collegata al credito (`FiscalDocumentCredit` → `issued_on`). Sostituisce `document_date`.
- **Frazionamento sospetto** (`cash_split_suspect`): segue la regola unica del §1.2, cioè 409 `confirmation_required` con il codice negli avvisi, e si salva con `acknowledge` più una nota. Pagamenti diceva 400.
- **Incasso in olio**: gli avvisi vengono da `compliance.advisories_for_oil_transfer(customer, kind="oil_payment")`.
- **Ritiro con saldo aperto** (P-3): `pickup_warnings` restituisce `open_balance`, con `residual` solo per lo STAFF. Con `block_tablet` il tablet riceve 409 `open_balance`.

**Documento fiscale di ogni incasso** (R10, decisione del titolare). `POST /payments/` richiede una di queste tre cose:
1. `fiscal_document: {kind, number, issued_on, rt_serial?, amount?}`. Crea il documento: per `commercial` l'importo, se manca, è quello dell'incasso; per `invoice` è obbligatorio. Nella stessa transazione i collegamenti ai crediti copiano le imputazioni dell'incasso;
2. `fiscal_document_id`, un documento esistente. Deve essere dello stesso cliente o senza cliente (altrimenti 400 `document_customer_mismatch`) e non stornato (altrimenti 409 `document_voided`);
3. `document_pending_reason`, almeno 10 caratteri. L'incasso si salva e si apre `PAYMENT_WITHOUT_DOCUMENT`.

Con la politica `require` e nessuna delle tre: 400 `fiscal_document_required`. Con `warn` l'incasso si salva comunque e il punto si apre lo stesso. Un incasso senza documento non è mai una categoria ordinaria: non esiste un metodo o un flag "senza documento".

Inoltre:
- **Documenti duplicati**: stesso tipo, matricola, numero e data → 409 `document_duplicate {document_id}`.
- **Documenti immutabili**: numero, data e importo non cambiano. Un errore si corregge stornando il documento (ADMINS, con motivo) e creandone uno nuovo. Lo storno lascia gli incassi collegati "senza documento": il punto si riapre.
- **Collegare dopo**: `POST /payments/{id}/fiscal-document/` (lo scontrino emesso dopo) e `POST /fiscal-documents/{id}/credits/` (fattura → partita). Entrambi ricalcolano i punti.

**Riconciliazione** (`BE/services/reconciliation.py`)
- **Rilevazione**: `refresh(subject)` calcola i punti del soggetto. `nightly_scan` ricalcola tutti i soggetti della campagna corrente e della precedente ed è idempotente.
- **Ciclo di vita**:
  - un punto aperto la cui condizione non vale più diventa `resolved`, con `resolved_at`;
  - un punto `closed` resta chiuso per quella coppia (`code`, `subject_key`) e la scansione non lo riapre.
- **Severità**: `block` se la politica del codice è `block_delivery`, altrimenti `warning`.

| Codice | Soggetto | Condizione | Azioni proposte |
|---|---|---|---|
| `PAYMENT_WITHOUT_DOCUMENT` | incasso | incasso non stornato con `fiscal_document` null o stornato | `link_document`, `create_document`, `void_payment` (ADMINS), `close` |
| `DOCUMENT_AMOUNT_MISMATCH` | documento | Σ incassi non stornati collegati > importo del documento | `open_document`, `void_document` (ADMINS), `close` |
| `DOCUMENT_UNMATCHED` | documento | documento non stornato senza incassi né crediti collegati da più di `document_unmatched_grace_days`, oppure collegato solo a crediti `cancelled` | `link_credit`, `link_payment`, `void_document`, `close` |
| `MILLING_WITHOUT_SIAN`, `SIAN_OIL_MISMATCH` | partita | da `reconciliation_sian.detect` (ADM-4, ondata F) | `create_sian_draft`, `open_sian_line`, `record_manual_sian`, `close` |
| `SALE_WITHOUT_DOCUMENT` | vendita | da `byproducts.detect_items` (ADM-6, ondata F) | `link_document`, `close` |

- **Chiusura**: ruolo di politica `reconciliation_close_roles`; motivo di almeno 10 caratteri (altrimenti 400 `close_reason_required`); punto `open` (altrimenti 409 `item_not_open`). Audit `reconciliation.item_closed {item_id, code, subject_key, reason}`.
- **Blocco della consegna**: `delivery_blockers(ticket)` restituisce i punti `open` del cliente della partita con severità `block`.
  - È l'unico blocco configurabile;
  - nessuna politica può bloccare o condizionare la registrazione SIAN in base ai documenti fiscali, né il contrario: `reconciliation_item_policies` accetta solo `warn` e `block_delivery` (400 `invalid_policy`).
- **Vista per partita**: le partite con batch completato nella campagna, con:
  - `olives_kg`, `oil_kg` attuale, `oil_corrected` (correzioni applicate);
  - `sian` = `reconciliation_sian.oil_registered(...)[ticket_id]` oppure `{"available": false}`;
  - `amount_due` (il credito, oppure `pricing.summary(ticket).total` come stima se il credito non c'è), `paid` (imputazioni non stornate), `certified` (Σ collegamenti dei documenti non stornati);
  - i punti aperti `[{id, code, severity}]`.

  Query costanti.
- **Chiusura di cassa sintetica**: `GET /credits/cash-summary/?date=` restituisce, per metodo, numero e importo degli incassi del giorno, più importo documentato e importo senza documento.
- **Pubblicazione** sul gruppo staff: `payment.recorded {id, customer_id}`, `credit.updated {id}`, `reconciliation.updated {item_ids}`.
- **Audit**: quelli di pagamenti §2.9, più `fiscal_document.created`, `.voided`, `.linked`, `.unlinked`, `payment.document_linked`, `reconciliation.item_opened`, `.item_resolved`, `.item_closed`, `reconciliation.exported`.

### 5.4 API e permessi
**`BE/views/credits.py`**: gli endpoint di pagamenti §2.9, con gli stessi path e ruoli, **tranne** `/regulatory-thresholds/` (ADM-1) e `/credits/remind/` (WP-NOT). In più:

| Metodo e path | Ruoli | Note ed errori |
|---|---|---|
| `POST /api/v1/payments/` | STAFF | corpo di pagamenti §2.9 con `fiscal_document` \| `fiscal_document_id` \| `document_pending_reason` al posto di `fiscal_document_number`; 400 `fiscal_document_required`, `document_customer_mismatch`, `cash_limit`, `invalid_oil_payment`, `terms_agreement_required`; 409 `confirmation_required`, `document_duplicate`, `document_voided` |
| `POST /api/v1/payments/{id}/fiscal-document/` | STAFF | `{fiscal_document_id}` oppure `{fiscal_document: {...}}`; 409 `payment_voided` |
| `GET`, `POST /api/v1/fiscal-documents/?customer_id=&kind=&date_from=&date_to=&unlinked=` | STAFF | |
| `GET /api/v1/fiscal-documents/{id}/` | STAFF | con incassi e crediti collegati |
| `POST /api/v1/fiscal-documents/{id}/void/` | ADMINS | `{reason}`; PUT, PATCH e DELETE → 405 |
| `POST`, `DELETE /api/v1/fiscal-documents/{id}/credits/[{link_id}/]` | STAFF | `{credit_id, amount}`; 400 se la somma dei collegamenti supera l'importo del documento |
| `GET /api/v1/credits/cash-summary/?date=` | STAFF | |
| `GET`, `PATCH /api/v1/admin-policy/credits/` | GET STAFF, PATCH ADMINS | |

**`BE/views/reconciliation.py`**:

| Metodo e path | Ruoli | Note ed errori |
|---|---|---|
| `GET /api/v1/reconciliation/partite/?campaign=&date_from=&date_to=&with_items=&code=&q=&page=` | STAFF | righe del §5.3, `sian_available` |
| `GET /api/v1/reconciliation/partite/export.csv?…` | STAFF | audit `reconciliation.exported` |
| `GET /api/v1/reconciliation/items/?status=&code=&customer_id=&older_than_days=&page=` | STAFF | ogni punto con le `actions` ammesse per l'utente |
| `POST /api/v1/reconciliation/items/{id}/close/` | politica `reconciliation_close_roles` | `{reason}`; 400 `close_reason_required`; 409 `item_not_open` |
| `POST /api/v1/reconciliation/scan/` | ADMINS | ricalcolo immediato; 202 con i conteggi |

**Serializer di pesata e partita** (seam di E0): `customer_credit {state, residual, overdue_days}`, solo per lo STAFF.

**Capability**: quelle di pagamenti §2.9 (già in `capabilities.js`), più `fiscal_documents.write` STAFF, `fiscal_documents.void` ADMINS, `reconciliation.read` STAFF e `reconciliation.close` `{policy: 'reconciliation_close_roles'}`.

### 5.5 UI (namespace `credits`, `reconciliation`)
- **Credits**: pagamenti §2.8 resta il riferimento per `CreditsPage`, `CreditBadge`, `RecordPaymentButton`, `CustomerAccountPanel` e `usePickupGuard`. Le modifiche:
  - **flyout dell'incasso**, sezione documento:
    - EuiRadioGroup `payment-document-mode`: "Documento commerciale", "Fattura", "Collega documento esistente", "Documento da emettere";
    - campi `payment-document-number`, `payment-document-date`, `payment-document-rt`, `payment-document-amount`;
    - EuiComboBox `payment-document-existing`;
    - EuiTextArea `payment-document-pending-reason`, con un EuiCallOut warning "Si aprirà un punto di riconciliazione";
    - errore `payment-document-required-error`;
    - il campo `payment-document` di pagamenti §2.8 è sostituito da questi;
  - **`CreditsPage`, scheda "Documenti fiscali"** (`credits-tab-documents`):
    - tabella `fiscal-table` con righe `fiscal-row-<id>`;
    - flyout `fiscal-new` con tipo, numero, data, importo, cliente e collegamenti ai crediti (`fiscal-link-credit`);
    - storno `fiscal-void`, per gli ADMINS;
  - le azioni "invia comunicazione" (di riga e in blocco) montano `features/notifications/PaymentReminderAction` di WP-NOT. Questo pacchetto lo importa e non lo modifica.
- **`ReconciliationPage`**, route `/reconciliation`, con EuiTabs:
  - **"Per partita"** (`recon-tab-partite`): tabella `recon-partite-table` con righe `recon-partita-row-<ticketId>`. Colonne:
    - partita e campagna, cliente, data di molitura;
    - olive in kg; olio in kg, con EuiBadge `recon-badge-corrected`;
    - SIAN in kg, con EuiToolTip `recon-sian-unavailable` finché `sian_available` è falso;
    - dovuto, incassato, certificato;
    - badge `recon-item-badge-<CODE>` dei punti aperti.
  - **"Punti aperti"** (`recon-tab-items`): tabella `recon-items-table` con righe `recon-item-row-<id>`, filtri `recon-filter-code`, `recon-filter-status` e `recon-filter-age`.
    - Azioni `recon-action-<azione>`: "collega documento" apre il flyout `recon-link-document-flyout`; le azioni SIAN dell'ondata F portano al registro.
    - "Chiudi" (`recon-close`) apre un modale con `recon-close-reason` e `recon-close-confirm`, ed è visibile solo con `can(user, 'reconciliation.close')`.
  - export `recon-export`; stato vuoto `recon-empty`, "Nessun punto aperto";
  - aggiornamento con `onDataChanged(['payment.', 'credit.', 'reconciliation.', 'queue.'])`.
- **`CreditsPolicyPanel`**: termini e regole di pagamenti (`policy-credits-*`), `policy-credits-document`, `policy-recon-close-roles`, `policy-recon-item-<CODE>`, `policy-recon-reminder-days`, `policy-recon-grace-days`, `policy-credits-save`.

### 5.6 Criteri di accettazione
**pytest**: `test_payments.py`, `test_credits.py`, `test_fiscal_documents.py`, `test_reconciliation.py`, `test_credit_serializers.py`.
- **ADM5-P01**: valgono AC-10…AC-15, AC-20…AC-30, AC-44, AC-45 e AC-47 di pagamenti §4.1, con due adattamenti: ogni incasso dei test porta un documento, e AC-12 si aspetta 409 `confirmation_required`. AC-08 è di E0, AC-01…AC-07 sono di ADM-1, AC-40…AC-43 e AC-46 di WP-NOT.
- **ADM5-P02 documento obbligatorio**:
  - con `require`, un incasso senza documento né motivo → 400 `fiscal_document_required`;
  - con il motivo → 201 e un punto `PAYMENT_WITHOUT_DOCUMENT` aperto;
  - collegando dopo il documento commerciale "0012-0034" del 2026-11-14 → il punto diventa `resolved`, con l'audit `payment.document_linked`.
- **ADM5-P03 documento contestuale**: un incasso di 27,00 con un documento commerciale crea il documento da 27,00, collegato al credito per 27,00 come l'imputazione. Rifarlo con lo stesso numero, matricola e data → 409 `document_duplicate`.
- **ADM5-P04 fattura e bonifico**:
  - fattura da 228,52 collegata al credito, di un B2B a 30 giorni → scadenza a 30 giorni dalla data della fattura;
  - bonifico da 228,52 collegato alla fattura → nessun punto;
  - un secondo incasso da 50,00 sulla stessa fattura → `DOCUMENT_AMOUNT_MISMATCH`;
  - stornando quell'incasso il punto si risolve.
- **ADM5-P05 documento senza riscontro**: una fattura senza collegamenti, con il tempo fissato a 8 giorni dopo, dà `DOCUMENT_UNMATCHED`; dopo il collegamento a un credito il punto è `resolved`.
- **ADM5-P06 storno del documento**: ADMINS con motivo → gli incassi collegati riaprono `PAYMENT_WITHOUT_DOCUMENT`. Office → 403. PUT e DELETE → 405.
- **ADM5-P07 chiusura**:
  - con la politica `admins`, office → 403; admin senza motivo → 400; con il motivo → `closed` e audit;
  - una scansione successiva non lo riapre;
  - una nuova condizione su un altro soggetto apre un punto nuovo.
- **ADM5-P08 blocco della consegna**: con `{"PAYMENT_WITHOUT_DOCUMENT": "block_delivery"}` e un punto aperto del cliente, `delivery_blockers` lo restituisce; senza la politica, lista vuota. Un valore diverso da `warn` e `block_delivery` → 400 `invalid_policy`.
- **ADM5-P09 vista per partita**:
  - dovuto, incassato e certificato in stringa, con 2 decimali;
  - `sian_available: false` con il segnaposto;
  - `oil_corrected: true` dopo una correzione;
  - stesso numero di query con 1 e con 20 partite.
- **ADM5-P10 scansione**: due esecuzioni consecutive di `nightly_scan` non creano duplicati, perché il vincolo unico vale sui punti `open`.
- **ADM5-P11 cassa**: due incassi in contanti (uno senza documento) e uno con POS → conteggi e importi per metodo, documentato e non documentato.
- **ADM5-P12 privacy**: audit, websocket e `details` dei punti contengono solo id, `customer_number`, importi e codici. Nessun campo di credito o documento sugli endpoint pubblici (snapshot delle chiavi).
- **ADM5-P13 ruoli**: la matrice su ogni endpoint (tablet, forklift, viewer 403; anonimo 403).

**E2E** (`E2E/credits.spec.js`, `E2E/reconciliation.spec.js`, helper `E2E/helpers/credits.js`, clienti `F2PAG*` e `F2REC*`)
- **PAG-1…PAG-4**: come in pagamenti §4.2. Ogni incasso dei test porta un documento commerciale.
- **ADM5-1**: l'ufficio registra 27,00 € in contanti con "Documento da emettere" e il motivo. In Riconciliazione → Punti aperti compare "Incasso senza documento". Con "Collega documento" e numero e data il punto sparisce; dopo il reload resta chiuso.
- **ADM5-2**: senza documento né motivo il flyout dell'incasso mostra `payment-document-required-error` e non salva; il residuo è invariato dopo il reload.
- **ADM5-3**: l'ufficio non vede "Chiudi" (politica `admins`). L'admin chiude un punto `DOCUMENT_UNMATCHED` con il motivo e la riga sparisce dagli aperti.
- **ADM5-4**: nella scheda "Per partita" la partita di `F2REC01` mostra olio, dovuto, incassato e certificato. La colonna SIAN mostra il tooltip "disponibile con il registro SIAN".

### 5.7 Proprietà dei file
- **Crea**: `BE/tests/{test_payments,test_credits,test_fiscal_documents,test_reconciliation,test_credit_serializers}.py`; `E2E/{credits,reconciliation}.spec.js`; `E2E/helpers/credits.js`.
- **Completa i segnaposto**: `BE/services/{credits,reconciliation}.py`; `BE/views/{credits,reconciliation}.py`; `WEB/features/credits/**`; `WEB/pages/{CreditsPage,ReconciliationPage}.jsx`.
- **Traduzioni**: namespace `credits` e `reconciliation`.

## 6. F5 — Portale cliente dal QR
F5 resta come nella spec dei concorrenti (§4, F5: regole del PIN, chiave del portale, payload in allow-list, API, UI, PORT-1…PORT-5). Qui ci sono solo le modifiche dovute all'ondata E. Agenti: `backend-django`, `frontend-eui`, `e2e-playwright`. Branch `fase-2/f5-portale`.

### 6.1 Obiettivo e storie
Come nella spec dei concorrenti. In più:
- *cliente*: per una partita in deposito (T0B) vedo quanto olio resta in frantoio.

### 6.2 Modello dati
Nessun campo nuovo. Legge `PublicLink`, `DeliveryReceipt`, `PartitaCharge`, `OilSettlement` (con `oil_kept_in_stock_kg`) e `MillingBatch.sian_mode`.

### 6.3 Regole
- **Payload della consegna** (`BE/public_payloads.py`), in più rispetto alla spec dei concorrenti:
  - `destination`: `immediate` per T0A o `sian_mode` vuoto, `deposit` per T0B;
  - `oil_kept_in_stock_kg`, come stringa, solo per T0B.
- **Esclusi in modo esplicito**, oltre ai dati personali della spec dei concorrenti:
  - credito, residuo, incassi, documenti fiscali, punti di riconciliazione (pagamenti §2.6: niente stato debitorio fuori dall'ufficio);
  - conformità: fascicolo, CUAA, destinazione dell'olio, avvisi;
  - correzioni dell'olio: il portale mostra solo l'olio applicato;
  - botti e proprietari: niente codici di botte, niente giacenze di altre partite.
- **Olio**: kg, litri e resa del batch. Con una correzione applicata il portale mostra il valore corretto, senza storico.
- **Dipendenze**: F4 (PIN e `render_pdf`, ondata D) e F6 (consegna, stessa ondata). I test creano `OilSettlement` con le factory, senza dipendere dai servizi di F6+ADM-2.

### 6.4 API e permessi
Quelle della spec dei concorrenti, in `BE/views/portal.py`, con `PortalKeyRequired`. Codici d'errore stabili:
- 401 `pin_required`;
- 403 `pin_invalid`;
- 409 `no_pin`;
- 410 `link_gone`;
- 429 `pin_locked`.

### 6.5 UI (namespace `portal`)
Come nella spec dei concorrenti (`portal-*`). In più, nella tabella della consegna (`portal-delivery`):
- EuiBadge `portal-destination` ("Restituito" oppure "In deposito");
- EuiStat `portal-kept-kg` per T0B.

### 6.6 Criteri di accettazione
**pytest** (`BE/tests/test_portal.py`):
- **PORT-P01**: i criteri della spec dei concorrenti.
- **PORT-P02 deposito**: con una consegna T0B e 24,01 kg in deposito il payload ha `destination: "deposit"` e `oil_kept_in_stock_kg: "24.01"`; con T0A non ha la seconda chiave.
- **PORT-P03 privacy estesa**: il test che scorre il JSON cerca anche le chiavi `residual`, `credit`, `payment`, `fiscal`, `fascicolo`, `cuaa`, `compliance`, `tank`, `owner`, e i valori seminati di CF, P.IVA e CUAA. Nessuno deve comparire.
- **PORT-P04 correzione**: dopo una correzione applicata il portale mostra 39,80 L e nessun dato della correzione.

**E2E** (`E2E/portal.spec.js`, contesto anonimo, clienti `F2PORT*`)
- **PORT-1…PORT-5**: come nella spec dei concorrenti.
- **PORT-6**: per una partita T0B consegnata con 24,01 kg in deposito, il portale mostra "In deposito" e 24,01 kg, senza importi residui né codici di botte.

### 6.7 Proprietà dei file
- **Crea**: `BE/services/portal.py`; `BE/tests/test_portal.py`; `WEB/features/portal/**`; `E2E/portal.spec.js`.
- **Completa il segnaposto**: `BE/views/portal.py`.
- **Modifica in esclusiva**: `BE/public_payloads.py`; `WEB/pages/PublicWeighingPage.jsx`; `WEB/pages/__tests__/PublicWeighingPage.test.jsx`.
- **Traduzioni**: namespace `portal`.

---

## 7. WP-NOT — Notifiche all'ufficio e solleciti manuali
Riprende pagamenti §2.6–§2.7 e §4.3 (righe 10 e 11), con gli eventi dei pacchetti ADM. Agenti: `backend-django`, `frontend-eui`, `e2e-playwright`. Branch `fase-2/not-notifiche`.

### 7.1 Obiettivo e storie
**Obiettivo**: l'ufficio sa in tempo reale cosa richiede un'azione (crediti scaduti, correzioni da confermare, punti aperti, molitura avviata in deroga) e può sollecitare un cliente a mano, con anteprima, senza esporre il debito.

**Storie**
- *admin*: quando un collega chiede una correzione dell'olio che richiede la seconda conferma, ricevo una notifica in app che apre la partita.
- *office*: alle 7:30 vedo un riepilogo: crediti scaduti nuovi, correzioni in attesa da più di 24 ore, punti aperti oltre N giorni.
- *office*: sollecito i crediti scaduti selezionati; vedo l'anteprima con l'oggetto neutro e il riepilogo degli esiti.
- *office*: nelle impostazioni scelgo quali notifiche ricevere.
- *tablet, forklift, viewer*: non ricevono eventi del gruppo `staff` né push di questi eventi.

### 7.2 Modello dati (migrazioni `0066_not_policy` e `0067_not_seed_reminders`, scritte da E0)

| Modello / campo | Tipo | Note |
|---|---|---|
| `AdminPolicy`, sezione `notifications` | `reminder_min_interval_days` PositiveSmallInt `db_default=7`; `reminder_requires_consent` Bool `db_default=False` (base contrattuale, da verificare con il consulente privacy); `push_staff_events` Bool `db_default=False`; `staff_digest_enabled` Bool `db_default=True` | `0066`, schema |
| `NotificationTemplate` (dati) | 4 template `payment_reminder` (it/en × email/sms). Oggetto neutro: "Riepilogo partita n. {queue_number} – {mill_name}" e "Summary of batch no. {queue_number} – {mill_name}"; testo con `{amount_due}`, `{due_date}`, `{open_total}`, `{partita_count}` e le modalità di pagamento. Mai "sollecito" o "recupero crediti" | `0067`, dati; il reverse li elimina |
| `UserProfile.notification_preferences` (dati) | ai profili STAFF esistenti si aggiungono i tipi nuovi del §7.3 | `0067`; il reverse li toglie |

Nessuna tabella nuova: i solleciti sono `CustomerNotification` di F8 con `event="payment_reminder"`, legati alla partita del credito.

### 7.3 Regole
- **Tipi di notifica** (`BE/notification_prefs.py` e `WEB/notifications/notificationTypes.js`), attivi per default solo per i ruoli STAFF:

  | Evento | Payload | Chi lo pubblica |
  |---|---|---|
  | `credit.overdue` | `{count}` | `daily_digest` |
  | `payment.recorded` | `{id, customer_id}` | WP-PAG+ADM-5 |
  | `pickup.open_balance` | `{ticket_id}` | WP-PAG+ADM-5 |
  | `oil_correction.requested` | `{id, batch_id, ticket_id}` | ADM-1 |
  | `oil_correction.decided` | `{id, status, ticket_id}` | ADM-1 |
  | `oil_correction.reminder` | `{count}` | `daily_digest` |
  | `compliance.override` | `{ticket_id}` | ADM-1 |
  | `reconciliation.digest` | `{count}` | `daily_digest` |
  | `sian.due` | `{count}` | `daily_digest`, dall'ondata F |

  Gli eventi di sola sincronizzazione (`compliance.updated`, `stock.updated`, `credit.updated`, `reconciliation.updated`) aggiornano le pagine e non generano toast.
- **Push** (`BE/push_notifications.py`):
  - per gli eventi del gruppo `staff` solo se `push_staff_events` è attivo;
  - solo alle sottoscrizioni di utenti STAFF attivi con l'evento nelle preferenze;
  - testo generico ("Crediti scaduti: 3", "Correzione olio da confermare"), mai nomi né importi;
  - gli eventi di oggi (`customer.created`, …) restano come sono.
- **Riepilogo giornaliero** (`staff_alerts.daily_digest`, 07:30 Europe/Rome), se `staff_digest_enabled`:
  1. crediti `open` con `due_date` < oggi e `overdue_notified_at` null: marca `overdue_notified_at` e pubblica un solo `credit.overdue {count}`;
  2. correzioni `pending` da più di 24 ore → `oil_correction.reminder {count}`;
  3. `reconciliation.count_open(older_than_days=reconciliation_reminder_days)` → `reconciliation.digest {count}` e `last_reminded_at` sui punti;
  4. `sian_hooks.due_counts(oggi)` → `sian.due {count}` con `due_soon + overdue`, se > 0.

  Pubblica solo i conteggi > 0. È idempotente nella giornata: se esiste già l'audit `staff.digest_sent` del giorno non fa nulla. Con Redis giù logga e prosegue.
- **Solleciti** (`POST /credits/remind/` con `{credit_ids, channels}`), per ogni credito:
  1. credito `open` con residuo > 0, altrimenti `no_open_credit`;
  2. nessun sollecito `sent` o `queued` negli ultimi `reminder_min_interval_days`, altrimenti `reminder_too_soon`;
  3. nessun incasso nelle ultime 24 ore, altrimenti `recent_payment`;
  4. i controlli di F8 (template, recapito, canale abilitato). Il consenso si controlla solo se `reminder_requires_consent`.

  La risposta è 202 con l'esito per credito e per canale. Un credito rifiutato non blocca gli altri; se tutti sono rifiutati per la stessa ragione la risposta è 409 con quel codice. L'invio passa da `notices.send_notification_task` in `on_commit`.
- **Privacy dei solleciti** (pagamenti §2.6): solo il recapito del cliente, nessun CC o BCC; oggetto neutro; `CustomerNotification` senza testo; audit `credit.reminder_requested {credit_id, channel, status}` senza recapito.
- **Anteprima**: `POST /credits/remind/preview/` con `{credit_id, channel}` → `{subject, body, last_payment_at}`. Mostra l'ultimo incasso registrato, per l'esattezza (pagamenti §2.6).
- **Riepilogo per il pannello**: `GET /staff-alerts/summary/` → `{overdue_credits, pending_corrections, open_items, sian_due}`, calcolato a richiesta.

### 7.4 API e permessi (`BE/views/reminders.py`)

| Metodo e path | Ruoli | Note ed errori |
|---|---|---|
| `POST /api/v1/credits/remind/` | STAFF | 202 per credito; 409 `reminder_too_soon`, `recent_payment`, `no_open_credit` quando valgono per tutti |
| `POST /api/v1/credits/remind/preview/` | STAFF | 409 `no_template` |
| `GET /api/v1/credits/{id}/reminders/` | STAFF | storico dei `CustomerNotification` `payment_reminder` del credito, senza testo né recapito |
| `GET /api/v1/staff-alerts/summary/` | STAFF | |
| `GET`, `PATCH /api/v1/admin-policy/notifications/` | GET STAFF, PATCH ADMINS | |

**Capability**: `credits.remind` STAFF (esiste già); `staff_alerts.read` STAFF.

### 7.5 UI (namespace `staff_alerts`, `notices`, `notification_events`, `notifications_panel`)
- **`NotificationProvider`**: per lo STAFF i toast degli eventi del §7.3 secondo le preferenze; link a `/credits?status=overdue`, alla partita in coda, a `/reconciliation?tab=items` e, dall'ondata F, a `/sian_registry`.
- **`NotificationPanel`**: voci dei nuovi eventi con testo tradotto (`notification_events.titles.*`) e un'intestazione con i conteggi di `/staff-alerts/summary/` (`staff-alert-summary`, con i badge `staff-alert-count-<chiave>`).
- **`SettingsPage`**: le preferenze leggono `notificationTypes.js`; i tipi STAFF compaiono solo per i ruoli STAFF. Il pacchetto modifica solo quel modulo, non la pagina.
- **`PaymentReminderAction`** (`{credits, user, onSent}`, montato da WP-PAG+ADM-5 in `CreditsPage` e in `CustomerAccountPanel`):
  - pulsante `reminder-open` (per un credito) o `reminder-bulk` (per i selezionati);
  - EuiModal `reminder-modal` con EuiCheckboxGroup dei canali (`reminder-channels`), anteprima (`reminder-preview`) con l'ultimo incasso, invio `reminder-send`;
  - EuiCallOut degli esiti per motivo (`reminder-results`).
- **`StaffAlertsPolicyPanel`**: `policy-notify-interval`, `policy-notify-consent`, `policy-notify-push`, `policy-notify-digest`, `policy-notify-save`.

### 7.6 Criteri di accettazione
**pytest**: `test_staff_alerts.py`, `test_reminders.py`, `test_push_filter.py`.
- **NOT-P01**: AC-40…AC-43 e AC-46 di pagamenti §4.1.
- **NOT-P02 riepilogo**: con 3 crediti scaduti nuovi, 1 correzione in attesa da 25 ore e 2 punti aperti da 4 giorni (soglia 3) il gruppo `staff` riceve `credit.overdue {count: 3}`, `oil_correction.reminder {count: 1}` e `reconciliation.digest {count: 2}`. La seconda esecuzione della giornata non pubblica nulla. Con `staff_digest_enabled` falso nulla.
- **NOT-P03 push**: con `push_staff_events` falso nessun push; con il flag attivo una sottoscrizione office con la preferenza riceve "Correzione olio da confermare", una forklift no, una office senza preferenza no.
- **NOT-P04 sollecito**: un credito con un incasso di 2 ore prima → `recent_payment`; un secondo invio entro 7 giorni → `reminder_too_soon`; con `reminder_requires_consent` vero e consenso spento → `skipped/no_consent`.
- **NOT-P05 anteprima**: oggetto neutro in it ed en; il testo contiene l'importo formattato nella lingua del cliente; nessun "sollecito".
- **NOT-P06 seed `0067`**: 4 template `payment_reminder`; i profili office esistenti hanno i nuovi tipi, quelli tablet no; il reverse li toglie.
- **NOT-P07 ruoli e privacy**: tablet, forklift e viewer 403 su ogni endpoint; il socket `staff` rifiuta tablet e forklift; i payload hanno solo chiavi in allow-list.

**E2E** (`E2E/staff-notifications.spec.js`, clienti `F2NOT*`)
- **NOT-1** (era PAG-5): il sollecito mostra l'anteprima con l'oggetto neutro. Con l'email disattivata nello stack E2E compare un callout d'errore e nessun invio.
- **NOT-2**: l'admin chiede una correzione oltre la soglia dei quattro occhi; il superuser, in un'altra sessione, riceve il toast "Correzione olio da confermare" e il link apre la partita.
- **NOT-3**: nelle impostazioni l'ufficio vede i tipi "Crediti scaduti" e "Correzioni da confermare"; il tablet non li vede.
- **NOT-4**: il pannello delle notifiche mostra il conteggio dei punti aperti dopo la creazione di un incasso senza documento.

### 7.7 Proprietà dei file
- **Crea**: `BE/tests/{test_staff_alerts,test_reminders,test_push_filter}.py`; `E2E/staff-notifications.spec.js`.
- **Completa i segnaposto**: `BE/services/staff_alerts.py`; `BE/views/reminders.py`; `WEB/features/notifications/**`.
- **Modifica in esclusiva**: `BE/push_notifications.py`; `BE/notification_prefs.py`; `BE/services/notices.py` (evento `payment_reminder` e segnaposto); `WEB/notifications/**`; `WEB/components/NotificationPanel.jsx` e i suoi test.
- **Traduzioni**: namespace `staff_alerts`, `notices`, `notification_events`, `notifications_panel`.

---

## 8. ADM-3 — Confezionamento su richiesta, lotti e DDT
Ondata F. Agenti: `esperto-frantoio` (parere su TL, T9, lotto e DDT), poi `backend-django`, `frontend-eui`, `e2e-playwright`. Branch `fase-2/adm3-confezionamento`.

### 8.1 Obiettivo e storie
**Obiettivo**: confezionare su richiesta l'olio in deposito di un cliente, con un lotto unico per ogni confezionamento, restituirlo con un DDT numerato per anno e quadrare i litri tra TL e T9 per lotto.

**Storie**
- *office*: il cliente chiede 30 latte da 5 L (150 L attesi). Registro la richiesta dal suo conto deposito.
- *office*: a confezionamento fatto registro i kg di sfuso scaricati dalla botte e le confezioni ottenute. Il sistema assegna il lotto `L26-0007`.
- *office*: emetto il DDT 12/2026 di restituzione e lo stampo in due copie. Il lotto è a zero e la richiesta si chiude.
- *admin*: gestisco i formati a catalogo e imposto formato del lotto, limiti del confezionato e intervallo di densità.
- *tablet, forklift, viewer*: nessun accesso.

### 8.2 Modello dati (migrazioni `0079_adm3_bottling` e `0080_adm3_seed_formats`, scritte da F0)

| Modello | Campi e tipi | Vincoli e note |
|---|---|---|
| `PackagingFormat` | `code` Char(16) unique; `name` Char(80); `kind` Char(12): `can`, `bottle`, `bag_in_box`, `other`; `capacity_liters` Decimal(6,3); `for_catering` Bool `db_default=False`; `is_active` Bool `db_default=True`; `price_list_item_code` Char(32) `db_default=""` (voce F3 per l'addebito manuale); `position` PositiveSmallInt `db_default=0` | CHECK `capacity_liters > 0` |
| `BottlingOrder` | `customer` FK PROTECT (`bottling_orders`); `campaign` FK PROTECT; `status` Char(10): `open`, `closed`, `cancelled`, `db_default="open"`; `preferred_tank` FK StorageTank PROTECT null; `requested_at` auto; `requested_by` FK SET_NULL; `closed_at` null; `closed_by` FK SET_NULL null; `cancel_reason` Char(200) `db_default=""`; `notes` Text `db_default=""` | |
| `BottlingOrderLine` | `order` FK CASCADE (`lines`); `format` FK PROTECT; `quantity` PositiveInt | CHECK `quantity > 0`; unique (`order`, `format`) |
| `BottlingRun` (= un lotto, = un TL) | `order` FK PROTECT (`runs`); `owner` FK Customer PROTECT; `tank` FK StorageTank PROTECT; `lot_year` PositiveSmallInt; `lot_number` PositiveInt; `lot_code` Char(24) unique; `performed_on` Date; `performed_at` DateTime; `bulk_kg` Decimal(10,2); `liters_obtained` Decimal(10,2); `density_implied` Decimal(5,4); `category` Char(16) `db_default=""`; `is_organic` Bool `db_default=False`; `certification` Char(3) `db_default=""`; `tank_movement` OneToOne TankMovement PROTECT; `performed_by` FK SET_NULL; `reversed_at` null; `reversed_by` FK SET_NULL null; `reverse_reason` Char(200) `db_default=""`; `notes` Text `db_default=""` | unique (`lot_year`, `lot_number`); CHECK `bulk_kg > 0`, `liters_obtained > 0` |
| `BottlingRunLine` | `run` FK CASCADE (`lines`); `format` FK PROTECT; `units` PositiveInt; `liters` Decimal(10,2) | CHECK `units > 0`; unique (`run`, `format`) |
| `DeliveryNote` (DDT) | `year` PositiveSmallInt; `number` PositiveInt; `issued_on` Date; `customer` FK PROTECT (`delivery_notes`); `reason` Char(120) `db_default="Restituzione olio di proprietà in conto deposito"`; `transport_by` Char(10): `sender`, `recipient`, `carrier`, `db_default="recipient"`; `carrier_name` Char(120) `db_default=""`; `packages_count` PositiveInt null; `notes` Text `db_default=""`; `status` Char(8): `issued`, `voided`, `db_default="issued"`; `issued_by` FK SET_NULL; `created_at` auto; `voided_at` null; `voided_by` FK SET_NULL null; `void_reason` Char(200) `db_default=""`; `print_count` PositiveInt `db_default=0` | unique (`year`, `number`) |
| `DeliveryNoteLine` | `note` FK CASCADE (`lines`); `kind` Char(8): `packaged`, `bulk`; `run` FK BottlingRun PROTECT null; `format` FK PROTECT null; `units` PositiveInt null; `liters` Decimal(10,2) null; `tank_movement` FK TankMovement PROTECT null; `kg` Decimal(10,2) null | CHECK `packaged` → `run`, `format`, `units`, `liters` non null; CHECK `bulk` → `tank_movement`, `kg` non null |
| `AdminPolicy`, sezione `bottling` | `lot_format` Char(40) `db_default="L{yy}-{nnnn}"`; `packaged_max_liters` Decimal(5,2) `db_default=5.00`; `packaged_max_liters_catering` Decimal(5,2) `db_default=25.00`; `bottling_density_min` Decimal(5,4) `db_default=0.9000`; `bottling_density_max` Decimal(5,4) `db_default=0.9300`; `bottling_autoclose` Bool `db_default=True` | |

Formati iniziali (`0080`, il reverse elimina quelli non usati): `LAT5` latta 5 L, `LAT3` latta 3 L, `BOT100` bottiglia 1 L, `BOT075` bottiglia 0,75 L, `BOT050` bottiglia 0,5 L, `BOT025` bottiglia 0,25 L.

### 8.3 Regole (`BE/services/bottling.py`, `BE/services/delivery_notes.py`)
- **Formati**:
  - un formato è "confezionato" se `capacity_liters` ≤ `packaged_max_liters`, oppure ≤ `packaged_max_liters_catering` con `for_catering` (guida §7.5);
  - in una richiesta o in un TL un formato oltre il limite → 400 `format_not_packaged`;
  - un formato usato non si elimina (409 `format_in_use`), si disattiva.
- **Richiesta**: righe formato × quantità; i litri attesi sono Σ quantità × capacità. Il cliente deve avere giacenza in deposito, altrimenti solo l'avviso `no_stock`: la giacenza si verifica al TL.
- **Esecuzione TL** (`POST /bottling/orders/{id}/runs/`), sotto lock: botte, ordine, poi contatore (§1.4).
  - Corpo: `tank_id`, `bulk_kg` (misurato), righe `{format_id, units}`, `performed_at` (non futuro, al massimo 6 giorni indietro), `category`.
  - `liters` di riga = unità × capacità, con quantize 0,01. `liters_obtained` = Σ righe. **Mai** kg / densità.
  - Movimento `stock.move(kind=bottling_unload, owner=cliente, kg=bulk_kg, liters=liters_obtained)`: 409 `stock_negative` se la giacenza non basta.
  - `density_implied` = `bulk_kg / liters_obtained`, 4 decimali. Fuori da [min, max] la risposta è 201 con `warnings: [{code: "density_out_of_range", density}]`: è solo un avviso (decisione del titolare).
  - Provenienza (`is_organic`, `certification`) dalla botte; un'origine mista dà l'avviso `tank_mixed_origin`.
  - **Lotto**: `lot_number = numbering.allocate(f"lot:{yy}")`, `lot_code` dal formato della politica. Il formato deve iniziare con "L" e contenere `{nnnn}` oppure `{n}`, altrimenti il PATCH della politica dà 400 `invalid_lot_format`. Un TL ha un solo proprietario, una sola botte e una sola giornata: il lotto non si condivide mai (D.Lgs. 231/2017 art. 17).
  - Poi `sian_hooks.on_bottling_run`; audit `bottling.run_recorded {run_id, lot_code, order_id, customer_number, bulk_kg, liters_obtained}`.
- **Storno del TL**: ruolo di politica `stock_adjustment_roles`, con motivo, solo se il lotto non ha righe di DDT emesse (altrimenti 409 `lot_has_ddt`). Storna il movimento con `stock.reverse` (consentito per l'azione d'origine), imposta `reversed_at` e chiama `sian_hooks.on_bottling_run_reversed`. Il numero di lotto non si riusa.
- **Saldo del lotto**: per formato, unità del TL − unità nelle righe di DDT `issued`. In litri: `liters_obtained` − Σ litri del T9.
- **DDT** (`POST /delivery-notes/`):
  - righe `packaged` (`run_id`, `format_id`, `units`), con i litri calcolati, oppure `bulk` (`movement_id` di un `return_bulk` del cliente, con i kg del movimento);
  - tutte del cliente del DDT (400 `ddt_customer_mismatch`);
  - unità ≤ saldo del lotto per formato (409 `ddt_exceeds_lot {run_id, format_id, available_units}`); lotti stornati → 409 `lot_reversed`;
  - un movimento `bulk` è già in un altro DDT `issued` → 409 `movement_in_ddt`;
  - numero `numbering.allocate(f"ddt:{year}")`, con l'anno di `issued_on`;
  - un DDT emesso è immutabile. Un errore si annulla (ADMINS, con motivo; il numero non si riusa) e se ne emette uno nuovo;
  - poi `sian_hooks.on_delivery_note` (T9 per lotto, documento giustificativo del T6) e, per lo storno, `on_delivery_note_voided`;
  - audit `ddt.issued`, `ddt.voided`, `ddt.printed`.
- **Contenuto del DDT** (DPR 472/1996 art. 1 c. 3):
  - data, numero e anno;
  - cedente (il frantoio: nome, sede, P.IVA da `AppConfiguration`) e cessionario (il cliente: nominativo e indirizzo);
  - vettore e trasporto a cura di;
  - causale;
  - righe con formato, confezioni, litri, lotto (o kg e botte per lo sfuso);
  - numero di colli, firme.
  - È un documento consegnato all'interessato da un endpoint autenticato, come la ricevuta F4.
- **Stampa**: PDF A4 con `services/pdf.py` (estratto da F4 in F0), due pagine, "Copia frantoio" e "Copia cliente" (default in attesa del commercialista, §13). Ogni stampa incrementa `print_count`; il PDF non si salva.
- **Quadratura e chiusura**:
  - una richiesta si chiude quando ogni suo lotto non stornato ha saldo 0;
  - con `bottling_autoclose` si chiude da sola all'emissione del DDT che azzera l'ultimo lotto; altrimenti con `POST /bottling/orders/{id}/close/`;
  - con un saldo residuo → 409 `liters_mismatch {lots: [{run_id, lot_code, residual_liters, units_by_format}]}`;
  - annullare un DDT riapre la richiesta.
- **Addebiti**: nessun addebito automatico del confezionamento. Le latte si addebitano a mano come voce F3 (`price_list_item_code` è solo un suggerimento) finché il titolare non decide (§13).
- **Pubblicazione**: `bottling.updated {order_id}` sul gruppo staff.

### 8.4 API e permessi (`BE/views/bottling.py`)

| Metodo e path | Ruoli | Note ed errori |
|---|---|---|
| `GET /api/v1/packaging-formats/` | STAFF | `?active=1` |
| `POST`, `PATCH`, `DELETE /api/v1/packaging-formats/[{id}/]` | ADMINS | 409 `format_in_use` |
| `GET`, `POST /api/v1/bottling/orders/?customer_id=&status=` | STAFF | 400 `format_not_packaged` |
| `GET`, `PATCH /api/v1/bottling/orders/{id}/` | STAFF | righe modificabili solo senza TL (409 `order_has_runs`) |
| `POST /api/v1/bottling/orders/{id}/cancel/` | STAFF | `{reason}`; 409 `order_has_runs` |
| `POST /api/v1/bottling/orders/{id}/runs/` | STAFF | 201 `{run, lot_code, warnings}`; 409 `stock_negative`, `tank_retired`, `order_closed` |
| `POST /api/v1/bottling/runs/{id}/reverse/` | politica `stock_adjustment_roles` | 409 `lot_has_ddt` |
| `GET /api/v1/bottling/lots/?customer_id=&open=1` | STAFF | saldi per lotto e formato |
| `POST /api/v1/bottling/orders/{id}/close/` | STAFF | 409 `liters_mismatch` |
| `GET`, `POST /api/v1/delivery-notes/?customer_id=&year=&status=` | STAFF | 409 `ddt_exceeds_lot`, `lot_reversed`, `movement_in_ddt`; 400 `ddt_customer_mismatch` |
| `GET /api/v1/delivery-notes/{id}/` | STAFF | |
| `POST /api/v1/delivery-notes/{id}/pdf/` | STAFF | `application/pdf`, `Cache-Control: no-store`, `X-DDT-Number` |
| `POST /api/v1/delivery-notes/{id}/void/` | ADMINS | `{reason}`; PUT, PATCH e DELETE → 405 |
| `GET`, `PATCH /api/v1/admin-policy/bottling/` | GET STAFF, PATCH ADMINS | 400 `invalid_lot_format` |

**Capability** (F0): `bottling.read`, `bottling.write`, `ddt.issue` STAFF; `ddt.void`, `formats.write` ADMINS.

### 8.5 UI (namespace `bottling`)
- **`BottlingPage`**, route `/bottling`, con EuiTabs:
  - **"Richieste"** (`bottling-tab-orders`): tabella `bottling-orders-table`, righe `bottling-order-row-<id>`, EuiProgress dei litri restituiti, flyout della richiesta `bottling-order-flyout` con:
    - righe formato × quantità (`bottling-order-line-<formatCode>`) e litri attesi (`bottling-expected-liters`);
    - pulsante "Registra confezionamento" (`bottling-run-new`): flyout con botte (`bottling-run-tank`), kg scaricati (`bottling-run-kg`), unità per formato (`bottling-run-units-<formatCode>`), data e categoria; anteprima di litri e densità (`bottling-run-density`) con EuiCallOut warning fuori intervallo; salvataggio `bottling-run-save`; il lotto assegnato in un EuiCallOut success (`bottling-run-lot`);
    - lotti (`bottling-lot-row-<lotCode>`) con il saldo per formato, storno `bottling-run-reverse`;
    - "Emetti DDT" (`ddt-new`), chiudi (`bottling-order-close`), annulla (`bottling-order-cancel`).
  - **"DDT"** (`bottling-tab-ddt`): tabella `ddt-table`, righe `ddt-row-<year>-<number>`; flyout di emissione con cliente, data, trasporto, vettore, colli e righe precompilate dai saldi (`ddt-line-<lotCode>-<formatCode>`), conferma `ddt-issue`; stampa `ddt-print` (apre il PDF con `lib/print.js`); annulla `ddt-void` (ADMINS).
  - **"Formati"** (`bottling-tab-formats`): tabella `format-table`, righe `format-row-<code>`; flyout per gli ADMINS (`format-save`).
- **`StockBottlingAction`** (in `CustomerStockPanel`): pulsante `bottling-request-from-stock` che apre la nuova richiesta del cliente.
- **`BottlingPolicyPanel`**: `policy-bottling-lot-format` (con l'anteprima del prossimo lotto), `policy-bottling-max-liters`, `policy-bottling-max-catering`, `policy-bottling-density-min`, `policy-bottling-density-max`, `policy-bottling-autoclose`, `policy-bottling-save`.
- **Undo**: nessuno su TL e DDT (si stornano o si annullano). La modifica delle righe di una richiesta senza TL registra l'undo dopo l'ok.

### 8.6 Criteri di accettazione
**pytest**: `test_bottling.py`, `test_delivery_notes.py`, `test_ddt_pdf.py`.
- **ADM3-P01 formati**: una latta da 10 L non da ristorazione → 400 `format_not_packaged`; con `for_catering` e il limite 25 → ok. Un formato usato: DELETE 409.
- **ADM3-P02 TL e lotto**: con 500,00 kg di A in S1, un TL da 137,40 kg con 29 latte da 5 L e 5 bottiglie da 1 L dà 150,00 L, densità 0,9160, nessun avviso, lotto `L26-0007` se è il settimo del 2026. Saldo A@S1 362,60.
- **ADM3-P03 densità**: 141,00 kg per 150,00 L (0,9400) → 201 con `density_out_of_range`.
- **ADM3-P04 giacenza** (criterio di amministrazione-sian.md): con 500,00 kg di A in S1 un TL da 501,00 kg → 409 `stock_negative` e nessun lotto consumato nel contatore (rollback).
- **ADM3-P05 numerazione**: TL concorrenti non duplicano i lotti; il primo lotto del 2027 riparte da 1; formato del lotto non valido → 400.
- **ADM3-P06 quadratura** (criterio di amministrazione-sian.md): DDT 12/2026 con tutto il lotto `L26-0007` (150,00 L) → saldo 0 e richiesta `closed`. Con 29 × 5 L + 4 × 1 L (149,00 L) la richiesta resta `open`, residuo 1,00 L (1 bottiglia da 1 L); `close` → 409 `liters_mismatch`.
- **ADM3-P07 DDT**: righe oltre il saldo → 409; riga di un altro cliente → 400; DDT annullato → il numero non si riusa, il saldo si ripristina, la richiesta si riapre; PUT e DELETE → 405.
- **ADM3-P08 DDT dello sfuso**: un ritiro `return_bulk` di 10,00 kg entra in un DDT `bulk`; un secondo DDT con lo stesso movimento → 409 `movement_in_ddt`.
- **ADM3-P09 storno del TL**: senza DDT → ok, giacenza ripristinata; con un DDT emesso → 409 `lot_has_ddt`.
- **ADM3-P10 PDF**: inizia con `%PDF`, ha due pagine, contiene "Copia frantoio", "Copia cliente", il numero 12/2026, il lotto e la causale (con `pageCompression=0`); l'audit `ddt.printed` non contiene il nome.
- **ADM3-P11 hook**: `sian_hooks.on_bottling_run` e `on_delivery_note` chiamati una volta (mock).
- **ADM3-P12 ruoli**: tablet, forklift e viewer 403; office non crea formati (403).

**E2E** (`E2E/bottling.spec.js`, helper `E2E/helpers/bottling.js`, clienti `F2ADM3*`, deposito creato via API)
- **ADM3-1**: l'ufficio crea dal conto deposito una richiesta di 30 latte da 5 L e vede 150 L attesi.
- **ADM3-2**: registra il confezionamento con 137,40 kg e 30 latte; vede il lotto assegnato `L<AA>-<NNNN>`; nel conto deposito il saldo è sceso di 137,40 kg.
- **ADM3-3**: emette il DDT con tutto il lotto; la richiesta risulta chiusa e "Stampa" restituisce un PDF.
- **ADM3-4**: un confezionamento con 141,00 kg per 30 latte da 5 L (densità 0,9400) mostra l'avviso di densità prima del salvataggio e si salva comunque.

### 8.7 Proprietà dei file
- **Crea**: `BE/tests/{test_bottling,test_delivery_notes,test_ddt_pdf}.py`; `E2E/bottling.spec.js`; `E2E/helpers/bottling.js`.
- **Completa i segnaposto**: `BE/services/{bottling,delivery_notes}.py`; `BE/views/bottling.py`; `WEB/pages/BottlingPage.jsx`; `WEB/features/bottling/**`.
- **Traduzioni**: namespace `bottling`.

---

## 9. ADM-4 — Registro SIAN: bozze, revisione, conferma, export
Ondata F. Agenti: `esperto-frantoio` (parere sulla mappatura dei codici e sui controlli), poi `backend-django`, `frontend-eui`, `e2e-playwright`. Branch `fase-2/adm4-registro-sian`.

### 9.1 Obiettivo e storie
**Obiettivo**: ogni fatto del gestionale che va nel registro nasce come bozza. L'amministrazione la seleziona, la rivede e la conferma con il proprio nome. Le righe confermate escono in un file attraverso un adattatore; l'esito si importa riga per riga. Dopo l'invio una riga è immutabile e si corregge con una rettifica collegata. Non esiste un invio automatico (decisione del titolare).

**Storie**
- *admin*: ogni mattina apro il registro, ordinato per scadenza (6 giorni), seleziono le bozze, vedo i controlli e le confermo.
- *admin*: genero il file delle righe confermate, lo carico sul portale SIAN, segno "caricato" e, all'esito, lo importo.
- *admin*: dopo l'invio scopro un errore di misura. Correggo l'olio (ADM-1) e il sistema prepara la rettifica collegata, che rivedo e confermo.
- *office*: completo nelle bozze il documento giustificativo e le note; non posso cambiare i quantitativi.
- *office*: in dashboard vedo le registrazioni in scadenza e quelle scadute.
- *tablet, forklift, viewer*: nessun accesso.

### 9.2 Modello dati (migrazioni `0081_adm4_sian_registry` e `0082_adm4_seed_operation_codes`, scritte da F0)

| Modello / campo | Campi e tipi | Vincoli e note |
|---|---|---|
| `SianOperationCode` | `code` Char(8); `description` Char(200); `unit` Char(2): `kg`, `l`; `requires_tank`, `requires_lot`, `requires_document`, `third_party` Bool; `valid_from` Date; `valid_to` Date null; `verified` Bool `db_default=False`; `source` Char(200) | unique (`code`, `valid_from`) |
| `SianSubmission` | `adapter` Char(32); `adapter_version` Char(16); `status` Char(20): `generated`, `uploaded`, `outcome_imported`; `content` Binary; `filename` Char(120); `sha256` Char(64); `line_count` PositiveInt; `created_by` FK SET_NULL; `created_at` auto; `uploaded_at`, `uploaded_by`; `outcome_imported_at`, `outcome_imported_by`; `outcome_sha256` Char(64) `db_default=""` | contenuto nel database, mai in MEDIA |
| `SianOperation` | `code` FK SianOperationCode PROTECT; `status` Char(24): `draft`, `awaiting_second`, `confirmed`, `exported`, `accepted`, `accepted_with_errors`, `rejected`, `cancelled`, `db_default="draft"`; `source_key` Char(64); `revision` PositiveSmallInt `db_default=0`; `operation_date` Date; `campaign` FK PROTECT; `due_date` Date; `customer` FK PROTECT null (soggetto conto terzi; null = frantoio); `is_third_party` Bool; `tank` FK StorageTank PROTECT null; `tank_to` FK StorageTank PROTECT null; `bottling_run` FK PROTECT null; `delivery_note` FK PROTECT null; `milling_batch` FK PROTECT null; `tank_movement` FK PROTECT null; `settlement` FK OilSettlement SET_NULL null; `olives_kg`, `oil_kg`, `oil_liters` Decimal(10,2) null; `category` Char(16), `certification` Char(3), `document_type` Char(12): `""`, `ddt`, `customer_ddt`, `invoice`, `commercial`, `none`; `document_number` Char(40); `notes` Text (tutti `db_default=""`); `is_organic` Bool `db_default=False`; `document_date` Date null; `corrects` FK self PROTECT null (`corrections`); `correction_reason` Char(300) `db_default=""`; `needs_review` Bool `db_default=False`; `needs_code` Bool `db_default=False`; `check_results` JSON `db_default=[]`; `content_snapshot` JSON null; `confirmed_by`, `second_confirmed_by` FK SET_NULL null; `confirmed_at`, `second_confirmed_at` null; `submission` FK SianSubmission PROTECT null (`operations`); `sian_operation_number` Char(40) `db_default=""`; `outcome_message` Char(500) `db_default=""`; `outcome_at` null; `manual_entry` Bool `db_default=False`; `created_by` FK SET_NULL; `created_at`, `updated_at` | unique (`source_key`, `revision`); CHECK `second_confirmed_by <> confirmed_by`; CHECK stato `exported`/`accepted*`/`rejected` → `submission` non null o `manual_entry`; indici (`status`, `due_date`), (`customer`, `operation_date`) |
| `Customer.sian_subject_code` | Char(20) `db_default=""` | codice soggetto (ANAGFCTO) |
| `ReconciliationItem.sian_operation` | FK SianOperation PROTECT null | |
| `AdminPolicy`, sezione `sian` | `sian_confirm_roles` Char(8) `db_default="admins"`; `sian_four_eyes` Bool `db_default=False`; `sian_due_warning_days` PositiveSmallInt `db_default=2`; `sian_check_policies` JSON `db_default={}` (eccezioni ai default del §9.3); `sian_export_adapter` Char(32) `db_default="provisional_csv_v0"`; `sian_establishment_code` Char(20) `db_default=""`; `sian_operator_cuaa` Char(16) `db_default=""`; `sian_registry_start_date` Date null | |

Codici iniziali (`0082`), dalla guida SIAN v6 §8.13, tutti con `verified=False` e la fonte. Unità, botte, lotto e documento come nella guida:
- **olive e produzione**: `T0A`, `T0B`, `T1`, `T2`, `T3`, `T4`;
- **restituzioni e confezionamento**: `T6`, `T9`, `TL`, `TL1`, `TL2`;
- **perdite e movimenti interni**: `TP1`, `T12`, `T16`, `M1`;
- **molenda**: `C4`.

Il reverse li elimina se non sono usati.

### 9.3 Regole (`BE/services/sian/**`, `BE/services/sian_hooks.py`, `BE/services/reconciliation_sian.py`)
**Bozze dai fatti** (hook). Ogni bozza ha una `source_key` stabile, perciò generarla di nuovo è idempotente. Con `sian_registry_start_date` impostata non nascono bozze per fatti precedenti. Un'operazione conto terzi non cumula mai clienti (guida §8.13).

| Fatto | `source_key` | Codice | Soggetto e campi |
|---|---|---|---|
| molitura completata, `t0a` o `sian_mode` vuoto | `batch:<id>` | `T0A` | cliente; `olives_kg` = `ticket.olives_kg`; `oil_kg` del batch; data = data locale di `completed_at` |
| molitura completata, `t0b` | `batch:<id>` | `T0B` | come T0A, più la botte |
| molenda in T0A con botte | `settlement:<id>:c4` | `C4` | frantoio; kg della molenda; botte di destinazione |
| molenda in T0B | `settlement:<id>:t6` e `settlement:<id>:c4` | `T6`, poi `C4` | cliente, poi frantoio |
| ritiro `return_bulk` | `movement:<id>` | `T6` | cliente; kg; botte; documento dal DDT bulk, se c'è |
| perdita di olio di terzi | `movement:<id>` | `TP1` | cliente; kg; motivo nelle note |
| travaso | `movement:<out_id>` | `T12` (terzi) o `M1` (frantoio) | botte e `tank_to` |
| perdita, rettifica o correzione dell'olio del frantoio | `movement:<id>` | — | `needs_code=True`: il codice si sceglie a mano (controllo `code_valid`) |
| TL | `run:<id>` | `TL` | cliente; botte; `oil_kg` = kg scaricati; `oil_liters` = litri ottenuti; lotto |
| DDT emesso, per ogni lotto | `ddt:<id>:run:<run_id>` | `T9` | cliente; litri del lotto nel DDT; documento `ddt` numero/anno e data |
| giacenza iniziale, `legacy` | — | nessuna bozza | esclusi dal registro |

**Il fatto cambia**:
- **testa di revisione `draft`**: si aggiornano i campi derivati;
- **`awaiting_second` o `confirmed`**: torna `draft` con `needs_review`, con l'audit `sian.confirmation_invalidated`;
- **`exported`, `accepted` o `accepted_with_errors`**: nasce una **rettifica**, cioè una riga `revision + 1` con `corrects` sulla testa, `correction_reason` dalla causa (il motivo della correzione dell'olio o dello storno) e i campi derivati nuovi;
- **`rejected`**: nasce una nuova revisione in bozza;
- **il fatto sparisce** (destinazione cambiata, consegna annullata, TL stornato, DDT annullato): una bozza diventa `cancelled`; una riga inviata riceve una rettifica di annullamento (`oil_kg` 0, `correction_reason`), che l'adattatore esporta con `rettifica_di`.

**Campi modificabili di una bozza** (`PATCH`, STAFF, con `reason` di almeno 10 caratteri; audit `sian.draft_edited` con before e after):
- `document_*`, `notes`, `category`;
- `code`, solo con `needs_code`;
- `operation_date`, entro ±6 giorni dalla data del fatto.

I quantitativi (`olives_kg`, `oil_kg`, `oil_liters`), il soggetto, la botte e il lotto sono derivati: un PATCH dà 400 `field_derived`, con il suggerimento "correggi l'olio misurato" o "storna il movimento". Non esiste un valore libero da registrare.

**Controlli** (`POST /sian/operations/check/`, ripetuti alla conferma). Ognuno è `block` o `warn` secondo il default della tabella, modificabile in `sian_check_policies`:

| Codice | Default | Cosa verifica |
|---|---|---|
| `stock_non_negative` | block | la giacenza per proprietario e botte resta ≥ 0 applicando le righe nell'ordine delle date |
| `pending_correction` | block | nessuna correzione dell'olio in attesa sul batch |
| `code_valid` | block | il codice esiste ed è valido alla data; `needs_code` risolto |
| `code_unverified` | warn | codice con `verified=False` |
| `campaign_from_date` | block | `campaign` = `Campaign.for_date(operation_date)` |
| `lot_ddt_linked` | block | TL con lotto; T9 con lotto e DDT `issued` |
| `tl_t9_balance` | warn | Σ T9 del lotto ≤ litri del TL |
| `chronological_order` | warn | nessuna riga inviata più recente per la stessa botte e lo stesso proprietario |
| `deadline` | warn | `due_date` ≥ oggi; altrimenti "registrazione tardiva" |
| `density_range` | warn | solo per lo sfuso misurato in litri: densità del batch tra 0,90 e 0,93 |
| `tank_code` | block | botte con `sian_code` dove il codice la richiede |
| `subject_code` | block | conto terzi con CUAA effettivo (§3.3) |
| `fascicolo` | warn | `compliance.evaluate` senza `FASCICOLO_REQUIRED` per la campagna |
| `establishment_code` | warn | `sian_establishment_code` presente; `block` per gli adattatori ufficiali |

- **Mai** un controllo su incassi, documenti fiscali o punti di riconciliazione fiscali (principio 3 di amministrazione-sian.md). `sian_check_policies` rifiuta codici sconosciuti con 400 `invalid_policy`.
- `due_date` = `operation_date` + `SIAN_REG_DAYS`.

**Stati e conferma**
- **Conferma** (`POST /sian/operations/confirm/` con `{ids, acknowledge}`): ruolo di politica; righe `draft` senza `needs_review` non risolto. Per ogni riga:
  - controlli `block` falliti → la riga non si conferma (esito `check_failed` con i controlli);
  - `warn` non presenti in `acknowledge` → esito `confirmation_required`;
  - altrimenti `confirmed`, con `confirmed_by`, `confirmed_at` e `content_snapshot` (i campi esportati). Con `sian_four_eyes` lo stato è `awaiting_second`, e un secondo utente diverso conferma (409 `four_eyes_same_user`).
  - La risposta è 200 con l'esito per riga. Audit `sian.confirmed` per riga.
- **Ritiro della conferma**: `unconfirm` (ruolo di politica, con motivo) riporta a `draft` una riga `confirmed` non ancora esportata.
- **Scarto**: `discard` (ruolo di politica, con motivo) porta una bozza a `cancelled`. `rebuild` non la ricrea finché la testa è scartata.
- **Immutabilità**: una riga `exported` o successiva non accetta PATCH (409 `line_immutable`); si corregge con `rettifica` (ruolo di politica, con motivo), che crea la revisione successiva copiando i campi derivati attuali.
- **Inserimento manuale**: `manual` registra una riga già inserita a mano sul portale (`manual_entry=True`, stato `accepted`, numero operazione SIAN obbligatorio, motivo), collegata alla stessa `source_key`.
- **Rigenerazione**: `rebuild` (ADMINS, con `since` e `ticket_id` facoltativi) crea le bozze mancanti dai fatti ed è idempotente.

**Invio in due passi**
1. **File, attraverso un adattatore.**
   - `POST /sian/submissions/` con `{ids}` di righe `confirmed`. L'adattatore della politica genera il file, salvato in `SianSubmission.content` con lo `sha256`; le righe passano a `exported`.
   - Il file si scarica, si carica a mano sul portale e si segna `uploaded`.
   - L'esito si importa con un file dell'adattatore oppure riga per riga, in JSON `[{operation_id, outcome, sian_operation_number?, message?}]`, con `outcome` in `accepted`, `accepted_with_errors`, `rejected`, `processing`. `processing` non cambia nulla.
   - L'import è atomico: una riga che non appartiene all'invio → 400 `outcome_line_unknown`, e nulla cambia.
2. **Cooperazione applicativa**: un adattatore futuro, con accreditamento e credenziali. Fuori da questo pacchetto.

**Interfaccia dell'adattatore** (`BE/services/sian/adapters/base.py`):
- `code`, `version`, `official: bool`;
- `render(submission, operations, subjects, tanks) -> (filename, bytes, content_type)`;
- `parse_outcome(bytes) -> list[OutcomeLine]`.

I registri stanno in `adapters/__init__.py`. Un tracciato nuovo è un modulo nuovo più una voce del registro: bozze, controlli e revisione non cambiano.

**Adattatore `provisional_csv_v0`** (non ufficiale, `official=False`). È uno ZIP chiamato `sian-<codice stabilimento o "stabilimento">-<AAAAMMGG-HHMM>-<id>.zip`, senza dati personali nel nome, che contiene:
- `LEGGIMI.txt`, con il testo "Formato provvisorio OilMillSoft provisional_csv_v0. Non è il tracciato S-AGE-ABAA-C3-11002: serve alla revisione e all'inserimento manuale sul portale.", più stabilimento, data di generazione e sha256 dei file;
- `operazioni.csv`, in UTF-8, separatore `;`, punto decimale, date `AAAA-MM-GG`. Colonne:
  - `id_riga`, `revisione`, `rettifica_di`, `codice_operazione`, `data_operazione`, `campagna`, `conto_terzi` (S/N);
  - `cuaa_soggetto`, `codice_soggetto_sian`, `denominazione_soggetto`;
  - `codice_recipiente`, `codice_recipiente_destinazione`, `lotto`;
  - `kg_olive`, `kg_olio`, `litri_olio`, `categoria`, `biologico` (S/N), `dop_igp`, `denominazione_dop_igp`;
  - `tipo_documento`, `numero_documento`, `data_documento`, `note`;
- `soggetti.csv` (ANAGFCTO provvisorio): `cuaa`, `codice_soggetto_sian`, `denominazione`, `comune_istat`;
- `recipienti.csv` (ANAGSILO provvisorio): `codice_recipiente`, `descrizione`, `capacita_litri`.

L'esito provvisorio è `esiti.csv` con le colonne `id_riga`, `revisione`, `esito` (`ACQUISITA`, `ACQUISITA_CON_ERRORI`, `RESPINTA`, `IN_LAVORAZIONE`), `numero_operazione_sian`, `messaggio`.

**Riconciliazione** (`reconciliation_sian`, con `AVAILABLE = True`):
- `MILLING_WITHOUT_SIAN`: batch completato con olio > 0, dopo `sian_registry_start_date`, senza righe non `cancelled` della sua `source_key`;
- `SIAN_OIL_MISMATCH`: `oil_kg` della testa accettata o inviata ≠ `oil_kg` del batch, per esempio con una rettifica non ancora inviata;
- `oil_registered` restituisce per partita i kg per stato (`draft`, `confirmed`, `exported`, `accepted`).

**Scadenzario**:
- `due_counts(day)`: `due_soon` sono le righe in `draft`, `awaiting_second` o `confirmed` con `due_date` ≤ oggi + `sian_due_warning_days`; `overdue` sono quelle con `due_date` < oggi e non `accepted*`, comprese le `exported` di un invio non ancora `uploaded`;
- il task `sian.deadline_refresh` (06:30) ricalcola i controlli `deadline` delle righe aperte.

**Pubblicazione e audit**:
- `sian.updated {operation_ids}` sul gruppo staff;
- audit `sian.draft_created`, `.draft_edited`, `.confirmed`, `.second_confirmed`, `.unconfirmed`, `.discarded`, `.rettifica_created`, `.exported`, `.uploaded`, `.outcome_imported`, `.manual_recorded`, senza dati personali (`customer_number` sì) e senza il contenuto del file.

### 9.4 API e permessi (`BE/views/sian.py`)

| Metodo e path | Ruoli | Note ed errori |
|---|---|---|
| `GET /api/v1/sian/operations/?status=&code=&due_before=&campaign=&customer_id=&ticket_id=&needs_review=&ordering=due_date,operation_date&page=` | STAFF | query costanti |
| `GET /api/v1/sian/operations/{id}/` | STAFF | con fonte, controlli, revisioni e storico |
| `PATCH /api/v1/sian/operations/{id}/` | STAFF | 409 `draft_not_editable`, `line_immutable`; 400 `field_derived`, `reason_required` |
| `POST /api/v1/sian/operations/check/` | STAFF | `{ids}` → controlli per riga |
| `POST /api/v1/sian/operations/confirm/` | politica `sian_confirm_roles` | esito per riga: `confirmed`, `awaiting_second`, `check_failed`, `confirmation_required`; 409 `four_eyes_same_user` |
| `POST /api/v1/sian/operations/{id}/unconfirm/`, `…/discard/`, `…/rettifica/` | politica `sian_confirm_roles` | `{reason}`; 409 `not_confirmed`, `line_immutable`, `rettifica_requires_sent` |
| `POST /api/v1/sian/operations/manual/` | politica `sian_confirm_roles` | `{source_key, sian_operation_number, operation_date, reason}` |
| `POST /api/v1/sian/operations/rebuild/` | ADMINS | 202 con i conteggi |
| `GET`, `POST /api/v1/sian/submissions/` | GET STAFF, POST politica | 409 `not_confirmed` se una riga non è confermata |
| `GET /api/v1/sian/submissions/{id}/file/` | politica `sian_confirm_roles` | `Cache-Control: no-store`; audit `sian.file_downloaded` |
| `POST /api/v1/sian/submissions/{id}/uploaded/` | politica | |
| `POST /api/v1/sian/submissions/{id}/outcome/` | politica | file multipart oppure JSON; 400 `invalid_outcome_file`, `outcome_line_unknown` |
| `GET /api/v1/sian/codes/` | STAFF | |
| `PATCH /api/v1/sian/codes/{id}/` | superuser | `verified`, `valid_to`, `source`, `description` |
| `GET /api/v1/sian/deadlines/` | STAFF | `{due_soon, overdue}` |
| `PUT /api/v1/customers/{id}/sian-subject/` | STAFF | `{sian_subject_code}` |
| `GET`, `PATCH /api/v1/admin-policy/sian/` | GET STAFF, PATCH ADMINS | 400 `invalid_policy` |

**Capability** (F0): `sian.read` e `sian.edit` STAFF; `sian.confirm` `{policy: 'sian_confirm_roles'}`; `sian.codes` superuser; `sian.rebuild` ADMINS.

### 9.5 UI (namespace `sian`)
- **`SianRegistryPage`**, route `/sian_registry`, con EuiTabs:
  - **"Da rivedere"** (`sian-tab-drafts`): bozze, `awaiting_second` e `needs_review`, ordinate per scadenza. Tabella `sian-operations-table` con selezione multipla e righe `sian-op-row-<id>`. Colonne: scadenza (EuiBadge `sian-due-badge`, danger se scaduta, warning se entro il preavviso), data, codice, soggetto, botte/lotto, kg olive, kg olio, litri, documento, controlli (EuiHealth `sian-checks-<id>`). Azioni in blocco: "Verifica" (`sian-check`) e "Conferma" (`sian-confirm`), con un EuiConfirmModal che elenca i `warn` da accettare (`sian-confirm-warnings`) e i `block` che escludono righe.
  - **"Confermate"** (`sian-tab-confirmed`): selezione e "Genera file" (`sian-export`).
  - **"Invii"** (`sian-tab-submissions`): tabella `sian-submissions-table`; per ogni invio "Scarica" (`sian-submission-download`), "Caricato sul portale" (`sian-submission-uploaded`), "Importa esito" (`sian-outcome-import`, EuiFilePicker oppure un editor per riga `sian-outcome-row-<id>`).
  - **"Tutte"** (`sian-tab-all`): con i filtri di stato, codice, campagna e cliente.
  - **"Codici"** (`sian-tab-codes`): tabella dei codici, modificabile dal superuser.
- **Flyout della riga** (`sian-op-flyout`):
  - campi derivati in sola lettura, con il link alla fonte (partita, botte, lotto, DDT);
  - campi modificabili (`sian-op-document-*`, `sian-op-notes`, `sian-op-category`, `sian-op-code`, `sian-op-date`) con il motivo (`sian-op-reason`) e il salvataggio `sian-op-save`;
  - elenco dei controlli con l'azione suggerita (per esempio "imposta il codice soggetto": `sian-set-subject-code`);
  - revisioni e rettifiche (`sian-op-revisions`), azioni `sian-op-unconfirm`, `sian-op-discard`, `sian-op-rettifica`, `sian-op-manual`.
- **`SianDeadlinesPanel`** (dashboard): EuiStat `sian-deadlines-due-soon` e `sian-deadlines-overdue`, con il link al registro.
- **`SianPolicyPanel`**: `policy-sian-roles`, `policy-sian-four-eyes`, `policy-sian-due-days`, i controlli `policy-sian-check-<code>`, `policy-sian-adapter`, `policy-sian-establishment`, `policy-sian-operator-cuaa`, `policy-sian-start-date`, `policy-sian-save`.
- **Azioni SIAN della riconciliazione** (`create_sian_draft`, `open_sian_line`, `record_manual_sian`): aprono questa pagina filtrata per partita.
- Aggiornamento con `onDataChanged(['sian.', 'stock.', 'queue.', 'bottling.'])`. Nessun undo: si annulla una conferma o si rettifica.

### 9.6 Criteri di accettazione
**pytest**: `test_sian_drafts.py`, `test_sian_checks.py`, `test_sian_confirm.py`, `test_sian_export.py`, `test_sian_outcome.py`, `test_sian_reconciliation.py`.
- **ADM4-P01 bozze dai fatti**:
  - un completamento T0A di 333,50 kg di olive e 48,00 kg di olio crea un `T0A` del cliente con quei valori e `due_date` = data + 6;
  - un T0B crea `T0B` con la botte;
  - una consegna T0B con molenda crea `T6` e `C4`;
  - un TL crea `TL` con kg e litri; un DDT crea un `T9` per lotto;
  - richiamare gli hook non duplica nulla.
- **ADM4-P02 correzione prima dell'invio** (criterio di amministrazione-sian.md): con la bozza T0A da 37,79 kg, la correzione a 39,80 L aggiorna la bozza a 36,46 kg. Una riga `confirmed` torna `draft` con `needs_review`.
- **ADM4-P03 correzione dopo l'invio**: con la riga `accepted`, la correzione crea la revisione 1 con `corrects`, 36,46 kg e il motivo; la riga originale è invariata. Un PATCH sulla riga accettata → 409 `line_immutable`.
- **ADM4-P04 campi derivati**: PATCH di `oil_kg` → 400 `field_derived`; PATCH del documento con motivo → 200 e audit.
- **ADM4-P05 controlli**: giacenza che diventa negativa → `stock_non_negative` block; correzione in attesa → block; codice non verificato → warn; botte senza `sian_code` → block; scadenza passata → warn `deadline`. Un incasso senza documento della stessa partita **non** cambia i risultati.
- **ADM4-P06 conferma**:
  - con un `warn` non accettato → `confirmation_required`; con `acknowledge` → `confirmed` con `content_snapshot`;
  - office con la politica `admins` → 403;
  - con `sian_four_eyes` → `awaiting_second`; lo stesso utente → 409; un secondo admin → `confirmed`.
- **ADM4-P07 export provvisorio**: 3 righe confermate generano uno ZIP con `LEGGIMI.txt`, `operazioni.csv` (intestazione esatta, 3 righe, `kg_olio` "48.00"), `soggetti.csv` e `recipienti.csv`; il nome del file non contiene CF né nomi; le righe sono `exported`; lo sha256 è salvato; il download è `no-store`, con l'audit senza contenuto.
- **ADM4-P08 esito**: `ACQUISITA` con numero → `accepted`; `RESPINTA` → `rejected` e poi una nuova revisione in bozza; una riga estranea → 400 e nulla cambia; `IN_LAVORAZIONE` non cambia nulla.
- **ADM4-P09 annullamenti**: un cambio di destinazione `t0b` → `t0a` prima della conferma mette `cancelled` sulla bozza T0B e crea il T0A; dopo l'invio crea una rettifica di annullamento.
- **ADM4-P10 rebuild**: con 5 moliture precedenti e la data di inizio 2026-11-01, crea solo le bozze dal 1/11; una seconda esecuzione non crea nulla; una bozza scartata non torna.
- **ADM4-P11 riconciliazione**: un batch senza righe → `MILLING_WITHOUT_SIAN`; dopo `rebuild` il punto si risolve. Una rettifica non inviata → `SIAN_OIL_MISMATCH`.
- **ADM4-P12 scadenzario**: con 2 righe entro 2 giorni e 1 scaduta → `{due_soon: 2, overdue: 1}`.
- **ADM4-P13 adattatore sostituibile**: un adattatore di test registrato nel test e scelto dalla politica genera il proprio file senza cambiare bozze né controlli.
- **ADM4-P14 ruoli e privacy**: tablet, forklift e viewer 403; gli eventi websocket hanno solo id; codici modificabili solo dal superuser.

**E2E** (`E2E/sian.spec.js`, helper `E2E/helpers/sian.js`, clienti `F2ADM4*`)
- **ADM4-1**: dopo una molitura T0A creata via API l'admin vede la bozza T0A nel registro, con la scadenza a 6 giorni, e i controlli verdi.
- **ADM4-2**: seleziona due bozze e conferma, accettando l'avviso "codice non verificato"; le righe passano in "Confermate".
- **ADM4-3**: genera il file; il download è uno ZIP; segna "Caricato" e importa l'esito per riga con "Acquisita" e il numero; la riga mostra il numero SIAN e non è più modificabile.
- **ADM4-4**: l'admin corregge l'olio della partita (ADM-1). Nel registro compare la rettifica collegata, in bozza, con il motivo.
- **ADM4-5**: la dashboard dell'ufficio mostra il conteggio delle registrazioni in scadenza.

### 9.7 Proprietà dei file
- **Crea**: `BE/services/sian/**` (servizio, controlli, adattatori); `BE/tests/test_sian_*.py`; `E2E/sian.spec.js`; `E2E/helpers/sian.js`.
- **Completa i segnaposto**: `BE/services/{sian_hooks,reconciliation_sian}.py`; `BE/views/sian.py`; `WEB/pages/SianRegistryPage.jsx`; `WEB/features/sian/**`.
- **Traduzioni**: namespace `sian`.

---

## 10. ADM-6 — Nocciolino
Ondata F. Agenti: `esperto-frantoio` (parere su 184-bis e documenti), poi `backend-django`, `frontend-eui`, `e2e-playwright`. Branch `fase-2/adm6-nocciolino`.

### 10.1 Obiettivo e storie
**Obiettivo**: vendere il nocciolino in sacchi con il prezzo del listino, tenerne la giacenza e collegare ogni vendita al suo documento fiscale.

**Storie**
- *admin*: creo l'articolo "Nocciolino sacco 20 kg" e il suo prezzo nel listino (tipo "sottoprodotto").
- *office*: registro una produzione di 50 sacchi e la vendita di 10 sacchi in contanti con il documento commerciale.
- *office*: a un'impresa vendo con fattura; a un privato di passaggio senza anagrafica, con il documento commerciale.
- *admin*: storno una vendita sbagliata; segno l'articolo come "sottoprodotto verificato" dopo la verifica delle condizioni dell'art. 184-bis.
- *tablet, forklift, viewer*: nessun accesso.

### 10.2 Modello dati (migrazione `0083_adm6_byproducts`, scritta da F0)

| Modello / campo | Campi e tipi | Vincoli e note |
|---|---|---|
| `ByProduct` | `code` Char(32) unique; `name` Char(80); `kind` Char(16): `nocciolino`, `other`, `db_default="nocciolino"`; `unit_weight_kg` Decimal(8,3); `is_active` Bool `db_default=True`; `classification` Char(12): `unverified`, `by_product`, `waste`, `db_default="unverified"`; `classification_note` Char(300) `db_default=""`; `classified_by` FK SET_NULL null; `classified_at` null | CHECK `unit_weight_kg > 0` |
| `ByProductMovement` | `product` FK PROTECT (`movements`); `kind` Char(16): `production`, `sale`, `adjustment_in`, `adjustment_out`, `reversal`; `direction` SmallInt; `units` PositiveInt; `kg` Decimal(10,2) (unità × peso); `occurred_at` DateTime; `reason` Char(200) `db_default=""`; `sale` FK ByProductSale PROTECT null; `reverses` OneToOne self PROTECT null; `created_by` FK SET_NULL; `created_at` | CHECK `units > 0`, direzione in (1, −1) |
| `ByProductSale` | `campaign` FK PROTECT (della data); `sold_on` Date; `customer` FK PROTECT null; `method` Char(16): `cash`, `pos`, `bank_transfer`, `cheque`, `other`; `amount` Decimal(10,2); `reference` Char(64) `db_default=""`; `fiscal_document` FK FiscalDocument PROTECT null; `document_pending_reason` Char(200) `db_default=""`; `notes` Text `db_default=""`; `voided_at` null; `voided_by` FK SET_NULL null; `void_reason` Char(200) `db_default=""`; `created_by` FK SET_NULL; `created_at` | CHECK `amount > 0` |
| `ByProductSaleLine` | `sale` FK CASCADE (`lines`); `product` FK PROTECT; `units` PositiveInt; `unit_price` Decimal(10,4); `amount` Decimal(10,2); `price_list_item` FK PriceListItem PROTECT null | CHECK `units > 0` |
| `PriceListItem.kind` | scelta in più `by_product` (AlterField delle choices) | |
| `PriceListItem.by_product` | FK ByProduct PROTECT null | obbligatorio con `kind=by_product` (validato nel servizio di F3, esteso qui) |
| `ReconciliationItem.sale` | FK ByProductSale PROTECT null | |

### 10.3 Regole (`BE/services/byproducts.py`)
- **Prezzo**: la voce `by_product` del prodotto nel listino applicabile alla data della vendita (`pricing.applicable_price_list`), prezzo socio o non socio secondo il cliente; senza cliente quello non socio. Senza voce → 400 `price_missing`. Importo di riga = unità × prezzo, quantize 0,01. Prezzi IVA esclusa, solo etichetta, come F3.
- **Giacenza**: Σ `units × direction` ≥ 0, sotto lock del prodotto (409 `stock_negative {available_units}`).
  - Produzione e vendita sono STAFF; rettifiche e storni seguono la politica `stock_adjustment_roles`, con motivo.
  - I movimenti sono immutabili (405); un errore si storna.
- **Vendita**, in una transazione:
  1. righe e prezzi;
  2. controllo del contante (R6), con `thresholds.value("CASH_LIMIT", on=sold_on)`: un incasso in contanti ≥ soglia → 400 `cash_limit`;
  3. documento fiscale con la stessa regola degli incassi (§5.3): `fiscal_document`, `fiscal_document_id` o `document_pending_reason`, altrimenti 400 `fiscal_document_required` con la politica `require`;
  4. movimenti `sale`;
  5. `reconciliation.refresh(sale=…)`.

  Il pagamento è contestuale. La vendita a credito resta fuori (§13).
- **Storno della vendita**: ADMINS, con motivo. Movimenti `reversal` e `voided_at`; il documento collegato resta e, se non ha altro, apre `DOCUMENT_UNMATCHED`.
- **Riconciliazione**: `detect_items` restituisce `SALE_WITHOUT_DOCUMENT` per le vendite non stornate senza documento valido.
- **Classificazione**: finché un prodotto è `unverified`, pagina e vendita mostrano un EuiCallOut "Verifica le condizioni dell'art. 184-bis e la voce dell'Allegato X prima di venderlo come combustibile". `waste` impedisce la vendita (409 `product_is_waste`). Solo gli ADMINS classificano, con una nota obbligatoria.
- **SIAN**: il nocciolino non entra nel registro (domanda aperta a ICQRF, §13).
- **Pubblicazione e audit**: `byproducts.updated {product_id, sale_id}` sul gruppo staff; audit `byproduct.movement_recorded`, `.sale_recorded`, `.sale_voided`, `.classified`.

### 10.4 API e permessi (`BE/views/byproducts.py`)

| Metodo e path | Ruoli | Note ed errori |
|---|---|---|
| `GET /api/v1/byproducts/` | STAFF | con la giacenza in sacchi e kg |
| `POST`, `PATCH /api/v1/byproducts/[{id}/]` | ADMINS | `classification` con nota |
| `GET`, `POST /api/v1/byproducts/{id}/movements/` | STAFF (produzione); politica `stock_adjustment_roles` (rettifiche) | 409 `stock_negative` |
| `POST /api/v1/byproducts/movements/{id}/reverse/` | politica `stock_adjustment_roles` | 409 `already_reversed` |
| `GET /api/v1/byproducts/price/?product_id=&customer_id=&date=` | STAFF | 400 `price_missing` |
| `GET`, `POST /api/v1/byproducts/sales/` | STAFF | 400 `cash_limit`, `fiscal_document_required`, `price_missing`; 409 `stock_negative`, `product_is_waste`, `document_duplicate` |
| `POST /api/v1/byproducts/sales/{id}/fiscal-document/` | STAFF | collegare dopo |
| `POST /api/v1/byproducts/sales/{id}/void/` | ADMINS | `{reason}`; PUT e DELETE → 405 |

**Capability** (F0): `byproducts.read`, `byproducts.write` STAFF; `byproducts.void`, `byproducts.classify` ADMINS.

### 10.5 UI (namespace `byproducts`, più la sola chiave del tipo in `price_list`)
- **`ByProductsPage`**, route `/byproducts`, con EuiTabs:
  - **"Giacenza"** (`byprod-tab-stock`): EuiStat per prodotto (`byprod-stock-<code>`), tabella dei movimenti `byprod-movements` con righe `byprod-movement-row-<id>`; pulsanti `byprod-production`, `byprod-adjust` e storno `byprod-reverse`, con il motivo;
  - **"Vendite"** (`byprod-tab-sales`): tabella `byprod-sales-table` con righe `byprod-sale-row-<id>`; flyout `byprod-sale-new` con cliente facoltativo (`byprod-sale-customer`), prodotto e sacchi (`byprod-sale-units`), prezzo e totale (`byprod-sale-total`), metodo (`byprod-sale-method`), la stessa sezione documento degli incassi (`payment-document-*`, come componente condiviso dentro `features/byproducts/`), salvataggio `byprod-sale-save`, errore `byprod-cash-limit-error`; storno `byprod-sale-void` per gli ADMINS;
  - **"Articoli"** (`byprod-tab-products`): tabella e flyout degli ADMINS, con la classificazione (`byprod-classify`) e l'EuiCallOut `byprod-unverified-callout`.
- **`PriceListPage`**: nel selettore del tipo, l'opzione "Sottoprodotto" e la scelta del prodotto (`price-item-byproduct`). È l'unica modifica a quella pagina.

### 10.6 Criteri di accettazione
**pytest**: `test_byproducts.py`, `test_byproduct_sales.py`.
- **ADM6-P01 prezzo**: con un listino `NOC20` a 4,0000 €/sacco per i non soci e 3,5000 per i soci, 10 sacchi a un non socio = 40,00 e a un socio 35,00; senza voce → 400 `price_missing`.
- **ADM6-P02 giacenza**: produzione di 50 sacchi, vendita di 10 → 40 sacchi (800,00 kg); vendita di 41 → 409 `stock_negative`. Due vendite concorrenti da 30 su 40 → ne riesce una.
- **ADM6-P03 documento**: una vendita senza documento con `require` → 400; con il motivo → 201 e `SALE_WITHOUT_DOCUMENT`; collegando il documento il punto si risolve.
- **ADM6-P04 contante**: 5.000,00 in contanti → 400 `cash_limit`; con POS → 201.
- **ADM6-P05 storno**: ADMINS → movimenti di storno, giacenza ripristinata, vendita `voided`; office → 403; DELETE → 405.
- **ADM6-P06 classificazione**: `waste` → 409 alla vendita; la classificazione senza nota → 400; office → 403.
- **ADM6-P07 cliente facoltativo**: una vendita senza cliente usa il prezzo non socio; l'audit non contiene nomi.
- **ADM6-P08 ruoli**: tablet, forklift e viewer 403.

**E2E** (`E2E/byproducts.spec.js`, helper `E2E/helpers/byproducts.js`, clienti `F2ADM6*`)
- **ADM6-1**: l'admin crea il prodotto e la voce "Sottoprodotto" nel listino; l'ufficio registra una produzione di 50 sacchi e vede la giacenza.
- **ADM6-2**: l'ufficio vende 10 sacchi in contanti con il documento commerciale; la giacenza diventa 40 e il totale 40,00 € compare nella vendita.
- **ADM6-3**: una vendita con "Documento da emettere" compare in Riconciliazione → Punti aperti come "Vendita senza documento".

### 10.7 Proprietà dei file
- **Crea**: `BE/tests/{test_byproducts,test_byproduct_sales}.py`; `E2E/byproducts.spec.js`; `E2E/helpers/byproducts.js`.
- **Completa i segnaposto**: `BE/services/byproducts.py`; `BE/views/byproducts.py`; `WEB/pages/ByProductsPage.jsx`; `WEB/features/byproducts/**`.
- **Modifica in esclusiva**: `WEB/pages/PriceListPage.jsx` (solo il tipo `by_product` e la scelta del prodotto); `BE/services/pricing.py` (solo la validazione di `by_product` sulle voci).
- **Traduzioni**: namespace `byproducts`; in `price_list` solo le chiavi nuove del tipo, inserite in testa al blocco.

---

## 11. Matrice di proprietà dei file (ondate E ed F)
Regola: in un'ondata un file esistente ha un solo proprietario. "Segnaposto" è un file creato da E0 o F0 che il pacchetto completa. I pacchetti delle ondate C e D non lavorano più su questi file: la proprietà vale per ondata.

### 11.1 Ondata E

| Pacchetto | Crea (file solo suoi) | Modifica in esclusiva |
|---|---|---|
| **E0** | `BE/migrations/0060…0067_*`; segnaposto `BE/services/{compliance,stock,credits,reconciliation,reconciliation_sian,sian_hooks,staff_alerts}.py`; `BE/services/thresholds.py`; `BE/views/{compliance,stock,credits,reconciliation,reminders,tanks}.py`; `BE/tests/{test_schema_credits_stock_compliance,test_thresholds,test_policy_roles,test_hooks_credits_stock_compliance}.py`; segnaposto `WEB/pages/{SelfUsePage,ReconciliationPage}.jsx`; `WEB/pages/AdminPoliciesPage.jsx`; i segnaposto `WEB/features/**` del §2; `WEB/notifications/notificationTypes.js`; `E2E/wave-e-scaffold.spec.js` | `BE/models.py`; `BE/serializers.py`; `BE/permissions.py`; `CFG/urls.py`; `CFG/settings.py` (solo beat); `BE/consumers.py`; `BE/routing.py`; `BE/realtime.py` (solo `EVENT_KEYS`); `BE/tasks.py` (solo gli import); `BE/services/{queue,pricing,weighings}.py` (solo i seam); `BE/views/{queue,weighings}.py` (seam e spostamento delle botti); `apps/backend/oilmill_dev/{seeding,views}.py`; `BE/tests/factories.py`; `WEB/capabilities.js` e test; `WEB/routes.jsx` e test; `WEB/config.js`; `WEB/notifications/NotificationProvider.jsx` (solo il socket `staff`); `WEB/pages/SettingsPage.jsx` (solo l'import dei tipi); le pagine e i file della bacheca con i montaggi (`QueuePage`/`pages/queue/**`, `CustomersPage`, `WeighingsPage`); `WEB/locales/{it,en}/translation.json` (blocchi nuovi, `_owner`, `nav`) |
| **ADM-1** | test e E2E del §3.7 | segnaposto `BE/services/compliance.py`, `BE/views/compliance.py`, `WEB/features/compliance/**`, `WEB/pages/SelfUsePage.jsx` |
| **F6+ADM-2** | `BE/services/molenda.py`; test e E2E del §4.7 | segnaposto `BE/services/stock.py`, `BE/views/{molenda,stock,tanks}.py`, `WEB/features/{molenda,stock}/**`; `WEB/pages/TanksPage.jsx` e test; `E2E/tanks.spec.js` |
| **WP-PAG+ADM-5** | test e E2E del §5.7 | segnaposto `BE/services/{credits,reconciliation}.py`, `BE/views/{credits,reconciliation}.py`, `WEB/features/credits/**`, `WEB/pages/{CreditsPage,ReconciliationPage}.jsx` |
| **F5** | `BE/services/portal.py`; `WEB/features/portal/**`; test e E2E del §6.7 | segnaposto `BE/views/portal.py`; `BE/public_payloads.py`; `WEB/pages/PublicWeighingPage.jsx` e test |
| **WP-NOT** | test e E2E del §7.7 | segnaposto `BE/services/staff_alerts.py`, `BE/views/reminders.py`, `WEB/features/notifications/**`; `BE/push_notifications.py`; `BE/notification_prefs.py`; `BE/services/notices.py`; `WEB/notifications/**` (dopo E0); `WEB/components/NotificationPanel.jsx` e test |

### 11.2 Ondata F

| Pacchetto | Crea | Modifica in esclusiva |
|---|---|---|
| **F0** | `BE/migrations/0079…0083_*`; `BE/services/pdf.py`; segnaposto `BE/services/{bottling,delivery_notes,byproducts}.py`, `BE/views/{bottling,sian,byproducts}.py`; `BE/tests/{test_schema_bottling_sian_byproducts,test_pdf}.py`; segnaposto `WEB/pages/{BottlingPage,SianRegistryPage,ByProductsPage}.jsx`, `WEB/features/{bottling,sian,byproducts}/**`; `E2E/wave-f-scaffold.spec.js` | `BE/models.py`; `BE/serializers.py`; `BE/permissions.py`; `CFG/urls.py`; `CFG/settings.py`; `BE/tasks.py`; `BE/services/receipts.py` (solo l'estrazione verso `pdf.py`); `BE/services/sian_hooks.py` (solo i segnaposto nuovi); `BE/services/reconciliation.py` (solo la riga del provider); `apps/backend/oilmill_dev/{seeding,views}.py`; `BE/tests/factories.py`; `WEB/capabilities.js`; `WEB/routes.jsx`; `WEB/pages/AdminPoliciesPage.jsx`; `WEB/pages/Dashboard.jsx` e `WEB/features/stock/CustomerStockPanel.jsx` (solo i montaggi); le traduzioni (blocchi nuovi, `nav`) |
| **ADM-3** | test e E2E del §8.7 | segnaposto `BE/services/{bottling,delivery_notes}.py`, `BE/views/bottling.py`, `WEB/pages/BottlingPage.jsx`, `WEB/features/bottling/**` |
| **ADM-4** | `BE/services/sian/**`; test e E2E del §9.7 | segnaposto `BE/services/{sian_hooks,reconciliation_sian}.py`, `BE/views/sian.py`, `WEB/pages/SianRegistryPage.jsx`, `WEB/features/sian/**` |
| **ADM-6** | test e E2E del §10.7 | segnaposto `BE/services/byproducts.py`, `BE/views/byproducts.py`, `WEB/pages/ByProductsPage.jsx`, `WEB/features/byproducts/**`; `WEB/pages/PriceListPage.jsx` e `BE/services/pricing.py` (solo quanto detto al §10.7) |

### 11.3 File condivisi e controlli
- **`models.py`, `migrations/`, `serializers.py`, `permissions.py`, `CFG/urls.py`, `routes.jsx`, `capabilities.js`, `factories.py`, `seeding.py`**: solo E0 ed F0. Un pacchetto che ha bisogno di un campo si ferma e apre una richiesta di fondamenta. L'orchestratore la committa su `fase-2/integrazione` con il numero di migrazione successivo libero (dopo `0078` nell'ondata E (con i round di integrazione e di dominio: `docs/specs/amministrazione-revisione-ondata-e.md`), dopo `0083` nella F) e il pacchetto fa rebase.
- **Una catena di migrazioni**: i numeri del §2 sono assegnati per pacchetto e scritti dalle fondamenta. `makemigrations --check` deve restare pulito in ogni pacchetto.
- **Traduzioni** (UX §5.2): ogni pacchetto aggiunge chiavi solo nei propri namespace, identiche in `it` ed `en`, *subito dopo la riga di apertura del blocco*; `_owner` resta l'ultima riga; `common` è congelato.
- **Moduli di view**: ognuno ha i propri `urlpatterns` sotto `/api/v1/`. Path come `customers/<id>/compliance/` o `credits/remind/` stanno in moduli diversi da quelli del router o dei crediti e non si sovrappongono.
- **Import tra pacchetti paralleli**: solo attraverso le firme del §1.5 e i modelli di E0/F0. Nessun pacchetto importa un modulo creato da un altro pacchetto della stessa ondata (per esempio `molenda.py` usa `credits.on_delivered`, non funzioni interne di WP-PAG).
- **Controllo prima del merge**: `git diff --name-only fase-2/integrazione...HEAD` dentro la riga del pacchetto.

---

## 12. Note di riconciliazione con le specifiche esistenti
Cosa prevale, per sezione. Dove una specifica precedente non è citata, resta valida.

| Specifica e sezione | Stato | Cosa cambia |
|---|---|---|
| pagamenti §1.2 R1–R3, R8, R9, R12 (WP-LIM) | **sostituita da ADM-1** | (1) la previsione usa la resa **prudente** (alta) del §3.3, non la resa media della campagna di pagamenti §1.1: AC-05 è sostituito da ADM1-P06; (2) il totale è per CUAA; (3) il blocco con motivo vale solo all'avvio della molitura, con la politica `warn`/`confirm`/`block` (default `confirm`, P-4); pesate, coda e profilo mostrano solo badge; (4) il tetto operativo `self_use_cap_kg` può solo abbassare la soglia di legge; (5) `fascicolo_status` riceve `absent` e la data `fascicolo_checked_on` |
| pagamenti §2.3 `RegulatoryThreshold` e soglie iniziali | **spostata in E0** | niente `OIL_DENSITY`: la densità ha una sola fonte (F1, amministrazione-sian.md §6); l'API delle soglie è di ADM-1 |
| pagamenti §2.3 campi di `AppConfiguration` | **spostati in `AdminPolicy`** | sezioni `credits`, `compliance`, `notifications` |
| pagamenti §2.3 `Payment.fiscal_document_number`; `PartitaCredit.document_*` | **sostituiti da ADM-5** | `FiscalDocument`, `FiscalDocumentCredit`, `Payment.fiscal_document`, `document_pending_reason` |
| pagamenti §2.5 R10 "facoltativo in questa fase" | **sostituita** | documento richiesto (politica `require`); l'eccezione motivata apre un punto di riconciliazione |
| pagamenti §2.5 `cash_split_suspect` con 400 | **cambiata** | 409 `confirmation_required` (regola unica del §1.2) |
| pagamenti §2.7 e §4.3 righe 10–11 (WP-NOT) | **estesa da WP-NOT** | il gruppo `staff` lo crea E0; il task giornaliero diventa `staff_alerts.daily_digest` e copre anche correzioni, riconciliazione e SIAN; PAG-5 diventa NOT-1 |
| pagamenti §3 (mappatura SIAN) | **sostituita da ADM-4 §9.3** | stati: bozza, in attesa di seconda conferma, confermata, esportata, acquisita, acquisita con errori, respinta, annullata; `OilLot` non si crea: il lotto è il `BottlingRun`; classificazione O0 e lotti dello sfuso (R5) restano fuori |
| pagamenti §4.3 (tabella dei pacchetti) | **sostituita dal §0** | |
| concorrenti F6 | **estesa da ADM-2** | l'annullamento della consegna non elimina più i movimenti (li storna); le partite T0B ammettono ritiri parziali e deposito (supera D3 "solo restituzione totale" per il T0B); `oil_kept_in_stock_kg`; blocchi della riconciliazione e avvisi R8/R9 |
| concorrenti F5 | **estesa** | payload `destination` e `oil_kept_in_stock_kg`; esclusione esplicita di crediti, documenti, conformità e botti |
| concorrenti §1–§2 "lotti e proprietà dei serbatoi: escluse" | **superata** | ora ADM-2 e ADM-3 |
| concorrenti §5.5 contratto di `useMillingStartGuard` | **cambiato da E0** | aggiunge `onStartRefused` |
| amministrazione-sian.md §4 (ADM-1…ADM-6) | **dettagliata qui** | le regole di dominio restano lì; "la bozza SIAN si aggiorna" (ADM-1) si realizza nell'ondata F tramite hook; il criterio di ADM-2 con un TL si verifica in ADM3-P04 e, nell'ondata E, con un ritiro (ADM2-P05) |
| fase-2-ux-offline.md §5.4 (`TanksPage` di WP8, file congelati) | **per l'ondata E** | `TanksPage` passa a F6+ADM-2; `PublicWeighingPage` a F5; `SettingsPage` tocca solo E0 (import) |

---

## 13. Domande aperte e default
Da amministrazione-sian.md §7 e pagamenti §4.4. Nessuna blocca l'implementazione: ogni pacchetto usa il default indicato e lo rende configurabile dove possibile. Bloccano invece il **rilascio** quelle marcate.

| Domanda | Chi risponde | Pacchetto | Default in uso | Blocca il rilascio? |
|---|---|---|---|---|
| Origine dei 230–250 kg dell'ufficio | titolare, ufficio | ADM-1 | tetto di legge 350 kg; `self_use_cap_kg` per un margine | no |
| Una dichiarazione del cliente ("solo autoconsumo, ≤ 350 kg") tutela il frantoio? | ICQRF | ADM-1 | `exempt_declared` registrato ma senza effetto sul calcolo | no |
| Olive di una famiglia intestate a più componenti | ICQRF | ADM-1 | totale per CUAA | no |
| Tolleranze di misura | ICQRF | ADM-1, ADM-4 | nessuna; quattro occhi oltre il 2 % | no |
| Codici in uso (T0A o T1–T3) e codice dopo il TL | titolare, ufficio | F6+ADM-2, ADM-4 | T0A/T0B; T9 dopo il TL | no |
| L'olio si pesa o si misura in litri? | titolare | F6+ADM-2 | entrambi (F1) | no |
| Data del T0A con olive arrivate un giorno e molite un altro | ICQRF | ADM-4 | data di fine molitura, modificabile ±6 giorni con motivo | no |
| Fattura o documento commerciale per la molitura ai privati (art. 22 n. 4) | commercialista | WP-PAG+ADM-5 | entrambi ammessi; nessuna scelta automatica | no |
| Come regolarizzare uno scontrino non emesso | commercialista | WP-PAG+ADM-5 | incasso con "documento da emettere" e motivo; collegamento del documento emesso dopo; nessuna azione fiscale automatica | **sì**, per la procedura dell'ufficio |
| Collegamento con Fatture in Cloud | titolare | WP-PAG+ADM-5 | inserimento manuale; `source=fic_import` predisposto | no |
| Regime: impresa agricola o cooperativa art. 34 | titolare | WP-PAG+ADM-5 | `vat_regime` come attributo, nessun calcolo IVA | no |
| Numerazione delle sanzioni dal 2027 | commercialista | — | nessun impatto sul codice | no |
| Solleciti senza consenso (base contrattuale) | consulente privacy | WP-NOT | `reminder_requires_consent = false` | **sì**, informativa da aggiornare (P-6) |
| Token del portale separato dalla TV (D4) | titolare | F5 | contatori condivisi, rigenerazione dall'ufficio | no |
| Formato del lotto | titolare | ADM-3 | `L{yy}-{nnnn}` | no |
| Numerazione e copie del DDT di restituzione | commercialista | ADM-3 | per anno, due copie | no |
| Confezioni oltre 5 L | ICQRF | ADM-3 | 5 L, 25 L per la ristorazione, configurabili | no |
| Etichetta per l'olio restituito a un privato | ICQRF | ADM-3 | fuori perimetro | no |
| Addebito del confezionamento | titolare | ADM-3 | nessun addebito automatico | no |
| Tracciato S-AGE-ABAA-C3-11002, credenziali, codice dello stabilimento, canale | titolare, AGEA/SIAN | ADM-4 | adattatore `provisional_csv_v0`, inserimento sul portale | **sì**, per l'invio con file ufficiale |
| Codici vigenti dopo la guida v6; cooperazione applicativa | ICQRF, AGEA | ADM-4 | codici seminati con `verified=False` e avviso `code_unverified` | **sì**, prima di confermare righe reali |
| Nocciolino nel registro della sansa | ICQRF | ADM-6 | escluso dal SIAN | no |
| IVA e regime del nocciolino; condizioni 184-bis e Allegato X | commercialista, consulente ambientale | ADM-6 | prezzi IVA esclusa; `classification=unverified` con avviso | **sì**, per la vendita come combustibile |
| Vendita a credito del nocciolino | titolare | ADM-6 | solo pagamento contestuale | no |

---

## 14. Ordine, integrazione, definizione di fatto
- **Ondata E**:
  1. E0 (backend e frontend in parallelo), merge su `fase-2/integrazione`;
  2. ADM-1, F6+ADM-2, WP-PAG+ADM-5, F5, WP-NOT in parallelo (5 agenti), ognuno dal commit di E0;
  3. merge appena verdi, in qualsiasi ordine: le dipendenze passano dai segnaposto;
  4. **WP-INT-E** (`e2e-playwright`, `revisore`): suite completa e E2E **INT-E1** in `E2E/adm-journey-e.spec.js`: pesata → coda con guardia del fascicolo e motivo → molitura T0B in S1 → correzione con quattro occhi → consegna con molenda e ritiro parziale → incasso con documento commerciale → riconciliazione senza punti aperti → notifica staff della correzione → portale con olio in deposito.
- **Ondata F**:
  1. F0, merge;
  2. ADM-3, ADM-4, ADM-6 in parallelo (3 agenti);
  3. **WP-INT-F**: E2E **INT-F1** in `E2E/adm-journey-f.spec.js`: deposito → richiesta → TL con lotto → DDT → bozze T0B, TL, T9 nel registro → conferma → file → esito → riconciliazione SIAN pulita; vendita di nocciolino con documento.
- **Prima di ogni merge**, nel worktree del pacchetto: rebase, suite backend completa, vitest, E2E del pacchetto e suite E2E completa sul proprio stack, `/verifica`, `revisore`. Commit in Conventional Commits; niente push.
- **Definizione di fatto** (competitor §5.7, più):
  - ogni endpoint con la matrice dei ruoli e i codici d'errore del pacchetto;
  - nessun dato personale su endpoint pubblici, websocket, audit, localStorage, nomi di file;
  - decimali come stringhe, `timezone.localdate`, lock nell'ordine del §1.4, pubblicazioni in `on_commit`;
  - nessun valore SIAN modificabile fuori dalle vie del principio 3;
  - nessuna regola che leghi SIAN e documenti fiscali;
  - `git diff --name-only` dentro la riga del §11.
