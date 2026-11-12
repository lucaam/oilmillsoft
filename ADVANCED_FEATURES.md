# Customer registry and weighing devices — reference

This document covers four areas:
- the rules the backend enforces on the customer registry;
- the lookup endpoints for provinces, communes, countries and addresses;
- how legacy fields are stored;
- how the weighing devices deliver their data.

The API uses session authentication with CSRF, so try the endpoints from the browser or from DRF's browsable API (`http://localhost:8010/api/v1/...`).

---

## 1. Tax ids and validation

`CustomerSerializer.validate()` checks every create and every partial update against the record **as it will be saved**: the stored values merged with the incoming ones.

### Rules that block a save (400, with the field)

| Customer | Codice fiscale (`tax_code`) | Partita IVA (`vat_number`) |
|---|---|---|
| Italian (`country_code` = IT or empty) | 16 characters (person) **or** 11 digits (company) | 11 digits |
| Foreign | letters and digits only | letters and digits only |

- **Names.**
  - A person needs `first_name` and `last_name`; `full_name` is rebuilt from them.
  - A company needs the business name in `full_name`. Editing the contact's first name does not overwrite it.
  - A record counts as a company when it has a P.IVA or an 11-digit CF.
- **Address.**
  - Required: either a street name with a number (or `street_snc`), or `address`.
  - The only exception is quick creation from the desk or the weighing area (`"quick_create": true`, accepted on creation only). The record is saved without an address and flagged as incomplete.
- **`customer_type`.** When it is not sent but a CF or a P.IVA is, it is set to 2 (company) with a P.IVA or a numeric CF, otherwise to 1 (person). A customer saved with neither, e.g. a quick creation, keeps it empty.
- **Re-validation.** Tax ids are checked again only when the CF, the P.IVA or the country changes, so an unrelated edit of an old record is not blocked.

### Problems reported, never blocking

`data_quality` reports these problems in every customer response:
- wrong checksums;
- a CF that does not match name and birth date (omocodia included);
- a missing address, phone or email;
- a phone or email in a bad format;
- missing names.

```json
"data_quality": {"needs_correction": true, "issues": ["invalid_vat_number", "missing_address"]}
```

The customers list can be filtered on these problems:
- `?needs_correction=true`;
- `?needs_correction=true&correction_code=missing_address`, for one kind of problem;
- `?needs_correction=false&correction_code=…`, for the records without that problem.

The customers page has quick filters for the same reports.

---

## 2. Lookup endpoints

| Endpoint | Access | Result |
|---|---|---|
| `GET /api/v1/istat/provinces/?search=` | public | `[{code, name, region}]`, filtered by code or name prefix |
| `GET /api/v1/istat/provinces/{code}/` | public | `{code, name, region}`, or 404 |
| `GET /api/v1/istat/communes/?search=&province=` | public | `[{code, name, province}]`, at most 50; accent-insensitive search |
| `GET /api/v1/istat/countries/?search=` | public | `[{code, name}]` with ISO 3166-1 alpha-2 codes |
| `GET /api/v1/address/suggestions/?q=` | authenticated | address suggestions matched to ISTAT communes |

How address suggestions work:
- The backend calls Nominatim (OpenStreetMap) only when the operator asks for suggestions in the form, and only for queries of at least 5 characters.
- It never calls Nominatim when a customer is saved.
- It gives up after 3 seconds and returns an empty list on any error.

The reference data come from `oilmill/istat_data.py`. The provinces include the ones created after 2009 (FM, MB, BT, SU, ...).

---

## 3. Legacy fields

- **Where they are kept.** `legacy_id`, `legacy_code`, `customer_type` and `customer_flag` are also copied into the `extra` JSON field.
- **Updates.** An update **merges** the incoming `extra` into the stored one, so legacy data is never lost on a later edit.
- **Queries.** `Customer.objects.filter(legacy_id=123)` and `Customer.objects.filter(extra__legacy_id=123)`.
- **Imports.** Legacy imports (Access, Excel, CSV) are in `services/ingestion`.
- **Unknown customer codes.** The device ingest does **not** create customers. A weighing with an unknown code arrives without a customer, and the office assigns it from the weighings page.

---

## 4. Weighing devices

### Scale reader (`socket-reader`)

The reader takes the scale's frames over TCP (`tcp_listen`/`tcp_connect`) or a serial port, as configured in Administration → Scale. It recognises the RALL (83 characters, gross + tare + alibi), PID (48) and READ (17) frames by their length.

- **One weighing per load.** The first stable weight above the zero band is captured. The next capture becomes possible only after the platform goes back below the band, so a load that stays on the platform produces exactly one weighing.
- **References.** Each weighing gets `scale:<scale number>:<capture time>`. The alibi number goes into `raw`.
- **Delivery.** Each weighing is first written to a local spool and then sent with ingest contract v2. If the backend is unreachable or the configuration is wrong, nothing is lost.
- **Access** (`tcp_listen` mode). `SCALE_ALLOWED_IPS` (`OILMILL_SCALE_ALLOWED_IPS` in `.env`) is a comma-separated list of the hosts allowed to connect, or `*` for any host.
  - **Empty in production:** the reader refuses every connection and logs an error. The scale port is published, so anyone on the network could otherwise send weights as the scale.
  - **Empty in development** (`OILMILL_DEBUG` on): any host is accepted, with a warning.

Contract, references and delivery guarantees are described in [docs/ingest-contract.md](docs/ingest-contract.md).

### Forklift (Extrim K54)

The `forklift-daemon` service of `services/ingestion` follows the K54 log. The field the log calls "netto" is the **gross** weight. The daemon sends gross weight and tare (0 = no tare) with a reference built from the event, saves its position after every acknowledged batch, and survives log rotation and backend outages.

### Heartbeat

Both devices call `POST /api/v1/devices/heartbeat/` every 5 minutes. The dashboard shows when each device was last seen.

---

## Customer fields

| Field | Type | Notes |
|---|---|---|
| `customer_number` | string | unique; letters, digits, `.`, `-`, `_` (max 32); the next free number is suggested |
| `full_name` | string | person's full name (rebuilt from the parts) or business name |
| `first_name`, `middle_name`, `last_name` | string | persons |
| `tax_code` | string | 16 characters (person) or 11 digits (company) for Italian customers |
| `vat_number` | string | 11 digits for Italian customers |
| `customer_type` | integer | 1 = person, 2 = company (derived from the CF/P.IVA when not sent; empty without either) |
| `province` | string | ISTAT province code |
| `country_code` | string | ISO 3166-1 alpha-2, default `IT` |
| `legacy_id`, `legacy_code`, `customer_flag` | — | legacy data, also kept in `extra` |
| `extra` | JSON | merged on update |
| `data_quality` | read-only | `{needs_correction, issues[]}` |

Dedupe and merge of customers, and the reconciled legacy import, are planned for Phase 2 (see [docs/ROADMAP.md](docs/ROADMAP.md)).
