# Dharti Agri Rentals

> **Agri Equipment Rental Management System** — unified digital platform for Dharti Agri Rentals (Indore, MP), serving ~1,200 small farmers across 40 villages across soybean (monsoon) and wheat (winter) seasons.

**Current Status:** **Module 01 — Authentication, RBAC & Application Foundation** is complete, tested, and verified.  
Business modules (Farmers, Villages, Fleet/Equipment, Scheduling, Jobs, Tools, Billing, Payments, Maintenance, Wages, Subsidies, and Analytics) are **planned — not yet implemented**.

---

## 1. Problem Statement Summary

Dharti Agri Rentals owns 8 tractors, 5 seed drills, 2 combine harvesters, 2 straw reapers, and small tools (battery sprayers, water pumps) operated by 10 operators. Today, operations rely on calls/missed calls, WhatsApp voice notes, a manager's diary, paper field notes in *bigha*, and a credit *khata*.

This platform aims to provide one unified digital backbone from the first booking request to final post-harvest settlement, starting with a secure, role-based identity and application foundation.

---

## 2. Proposed Overall System Architecture

- **Style:** Modular Monolith · Layered Backend · Feature-Based Frontend
- **Detailed System HLD:** [docs/00-system-hld.md](docs/00-system-hld.md)
- **Module 01 Docs:** [HLD](docs/modules/01-auth-rbac-hld.md) · [LLD](docs/modules/01-auth-rbac-lld.md)

```text
React + Vite (Tailwind CSS, TanStack Query, RHF + Zod)
        │  HTTPS / REST JSON (Bearer JWT in memory + HttpOnly refresh cookie)
        ▼
Node.js (ESM) + Express 5 Modular Monolith
  Middleware → Controllers → Services → Repositories (Parameterized SQL)
        │
        ▼
PostgreSQL 16 (native pg pool, ACID transactions, row locks, pg_trgm GIN indexes)
```

### Module Status

| # | Module | Status |
|---|---|---|
| 01 | **Authentication, RBAC & Application Foundation** | ✅ **Completed & Verified** |
| 02 | Villages, Farmers & Fields *(incl. farmers without logins)* | Planned |
| 03 | Fleet, Equipment, Services & Versioned Rates | Planned |
| 04 | Operators, Skills & Leave | Planned |
| 05 | Bookings, Groups & Fair FIFO Queue | Planned |
| 06 | Composite Scheduling & Travel Buffers | Planned |
| 07 | Field Jobs, Hour Meters, Diesel & Straw Reaper Follow-Ups | Planned |
| 08 | Small Tools, Late Fees & ₹1,000 Refundable Deposits | Planned |
| 09 | Preventive Maintenance, Breakdowns & Spare Parts | Planned |
| 10 | 0% GST Invoices, Cash/UPI Payments, Refunds & Dues | Planned |
| 11 | Operator Wages | Planned |
| 12 | Tractor Loan EMIs, 40% Harvester Subsidy & Owner Analytics | Planned |

---

## 3. Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, Vite 8 (JavaScript), Tailwind CSS 4, Lucide React, React Router 7, TanStack Query 5, React Hook Form 7, Zod 4, Recharts 3 *(installed for planned analytics)* |
| **Backend** | Node.js (ES Modules), Express 5, `pg` (native PostgreSQL — no ORM), Zod 4, `bcryptjs`, `jsonwebtoken`, `cookie-parser`, `cors`, `helmet`, `express-rate-limit`, `multer` *(installed for planned photo uploads)*, `pino` / `pino-http` |
| **Database** | PostgreSQL 16 + `pg_trgm` extension |
| **Testing** | Vitest 5, Supertest 7 |

---

## 4. Repository Structure

```text
dharti-agri-rentals/
├── docs/
│   ├── 00-system-hld.md
│   └── modules/
│       ├── 01-auth-rbac-hld.md
│       └── 01-auth-rbac-lld.md
├── backend/
│   ├── .env.example
│   ├── migrations/
│   │   ├── 001_auth_rbac.sql
│   │   ├── 002_auth_policy_updates.sql
│   │   └── 003_user_search_indexes.sql
│   ├── src/
│   │   ├── config/          # env validation (Zod), pino logger w/ redaction
│   │   ├── db/              # pg pool, advisory-locked migrate.js, seed.js, seedDemo.js, bootstrapOwner.js
│   │   ├── middleware/      # authenticate, authorize, validate, rateLimit, errorHandler
│   │   ├── modules/
│   │   │   ├── audit/       # append-only auth_audit_logs repository
│   │   │   ├── auth/        # register, login, refresh, logout, me, change-password
│   │   │   └── users/       # internal/farmer separation, create, reset-pwd, verify, deactivate, reactivate
│   │   ├── utils/           # AppError hierarchy, normalizePhone, bcryptjs/temp-pwd, JWT/refresh tokens
│   │   ├── app.js
│   │   └── server.js
│   └── tests/
│       ├── unit.test.js
│       └── auth.integration.test.js
└── frontend/
    ├── .env.example
    ├── public/
    │   ├── favicon.svg
    │   └── images/          # 7 locally stored agricultural photographs
    └── src/
        ├── components/
        │   ├── layout/      # AppShell (responsive sidebar + mobile drawer)
        │   └── ui/          # reusable DataTable, FilterBar, Pagination
        ├── features/auth/   # api, schemas, AuthContext, ProtectedRoute, Login, Register, ChangePassword, Users, CreateUser
        ├── i18n/            # English / Hindi (Devanagari) translations & context
        ├── lib/             # apiClient (memory JWT + single-flight refresh + AbortSignal), ApiError
        └── pages/           # LandingPage, HomePage, ForbiddenPage, NotFoundPage
```

---

## 5. Implemented Database Schema (Module 01)

All roles share **one centralized authentication system** (no separate login tables per role).

| Table | Purpose |
|---|---|
| `schema_migrations` | Checksum-verified SQL migration tracking |
| `users` | Login identities (`id`, normalized E.164 `phone UNIQUE`, optional `email`, `password_hash`, `preferred_language`, `is_active`, `token_version`, `failed_login_attempts`, `locked_until`, `must_change_password`, `verification_status`, `verified_by`, `verified_at`, temporary `village_name`) |
| `roles` | System roles: `OWNER`, `MANAGER`, `STAFF`, `OPERATOR`, `MECHANIC`, `FARMER` |
| `user_roles` | Composite PK `(user_id, role_id)` supporting future multi-role users |
| `permissions` | 55 atomic `module:action` capabilities |
| `role_permissions` | Composite PK `(role_id, permission_id)` (158 seeded mappings) |
| `auth_sessions` | Rotating refresh sessions (`refresh_token_hash` SHA-256 only, `token_family_id`, composite FK ensuring successor belongs to same user + family) |
| `auth_audit_logs` | Append-only security audit log (blocks `UPDATE`/`DELETE` via trigger; strips credential keys) |

```mermaid
erDiagram
  users ||--o{ user_roles : "user_id"
  roles ||--o{ user_roles : "role_id"
  roles ||--o{ role_permissions : "role_id"
  permissions ||--o{ role_permissions : "permission_id"
  users ||--o{ auth_sessions : "user_id"
  auth_sessions |o--o| auth_sessions : "replaced_by (same user + family)"
  users |o--o{ auth_audit_logs : "actor / target"
```

### Migrations & Runner
- Runner: [backend/src/db/migrate.js](backend/src/db/migrate.js) (`pg_advisory_lock(42081901)`, SHA-256 checksum validation, transactional execution per file with `-- no-transaction` opt-out).
- `001_auth_rbac.sql` — 6 core Auth & RBAC tables + `auth_audit_logs` + triggers & constraints.
- `002_auth_policy_updates.sql` — `must_change_password`, `verification_status`, `verified_by`/`verified_at`, `village_name`, `PASSWORD_RESET` revocation reason.
- `003_user_search_indexes.sql` — `pg_trgm` extension, GIN trigram indexes on `full_name` and `village_name`, composite `(is_active, id)` B-tree.

---

## 6. Authentication, Onboarding & Session Management

- **Login (`/login`):** One common login page for all 6 roles (phone normalized to E.164 `+91...`). Backend returns verified roles & permissions; no manual role dropdown.
- **Public Farmer Registration (`/register`):** Open to **`FARMER` only**. Strict Zod schema rejects injected privileged role fields. Farmers can **log in immediately** (`verification_status = 'ACTIVE'`, `verified_at = NULL`); identity verification is reserved for linking pre-existing private farmer records in Module 02.
- **Employee Onboarding (`/settings/users/new`):** Owner-only single-select role dropdown (`Manager`, `Staff`, `Operator`, `Mechanic` — `OWNER` and `FARMER` blocked on backend). Generates a cryptographically random **one-time temporary password** (shown once, stored only as `bcryptjs` hash, never logged) with `must_change_password = true`. Backend blocks module routes with `403 PASSWORD_CHANGE_REQUIRED` until changed.
- **Access & Refresh Tokens:**
  - Short-lived `HS256` JWT access token (`15m`, minimal claims `{ sub, sid, tv, roles }`), held **in memory only**.
  - Rotating opaque refresh token (32 random bytes, stored strictly as 64-char hex SHA-256 hash in `auth_sessions`), delivered in an `HttpOnly; SameSite=Lax; Path=/api/auth` cookie (`Secure` in production).
  - Protected requests perform **one indexed DB lookup** verifying active session status, `is_active`, `token_version`, and current permissions for **immediate revocation**.
  - Replaying a rotated refresh token triggers **family-wide revocation + `token_version` bump**, committed **before** returning `401 TOKEN_REUSE_DETECTED`.
  - Frontend uses a **single-flight refresh mutex** and shared `bootstrapPromiseRef` (safe under React 19 `StrictMode`).
- **Role-Changing Policy (MVP):** Role-changing (`PUT /api/users/:id/roles`) is **disabled and unmounted (`404`)** for this MVP while preserving the underlying RBAC tables.

---

## 7. API Contracts (Implemented)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | DB connectivity check (`200 ok` / `503 degraded`) |
| `POST` | `/api/auth/register` | Public (rate-limited) | Farmer self-registration (strict — rejects roles) |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticate all 6 roles |
| `POST` | `/api/auth/refresh` | Refresh cookie + Origin check | Rotate refresh session & issue new access token |
| `POST` | `/api/auth/logout` | Refresh cookie + Origin check | Revoke current session & clear cookie |
| `GET` | `/api/auth/me` | Bearer JWT | Return live authenticated user, roles & permissions |
| `POST` | `/api/auth/change-password` | Bearer JWT | Replace temporary/current password & issue fresh session |
| `GET` | `/api/users/roles` | `users:read` | List system roles |
| `GET` | `/api/users` | `users:read` | Server-side paginated/filtered users + real counts (`tab`, `search`, `role`, `status`, `page`, `limit`) |
| `POST` | `/api/users` | `users:manage` | Create employee (`MANAGER`/`STAFF`/`OPERATOR`/`MECHANIC` only) & return one-time temp password |
| `POST` | `/api/users/:id/reset-password` | `users:manage` | Reset password, revoke sessions, force change, return one-time temp password |
| `PATCH` | `/api/users/:id/verify` | `users:verify` | Mark farmer identity verified (for future record linking) |
| `PATCH` | `/api/users/:id/deactivate` | `users:manage` | Soft-deactivate user & revoke sessions (last active `OWNER` protected) |
| `PATCH` | `/api/users/:id/reactivate` | `users:manage` | Reactivate deactivated account & clear lockout |

Full role-by-permission matrix is documented in [docs/modules/01-auth-rbac-lld.md](docs/modules/01-auth-rbac-lld.md).

---

## 8. User Searching, Filtering & Pagination

- **Server-side PostgreSQL queries** (never loading all users into React memory):
  - Default page size `10` (options `10`, `25`, `50`), deterministic `ORDER BY u.id ASC`, matching `COUNT(*)`, clickable page numbers + `Prev`/`Next`.
  - `classifyUserSearch()` routes **parameterized SQL** to exact PK B-tree (`u.id = $1`), exact unique phone B-tree (`u.phone = $1`), partial phone `ILIKE`, or text `ILIKE` backed by `pg_trgm` GIN indexes.
  - Frontend uses **`300 ms` debouncing** and TanStack Query **`AbortSignal` cancellation** so stale responses never overwrite newer results.
- **Complexity (no `O(1)` myth):**
  - B-tree exact ID / phone lookup: **`O(log N)`**.
  - `pg_trgm` GIN substring search: approx. **`O(T · log V + k)`** (query trigrams × vocabulary + heap recheck); slower writes on `INSERT`/`UPDATE`.
  - `OFFSET` pagination: **`O(O + L)`** (keyset pagination recommended if deep offsets ever grow large).
  - At small dev counts (`N = 116`), PostgreSQL intentionally chooses `Seq Scan` (~3 heap pages, `0.03–0.13 ms`); forced-index `EXPLAIN ANALYZE` confirmed `users_pkey`, `users_phone_key`, `idx_users_full_name_trgm`, `idx_users_active`, and `idx_users_active_id` are all valid and ready as data grows.

---

## 9. Frontend Screens (Module 01)

- **`/`** — Public Landing Page (`#245943` / `#F5F7F4` / `#172B21`, `Inter` + `Noto Sans Devanagari`, English/Hindi switch, 7 cohesive local agricultural photos, 5 service cards, no watermarks or fake availability).
- **`/login`** — Split-screen common login for all 6 roles (`+91` prefix, show/hide password, EN/HI).
- **`/register`** — Public farmer registration (no role dropdown, immediate sign-in confirmation).
- **`/change-password`** — Forced password change screen when `mustChangePassword = true`.
- **`/workspace`** — Minimal authenticated workspace showing live user profile & active permissions (no fake operational data).
- **`/settings/users`** — Two tabs (**Internal Users** default, **Farmer Accounts**), real backend counts, debounced search, role/status filters, server-side pagination, read-only role badges, password reset, deactivate & reactivate.
- **`/settings/users/new`** — Owner employee creation with explicit single-select role dropdown and one-time copyable temporary password card.

---

## 10. Security Decisions

- `bcryptjs` password hashing & dummy timing-shield compare for unknown/inactive phones.
- SHA-256 hashing of opaque refresh tokens (`auth_sessions`); zero plaintext secrets in DB, logs, or audit metadata.
- Rate limiting (`express-rate-limit`) + per-account lockout (`failed_login_attempts`, `locked_until`).
- CSRF protection via Bearer access token + `SameSite=Lax`, `Secure` (prod), strict CORS allowlist, and `Origin` checks on cookie endpoints.
- `helmet` security headers, Zod input validation, 100% parameterized SQL, Pino log redaction, append-only `auth_audit_logs`.
- `pg_advisory_xact_lock(42081902)` prevents concurrent deactivation of the last active `OWNER`.
- `.env` files and `DEMO_CREDENTIALS.local.md` excluded via `.gitignore`.

---

## 11. Local Setup & Startup

### Prerequisites
- Node.js 20+ (verified on `v24.14.1`)
- PostgreSQL 16 (with two clean databases: `dharti_agri_dev` and `dharti_agri_test`)

### Backend Setup
```powershell
cd backend
npm install
Copy-Item .env.example .env
# Edit .env: set DATABASE_URL, JWT_ACCESS_SECRET (32+ chars), BOOTSTRAP_OWNER_*, and optional DEMO_USER_PASSWORD
npm run migrate
npm run seed
npm run bootstrap:owner
npm run seed:demo   # optional dev/test only: writes credentials to git-ignored DEMO_CREDENTIALS.local.md
npm run dev         # http://localhost:4000
```

### Frontend Setup
```powershell
cd frontend
npm install
npm run dev         # http://localhost:5173 (proxies /api -> http://localhost:4000)
```

> **Note:** Demo seed accounts (1 Owner, 1 Manager, 2 Staff, 10 Operators, 1 Mechanic, 100 Farmers) are fictional development-only quantities — **not** permanent workforce limits — and `seed:demo` refuses to run outside `dev`/`test` databases.

---

## 12. Verification Results

- **Backend Tests (`npx vitest run` from `D:\ODOO\dharti-agri-rentals\backend`):** **24/24 passed**
  - `tests/unit.test.js`: 17/17 passed (phone normalization, bcryptjs, temp password generator, JWT expiry/tamper, SHA-256 refresh hashes, env validation, strict farmer registration schema, `requirePasswordChanged`, RBAC/anti-IDOR helpers, `classifyUserSearch`, audit credential stripping).
  - `tests/auth.integration.test.js`: 7/7 passed against live PostgreSQL `dharti_agri_test` (idempotent migrations `001`–`003`, seed & bootstrap, login/lockout, expired token, refresh rotation, concurrent refresh serialization, committed replay detection, logout revocation, immediate farmer login, disabled `PUT /api/users/:id/roles` returning `404`, employee temp password flow, Owner reset, deactivate/reactivate, last-Owner `409`, append-only audit logs).
- **Frontend Production Build (`npm run build`):** Succeeded (`dist/index.html`, CSS `33.76 kB`, JS `502.21 kB`, all 7 images included).
- **Live DB Seed & Pagination Checks (`dharti_agri_dev`):** Verified idempotency (`created: 0, skipped: 114` on re-run), non-overlapping pages (`10/25/50`), and `EXPLAIN ANALYZE` query plans.

---

## 13. Technical Interview Highlights

1. **Why commit before throwing on refresh-token replay?** Throwing inside `withTransaction` triggers `ROLLBACK`, which would undo the `REUSE_DETECTED` family revocation and `token_version` bump. Returning `{ ok: false, error }` commits the revocation first, then throws `401`.
2. **Why `pg_advisory_xact_lock` for last-Owner protection?** Two concurrent Owner deactivations under `READ COMMITTED` could each see "1 other active Owner" and leave zero active owners. The transaction-scoped advisory lock serializes those checks cleanly.
3. **Why composite FK `(replaced_by_session_id, user_id, token_family_id)`?** Prevents a bug from chaining a refresh session across different users or token families.
4. **Why separate `auth_sessions` and `token_version`?** `auth_sessions` protects the long-lived refresh window (logout, replay detection), while bumping `token_version` kills previously minted access tokens across all devices immediately — without Redis.
5. **Why `FOR UPDATE` + separate role query in `findUserByIdForUpdate`?** PostgreSQL forbids `FOR UPDATE` directly alongside `GROUP BY` / aggregates (`0A000`), so locking `users` first keeps row locking correct and error-free.
6. **Why no `O(1)` claim for B-tree/GIN search?** B-tree search is `O(log N)`; `pg_trgm` GIN scales roughly with query trigrams + posting list size (`O(T · log V + k)`), not constant time.
