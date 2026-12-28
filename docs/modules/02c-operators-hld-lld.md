# Module 02C — Operators, Skills, Availability & Account Linking (HLD & LLD)

**Status:** Implemented & Automated-Verified (interactive browser E2E pending)  
**Migration:** [005_fleet_services_rates_operators.sql](../../backend/migrations/005_fleet_services_rates_operators.sql)  
**Backend:** `backend/src/modules/operators/` (`operators.routes.js`, `operators.schemas.js`, `operators.service.js`)  
**Frontend:** `frontend/src/features/fleet/` (`OperatorsPage.jsx`, `fleetApi.js`)

---

## 1. Purpose & Boundaries

Manages Dharti Agri Rentals' operator workforce separately from centralized authentication (`users`), mirroring the `farmers` pattern:

- An **operator business profile** (`operators`) may exist **offline** (`user_id IS NULL`) or **linked 1:1** to an active `OPERATOR` login account (`users.id`).
- Tracks equipment category certifications (`operator_skills`), versioned pay rates (`operator_wage_rates`), and leave/sick/training unavailability blocks (`operator_unavailability`) used by booking availability checks.
- **No schema migration required for account linking:** `005_fleet_services_rates_operators.sql` already includes `user_id BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT`, partial unique index `uq_operators_user_id`, and unique `uq_operators_phone`.

---

## 2. Database Schema & Key Constraints

| Table | Purpose | Key Constraints & Indexes |
|---|---|---|
| `operators` | Business profile (`id`, `user_id`, `full_name`, `phone`, `license_no`, `employment_status`, `notes`, `is_active`, `deactivated_at`) | `chk_operators_active_pair`, `uq_operators_user_id` (`WHERE user_id IS NOT NULL`), `uq_operators_phone`, `idx_operators_name_trgm` (GIN) |
| `operator_skills` | Certified equipment categories | PK `(operator_id, category_id)` |
| `operator_wage_rates` | Versioned pay rates (`HOUR`, `ACRE`, `DAY`) | `excl_operator_wage_no_overlap` (GiST `daterange '[)'`), `idx_operator_wage_rates_op` |
| `operator_unavailability` | Leave/sick/training blocks | `excl_operator_unavailability_active` (GiST `tstzrange '[)' WHERE status = 'ACTIVE'`), `idx_operator_unavail_op_range` |

---

## 3. API Endpoint Inventory

All routes require `authenticate` and `requirePasswordChanged`. Static routes (`/me`, `/unlinked-users`, `/from-user`) are mounted **before** `/:id`.

| Method & Path | Access | Notes |
|---|---|---|
| `GET /api/operators/me` | `OPERATOR` | Returns own active (`is_active = true`) operator profile, or `null` if unlinked/deactivated |
| `GET /api/operators/unlinked-users` | `operators:manage` (`OWNER`, `MANAGER`) | Paginated search (`classifyUserSearch`: `#ID`, exact/partial phone, name) for active `OPERATOR` users with no linked `operators` row |
| `POST /api/operators/from-user` | `operators:manage` (`OWNER`, `MANAGER`) | Creates operator profile linked to eligible active `OPERATOR` user; rejects wrong role (`400`), inactive (`409`), duplicate user (`409`), duplicate phone (`409`); audits `OPERATOR_CREATED_FROM_USER` |
| `GET /api/operators` | `OWNER`, `MANAGER`, `STAFF` | Search, `employment_status`, `categoryId`; includes `hasLogin`, `linkedUser`, `skills`, `currentWages`, `upcomingUnavailability` |
| `GET /api/operators/:id` | `OWNER`, `MANAGER`, `STAFF` | Single operator profile with linked login details |
| `POST /api/operators` | `operators:manage` (`OWNER`, `MANAGER`) | Creates offline operator profile (`user_id = NULL`) |
| `PATCH /api/operators/:id` | `operators:manage` (`OWNER`, `MANAGER`) | Updates profile details & skill categories |
| `POST /api/operators/:id/link-user` | `operators:manage` (`OWNER`, `MANAGER`) | Requires `identityConfirmed: true`; links active `OPERATOR` user to active unlinked operator; **never overwrites** phone/name on either table; logs `OPERATOR_LINKED_USER` with `phoneMatched` |
| `DELETE /api/operators/:id/link-user` | **`OWNER` only** | Requires `reason` (`min 3`); blocked with `409 OPERATOR_HAS_ACTIVE_JOB` if operator has any `IN_PROGRESS` job; preserves skills/wages/leave/assignments/history; logs `OPERATOR_UNLINKED_USER` |
| `POST /api/operators/:id/wage-rates` | `wages:manage` (`OWNER`) | Auto-closes open-ended previous rate; GiST rejects overlap (`409`) |
| `POST /api/operators/:id/unavailability` | `operators:manage` (`OWNER`, `MANAGER`) | GiST rejects overlapping active leave (`409`) |
| `DELETE /api/operators/:id/unavailability/:unavailId` | `operators:manage` (`OWNER`, `MANAGER`) | Soft-cancels leave block (`status = 'CANCELLED'`) |

---

## 4. Account Linking Rules, Concurrency & Lock Ordering

### Business Rules
1. Only `users` with `is_active = true`, `verification_status = 'ACTIVE'`, and role `OPERATOR` are eligible.
2. Strict 1:1 link enforced in both service logic and PostgreSQL (`uq_operators_user_id`).
3. Linking requires explicit `identityConfirmed: true` — **never** auto-links based on phone or name match.
4. Phone mismatches are allowed only with explicit verification and **never overwrite** `operators.phone`, `operators.full_name`, `users.phone`, or `users.full_name`. Audit metadata records `phoneMatched: true | false`.
5. Unlinking is **`OWNER`-only** with a mandatory `reason`. Unlinking is blocked (`409 OPERATOR_HAS_ACTIVE_JOB`) while the operator has any `IN_PROGRESS` job. No override exists.

### Effect of Unlinking on Future Scheduled Assignments
- `operator_assignments` remain attached to the **`operators`** business record (preserving machine/depot schedule integrity, skills, wage rates, leave records, and historical jobs).
- Because `operators.user_id` is set to `NULL`, the unlinked login **immediately** loses access to `GET /api/operators/me`, `GET /api/bookings/operator-assignments`, and `GET /api/jobs*` on the very next request — even with an active JWT session.

### Deadlock-Free Global Lock Ordering
| Flow | Lock Order |
|---|---|
| `operators.service.js` (`createOperatorFromUser`, `linkUser`, `unlinkUser`) | `users FOR NO KEY UPDATE` → `operators FOR UPDATE` (reads `jobs` only) |
| `jobs.service.js` (`startJob`, `completeJob`) | `bookings FOR UPDATE` → `schedule_slots` / `jobs` → `operators FOR SHARE` (FK `FOR KEY SHARE` on `users` is compatible with `FOR NO KEY UPDATE`) |
| `bookings.service.js` (`scheduleBooking`, `rescheduleBooking`) | `bookings FOR UPDATE` → `equipment FOR UPDATE` → `operators FOR UPDATE` |

Zero lock cycles exist. Using `FOR NO KEY UPDATE` (instead of `FOR UPDATE`) on `users` prevents a real PostgreSQL FK-induced `40P01` deadlock caught by the concurrent `startJob` vs `unlinkUser` regression test (where `INSERT INTO jobs` takes `FOR KEY SHARE` on `users.id` while holding `operators FOR SHARE`). Concurrent `startJob` vs `unlinkUser` serializes strictly on the `operators` row lock:
- If `startJob` acquires `FOR SHARE` first, `unlinkUser` waits, then sees the new `IN_PROGRESS` job and returns `409 OPERATOR_HAS_ACTIVE_JOB`.
- If `unlinkUser` acquires `FOR UPDATE` first, `startJob` waits, then re-reads `operators WHERE user_id = $1 FOR SHARE`, finds no row, and returns `403 OPERATOR_NOT_LINKED`.

Specific `23505` handling maps `uq_operators_user_id` → `409 USER_ALREADY_LINKED` and `uq_operators_phone` → `409 DUPLICATE_OPERATOR`.

---

## 5. Priority 0 Job-Level Object Authorization

Enforced transactionally inside backend services (not only frontend routes):
- `jobs.service.js`: `isDeskUser()` allows `OWNER`, `MANAGER`, `STAFF`; `OPERATOR` requests must pass `assertOperatorAssignedToSlot()`, which locks `operators WHERE user_id = $1 FOR SHARE` and checks `is_active = true`, `employment_status <> 'INACTIVE'`, and active `operator_assignments`.
  - Unlinked operator → `403 OPERATOR_NOT_LINKED`
  - Deactivated/inactive operator → `403 OPERATOR_INELIGIBLE`
  - Unrelated job/booking → `403 JOB_NOT_ASSIGNED_TO_OPERATOR`
- `bookings.service.js`: `getOperatorAssignments()` filters `o.is_active = true AND o.employment_status <> 'INACTIVE'`.
- `operators.service.js`: `getMyOperatorProfile()` filters `AND is_active = true`.

---

## 6. Frontend (`OperatorsPage.jsx`)

- **Tabs:** `Operators` and `Unlinked Logins` (server-side search & pagination).
- **Actions:** `Add Operator` drawer (uses shared `isValidPhoneInput`), `Linked`/`Unlinked` badges, `Connect Login Account` drawer (highlights phone/name match badges + phone-mismatch notice + required identity verification checkbox), `Create Operator Profile` drawer from an unlinked login, `OWNER`-only `Unlink Login` `ConfirmDialog` (`requireReason`).
- Full English/Hindi localization, `NoticeBanner` feedback, and TanStack Query cache invalidation across operator queries.

---

## 7. Automated Test Coverage

- `backend/tests/fleetOperators.integration.test.js`:
  - Operator skills, wage versioning, leave overlap (`23P01` → `409`), `/me` self-service.
  - `GET /api/operators/unlinked-users` eligibility filtering & RBAC.
  - `POST /api/operators/from-user` positive & negative checks (wrong role, inactive, already linked, duplicate phone).
  - `POST /api/operators/:id/link-user` confirmation check, negative cases, phone-mismatch link without overwriting records (`phoneMatched: false` audit), Race A (2 users → 1 operator `[200, 409]`), Race B (1 user → 2 operators `[200, 409]`).
  - `DELETE /api/operators/:id/link-user` (`MANAGER` `403`, short reason `400`, `OWNER` unlink preserves skills/wages/leave & immediately revokes `/me`).
- `backend/tests/workflow.integration.test.js`:
  - Priority 0 job-level ownership across `GET /api/jobs`, `GET /api/jobs/:id`, `POST /api/jobs/start`, `POST /api/jobs/:id/complete`, `GET /api/bookings/operator-assignments`, and `GET /api/operators/me`.
  - `IN_PROGRESS` job unlink block (`409 OPERATOR_HAS_ACTIVE_JOB`), concurrent `startJob` vs `unlinkUser` race consistency, and immediate revocation on unlink while preserving future scheduled assignments.
