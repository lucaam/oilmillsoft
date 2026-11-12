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
| Scale with alibi memory | `scale_device` | `scale:<scale number>:alibi:<alibi number>` |
| Scale without alibi | `scale_device` | `scale:<scale number>:<capture time>` |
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

`ignored` equals `duplicates + conflicts` and is kept for version 1 clients.

## Delivery guarantees on the device side

**Forklift daemon**
- It saves the file offset after every acknowledged batch, so after a crash it resumes from there and the backend recognises the resent lines as duplicates.
- A 4xx on a batch makes it resend the records one at a time. The ones refused are written to the dead-letter file, so they never block the stream.

**Scale reader**
- Weights the backend has not acknowledged stay in a local spool (`SCALE_SPOOL_PATH`, by default `/var/lib/oilmill/scale-spool.jsonl`, on the `scale_spool` volume).
- The spool is resent in order before every new weighing, and every 30 seconds.
- Weighings refused with a 4xx go to `scale-rejected.jsonl`.
