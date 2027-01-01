# Architecture (Django-First MVP)

## Stack

- Backend: Django 5 + Django REST Framework + Channels + Celery
- Database: PostgreSQL
- Realtime bus: Redis (channels layer + celery broker)
- Frontend: React + Vite (office/tablet/public)
- Ingestion: Python service for ACCDB, Excel, Extrim K54 logs

## Core Domain (Sprint 1)

- Customer: canonical registry after dedupe
- QueueTicket: customer arrival and queue position
- MillingBatch: active milling lifecycle and operator status
- AuditEvent: immutable operational history

## Realtime

- Event `customer.created` is pushed via WebSocket channel `customers`.
- Tablet subscribes for new arrivals without polling.
- Public view consumes only masked queue payloads.

## Security Baseline

- Roles: Admin, Office, Mill Operator, Public
- Strict separation between internal API and public read-only API
- Mandatory audit writes on queue and milling transitions

## Integration Roadmap

- Extrim K54 parser worker + dead-letter queue
- Legacy ACCDB/Excel bootstrap with reconciliation dashboard
- SIAN adapter through outbox + retry worker (stub transport in MVP)

## Contratto offline

Contratto backend dell'outbox del client (Fase 2, WP1; specifica `docs/specs/fase-2-ux-offline.md` §3.4-§3.6). È **additivo**: senza i nuovi header e campi il comportamento è quello di prima. Codice: `oilmill/idempotency.py`, `oilmill/preconditions.py`, `services/queue.py`, `services/weighings.py`, `services/customers.py`, `services/audit.py`.

### Header
| Header | Direzione | Valore | Note |
|---|---|---|---|
| `Idempotency-Key` | richiesta | UUID v4 in forma canonica (`8-4-4-4-12`, minuscole o maiuscole) | Altro valore: 400 `idempotency_key_invalid`. Stessa chiave a ogni tentativo della stessa operazione. |
| `If-Match` | richiesta | `"7"`, `W/"7"` o `7` | Assente o `*`: nessuna precondizione. Altro: 400 `invalid_precondition`. |
| `X-Client-Queued-At` | richiesta | ISO 8601 con fuso | Solo per l'audit (`payload.client.queued_at`). Un valore non valido viene ignorato. |
| `X-Outbox-User` | richiesta | id dell'utente per cui l'operazione è stata messa in coda | Sugli endpoint con `Idempotency-Key`. Se non coincide con l'utente della sessione: 409 `outbox_user_mismatch`. |
| `ETag` | risposta | `"<version>"` | Su dettaglio (GET) e scritture di clienti, pesate e moliture. |
| `Idempotent-Replayed` | risposta | `true` | Solo sulle risposte ripetute da una chiave già usata. |
| `Date` | risposta | data HTTP | Offset dell'orologio del server. |

`CORS_ALLOW_HEADERS` include i quattro header di richiesta, `CORS_EXPOSE_HEADERS` i tre di risposta e quelli del PDF della ricevuta (F4): `X-Receipt-Number`, `X-Receipt-Campaign`, `X-Public-Token`, `X-Receipt-Pin`.

### Idempotenza
- **Endpoint con `Idempotency-Key`:**
  - `POST /queue-tickets/{id}/set-status/`, `POST /queue-tickets/enqueue-weighings/`, `POST /queue-tickets/enqueue-customer/`;
  - `PATCH` (e `PUT`) `/milling-batches/{id}/`;
  - `POST /weighings/manual/`, `POST /weighings/{id}/assign-customer/`, `POST /weighings/{id}/validate/`, `PATCH` (e `PUT`) `/weighings/{id}/`;
  - `POST /customers/`, `PATCH` (e `PUT`) `/customers/{id}/`;
  - `POST /notifications/customer/` (F8, risponde 202).
  
  Sugli altri endpoint l'header viene ignorato.
- **Ambito:** la chiave vale per utente. La stessa chiave di un altro utente è indipendente.
- **Stessa chiave, stessa richiesta** (metodo, path, `If-Match` e corpo JSON canonico): una sola mutazione. Le richieste successive ricevono lo stato memorizzato e la proiezione del corpo, con `Idempotent-Replayed: true`. Una richiesta concorrente con la stessa chiave aspetta il commit della prima e poi riceve la sua risposta.
- **Stessa chiave, richiesta diversa:** 422 `idempotency_key_reused`, nessuna mutazione.
- **Stati memorizzati:** 200, 201, 202, 204, 400, 404, 409, 410, 412, 422. Gli altri (401, 403, 408, 429, 5xx) annullano tutto, compresa la chiave: il client può ritentare con la stessa chiave. Il 202 è quello di `POST /notifications/customer/` (F8, avvisi accettati e messi in coda): un nuovo tentativo riceve lo stesso 202 e non invia nulla.
- **Difensivo:** 503 `idempotency_in_progress` con `Retry-After: 2` se la chiave esiste ma non ha un esito. In pratica non accade, perché chiave ed esito si scrivono nella stessa transazione. Non viene memorizzato e non è un conflitto: si ritenta con la stessa chiave.
- **Proiezioni memorizzate** (le risposte ripetute sono queste, il client rilegge comunque):
  - clienti: `{id, customer_number, version}`;
  - pesate: `{id, version, customer_id, is_validated, gross_kg, tare_kg, net_kg, box_count, occurred_at, queue_ticket_id}`, più `already_applied` per la validazione;
  - moliture: `{id, version, oil_liters, oil_kg, oil_yield_l_per_kg}`;
  - coda: il corpo intero (id, numeri, stati, kg, `event_id`);
  - errori: `detail`, `code` e gli extra del conflitto; i messaggi di validazione per campo, senza testo che ripeta un valore della richiesta.
- **Durata:** le chiavi si cancellano dopo `IDEMPOTENCY_TTL_HOURS` (72 h, `OILMILL_IDEMPOTENCY_TTL_HOURS`), più dell'outbox (48 h). Lo fa il task giornaliero `oilmill.tasks.purge_idempotency_keys` alle 4:00.
- **Effetti collaterali:** websocket e push partono dopo il commit, una volta sola. Una risposta ripetuta non pubblica nulla.
- **Utente dell'outbox:** con `X-Outbox-User`, se la sessione è di un altro utente (per esempio dopo un login in un'altra scheda) o il valore non è un id, la risposta è 409 `outbox_user_mismatch`. Arriva prima della chiave e di qualsiasi scrittura, e non viene memorizzata: l'utente giusto potrà inviarla con la stessa chiave. Il controllo segue autenticazione e permessi, quindi una sessione scaduta dà sempre 403. Senza l'header non cambia nulla.

### Versioni e precondizioni
- `version` (intero, sola lettura) su `Customer`, `Weighing` e `MillingBatch`, quindi anche in `customer` e `batch` dentro i ticket della coda. Parte da 1 e cresce a ogni salvataggio. Una pesata esce da una partita rimossa con una versione nuova.
- L'incremento lo fa il database (`version = version + 1`), che poi viene riletto nella stessa transazione. Due salvataggi concorrenti della stessa riga, anche senza lock, ottengono numeri diversi. Nell'admin di Django `version` è in sola lettura.
- `If-Match` errato: **412** `{"detail", "code": "version_mismatch", "current_version"}`. Nessuna scrittura e nessun evento di audit.
- Il confronto avviene sulla riga bloccata. **I rifiuti di dominio vengono prima della versione**, così il client sa perché:
  - `assign-customer`: 409 `weighing_validated` o `weighing_in_partita`, poi 412;
  - `validate`: una pesata già validata dà 200 `already_applied: true`, qualunque sia la versione;
  - `PATCH /milling-batches/{id}/`: 409 `not_editable`, poi 412;
  - `PATCH /customers/{id}/` e `PATCH /weighings/{id}/`: subito 412.
- Una modifica cliente che non cambia nulla non crea una versione nuova e non scrive audit.

### Errori
Forma: `{"detail": "<messaggio it>", "code": "<snake_case>", ...extra}`. Il client traduce `code` (`offline.codes.<code>`). Fanno eccezione gli errori di validazione dei serializer: hanno la forma DRF `{"<campo>": ["<messaggio>"]}`, senza `code`. Vanno trattati come 400 generici.

| Endpoint | Codici |
|---|---|
| `POST /queue-tickets/{id}/set-status/` | 200 `already_applied: true` · 409 `stale_status` (+`current_status`, `updated_at`; + `batch_id`, `batch_version` su un completamento), `transition_not_allowed` (+`current_status`), `capacity_full` (+`milling_capacity`), `has_oil` (+`current_status`; su un completamento anche `batch_id`, `batch_version`), `charges_closed` (+`current_status`: da molitura a coda, anche con l'undo, con gli addebiti di F3 chiusi) · 400 `invalid_status`, `invalid_expect_status`, `occurred_at_invalid`, `occurred_at_out_of_range`, `occurred_at_before_start` (+`started_at`), `invalid_oil` · 404 `not_found` |
| `POST /queue-tickets/enqueue-weighings/` | 409 `already_enqueued` (+`queue_ticket_id`, `queue_number`, `current_status`) · 400 `nothing_to_enqueue`, `invalid_weighing_ids` (+`weighing_ids` se di un altro cliente), `mixed_groups` (+`groups`), `invalid_group`, `customer_required`, `invalid_partita` · 404 `not_found` |
| `POST /queue-tickets/enqueue-customer/` | 400 `customer_required`, `invalid_kg` · 404 `not_found` |
| `PATCH /milling-batches/{id}/` | 412 `version_mismatch` · 409 `not_editable` (+`current_status`) · 400 `invalid_oil`, `invalid_notes`, `invalid_precondition` · 404 `not_found` |
| `POST /weighings/{id}/assign-customer/` | 412 · 409 `weighing_validated`, `charges_closed` (+`queue_ticket_id`), `weighing_in_partita` (+`queue_ticket_id`) · 400 `customer_required` · 404 `not_found` |
| `POST /weighings/{id}/validate/` | 200 `already_applied: true` · 412 · 400 `customer_required` |
| `PATCH /weighings/{id}/` | 412 · 409 `not_editable` (partita in molitura), `charges_closed` (+`queue_ticket_id`: peso o prezzo applicato di una pesata in una partita con addebiti chiusi), `weighing_validated` (cambio di cliente di una pesata validata) · 403 `validated_weighing_admins_only` · 400 `invalid_weights` |
| `POST /weighings/{id}/invalidate/`, `DELETE /weighings/{id}/` | 403 `forbidden`, `validation_window_expired` (invalidazione), `validated_weighing_admins_only` (eliminazione) · 409 `not_editable`, `charges_closed`, `partita_has_charges`, `partita_has_notices` (+`queue_ticket_id`: l'ultima pesata di una partita con righe di addebito o avvisi non la svuota) |
| `PATCH /customers/{id}/` | 412 `version_mismatch` · 400 validazione (forma DRF) |
| Altri della coda | `not_removable`, `has_oil` (rimozione); `already_undone`, `not_undoable`, `stale_status`, `not_found` (undo); `already_advanced`, `stale_status` (+`completed_id`), 400 `invalid_expected_completed_id` (avanza coda); `charges_closed` (`PATCH /queue-tickets/{id}/` di kg o cliente con gli addebiti chiusi) |

### Coda
- **`set-status`.** Richiesta `{status, expect_status?, occurred_at?, oil_kg? | oil_liters?}`. Risposta `{status, ticket_id, event_id, already_applied}`.
  - `expect_status` è lo stato visto dal client. Se il ticket è in un altro stato si ottiene 409 `stale_status`.
  - Se il ticket è già nello stato richiesto la risposta è 200 `already_applied: true` ed `event_id: null`, senza scritture né audit.
  - Fa eccezione il completamento con un olio diverso da quello registrato: 409 `has_oil`. Se la partita è stata completata senza olio: 409 `stale_status`. In entrambi i casi l'olio si corregge con `PATCH /milling-batches/{batch_id}/` e `If-Match: "<batch_version>"`.
  - `occurred_at` è l'inizio della molitura (→ `milling`) o la fine (→ `completed`, mai prima dell'inizio). Formato ISO 8601 con fuso, da `OFFLINE_MAX_AGE_HOURS` fa (48 h, variabile `OILMILL_OFFLINE_MAX_AGE_HOURS`, quanto l'outbox conserva un'operazione) a 2 minuti avanti. Finisce nel payload di audit (`occurred_at`, `null` se assente). `IDEMPOTENCY_TTL_HOURS` deve superare questa durata, altrimenti l'avvio fallisce.
  - L'undo continua a rispondere 409 `stale_status` con il messaggio di prima.
- **`advance-queue`.** Richiesta `{expected_completed_id?, oil_kg? | oil_liters?}`. `expected_completed_id` è la molitura che il client si aspetta di completare: con un id, se se ne completerebbe un'altra (o nessuna) si ottiene 409 `already_advanced`; con `null` il client non si aspetta di completare nulla, e se c'è una molitura da completare si ottiene 409 `stale_status` (+`completed_id`) senza scritture. Se la chiave manca non c'è controllo (client vecchi); la UI la manda sempre.
- **`GET /queue-tickets/transitions/`** (operatori della coda) restituisce `{transitions: {<stato>: [<stati successivi>]}, removable: [<stati>]}` da `services.queue.TRANSITIONS` e `REMOVABLE`. Le transizioni per ticket restano in `allowed_transitions`, che esclude collected → completed se esiste una consegna.
- **`GET /queue-tickets/suggestions/`.** Ogni suggerimento ha `weighing_ids`: tutte le sue pesate, in ordine di id, da rimandare così a `enqueue-weighings`. `weighing_id`, la prima pesata, resta per i client più vecchi.
- **`enqueue-weighings`.** Richiesta `{customer_id, weighing_ids?, is_organic?, certification?, certification_name?}`. La decisione si prende sotto i lock di riga delle pesate: una richiesta concorrente aspetta il commit dell'altra e ne vede il risultato.
  - **Con `weighing_ids`** (il client offline li manda sempre): da 1 a 500 id interi distinti, altrimenti 400 `invalid_weighing_ids`. Contano solo quegli id; le chiavi di gruppo del corpo sono ignorate.
    - Id di un altro cliente: 400 `invalid_weighing_ids` con quegli id. Un id che non esiste più conta come non libero.
    - Almeno una pesata libera e accodabile (validata o manuale): le libere accodabili diventano una partita (201, `weighing_ids` dice quali). Quelle già in una partita o non più accodabili (invalidate, eliminate) sono ignorate.
    - Nessuna libera: se **tutte** sono nella stessa partita, 409 `already_enqueued` con quella partita, in qualunque stato sia. Altrimenti 400 `nothing_to_enqueue`: per esempio una pesata invalidata, o pesate in partite diverse. Non si risponde mai con un'altra partita del cliente.
  - **Senza `weighing_ids`** (comportamento di prima): le pesate validate libere del cliente, del gruppo indicato. Se non ce ne sono, 409 `already_enqueued` con la partita non ancora molita (`registered`, `accepted`, `queued`) che le contiene, altrimenti 400 `nothing_to_enqueue`.
  - In entrambi i casi, pesate libere di provenienze diverse danno 400 `mixed_groups` con i `groups`.

### Pesate
- `GET /weighings/?occurred_after=&occurred_before=`: periodo su `occurred_at`. `occurred_after` è incluso, `occurred_before` escluso. Formato ISO 8601; senza fuso vale Europe/Rome. Un valore non valido dà 400.
- `POST /weighings/manual/`: `occurred_at` è l'ora della pesata inviata dal client. La pesata nasce con `version: 1`, con il prezzo già nell'INSERT.

### Audit
Gli eventi scritti durante una richiesta con `Idempotency-Key` o `X-Client-Queued-At` hanno `payload.client = {"queued_at": "<ISO>", "op": "<chiave>"}`, con le sole chiavi valide. Non contiene mai testo libero né dati personali.

Clienti: un solo evento per modifica, scritto da `services.customers` (o dall'admin) con l'attore passato esplicitamente:
- `customer.created` con `{customer_id, customer_number, version}`;
- `customer.updated` con anche `fields`, i nomi dei campi cambiati, mai i valori.

Il signal post_save del cliente pubblica solo l'evento websocket.

### Eventi websocket (gruppo `operations`)
Contengono solo id, numeri e stati, con `actor_id` per non mostrare il toast a chi ha agito. Le pagine che ascoltano `queue.*` rileggono i dati.

| Evento | Quando | Campi |
|---|---|---|
| `queue.created` / `queue.updated` | Ogni salvataggio del ticket (signal): transizioni, accodamento, undo di una rimozione | `id`, `customer_number`, `queue_number`, `status`, `updated_at`, `actor_id` |
| `queue.updated` (nuovo) | Olio registrato o corretto (`PATCH /milling-batches/{id}/`, `services.queue.record_oil`) | `id` (ticket), `queue_number`, `status`, `updated_at`, `batch_id`, `actor_id` |
| `queue.removed` (nuovo) | Partita rimossa (`remove`, `DELETE`, undo di un accodamento, ultima pesata invalidata o eliminata) | `id`, `queue_number`, `weighing_ids`, `actor_id` |

`weighing.created` e `weighing.updated` portano `net_kg` come stringa decimale con 3 decimali (`"412.500"`, `public_payloads.decimal_text`), anche nell'audit che il signal scrive. `NotificationProvider.jsx` la formatta con `formatKg` di `src/lib/format.js`. Gli eventi di audit scritti prima hanno ancora un numero JSON: chi li legge accetta entrambi.

### Payload pubblici
Le quantità degli endpoint anonimi sono stringhe decimali quantizzate come le colonne, non numeri JSON (`public_payloads.decimal_text`):
- `GET /public-queue/`: `olives_kg` e `oil_liters` hanno 2 decimali (`"410.50"`, `"52.40"`). Senza molitura `oil_liters` vale `"0.00"`.
- `GET /public/links/{token}/`: `weighing.net_kg` e `weighing.tare_kg` hanno 3 decimali (`"410.500"`). Una pesata senza tara mostra `"0.000"`, come prima.

Le pagine pubbliche li leggono con `toNumber` di `src/lib/format.js`, che accetta anche le stringhe.

### Differenze rispetto alla specifica
- L'impronta della chiave include anche `If-Match`: stessa chiave con un'altra versione dà 422, non la ripetizione del 412.
- La proiezione delle moliture include anche `oil_kg` (F1).
- `assign-customer` controlla la versione dopo i rifiuti di dominio (409), come `validate` con `already_applied`.
- Nuovi codici oltre a quelli elencati in §3.5: `already_enqueued` (+`current_status`), `not_editable` anche per le pesate in una partita in molitura, `occurred_at_invalid` (formato o fuso mancante, distinto da `occurred_at_out_of_range`), e i codici dei 400 (`invalid_status`, `invalid_expect_status`, `invalid_oil`, `invalid_kg`, `invalid_group`, `customer_required`, `nothing_to_enqueue`, `mixed_groups`, `invalid_partita`, `invalid_weights`, `invalid_notes`, `invalid_weighing_ids`). Inoltre `idempotency_in_progress` (503), `forbidden` e `validation_window_expired`.
- La finestra di `occurred_at` è di 48 ore e configurabile (`OILMILL_OFFLINE_MAX_AGE_HOURS`), non 12 ore come in §3.5: coincide con la durata dell'outbox, così un nuovo tentativo dopo una lunga interruzione non va perso.
- `enqueue-weighings` accetta `weighing_ids` (dopo la review). Con gli id, `already_enqueued` richiede che tutte le pesate indicate siano nella stessa partita.
- Il completamento ripetuto con un olio diverso non è `already_applied` ma un conflitto (`has_oil` o `stale_status`, con `batch_id` e `batch_version`): l'olio dell'altro dispositivo non viene perso e non viene sovrascritto.
