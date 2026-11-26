# Ingest contract v2: weighings from field devices

`POST /api/v1/weighings/ingest/` receives weighings from the scale reader (`socket-reader`), the Extrim K54 forklift daemon (`services/ingestion`) and the import scripts.

**Authentication**
- Devices send `Authorization: Device <key>`. Keys come from `OILMILL_SCALE_DEVICE_TOKEN` and `OILMILL_FORKLIFT_DEVICE_TOKEN` (see [ENV_CONFIG.md](../ENV_CONFIG.md)).
- Each device may write only its own `source` values. A staff session may send other sources; the device sources are reserved.

## Request

```json
{"records": [{
  "source": "forklift.log",
  "source_ref": "k54:3f1c…",
  "occurred_at": "2026-11-12T09:15:02+01:00",
  "customer_code": "12345",
  "gross_kg": "412.500",
  "tare_kg": "22.000",
  "net_kg": null,
  "box_count": null,
  "movement_type": 1,
  "raw": {"line": "…"}
}]}
```

**Weights.** Kilograms are decimal strings or numbers, rounded to the gram. `gross_kg` (gross weight) is required. The tare is taken from the first rule that applies:
1. `tare_kg` when present, including `0`, which means "no tare" (the K54 sends 0 when it measured none);
2. otherwise `gross_kg - net_kg` when `net_kg` is present;
3. otherwise `box_count` crates times the crate tare (scale settings);
4. otherwise the number of crates is derived from the gross weight: `ceil(gross / single-crate limit)`.

If both `tare_kg` and `net_kg` are present they must agree (`gross - tare = net`), otherwise the whole batch is rejected with 400.

**Version 1** sent only `net_kg`, which carried the gross weight (the K54 field called "netto"), plus an optional `tare_kg`. It is still accepted with that meaning.

**References.** `source_ref` identifies the event at its producer and is unique per `source` in the database. Devices must always send it.

| Producer | `source` | `source_ref` |
|---|---|---|
| Extrim K54 live log and backup file | `forklift.log` | `k54:` + hash of time, gross, tare and customer code. The same in the log, the backup and any re-import, and it survives log rotation |
| Scale reader | `scale_device` | `scale:<scale number>:<capture time>`. The alibi number only goes into `raw`: in RALL frames it is the last stored record, the same for consecutive loads |
| LAVORO workbook | `excel.lavoro` | `xlsx:<file hash>:row:<row>`. The weights are net, so it sends `tare_kg = 0` |
| Pesate CSV | `csv.pesate` | `csv:<file hash>:line:<line>`. Net weights, `tare_kg = 0` |

## Response

HTTP 201 when at least one record was created, otherwise 200.

```json
{"contract": 2, "created": 1, "duplicates": 1, "conflicts": 0, "ignored": 1,
 "results": [{"index": 0, "source_ref": "k54:…", "status": "created", "id": 812},
             {"index": 1, "source_ref": "k54:…", "status": "duplicate", "id": 790}]}
```

Each record gets one status:
- `created`: the record is new.
- `duplicate`: the same reference with the same data. This is a retry and can be sent again safely.
- `conflict`: the same reference with different data. The stored weighing is not modified, and the backend writes an audit event (`weighing.ingest_conflict`) for the office.
- `invalid`: the database refused the record. It is logged by the backend; resending it changes nothing.

`ignored` equals `duplicates + conflicts + invalid` and is kept for version 1 clients.

**How producers treat errors.** Only 400 and 422 mean that a record is wrong. In that case the producer resends the batch one record at a time, and only the refused ones go to the dead-letter file. Every other answer keeps the records and retries them later: 401 or 403 (a rotated or deactivated token), 404 (a wrong `BACKEND_URL`), 5xx, timeouts.

**Known limits of the references**
- K54: two weighings in the same second with the same weights and customer would be one event. In the autumn change-over hour (local times repeat) this becomes possible in principle. A single forklift cannot produce two loads in the same second.
- Excel/CSV: the hash covers the whole file, so a file that is saved again or corrected is imported as new. Import a file once and make corrections from the office.
- Before the contract v2 the forklift daemon used offset-based references. If a backup is imported over that history, `python manage.py weighing_duplicates --resolve` removes the copies of the same event (never validated or queued ones).

## Delivery guarantees on the device side

**Forklift daemon**
- It saves the file offset after every acknowledged batch, so after a crash it resumes from there and the backend recognises the resent lines as duplicates.
- A 400 or 422 on a batch makes it resend the records one at a time. The ones refused are written to the dead-letter file, so they never block the stream.

**Scale reader**
- Every captured weight is first written to a local spool (`SCALE_SPOOL_PATH`, by default `/var/lib/oilmill/scale-spool.jsonl`, on the `scale_spool` volume). Writes use `fsync`, and an unreadable line is moved to `.corrupt` so it does not block the rest.
- A dedicated thread sends the spool in order, in chunks of 50: right after each new weighing, and every 30 seconds. It holds no lock while it waits for the backend, so reading from the scale never stops.
- Weighings refused with 400 or 422 go to `scale-rejected.jsonl`.

## Temperature probes of the millings (wave G, WG-Q)

The probes of the "a freddo" (docs/specs/parere-ondata-g.md §1.2) authenticate with `Authorization: Device <OILMILL_TEMPERATURE_DEVICE_TOKEN>`: a token with the scope `temperature` only (a session user, or the scale's and forklift's tokens, are refused with 401 or 403). They send:

```
POST /api/v1/quality/temperature-readings/ingest/
{"readings": [{"source_ref": "probe-1/000123", "line": "L1", "point": "malaxer_paste",
               "measured_at": "2026-11-25T10:31:00+01:00", "celsius": "24.6", "probe_ref": "PT100-1"}]}
```

- `point`: `malaxer_paste`, `decanter_inlet`, `press`, `process_water`; `celsius` one decimal, from −5.0 to 60.0 (otherwise the record is `invalid` with `invalid_value`); `measured_at` not in the future (two minutes of clock skew); `milling_batch_id` optional: without it the reading goes to the only milling running on the line at that instant.
- `(source, source_ref)` is idempotent: the same reference again is a `duplicate`, with other values a `conflict`; at most 500 records per request.
- The answer is `201` when something was created, else `200`: `{created, duplicates, conflicts, invalid, results: [{index, source_ref, status, id?, code?, field?}]}`. A reading is never edited: the office voids a wrong one with a reason, and the eligibility of its milling is recomputed.
