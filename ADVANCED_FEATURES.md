# Advanced Customer Management Features

## Overview

This document describes three advanced features added to the customer management system:

1. **CF/P.IVA Cross-Validation** - Intelligent tax code validation
2. **ISTAT Lookup Endpoints** - Province and country autocomplete
3. **Automatic Legacy Field Mapping** - Seamless data import from legacy systems

---

## 1. CF/P.IVA Cross-Validation

### Purpose
Ensure logical consistency between Codice Fiscale (CF) and Partita IVA (P.IVA) based on customer type (individual vs business).

### Rules

- **Codice Fiscale (CF)**
  - 16 alphanumeric characters
  - Indicates: Persona Fisica (individual)
  - Format: Standard Italian tax ID

- **Partita IVA (P.IVA)**
  - 11 numeric digits
  - Indicates: Azienda (company/business)
  - Format: Italian business tax ID

- **Both can coexist** for organizations with dual tax status
- **Automatic customer_type detection**: If both are provided, `customer_type` is set to:
  - `1` = Persona Fisica (CF)
  - `2` = Azienda (P.IVA)

### Validation Logic

```python
# In CustomerSerializer.validate()
if tax_code and vat_number:
    is_person = is_italian_person(tax_code)  # len == 16
    is_company = is_italian_company(vat_number)  # len == 11 digits
    
    # Both must be correctly formatted if both provided
    if not is_person or not is_company:
        raise ValidationError("CF must be 16 chars, P.IVA must be 11 digits")
    
    # Auto-detect type
    data["customer_type"] = 2 if is_company else 1
```

### Example Requests

```bash
# Valid: Individual
curl -X POST http://localhost:8010/api/v1/customers/ \
  -H "Content-Type: application/json" \
  -d '{
    "customer_number": "IND001",
    "full_name": "Mario Rossi",
    "tax_code": "RSSMRA80A01H501X",
    "phone": "+39123456789"
  }'

# Valid: Company
curl -X POST http://localhost:8010/api/v1/customers/ \
  -H "Content-Type: application/json" \
  -d '{
    "customer_number": "BIZ001",
    "full_name": "Acme Inc.",
    "vat_number": "12345678901",
    "phone": "+39123456789"
  }'

# Valid: Dual status
curl -X POST http://localhost:8010/api/v1/customers/ \
  -H "Content-Type: application/json" \
  -d '{
    "customer_number": "DUAL001",
    "full_name": "Marco Bianchi S.p.A.",
    "tax_code": "BNCMRC75B10H501Z",
    "vat_number": "98765432109",
    "phone": "+39123456789"
  }'
```

---

## 2. ISTAT Lookup Endpoints

### Purpose
Provide Italian administrative location data (provinces, communes, countries) for form autocomplete and validation.

### Endpoints

#### GET /api/v1/istat/provinces/
List all Italian provinces with optional search filter.

**Parameters:**
- `search` (optional): Filter by province code or name (case-insensitive)

**Response:**
```json
[
  {
    "code": "BR",
    "name": "Brindisi",
    "region": "Puglia"
  },
  {
    "code": "BA",
    "name": "Bari",
    "region": "Puglia"
  }
]
```

**Examples:**
```bash
# All provinces
curl http://localhost:8010/api/v1/istat/provinces/

# Filter by code
curl "http://localhost:8010/api/v1/istat/provinces/?search=BR"

# Filter by name
curl "http://localhost:8010/api/v1/istat/provinces/?search=Brindisi"
```

#### GET /api/v1/istat/provinces/{code}/
Get details about a specific province.

**Response:**
```json
{
  "code": "BR",
  "name": "Brindisi",
  "region": "Puglia"
}
```

#### GET /api/v1/istat/countries/
List all countries with ISO 3166-1 alpha-2 codes.

**Parameters:**
- `search` (optional): Filter by code or country name

**Response:**
```json
[
  {
    "code": "IT",
    "name": "Italia"
  },
  {
    "code": "CH",
    "name": "Svizzera"
  }
]
```

### Frontend Integration

The frontend imports `istat.js` which provides helper functions:

```javascript
import { fetchProvinces, fetchCountries, fetchProvinceDetail } from "./istat.js";

// Fetch all provinces
const provinces = await fetchProvinces();

// Fetch with search filter
const br_provinces = await fetchProvinces("BR");

// Fetch specific province details
const province_detail = await fetchProvinceDetail("BR");

// Fetch countries
const countries = await fetchCountries();
```

### Form Autocomplete Example

The office console form uses HTML5 `<datalist>` for province and country autocomplete:

```html
<input list="province-list" />
<datalist id="province-list">
  {provinces.map(p => <option value={p.code}>{p.name}</option>)}
</datalist>
```

---

## 3. Automatic Legacy Field Mapping

### Purpose
Automatically populate the `extra` JSON field with legacy customer data from TB1 system, enabling seamless data import.

### Legacy Fields Supported

- `legacy_id`: Original TB1 customer ID
- `legacy_code`: Original TB1 customer code
- `customer_type`: Customer classification (1=individual, 2=company)
- `customer_flag`: Custom flags/tags from legacy system

### Auto-Population Logic

When a customer is created/updated, the serializer automatically captures legacy data:

```python
# In CustomerSerializer.validate()
extra = data.get("extra", {}) or {}

if data.get("legacy_id"):
    extra["legacy_id"] = data["legacy_id"]
if data.get("legacy_code"):
    extra["legacy_code"] = data["legacy_code"]
if data.get("customer_type"):
    extra["customer_type"] = data["customer_type"]
if data.get("customer_flag"):
    extra["customer_flag"] = data["customer_flag"]

data["extra"] = extra
```

### Ingestion Integration

The ingestion service (`WeighingIngestView`) can now leverage the `extra` field:

```python
# When creating/updating customers, legacy data is automatically stored in extra
customer = Customer.objects.create(
    legacy_id=123,
    legacy_code=456,
    extra={
        "legacy_id": 123,
        "legacy_code": 456,
        "customer_type": 2,
        "customer_flag": "premium"
    }
)

# Query customers by legacy data
Customer.objects.filter(legacy_id=123)
Customer.objects.filter(extra__legacy_id=123)  # JSONField lookup
```

### Example Request with Legacy Data

```bash
curl -X POST http://localhost:8010/api/v1/customers/ \
  -H "Content-Type: application/json" \
  -d '{
    "customer_number": "C001",
    "full_name": "Migrated Customer",
    "legacy_id": 5432,
    "legacy_code": 7890,
    "customer_type": 1,
    "customer_flag": "migrated_2025",
    "phone": "+39123456789"
  }'
```

Response includes the populated `extra` field:
```json
{
  "id": 42,
  "customer_number": "C001",
  "full_name": "Migrated Customer",
  "legacy_id": 5432,
  "legacy_code": 7890,
  "customer_type": 1,
  "customer_flag": "migrated_2025",
  "extra": {
    "legacy_id": 5432,
    "legacy_code": 7890,
    "customer_type": 1,
    "customer_flag": "migrated_2025"
  },
  ...
}
```

---

## Continuous Weighing Device Integration

### Socket Reader Service

A new `socket-reader` service listens for continuous data from digital scales:

**Port:** 9001 (configurable via `SCALE_PORT`)

**Data Format:**
```
<weight> kg;<tare> kg;<customer_code>[;<customer_name>]\r\n\r\n
```

**Example:**
```
90.5 kg;10.0 kg;C001;John Doe\r\n\r\n
```

**Features:**
- Automatic duplicate detection
- Error recovery with logging
- Sends data to `/api/v1/weighings/ingest/` endpoint
- Parses weight/tare with multiple unit support (kg, g, lbs)

**Docker Integration:**
```yaml
socket-reader:
  build: ./apps/backend
  ports:
    - "9001:9001"
  environment:
    SCALE_HOST: 0.0.0.0
    SCALE_PORT: 9001
    BACKEND_URL: http://backend:8000/api/v1
```

---

## Testing the Features

### Test CF/P.IVA Validation

```bash
# Test valid CF
curl -X POST http://localhost:8010/api/v1/customers/ \
  -H "Content-Type: application/json" \
  -d '{"customer_number":"T1","full_name":"Test","tax_code":"RSSMRA80A01H501X"}'

# Test invalid CF (too short)
curl -X POST http://localhost:8010/api/v1/customers/ \
  -H "Content-Type: application/json" \
  -d '{"customer_number":"T2","full_name":"Test","tax_code":"SHORT"}'
# → 400 Bad Request: Codice fiscale non valido: servono 16 caratteri.
```

### Test ISTAT Lookup

```bash
# Search provinces
curl "http://localhost:8010/api/v1/istat/provinces/?search=BR" | python -m json.tool

# List all countries
curl http://localhost:8010/api/v1/istat/countries/ | python -m json.tool
```

### Test Frontend Autocomplete

Open the office console at `http://localhost:5173`, navigate to "Nuovo Cliente", and start typing in the Provincia field. You should see province suggestions appear.

---

## Data Model

### Customer Fields Summary

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| customer_number | String | ✓ | Unique identifier |
| full_name | String | ✓ | Customer name or business name |
| tax_code | String | CF only if person | 16 characters |
| vat_number | String | P.IVA only if company | 11 digits |
| legacy_id | Integer | Optional | TB1 customer ID |
| legacy_code | Integer | Optional | TB1 customer code |
| customer_type | Integer | Optional | Auto-detected: 1=person, 2=company |
| customer_flag | String | Optional | Custom tags |
| province | String | Optional | 2-3 char ISTAT code |
| country_code | String | Default "IT" | ISO 3166-1 alpha-2 |
| extra | JSON | Auto-populated | Legacy field storage |

---

## Future Enhancements

1. **Commune Lookup**: Complete ISTAT commune (comune) database integration
2. **Batch Import**: CSV/Excel import with auto-validation
3. **Legacy System Sync**: Real-time sync with TB1 database
4. **Address Validation**: Google Maps or Nominatim integration for address validation
5. **Multi-language Support**: Localization for form labels and error messages
