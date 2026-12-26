# Module 02A — Villages, Farmers & Fields (High-Level Design)

**Status:** Approved & Implemented (Backend Only)  
**Stack:** Express 5 · PostgreSQL 16 (native `pg`, no ORM) · Modular Monolith (Layered)  
**Related LLD:** [02a-villages-farmers-fields-lld.md](02a-villages-farmers-fields-lld.md)

---

## 1. Purpose & Module Boundaries

Module 02A manages Dharti Agri Rentals' core customer and land master data across 40 Indore-area villages:

- **Villages:** Canonical village list (`name`, `block_name`, `district`, `state`), configurable local *bigha*-to-acre conversion factor (`NULL` until confirmed — never hardcoded), optional approximate village center GPS.
- **Farmers:** Rental business customers (~1,200+), supporting **offline farmers without login accounts**, **shared family phone numbers**, and **staff-assisted 1:0..1 linking** to verified `FARMER` `users` accounts.
- **Fields:** Multiple agricultural plots per farmer (across different villages), preserving original measurement + unit + conversion-factor snapshot alongside generated canonical `area_acres`, landmark text, and optional GPS pin.
- **Master-Data Audit Trail:** Append-only `master_data_audit_logs` separate from Module 01's security `auth_audit_logs`.

### Explicitly Out of Scope
- Live tractor tracking, geofencing, GPS polygon drawing/area calculation, PostGIS, route optimization, heatmaps, or ML.
- Inter-village travel-time matrix (Module 06), Bookings (Module 05), Billing/Dues (Module 10), and Modules 02B/02C.

---

## 2. Architecture Diagram

```mermaid
flowchart TD
  REQ["REST API Request (HTTPS / JSON)"] --> MW["Module 01 Middleware: authenticate → requirePasswordChanged → RBAC → validate"]
  MW --> V["Villages Module (Controller → Service → Repository)"]
  MW --> F["Farmers Module (Controller → Service → Repository)"]
  MW --> FL["Fields Module (Controller → Service → Repository)"]
  F --> AUD["masterDataAudit.repository"]
  V --> AUD
  FL --> AUD
  V --> PG[("PostgreSQL 16 (pg pool)")]
  F --> PG
  FL --> PG
  AUD --> PG
```

---

## 3. Core Decisions & Security Boundaries

1. **Separate `farmers` from `users`:** Offline customers work with `user_id IS NULL`. Active login status is explicitly distinct from verified ownership of a pre-existing farmer record (`users.verified_at`).
2. **Never auto-link on phone match:** Prevents account takeover on shared or guessed phone numbers. Linking requires staff verification inside one ACID transaction locking `users` → `farmers`.
3. **Shared family phone numbers:** `farmers.phone` is non-unique (indexed B-tree). Soft duplicate detection warns on **create**, **update**, and **create-from-user** unless explicitly acknowledged.
4. **Exact decimal math:** All areas, conversion factors, and coordinates use PostgreSQL `NUMERIC` (returned as exact strings by `pg` — no floating-point drift).
5. **Conversion snapshots:** `fields.acre_per_bigha_used` captures the village factor at entry time; updating `villages.acre_per_bigha` later never mutates existing fields.
6. **Optional basic GPS:** Blank inputs convert to `NULL`, **never `0`**. Coordinates require valid ranges + paired nullability + `location_source`. No PostGIS needed.
7. **Least privilege:**
   - `OWNER` & `MANAGER`: Full Villages/Farmers/Fields access, Village Coverage Map (`map-summary`, `map-pins`), unlink farmer login.
   - `STAFF`: Read villages, manage farmers & fields, verify/link farmer logins (no village factor edits, no Coverage Map, no unlink).
   - `OPERATOR`: `GET /api/villages` only (**no** full farmer directory until job-scoped Module 06/07).
   - `MECHANIC`: Denied (`403`) on all Module 02A endpoints.
   - `FARMER`: Self-only read access (`GET /api/farmers/me`, `GET /api/farmers/me/fields`) derived strictly from `req.auth.userId`.
8. **Soft deactivation & history safety:** `is_active` + `deactivated_at` + `ON DELETE RESTRICT` preserve all historical links.
9. **Consistent lock ordering:** `users` → `farmers` → `villages` → `fields` to prevent deadlocks.
