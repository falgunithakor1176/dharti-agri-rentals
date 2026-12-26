# Module 02A — Villages, Farmers & Fields (Low-Level Design & DB Schema)

**Status:** Approved & Implemented (Backend Only)  
**Migration:** [004_villages_farmers_fields.sql](../../backend/migrations/004_villages_farmers_fields.sql) *(migrations `001`–`003` untouched)*  
**Related HLD:** [02a-villages-farmers-fields-hld.md](02a-villages-farmers-fields-hld.md)

---

## 1. ER Diagram (Module 01 Auth + Module 02A Master Data)

```mermaid
erDiagram
  users |o--o| farmers : "optional_1_to_1_login"
  villages ||--o{ farmers : "home_village"
  farmers ||--o{ fields : "owns"
  villages ||--o{ fields : "plot_village"
  users |o--o{ master_data_audit_logs : "actor_user_id"

  villages {
    BIGINT id PK
    TEXT name
    TEXT block_name
    TEXT district
    TEXT state
    NUMERIC acre_per_bigha
    TEXT bigha_label
    NUMERIC latitude
    NUMERIC longitude
    TEXT location_note
    BOOLEAN is_active
    TIMESTAMPTZ deactivated_at
  }

  farmers {
    BIGINT id PK
    BIGINT user_id FK, UK
    BIGINT village_id FK
    TEXT full_name
    VARCHAR phone
    TEXT phone_owner_note
    VARCHAR preferred_language
    BOOLEAN duplicate_acknowledged
    BOOLEAN is_active
    TIMESTAMPTZ deactivated_at
  }

  fields {
    BIGINT id PK
    BIGINT farmer_id FK
    BIGINT village_id FK
    TEXT field_name
    NUMERIC area_value
    VARCHAR area_unit
    NUMERIC acre_per_bigha_used
    NUMERIC area_acres
    TEXT landmark
    TEXT soil_type
    NUMERIC latitude
    NUMERIC longitude
    NUMERIC location_accuracy_m
    VARCHAR location_source
    TIMESTAMPTZ location_captured_at
    BOOLEAN is_active
    TIMESTAMPTZ deactivated_at
  }

  master_data_audit_logs {
    BIGINT id PK
    VARCHAR entity_type
    BIGINT entity_id
    VARCHAR action
    BIGINT actor_user_id FK
    TEXT reason
    JSONB changes
    TIMESTAMPTZ created_at
  }
```

---

## 2. Database Constraints & Indexes Summary

- **Uniqueness:**
  - `uq_villages_name_block_district` — unique `(lower(btrim(name)), lower(btrim(block_name)), lower(btrim(district)))`.
  - `uq_farmers_user_id` — partial unique `(user_id) WHERE user_id IS NOT NULL` (`1:0..1` link).
  - `uq_fields_farmer_name_active` — partial unique `(farmer_id, lower(btrim(field_name))) WHERE is_active`.
- **Checks:**
  - `is_active = (deactivated_at IS NULL)` on `villages`, `farmers`, `fields`.
  - `farmers.phone ~ '^\+[1-9][0-9]{9,14}$'` (**non-unique** for shared family contacts).
  - `villages.acre_per_bigha > 0` (when non-null); `fields.area_value > 0`; `fields.acre_per_bigha_used > 0` (when non-null).
  - Area snapshot rule: `(area_unit = 'BIGHA' AND acre_per_bigha_used IS NOT NULL) OR (area_unit = 'ACRE' AND acre_per_bigha_used IS NULL)`.
  - Generated column: `area_acres = CASE WHEN area_unit = 'BIGHA' THEN round(area_value * acre_per_bigha_used, 3) ELSE round(area_value, 3) END` (`STORED`).
  - GPS range (`-90..90`, `-180..180`), pair consistency `(latitude IS NULL) = (longitude IS NULL)`, and metadata consistency (`location_source` required when coords present; all metadata null when coords null).
  - Append-only trigger on `master_data_audit_logs` reusing `prevent_row_modification()`.
- **Indexes:**
  - `villages`: `idx_villages_name_trgm` (GIN), `idx_villages_active_id (is_active, id)`.
  - `farmers`: `idx_farmers_phone (phone)`, `idx_farmers_full_name_trgm` (GIN), `idx_farmers_village_active_id (village_id, is_active, id)`, `idx_farmers_active_id (is_active, id)`.
  - `fields`: `idx_fields_farmer_active_id (farmer_id, is_active, id)`, `idx_fields_village_id (village_id)`, partial `idx_fields_mapped_village (village_id, id) WHERE is_active = true AND latitude IS NOT NULL`.
  - `master_data_audit_logs`: `idx_md_audit_entity_created (entity_type, entity_id, created_at DESC)`.

---

## 3. API Endpoint Inventory

| Module | Method & Path | Access | Notes |
|---|---|---|---|
| **Villages** | `GET /api/villages/map-summary` | `OWNER`, `MANAGER` | Independent CTEs prevent fan-out duplicate counts |
| | `GET /api/villages` | `OWNER`, `MANAGER`, `STAFF`, `OPERATOR`, `FARMER` | Server-side search/filter/sort/pagination |
| | `GET /api/villages/:id` | Same as above | Includes exact `farmerCount`, `activeFieldCount`, `mappedFieldCount` |
| | `POST /api/villages` | `OWNER`, `MANAGER` | Optional factor + optional GPS |
| | `PATCH /api/villages/:id` | `OWNER`, `MANAGER` | Audits `VILLAGE_FACTOR_UPDATED` when factor changes |
| | `PATCH /api/villages/:id/deactivate` & `/reactivate` | `OWNER`, `MANAGER` | Preserves history |
| **Farmers** | `GET /api/farmers/me` | `FARMER` | Strictly derived from `req.auth.userId` |
| | `GET /api/farmers/me/fields` | `FARMER` | Strictly own linked fields |
| | `GET /api/farmers/unlinked-users` | `OWNER`, `MANAGER`, `STAFF` | Lists active `FARMER` logins not linked to any farmer row |
| | `POST /api/farmers/duplicate-check` | `OWNER`, `MANAGER`, `STAFF` | Normalized phone + `pg_trgm` name/village check |
| | `POST /api/farmers/from-user` | `OWNER`, `MANAGER`, `STAFF` | Atomic lock `users` → `villages`, dup check, create + verify |
| | `GET /api/farmers` | `OWNER`, `MANAGER`, `STAFF` | Paginated directory w/ independent `field_counts` CTE |
| | `GET /api/farmers/:id` | `OWNER`, `MANAGER`, `STAFF` | Includes `linkedUser` (`isActive` vs `verifiedAt`) |
| | `POST /api/farmers` | `OWNER`, `MANAGER`, `STAFF` | `409 DUPLICATE_FARMER_WARNING` if unacked match |
| | `PATCH /api/farmers/:id` | `OWNER`, `MANAGER`, `STAFF` | Same soft duplicate check excluding self |
| | `PATCH /api/farmers/:id/deactivate` & `/reactivate` | `OWNER`, `MANAGER`, `STAFF` | Preserves fields, history & login row |
| | `POST /api/farmers/:id/link-user` | `OWNER`, `MANAGER`, `STAFF` | Lock `users` → `farmers`; enforces `FARMER` role & 1:0..1 |
| | `DELETE /api/farmers/:id/link-user` | `OWNER`, `MANAGER` | Mandatory `reason`; preserves both rows |
| **Fields** | `GET /api/fields/map-pins` | `OWNER`, `MANAGER` | Lightweight non-PII pins (no phones/email/notes) |
| | `GET /api/farmers/:farmerId/fields` | `OWNER`, `MANAGER`, `STAFF` | Active/deactivated/all filter |
| | `POST /api/farmers/:farmerId/fields` | `OWNER`, `MANAGER`, `STAFF` | Snapshots `acre_per_bigha_used`; `400` if village factor `NULL` |
| | `GET /api/fields/:fieldId` | `OWNER`, `MANAGER`, `STAFF` | Full field detail |
| | `PATCH /api/fields/:fieldId` | `OWNER`, `MANAGER`, `STAFF` | Only refreshes factor when `areaUnit`/`areaValue`/`villageId` changes |
| | `PATCH /api/fields/:fieldId/deactivate` & `/reactivate` | `OWNER`, `MANAGER`, `STAFF` | Preserves history |

*(Static routes `/map-summary`, `/map-pins`, `/me`, `/me/fields`, `/unlinked-users`, `/duplicate-check`, `/from-user` are mounted strictly **before** `/:id`.)*

---

## 4. Key Implementation Safeguards

- **Blank GPS inputs:** Preprocessed via `emptyToNull` before `z.coerce.number()` so `""` becomes `null`, **never `0`**.
- **Exact decimal precision:** `pg` returns PostgreSQL `NUMERIC` columns as exact strings (e.g., `"7.500"`, `"0.625000"`).
- **No fan-out joins:** `farmer_counts` and `field_counts` aggregated in separate CTEs before `LEFT JOIN`.
- **Deadlock-safe lock order:** Always lock `users` → `farmers` → `villages` → `fields`.
- **Consistent error signatures:** `BadRequestError(message, details, code)`, `ConflictError(message, code, details)`, `NotFoundError(message, code)`, `ForbiddenError(message, code)`.
- **Performance notes:** Latency values are **targets until measured** via `EXPLAIN ANALYZE` on seeded data (40 villages, ~1,200 farmers, ~2,500 fields).
