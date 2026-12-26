# Module 02B — Fleet & Equipment (HLD & LLD)

**Status:** Implemented & Automated-Verified (`46/46` Vitest suite passing, `vite build` passing; interactive 6-role browser E2E pending)  
**Migration:** [005_fleet_services_rates_operators.sql](../../backend/migrations/005_fleet_services_rates_operators.sql)  
**Backend:** `backend/src/modules/equipment/` (`equipment.routes.js`, `equipment.schemas.js`, `equipment.service.js`)  
**Frontend:** `frontend/src/features/fleet/` (`EquipmentPage.jsx`, `equipmentSchemas.js`, `fleetApi.js`)

---

## 1. Purpose & Boundaries

Manages Dharti Agri Rentals' physical machinery, implements, and small tools (28 seeded demo units across 7 categories: 8 Tractors, 5 Rotavators, 5 Seed Drills, 2 Combine Harvesters, 2 Straw Reapers, 3 Battery Sprayers, 3 Water Pumps).

- **Operational status (`status`):** `IN_SERVICE` | `OUT_OF_SERVICE` | `RETIRED`.
- **Soft deactivation (`is_active`):** Strictly **separate** from operational status (`chk_equipment_active_pair: is_active = (deactivated_at IS NULL)`). Reactivating an archived `RETIRED` record leaves `status = 'RETIRED'`.
- **Out of scope / Planned:** Category create/edit UI, full maintenance/breakdown repair tickets, spare parts inventory, and dedicated equipment detail/history page.

---

## 2. Database Tables & Constraints

- **`equipment_categories`:** `id`, `code` (unique), `name` (unique case-insensitive trimmed), `kind` (`MACHINE` | `IMPLEMENT` | `TOOL`), `tracks_hours`, `image_path`, `is_active`.
- **`equipment`:**
  - `id`, `category_id` FK (`ON DELETE RESTRICT`), `asset_code` (`uq_equipment_asset_code` on `upper(btrim(asset_code))`), `name`, `brand_model`, `status`, `tracks_hours`, `current_hours` (`NUMERIC(10,2) >= 0`), `service_interval_hours` (`NULL` or `> 0`), `purchase_year` (`1980..2100`), `notes`, `is_active`, `deactivated_at`.
  - Indexes: `idx_equipment_category_status (category_id, status, is_active)`, `idx_equipment_name_trgm` (GIN).
- **Related integration tables (`006`):** `equipment_assignments` (GiST `excl_equipment_no_double_booking` on `(equipment_id, tstzrange(start_at, end_at, '[)')) WHERE status = 'ACTIVE'`), `hour_meter_readings`.

---

## 3. API Endpoint Inventory

| Method & Path | Access | Notes |
|---|---|---|
| `GET /api/equipment/categories` | `OWNER`, `MANAGER`, `STAFF`, `MECHANIC` | Returns active categories w/ `totalUnits` & `inServiceUnits` |
| `GET /api/equipment` | `OWNER`, `MANAGER`, `STAFF`, `MECHANIC` | Search (`name`/`asset_code`/`brand_model`), `categoryId`, `kind`, `status`, `active` (`active`/`deactivated`/`all`), pagination |
| `GET /api/equipment/:id` | `OWNER`, `MANAGER`, `STAFF`, `MECHANIC` | Full unit details (`FARMER` & `OPERATOR` → `403`) |
| `POST /api/equipment` | `equipment:manage` (`OWNER`, `MANAGER`) | Validates active category; uppercases `asset_code`; logs full 11-field `EQUIPMENT_CREATED` |
| `PATCH /api/equipment/:id` | `equipment:manage` (`OWNER`, `MANAGER`) | Enforces transition matrix, active assignment check, category check, meter monotonic check, diffed audit |
| `PATCH /api/equipment/:id/restore` | **`OWNER` only** | Explicit `RETIRED → IN_SERVICE` restoration w/ mandatory `reason` (`min 3`); preserves `is_active` |
| `PATCH /api/equipment/:id/deactivate` | `equipment:manage` (`OWNER`, `MANAGER`) | Blocked if active assignments exist (`409`); no-op guarded |
| `PATCH /api/equipment/:id/reactivate` | `equipment:manage` (`OWNER`, `MANAGER`) | Never alters `status` (e.g. `RETIRED` stays `RETIRED`); no-op guarded |

---

## 4. Equipment Status Transition Matrix (Backend-Enforced)

| From \ To | `IN_SERVICE` | `OUT_OF_SERVICE` | `RETIRED` |
|---|---|---|---|
| **`IN_SERVICE`** | No-op (no reason) | `OWNER`/`MANAGER`, mandatory `reason`, blocked if active assignment (`409`) | **`OWNER` only**, mandatory `reason`, blocked if active assignment (`409`) |
| **`OUT_OF_SERVICE`** | `OWNER`/`MANAGER`, mandatory `reason` | No-op (no reason) | **`OWNER` only**, mandatory `reason` |
| **`RETIRED`** | **Blocked on `PATCH`** (`409`); **`OWNER` only via `/restore` + mandatory `reason`** | **Not allowed** (`409`) | No-op (no reason) |

---

## 5. Transaction, Concurrency & Audit Protections

1. **Active assignment guard (`findBlockingAssignments`):** Inside `update()` and `setActive(false)`, after locking `equipment FOR UPDATE`, queries `equipment_assignments ea JOIN schedule_slots ss JOIN bookings b LEFT JOIN jobs j` for any `ea.status = 'ACTIVE'` where `ea.end_at > now() OR j.status = 'IN_PROGRESS' OR b.status IN ('SCHEDULED', 'IN_PROGRESS')`. Covers future bookings, ongoing slots, overdue `IN_PROGRESS` jobs, and unclosed overdue `SCHEDULED` bookings. Returns `409 EQUIPMENT_HAS_ACTIVE_ASSIGNMENTS` with blocking `bookingNo` details and **never auto-cancels** bookings.
2. **Deadlock-safe lock ordering:** `bookings.service.js` locks `bookings → equipment → inserts equipment_assignments`. `equipment.service.js` locks **only** `equipment FOR UPDATE` (no write lock on `bookings`). Concurrent schedule vs `OUT_OF_SERVICE` serializes cleanly to `[200, 409]`.
3. **Engine hours & category integrity:** `update()` validates active `categoryId` (`404 CATEGORY_NOT_FOUND`), blocks category changes while assigned (`409`), and compares `$2::numeric < MAX(hour_meter_readings.reading_value)` in SQL (`400 INVALID_ENGINE_HOURS`). PostgreSQL `23503` errors are mapped safely in `errorHandler.js` (`409 FOREIGN_KEY_VIOLATION`).
4. **Booking availability `excludeSlotId`:** `GET /api/bookings/availability` honors `excludeSlotId` for rescheduling (restricted to `OWNER`/`MANAGER`/`STAFF`). Final allocation (`allocateOnClient`) **never** accepts `excludeSlotId`; GiST exclusion constraints remain authoritative.
5. **Complete diffed audit trail:** `buildAuditSnapshot()` tracks all 11 mutable fields (`name`, `assetCode`, `categoryId`, `brandModel`, `status`, `isActive`, `currentHours`, `tracksHours`, `serviceIntervalHours`, `purchaseYear`, `notes`). `diffAuditSnapshots()` uses `areDecimalsEqual()` so no-op updates (e.g. `12.5` vs `12.50`) skip DB writes and emit zero misleading audit rows.

---

## 6. Frontend Architecture (`EquipmentPage.jsx`)

- Dynamic Zod schema factory `buildEquipmentFormSchema({ isEdit, initialStatus, isHi })` mirrors backend rules (mandatory transition `reason` only when status changes, blocks `RETIRED` transitions in ordinary edit, decimal precision & year bounds).
- Role-aware controls: `RETIRED` option and **Restore** button visible only to `OWNER`; read-only table for `STAFF`/`MECHANIC`.
- Full EN/HI localization via `useLanguage()`, `NoticeBanner` feedback, `ConfirmDialog` for deactivate/reactivate/restore, `active`/`deactivated`/`all` filter, `serviceIntervalHours` + `tracksHours` inputs, preserved form values on `409` conflict errors, and TanStack Query cache invalidation (`['equipment']`, `['bookings', 'availability']`, `['dashboard']`).

---

## 7. Known Gaps & Technical Debt
- **Module 04 `startMeter` gap (documented, out of scope here):** `jobs.service.js` `startJob()` does not currently reject a `startMeter` lower than `equipment.current_hours`.
- **Architecture layering note:** `equipment` currently combines routing/controller/SQL in `equipment.routes.js` + `equipment.service.js` (no separate controller/repository split like `villages`/`farmers`/`fields`).
- **Pending verification:** Authenticated 6-role interactive browser walkthrough for `OWNER`, `MANAGER`, `STAFF`, `MECHANIC`, `OPERATOR`, and `FARMER`.
