# Module 01 — Authentication & RBAC (Low-Level Design)

**Status:** Finalized (Module 01 Complete)  
**Source Files:** [001_auth_rbac.sql](../../backend/migrations/001_auth_rbac.sql) · [002_auth_policy_updates.sql](../../backend/migrations/002_auth_policy_updates.sql) · [003_user_search_indexes.sql](../../backend/migrations/003_user_search_indexes.sql) · [auth module](../../backend/src/modules/auth/) · [users module](../../backend/src/modules/users/) · [audit module](../../backend/src/modules/audit/)  
**Related HLD:** [01-auth-rbac-hld.md](01-auth-rbac-hld.md)

---

## 1. Database Schema (6 Core Tables + 1 Supporting Audit Table)

All timestamps are `TIMESTAMPTZ` (UTC stored; displayed in `Asia/Kolkata`). Foreign keys use `ON DELETE RESTRICT` to protect audit/historical integrity.

### 1.1 ER Diagram

```mermaid
erDiagram
  users ||--o{ user_roles : "user_id"
  roles ||--o{ user_roles : "role_id"
  users |o--o{ user_roles : "assigned_by"
  roles ||--o{ role_permissions : "role_id"
  permissions ||--o{ role_permissions : "permission_id"
  users ||--o{ auth_sessions : "user_id"
  auth_sessions |o--o| auth_sessions : "replaced_by (same user + family)"
  users |o--o{ auth_audit_logs : "actor_user_id"
  users |o--o{ auth_audit_logs : "target_user_id"
  auth_sessions |o--o{ auth_audit_logs : "session_id"

  users {
    BIGINT id PK
    TEXT full_name
    VARCHAR phone UK
    TEXT email UK
    TEXT password_hash
    VARCHAR preferred_language
    BOOLEAN is_active
    TIMESTAMPTZ deactivated_at
    INTEGER token_version
    SMALLINT failed_login_attempts
    TIMESTAMPTZ locked_until
    TIMESTAMPTZ last_login_at
    TIMESTAMPTZ password_changed_at
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }

  roles {
    SMALLINT id PK
    VARCHAR code UK
    TEXT name
    TEXT description
    BOOLEAN is_system
    TIMESTAMPTZ created_at
  }

  user_roles {
    BIGINT user_id PK, FK
    SMALLINT role_id PK, FK
    BIGINT assigned_by FK
    TIMESTAMPTZ assigned_at
  }

  permissions {
    SMALLINT id PK
    VARCHAR code UK
    VARCHAR module
    TEXT description
    TIMESTAMPTZ created_at
  }

  role_permissions {
    SMALLINT role_id PK, FK
    SMALLINT permission_id PK, FK
    TIMESTAMPTZ granted_at
  }

  auth_sessions {
    UUID id PK
    BIGINT user_id FK
    CHAR refresh_token_hash UK
    UUID token_family_id
    UUID replaced_by_session_id FK
    VARCHAR device_label
    INET ip_address
    TEXT user_agent
    TIMESTAMPTZ expires_at
    TIMESTAMPTZ last_used_at
    TIMESTAMPTZ revoked_at
    VARCHAR revoked_reason
    TIMESTAMPTZ created_at
  }

  auth_audit_logs {
    BIGINT id PK
    VARCHAR event_type
    BIGINT actor_user_id FK
    BIGINT target_user_id FK
    UUID session_id FK
    INET ip_address
    TEXT user_agent
    JSONB metadata
    TIMESTAMPTZ created_at
  }
```

### 1.2 Key Constraints & Indexes

| Table | Key Constraints | Indexes |
|---|---|---|
| `users` | `phone UNIQUE` + E.164 regex `^\+[1-9][0-9]{9,14}$`; `length(password_hash) >= 20`; `preferred_language IN ('en','hi')`; `token_version >= 1`; `failed_login_attempts >= 0`; `is_active = (deactivated_at IS NULL)`; `must_change_password` (002); `verification_status IN ('ACTIVE','PENDING_VERIFICATION','DEACTIVATED')` (002); `(verification_status='DEACTIVATED')=(NOT is_active)` (002); `(verified_at IS NULL)=(verified_by IS NULL)` (002); `village_name` temp field (002); `trg_users_set_updated_at` | PK `(id)`; UNIQUE `(phone)`; partial UNIQUE `(lower(email)) WHERE email IS NOT NULL`; partial `(id) WHERE is_active`; partial `(verification_status) WHERE verification_status='PENDING_VERIFICATION'` |
| `roles` | `code UNIQUE` (`^[A-Z][A-Z0-9_]*$`); `btrim(name) <> ''` | PK `(id)`; UNIQUE `(code)` |
| `user_roles` | **Composite PK `(user_id, role_id)`**; FKs `RESTRICT` | PK `(user_id, role_id)`; `(role_id)` |
| `permissions` | `code UNIQUE` (`^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$`) | PK `(id)`; UNIQUE `(code)`; `(module)` |
| `role_permissions` | **Composite PK `(role_id, permission_id)`**; FKs `RESTRICT` | PK `(role_id, permission_id)`; `(permission_id)` |
| `auth_sessions` | `refresh_token_hash CHAR(64) UNIQUE` (lowercase hex SHA-256); `UNIQUE (id, user_id, token_family_id)`; composite FK `(replaced_by_session_id, user_id, token_family_id)` → same table; `expires_at > created_at`; `(revoked_at IS NULL) = (revoked_reason IS NULL)`; `replaced_by_session_id <> id`; `revoked_reason` enum check | PK `(id)`; UNIQUE `(refresh_token_hash)`; partial `(user_id) WHERE revoked_at IS NULL`; `(token_family_id)`; `(expires_at)` |
| `auth_audit_logs` | `event_type` uppercase check; `trg_auth_audit_logs_immutable` blocks `UPDATE`/`DELETE` | PK `(id)`; `(target_user_id, created_at DESC)`; `(event_type, created_at DESC)` |

### 1.3 Infrastructure Table & Advisory Locks
- `schema_migrations (filename TEXT PK, checksum CHAR(64) NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`
- Advisory lock `42081901` — serializes concurrent migration runs (`pg_advisory_lock`).
- Advisory lock `42081902` — serializes `OWNER` bootstrap, deactivation, and role-removal checks (`pg_advisory_xact_lock`).

### 1.4 Normalization Note
All 7 tables satisfy **3NF / BCNF**: multi-role and role-permission mappings use composite-key junctions (`user_roles`, `role_permissions`); no redundant role/permission names or plaintext secrets are copied into sessions or audit rows. `auth_sessions` uses the composite unique key `(id, user_id, token_family_id)` strictly as an FK target to guarantee successor chain integrity across the same user and token family.

---

## 2. Seeded Roles & Permission Matrix

**Seeded Roles (6 active login roles):** `OWNER`, `MANAGER`, `STAFF`, `OPERATOR`, `MECHANIC`, `FARMER`.  
*(55 atomic `module:action` permissions, 158 role-permission mappings in `backend/src/db/seed.js`; `OWNER` receives all permissions; `FARMER` receives minimal scoped permissions: `villages:read`, `rates:read`, `bookings:read`, `bookings:create`, `invoices:read`, `payments:read`; `OWNER`, `MANAGER`, and `STAFF` hold `users:verify` for future private-record linking.)*

| Module | Permission(s) | `OWNER` | `MANAGER` | `STAFF` | `OPERATOR` | `MECHANIC` |
|---|---|:-:|:-:|:-:|:-:|:-:|
| Users & Config | `users:read` | ✅ | ✅ | — | — | — |
| | `users:manage`, `roles:manage`, `config:manage` | ✅ | — | — | — | — |
| Audit | `audit:read` | ✅ | ✅ | — | — | — |
| Villages / Farmers | `villages:read` | ✅ | ✅ | ✅ | ✅ | — |
| | `villages:manage` | ✅ | ✅ | — | — | — |
| | `farmers:read` | ✅ | ✅ | ✅ | ◐ | — |
| | `farmers:write` | ✅ | ✅ | ✅ | — | — |
| Equipment / Rates | `equipment:read` | ✅ | ✅ | ✅ | ✅ | ✅ |
| | `equipment:manage`, `rates:manage` | ✅ | ✅ | — | — | — |
| | `rates:read` | ✅ | ✅ | ✅ | — | — |
| Operators | `operators:read` | ✅ | ✅ | ✅ | ◐ | — |
| | `operators:manage` | ✅ | ✅ | — | — | — |
| Bookings / Queue / Schedule | `bookings:read`, `schedule:read` | ✅ | ✅ | ✅ | ◐ | 👁 *(schedule)* |
| | `bookings:create`, `bookings:update` | ✅ | ✅ | ✅ | — | — |
| | `queue:override`, `schedule:manage` | ✅ | ✅ | — | — | — |
| Field Jobs & Fuel | `jobs:read` | ✅ | ✅ | ✅ | ◐ | 👁 |
| | `jobs:execute` | ✅ | ✅ | — | ◐ | — |
| | `jobs:adjust` | ✅ | ✅ | — | — | — |
| | `meter_readings:create` | ✅ | ✅ | — | ◐ | ✅ |
| | `fuel_logs:read` | ✅ | ✅ | ✅ | — | — |
| | `fuel_logs:create` | ✅ | ✅ | ✅ | ◐ | — |
| | `follow_ups:manage` | ✅ | ✅ | ✅ | ◐ | — |
| Tools | `tools:checkout`, `tools:checkin` | ✅ | ✅ | ✅ | — | — |
| | `tools:override_fee` | ✅ | ✅ | — | — | — |
| Maintenance / Spares | `maintenance:read` | ✅ | ✅ | ✅ | ◐ | ✅ |
| | `breakdowns:report` | ✅ | ✅ | ✅ | ◐ | ✅ |
| | `maintenance:manage`, `spare_parts:consume` | ✅ | ✅ | — | — | ✅ |
| | `spare_parts:read` | ✅ | ✅ | ✅ | — | ✅ |
| | `spare_parts:restock` | ✅ | ✅ | — | — | — |
| Billing / Payments | `invoices:read/create/issue`, `payments:read/record`, `deposits:settle` | ✅ | ✅ | ✅ | — | — |
| | `invoices:cancel`, `refunds:approve` | ✅ | ✅ | — | — | — |
| Wages | `wages:read` | ✅ | ✅ | — | ◐ | — |
| | `wages:manage` | ✅ | ✅ | — | — | — |
| Capital Finance | `loans:read/manage`, `subsidy:read/manage` | ✅ | — | — | — | — |
| Analytics | `analytics:read_ops` | ✅ | ✅ | ✅ | — | — |
| | `analytics:read_financial` | ✅ | — | — | — | — |
| | `reports:export` | ✅ | ◐ | — | — | — |

*(**◐** indicates object-level / scope filtering enforced in each future module's service layer via `assertSelfOrPermission` or operator-assignment query filters.)*

---

## 3. REST API Contracts

### 3.1 Auth Endpoints (`/api/auth`)

| Method | Path | Auth | Rate Limit | Request Body / Cookie | Success Response | Error Codes |
|---|---|---|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Yes | `{ fullName, phone, villageName, password, confirmPassword, preferredLanguage? }` *(strict — rejects roles)* | `201` `{ user, message }` (`FARMER`, `ACTIVE`, `verifiedAt: null`) | `400`, `409` (`PHONE_ALREADY_REGISTERED`), `429` |
| `POST` | `/api/auth/login` | Public | Yes | `{ phone, password, deviceLabel? }` | `200` `{ accessToken, user }` + `Set-Cookie: dharti_refresh` | `400`, `401` (`INVALID_CREDENTIALS`, `ACCOUNT_INACTIVE`, `ACCOUNT_LOCKED`), `403` (`ACCOUNT_PENDING_VERIFICATION`), `429` |
| `POST` | `/api/auth/change-password` | Bearer JWT | No | `{ currentPassword, newPassword, confirmNewPassword }` | `200` `{ accessToken, user }` + rotated cookie | `400`, `401` (`INVALID_CURRENT_PASSWORD`) |
| `POST` | `/api/auth/refresh` | Refresh cookie + Origin check | Yes | Cookie `dharti_refresh` | `200` `{ accessToken, user }` + rotated `Set-Cookie` | `401` (`MISSING_REFRESH`, `INVALID_REFRESH`, `TOKEN_REUSE_DETECTED`, `SESSION_REVOKED`, `REFRESH_EXPIRED`, `ACCOUNT_INACTIVE`), `403` (`CSRF_ORIGIN_BLOCKED`), `429` |
| `POST` | `/api/auth/logout` | Refresh cookie + Origin check | No | Cookie `dharti_refresh` | `200` `{ ok: true }` + cleared cookie | `403` (`CSRF_ORIGIN_BLOCKED`) |
| `GET` | `/api/auth/me` | Bearer JWT | No | Header `Authorization: Bearer <jwt>` | `200` `{ user }` | `401` (`MISSING_TOKEN`, `TOKEN_EXPIRED`, `INVALID_TOKEN`, `SESSION_REVOKED`) |

### 3.2 User & Role Endpoints (`/api/users`)

All `/api/users` endpoints enforce **`requirePasswordChanged`** (`403 PASSWORD_CHANGE_REQUIRED` if `must_change_password = true`).

| Method | Path | Required Permission | Request Query / Body | Success Response | Error Codes |
|---|---|---|---|---|---|
| `GET` | `/api/users/roles` | `users:read` | — | `200` `{ roles }` | `401`, `403` |
| `GET` | `/api/users` | `users:read` | `?tab=internal\|farmers\|all&search=&role=&status=all\|active\|deactivated&page=1&limit=10` | `200` `{ users, pagination, counts }` | `400`, `401`, `403` |
| `POST` | `/api/users` | `users:manage` | `{ fullName, phone, email?, preferredLanguage?, roleCodes[] }` *(only `MANAGER`, `STAFF`, `OPERATOR`, `MECHANIC` allowed)* | `201` `{ user, temporaryPassword }` *(returned once)* | `400` (`ROLE_NOT_ASSIGNABLE`), `401`, `403`, `409` |
| `POST` | `/api/users/:id/reset-password` | `users:manage` | Param `id` | `200` `{ user, temporaryPassword }` *(revokes sessions)* | `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/api/users/:id/verify` | `users:verify` | Param `id` | `200` `{ user }` *(sets `verified_at` for linking)* | `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/api/users/:id/deactivate` | `users:manage` | Param `id` | `200` `{ user }` | `400`, `401`, `403`, `404`, `409` (`LAST_OWNER_PROTECTED`) |
| `PATCH` | `/api/users/:id/reactivate` | `users:manage` | Param `id` | `200` `{ user }` | `400`, `401`, `403`, `404` |

> **MVP Policy:** `PUT /api/users/:id/roles` is **intentionally unmounted/disabled** (`404 Not Found`) for this MVP. Employee roles are assigned only during Owner-controlled creation (`POST /api/users`), and `FARMER` is assigned automatically during public farmer registration (`POST /api/auth/register`). The underlying `roles`, `permissions`, `user_roles`, and `role_permissions` tables are preserved for future multi-role / role-editing support.

### 3.3 Standard Error Shape
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "details": [{ "field": "phone", "message": "Enter a valid 10-digit phone number..." }]
  },
  "requestId": "uuid"
}
```

### 3.4 Health Endpoint
- `GET /api/health` → `200 { "status": "ok" }` or `503 { "status": "degraded" }` (executes `SELECT 1`).

---

## 4. Detailed Sequence Flows

### 4.1 Login Flow
```mermaid
sequenceDiagram
  participant C as Client
  participant A as AuthController / Service
  participant DB as PostgreSQL

  C->>A: POST /api/auth/login (phone, password)
  A->>A: Zod + normalizePhone() -> E.164
  A->>DB: SELECT user by normalized phone
  alt User missing or inactive
    A->>A: dummyVerifyPassword() (timing shield)
    A->>DB: INSERT auth_audit_logs
    A-->>C: 401 Generic Error
  else Account locked_until > now()
    A->>DB: INSERT auth_audit_logs
    A-->>C: 401 ACCOUNT_LOCKED
  else Bad password
    A->>DB: Increment failed_login_attempts (+ lock if threshold hit)
    A->>DB: INSERT auth_audit_logs
    A-->>C: 401 INVALID_CREDENTIALS or ACCOUNT_LOCKED
  else Valid password
    A->>DB: BEGIN -> reset failures + load roles/perms + insert auth_sessions (hashed token) + audit -> COMMIT
    A-->>C: 200 { accessToken (15m), user } + HttpOnly refresh cookie
  end
```

### 4.2 Refresh Rotation, Concurrency & Replay Detection
```mermaid
sequenceDiagram
  participant C as Client (single-flight)
  participant A as AuthService
  participant DB as PostgreSQL

  C->>A: POST /api/auth/refresh (cookie)
  A->>A: Origin CSRF check + SHA-256 hash cookie
  A->>DB: BEGIN
  A->>DB: SELECT auth_sessions WHERE refresh_token_hash = $1 FOR UPDATE
  alt Not found
    A->>DB: COMMIT
    A-->>C: 401 INVALID_REFRESH (clear cookie)
  else revoked_reason = 'ROTATED' (REPLAY!)
    A->>DB: Revoke all active rows in token_family_id (REUSE_DETECTED)
    A->>DB: Increment users.token_version
    A->>DB: INSERT auth_audit_logs (REFRESH_REUSE_DETECTED)
    A->>DB: COMMIT (MUST commit before throwing!)
    A-->>C: 401 TOKEN_REUSE_DETECTED (clear cookie)
  else Valid active session & active user
    A->>DB: INSERT successor auth_sessions (same user_id + token_family_id)
    A->>DB: UPDATE old session -> ROTATED, replaced_by_session_id = newId
    A->>DB: Load current roles/perms
    A->>DB: COMMIT
    A-->>C: 200 { accessToken, user } + rotated cookie
  end
```

### 4.3 Protected Request Authorization Flow
1. Extract `Authorization: Bearer <token>`; verify `HS256` signature, expiry, `issuer` (`dharti-agri-rentals`), `audience` (`dharti-api`), and required claims (`sub`, `sid`, `tv`).
2. Execute **one indexed DB lookup** (`getActiveAuthContext`):
   - `auth_sessions.id = sid`, `user_id = sub`, `revoked_at IS NULL`, `expires_at > now()`.
   - `users.id = sub`, `is_active = true`, `token_version = tv`.
   - Aggregate current `roles` and `permissions`.
3. Missing row → `401 SESSION_REVOKED`.
4. `requirePermission(code)` checks `req.auth.permissionSet.has(code)` → `403 FORBIDDEN`.
5. Resource endpoints call `assertSelfOrPermission(req, ownerUserId, overridePerm)` (or scope SQL `WHERE` clause).

### 4.4 Last Active Owner Protection
- Both `deactivateUser` and `assignRoles` run `SELECT pg_advisory_xact_lock(42081902)` inside their transaction.
- Locks target user `FOR UPDATE`.
- If the change would deactivate an active `OWNER` or strip `OWNER` from an active owner, verifies `COUNT(other active OWNERs) >= 1`; otherwise rejects `409 LAST_OWNER_PROTECTED`.
- On valid change: increments `token_version`, revokes all active sessions (`USER_DEACTIVATED` / `ROLE_CHANGED`), and writes `auth_audit_logs`.

---

## 5. Technical Details & Edge Cases

- **Phone normalization (`normalizePhone`):** `"98765 43210"`, `"09876543210"`, `"91-9876543210"`, and `"+919876543210"` all normalize to `"+919876543210"` before lookup, validation, and insert.
- **Audit credential stripping:** `recordAuthAudit` drops any metadata key matching `password`, `password_hash`, `refresh_token`, `access_token`, `token`, `secret`, etc.
- **Concurrent duplicate refresh caveat:** Two uncoordinated simultaneous requests with the same old refresh cookie will serialize on `FOR UPDATE`. Request 1 rotates and commits; Request 2 wakes up, sees `revoked_reason = 'ROTATED'`, and correctly triggers `REUSE_DETECTED`. Therefore, **the frontend API client must use a single-flight refresh mutex** so parallel `401` responses share one network refresh.

---

## 6. Technical Round Q&A Prep

1. **Why not store raw refresh tokens in PostgreSQL?** If the DB is dumped, raw tokens let attackers impersonate every user for 7 days. Storing SHA-256 hashes (safe because 32-byte random tokens have 256 bits of entropy) turns a DB leak into unusable hashes.
2. **Why commit on replay detection instead of throwing inside `withTransaction`?** Throwing inside a transaction wrapper triggers `ROLLBACK`, which would silently undo the `REUSE_DETECTED` family revocation and `token_version` bump! Returning `{ ok: false, error }` lets the wrapper `COMMIT` first, then the service throws.
3. **Why use `pg_advisory_xact_lock` for the last-Owner check?** Two admins concurrently clicking "Deactivate" on each other's `OWNER` account could each count `1 other owner` under plain `READ COMMITTED` and leave **zero active owners**. The transaction-scoped advisory lock serializes those checks cleanly.
4. **Why composite FK `(replaced_by_session_id, user_id, token_family_id)`?** A simple FK to `auth_sessions(id)` would allow a bug to link User A's session to User B's successor or cross token families. The composite FK enforces chain integrity at the database level.
5. **What is the difference between `token_version` and `auth_sessions.revoked_at`?** `auth_sessions.revoked_at` invalidates both the refresh session *and* that specific session's access token; `token_version` lets us bump one integer on `users` to invalidate every previously minted access token across all devices immediately.
