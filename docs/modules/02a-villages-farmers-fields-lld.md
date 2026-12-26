# Module 02A — Villages, Farmers & Fields (Low-Level Design & DB Schema)

**Status:** Implemented & Automated-Verified (`46/46` Vitest suite passing, `vite build` passing; interactive 6-role browser E2E pending)  
**Migration:** [004_villages_farmers_fields.sql](../../backend/migrations/004_villages_farmers_fields.sql) *(extended `master_data_audit_logs.entity_type` in migrations `005` & `006`; `001`–`003` untouched)*  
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
    TEXT notes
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

## 2. Database Constraints & Indexes

- **Uniqueness:**
  - `uq_villages_name_block_district` — unique `(lower(btrim(name)), lower(btrim(block_name)), lower(btrim(district)))`.
  - `uq_farmers_user_id` — partial unique `(user_id) WHERE user_id IS NOT NULL` (`1:0..1` link).
  - `uq_fields_farmer_name_active` — partial unique `(farmer_id, lower(btrim(field_name))) WHERE is_active`.
- **Checks:**
  - `is_active = (deactivated_at IS NULL)` on `villages`, `farmers`, `fields`.
  - `farmers.phone ~ '^\+[1-9][0-9]{9,14}$'` (**non-unique** for shared family contacts; app enforces `+91[6-9]\d{9}`).
  - `villages.acre_per_bigha > 0` (when non-null); `fields.area_value > 0`; `fields.acre_per_bigha_used > 0` (when non-null).
  - Area snapshot rule: `(area_unit = 'BIGHA' AND acre_per_bigha_used IS NOT NULL) OR (area_unit = 'ACRE' AND acre_per_bigha_used IS NULL)`.
  - Generated column: `area_acres = CASE WHEN area_unit = 'BIGHA' THEN round(area_value * acre_per_bigha_used, 3) ELSE round(area_value, 3) END` (`STORED`).
  - GPS range (`-90..90`, `-180..180`), pair consistency `(latitude IS NULL) = (longitude IS NULL)`, and metadata consistency (`location_source` required when coords present; all metadata null when coords null).
  - Append-only trigger on `master_data_audit_logs` reusing `prevent_row_modification()`.
  - `master_data_audit_logs.entity_type` allows: `VILLAGE`, `FARMER`, `FIELD`, `EQUIPMENT`, `SERVICE`, `RATE`, `OPERATOR`, `WAGE_RATE`, `UNAVAILABILITY`, `BOOKING`, `SCHEDULE`, `JOB`, `INVOICE`, `PAYMENT`.
- **Indexes:**
  - `villages`: `idx_villages_name_trgm` (GIN), `idx_villages_active_id (is_active, id)`.
  - `farmers`: `idx_farmers_phone (phone)`, `idx_farmers_full_name_trgm` (GIN), `idx_farmers_village_active_id (village_id, is_active, id)`, `idx_farmers_active_id (is_active, id)`.
  - `fields`: `idx_fields_farmer_active_id (farmer_id, is_active, id)`, `idx_fields_village_id (village_id)`, partial `idx_fields_mapped_village (village_id, id) WHERE is_active = true AND latitude IS NOT NULL`.
  - `master_data_audit_logs`: `idx_md_audit_entity_created (entity_type, entity_id, created_at DESC)`.

---

## 3. API Endpoint Inventory (Actual Implemented Routes)

| Module | Method & Path | Access | Notes |
|---|---|---|---|
| **Villages** | `GET /api/villages/lookup` | Any authenticated user (password changed) | Minimal projection: `{ id, name, blockName, district, acrePerBigha }` — **no counts, GPS, or stats** |
| | `GET /api/villages/map-summary` | `OWNER`, `MANAGER` | Independent CTEs prevent fan-out duplicate counts |
| | `GET /api/villages` | `OWNER`, `MANAGER`, `STAFF` | Management directory w/ search/filter/sort/pagination (`FARMER`, `OPERATOR`, `MECHANIC` → `403`) |
| | `GET /api/villages/:id` | `OWNER`, `MANAGER`, `STAFF` | Includes exact `farmerCount`, `activeFieldCount`, `mappedFieldCount` |
| | `POST /api/villages` | `OWNER`, `MANAGER` | Optional factor + optional GPS |
| | `PATCH /api/villages/:id` | `OWNER`, `MANAGER` | Audits `VILLAGE_FACTOR_UPDATED` when factor changes (using `areDecimalsEqual`) |
| | `PATCH /api/villages/:id/deactivate` & `/reactivate` | `OWNER`, `MANAGER` | Preserves history |
| **Farmers** | `GET /api/farmers/me` | `FARMER` | Strictly derived from `req.auth.userId` |
| | `GET /api/farmers/me/fields` | `FARMER` | Strictly own linked fields |
| | `GET /api/farmers/unlinked-users` | `OWNER`, `MANAGER`, `STAFF` | Active `FARMER` logins not linked to any farmer row |
| | `POST /api/farmers/duplicate-check` | `OWNER`, `MANAGER`, `STAFF` | Normalized phone + `pg_trgm` name/village check |
| | `POST /api/farmers/from-user` | `OWNER`, `MANAGER`, `STAFF` | Atomic lock `users → villages`, dup check, create + verify |
| | `GET /api/farmers` | `OWNER`, `MANAGER`, `STAFF` | Paginated directory; `#ID`, 1–3 digit ID, 4–9 digit partial phone or ID, full phone B-tree, `pg_trgm`/ILIKE text |
| | `GET /api/farmers/:id` | `OWNER`, `MANAGER`, `STAFF` | Includes `linkedUser` (`isActive` vs `ownershipVerified`) |
| | `POST /api/farmers` | `OWNER`, `MANAGER`, `STAFF` | Locks village `FOR SHARE`, runs dup check **inside transaction**; `409 DUPLICATE_FARMER_WARNING` if unacked |
| | `PATCH /api/farmers/:id` | `OWNER`, `MANAGER`, `STAFF` | Same dup check excluding self; audits `fullName`, `phone`, `phoneOwnerNote`, `preferredLanguage`, `notes`, `villageId` |
| | `PATCH /api/farmers/:id/deactivate` & `/reactivate` | `OWNER`, `MANAGER`, `STAFF` | Preserves fields, history & login row |
| | `POST /api/farmers/:id/link-user` | `OWNER`, `MANAGER`, `STAFF` | Lock `users → farmers`; blocks deactivated farmers (`409 ENTITY_DEACTIVATED`) |
| | `DELETE /api/farmers/:id/link-user` | `OWNER`, `MANAGER` | Mandatory `reason`; preserves both rows |
| **Fields** | `GET /api/fields/map-pins` | `OWNER`, `MANAGER` | Lightweight non-PII pins (no phone/email/notes/userId) |
| | `GET /api/farmers/:farmerId/fields` | `OWNER`, `MANAGER`, `STAFF` | Active/deactivated/all filter |
| | `POST /api/farmers/:farmerId/fields` | `OWNER`, `MANAGER`, `STAFF` | Blocks deactivated farmer (`409`); snapshots `acre_per_bigha_used`; `400` if village factor `NULL` |
| | `GET /api/fields/:fieldId` | `OWNER`, `MANAGER`, `STAFF` | Full field detail |
| | `PATCH /api/fields/:fieldId` | `OWNER`, `MANAGER`, `STAFF` | Preserves factor snapshot unless unit/value/village changes; `areDecimalsEqual` avoids spurious `location_captured_at` updates |
| | `PATCH /api/fields/:fieldId/deactivate` & `/reactivate` | `OWNER`, `MANAGER`, `STAFF` | Preserves history |

*(Static routes `/lookup`, `/map-summary`, `/map-pins`, `/me`, `/me/fields`, `/unlinked-users`, `/duplicate-check`, `/from-user` are mounted strictly **before** `/:id`.)*

---

## 4. Implemented Frontend Structure

- `frontend/src/features/masterData/`:
  - `VillagesPage.jsx` — Table/Map toggle (`OWNER`/`MANAGER`), server-side search/filters/pagination, `NoticeBanner`, full EN/HI.
  - `FarmersPage.jsx` — `All Farmers` & `Unlinked Logins` tabs, server-side search/filters/pagination, `Create Farm Profile` drawer, `NoticeBanner`, full EN/HI.
  - `FarmerFormPage.jsx` — shared `FarmerFormBody`, duplicate warning acknowledgment, passes `location.state.notice` on create, full EN/HI.
  - `FarmerDetailsPage.jsx` — profile, fields, refined `Connect Login Account` drawer (hidden unrelated accounts, match/mismatch badges, verification checkbox), unlink/deactivate/reactivate `ConfirmDialog`s, `NoticeBanner`, full EN/HI.
  - `MyFarmPage.jsx` — farmer self-service read-only view.
  - `components/CoverageMap.jsx` — lazy-loaded pure Leaflet map with `28px` village markers, grid clustering for dense field pins, `escapeHtml` sanitization, OSM attribution, and tile-error fallback.
  - `components/LocationPicker.jsx` — optional device GPS capture + manual lat/lng inputs + source selector + clear, EN/HI.
  - `components/DuplicateWarningPanel.jsx` — soft duplicate matches + acknowledgment checkbox, EN/HI.
  - `components/VillageFormDrawer.jsx` & `FieldFormDrawer.jsx` — live bigha-to-acre preview using `frontend/src/lib/decimal.js` `areDecimalsEqual()`, `onSaved` feedback callbacks, EN/HI.
- Shared helpers: `frontend/src/lib/decimal.js`, `frontend/src/lib/phone.js`, `frontend/src/components/ui/NoticeBanner.jsx`.

---

## 5. Seed Fix & Measured Performance (`dharti_agri_dev`)

- **`seedMasterData.js`:** Fixed field insertion counter to sum `fieldRes.rowCount || 0`; generates `1,271` unique farmer names (`41 × 31`). Dev dataset: `40` villages (`8` unconfigured factor, `10` unmapped GPS), `1,200+` farmers (`60` linked, `1,140+` offline), `2,400` fields (`612` GPS mapped, `0` bad snapshots, `0` bad GPS pairs).
- **Measured `EXPLAIN (ANALYZE, BUFFERS)`:**
  - `villages map-summary` CTEs: `1.274 ms`
  - `farmers` page 1 (`limit 10`, `name_asc`): `5.427 ms`
  - `farmers` exact phone (`idx_farmers_phone`): `0.165 ms`
  - `farmers` partial name `ILIKE`: `2.802 ms`
  - `farmers` filter `village_id=1 AND is_active`: `0.058 ms` (`Index Only Scan`)
  - `fields map-pins` (612 pins): `1.800 ms`; single village (24 pins): `0.205 ms` (`Bitmap Index Scan`)

---

## 6. Known Limitations
- Interactive click-to-place map pin inside `LocationPicker.jsx` is not implemented yet.
- 4–9 digit partial phone queries use `OR phone ILIKE '%...%'` (fast at ~1,200 farmers; revisit trigram index if table grows 100×).
- Authenticated 6-role browser E2E walkthrough remains pending.
