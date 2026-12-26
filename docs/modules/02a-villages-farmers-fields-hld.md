# Module 02A — Villages, Farmers & Fields (High-Level Design)

**Status:** Implemented & Automated-Verified (`46/46` Vitest suite passing, `vite build` passing; authenticated 6-role interactive browser E2E pending manual/session credentials)  
**Stack:** React 19 + Vite + Tailwind CSS + Leaflet · Express 5 · PostgreSQL 16 (native `pg`, no ORM) · Modular Monolith (Layered)  
**Related LLD:** [02a-villages-farmers-fields-lld.md](02a-villages-farmers-fields-lld.md)

---

## 1. Purpose & Module Boundaries

Module 02A manages Dharti Agri Rentals' core customer and land master data across 40 Indore-area villages:

- **Villages:** Canonical village list (`name`, `block_name`, `district`, `state`), configurable local *bigha*-to-acre conversion factor (`NULL` until confirmed — never hardcoded), optional approximate village center GPS.
- **Farmers:** Rental business customers (`1,200` seeded demo profiles), supporting **offline farmers without login accounts**, **shared family phone numbers**, and **staff-assisted 1:0..1 linking** to verified `FARMER` `users` accounts.
- **Fields:** Multiple agricultural plots per farmer (across different villages), preserving original measurement + unit + conversion-factor snapshot alongside generated canonical `area_acres`, landmark text, and optional GPS pin.
- **Master-Data Audit Trail:** Append-only `master_data_audit_logs` separate from Module 01's security `auth_audit_logs`. *(Later migrations `005` and `006` extended `entity_type` to cover `EQUIPMENT`, `SERVICE`, `RATE`, `OPERATOR`, `WAGE_RATE`, `UNAVAILABILITY`, `BOOKING`, `SCHEDULE`, `JOB`, `INVOICE`, and `PAYMENT`.)*

### Explicitly Out of Scope (Planned / Future)
- Live tractor tracking, geofencing, GPS polygon drawing/area calculation, PostGIS, route optimization, heatmaps, or ML.
- Interactive click-to-place map pin picker inside `LocationPicker.jsx` (currently device GPS capture + manual coordinates + clear).
- Inter-village travel-time matrix.

---

## 2. Architecture Diagram

```mermaid
flowchart TD
  UI["React Frontend (VillagesPage, FarmersPage, FarmerFormPage, FarmerDetailsPage, MyFarmPage)"] --> MAP["Lazy-loaded pure Leaflet CoverageMap"]
  UI --> TQ["TanStack Query + NoticeBanner + RHF/Zod"]
  TQ --> API["REST API (/api/villages, /api/farmers, /api/fields)"]
  API --> MW["Module 01 Middleware: authenticate → requirePasswordChanged → RBAC → validate"]
  MW --> V["Villages (Controller → Service → Repository)"]
  MW --> F["Farmers (Controller → Service → Repository)"]
  MW --> FL["Fields (Controller → Service → Repository)"]
  V --> AUD["masterDataAudit.repository"]
  F --> AUD
  FL --> AUD
  V --> PG[("PostgreSQL 16 (pg pool)")]
  F --> PG
  FL --> PG
  AUD --> PG
```

---

## 3. Core Decisions & Security Boundaries

1. **Separate `farmers` from `users`:** Offline customers operate with `user_id IS NULL`. Active login status (`users.is_active` / `verification_status`) is explicitly distinct from verified ownership of a pre-existing farmer record (`users.verified_at`).
2. **Never auto-link on phone match:** Linking requires explicit staff verification inside one ACID transaction locking `users → farmers`. The `Connect Login Account` drawer hides unrelated login accounts by default, requires searching by phone/name/village, highlights exact match vs mismatch badges (phone, name, village), and requires an explicit identity-confirmation checkbox before submitting.
3. **Shared family phone numbers:** `farmers.phone` is non-unique (indexed B-tree). Soft duplicate detection warns on **create**, **update**, and **create-from-user** inside transactions unless explicitly acknowledged.
4. **Strict phone normalization:** Both backend (`backend/src/utils/phone.js`) and frontend (`frontend/src/lib/phone.js`) normalize Indian numbers to `+91XXXXXXXXXX` and reject 10-digit Indian mobiles not starting with `6–9` (explicit non-`+91` E.164 remains permitted).
5. **Exact decimal math:** All areas, conversion factors, and coordinates use PostgreSQL `NUMERIC` (returned as exact strings by `pg`). Both backend (`backend/src/utils/geo.js`) and frontend (`frontend/src/lib/decimal.js`) use string-based `areDecimalsEqual()` so equivalent decimals (e.g. `12`, `12.0`, `12.000`, `22.977` vs `22.977000`) compare accurately without floating-point drift.
6. **Conversion snapshots:** `fields.acre_per_bigha_used` captures the village factor at entry time; updating `villages.acre_per_bigha` later never mutates existing fields.
7. **Optional basic GPS:** Blank inputs convert to `NULL`, **never `0`**. Coordinates require valid ranges + paired nullability + `location_source`. No PostGIS needed.
8. **Least privilege (locked down on both routes & API):**
   - `OWNER` & `MANAGER`: Full Villages/Farmers/Fields access, Village Coverage Map (`map-summary`, `map-pins`), unlink farmer login.
   - `STAFF`: Read-only `/api/villages` directory, manage farmers & fields, verify/link farmer logins (no village edits, no Coverage Map, no unlink).
   - `OPERATOR` & `MECHANIC`: **Denied (`403`)** on `/api/villages`, `/api/villages/:id`, `/api/farmers`, and `/api/fields/*`.
   - `FARMER`: **Denied (`403`)** on management endpoints; self-only read access (`GET /api/farmers/me`, `GET /api/farmers/me/fields`) derived strictly from `req.auth.userId`.
   - **Minimal Lookup:** Authenticated `GET /api/villages/lookup` returns only `{ id, name, blockName, district, acrePerBigha }` for forms (no farmer/field counts, GPS, or config statistics).
9. **Soft deactivation & history safety:** `is_active` + `deactivated_at` + `ON DELETE RESTRICT` preserve all historical links. Deactivated farmers reject new links (`POST /link-user`) and new fields (`POST /fields`) with `409 ENTITY_DEACTIVATED`.
10. **Cache hygiene:** Login, password change, and logout call `queryClient.clear()`. Every mutation invalidates affected TanStack Query keys (`['villages']`, `['farmers']`, `['fields']`, `['dashboard']`, `['public', 'overview']`).
11. **Consistent lock ordering:** `users` → `farmers` → `villages` → `fields`.
