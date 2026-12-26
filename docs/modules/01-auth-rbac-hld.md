# Module 01 — Authentication & RBAC (High-Level Design)

**Status:** Finalized (Module 01 Complete)  
**Scope:** Centralized authentication across all 6 roles (`OWNER`, `MANAGER`, `STAFF`, `OPERATOR`, `MECHANIC`, `FARMER`), session lifecycle, RBAC, internal/farmer account separation, employee temporary password onboarding, owner safety guards, and security auditing.  
**Related LLD:** [01-auth-rbac-lld.md](01-auth-rbac-lld.md)

---

## 1. Goals & Responsibilities

- Authenticate **6 roles through one centralized auth system** (`users`, `roles`, `user_roles`, `permissions`, `role_permissions`, `auth_sessions`, `auth_audit_logs`) — **no separate login tables per role**.
- **Public registration (`/register`)** is open to **`FARMER` only** (strict schema rejects privileged role injection). Farmers **can log in immediately** without mandatory pre-verification; identity verification (`verified_at`) is required later before linking pre-existing private farmer business records.
- **Internal employee provisioning (`/settings/users/new`)** is Owner-only, single-select among `MANAGER`, `STAFF`, `OPERATOR`, and `MECHANIC` (`OWNER` is bootstrap-only; `FARMER` is excluded). Generates a cryptographically random **one-time temporary password** with forced first-login change (`must_change_password = true`).
- **Users & Access (`/settings/users`)** cleanly separates **Internal Users** (default tab) and **Farmer Accounts** with server-side search (`pg_trgm` GIN + B-tree indexes), filtering, real counts, pagination (`10 / 25 / 50`), password reset, deactivate, and reactivate. Assigned roles are **read-only badges**; **role-changing is disabled for this MVP** (API route removed). Farmers *without* login accounts live in the future Farmer Master Data module (`farmers`).
- Support **multi-role DB capability** (`user_roles` composite PK) for future flexibility.
- Provide **immediate revocation** on logout, deactivation, password change/reset, role change, or token-reuse detection.
- Enforce **atomic permissions (`module:action`)** and **object-level authorization** (anti-IDOR) on the backend.
- Protect against **deactivating or demoting the last active `OWNER`**, and block promoting ordinary farmer accounts to privileged employee roles.
- Maintain an **append-only security audit trail** (`auth_audit_logs`) with zero stored credentials.

### Non-Goals (Explicitly Out of Scope for Module 01)
- External OAuth/SSO providers or fake OTP flows.
- Business modules (farmers master data, villages, fleet, bookings, scheduling, jobs, billing, maintenance).

---

## 2. Authentication Strategy & Trade-Offs

**Chosen Design:** **Hybrid Session-Backed Auth**
- **Access Token (JWT, `HS256`, 15 min):** Held in frontend **memory only**, sent via `Authorization: Bearer`.
- **Refresh Token (opaque 32 random bytes, 7 days default):** Stored **only as SHA-256 hash** in PostgreSQL `auth_sessions`, transmitted via `HttpOnly; SameSite=Lax; Path=/api/auth` cookie (`Secure` in production).

| Option | Pros | Cons | Decision |
|---|---|---|---|
| Stateless-only JWT | No DB lookup | Cannot revoke instantly on logout/firing/role change without blocklist/Redis | Rejected |
| Server-side cookie session only | Instant revocation | Every route needs CSRF protection | Viable, slightly heavier CSRF surface |
| **Hybrid JWT + `auth_sessions` DB check** | Instant revocation (session status + `token_version`), replay-attack detection, device tracking, Bearer API routes immune to CSRF, **no Redis required** | **One indexed DB lookup per protected request** | **Selected** |

> **Accuracy note:** Because immediate revocation and live RBAC state are required, every protected API request executes **one indexed authorization query** against `users`, `auth_sessions`, `user_roles`, `role_permissions`, and `permissions`. At Dharti's scale (~15–50 internal users), this is sub-millisecond and far simpler/safer than distributed caches.

---

## 3. Component Architecture

```mermaid
flowchart LR
  subgraph Client["React Frontend (Planned - Phase C)"]
    API["API Client (Memory JWT + Single-Flight Refresh)"]
    CTX["AuthContext + ProtectedRoute"]
    NAV["Role-Based Navigation Shell"]
  end

  subgraph Server["Express 5 Backend"]
    R_AUTH["/api/auth routes"]
    R_USER["/api/users routes"]
    MW_AUTH["authenticate middleware"]
    MW_PERM["requirePermission / assertSelfOrPermission"]
    S_AUTH["auth.service"]
    S_USER["users.service"]
    RE_AUTH["auth.repository"]
    RE_USER["users.repository"]
    RE_AUDIT["audit.repository"]
  end

  DB[("PostgreSQL 16")]

  API --> R_AUTH
  API --> R_USER
  R_AUTH --> MW_AUTH
  R_USER --> MW_AUTH --> MW_PERM
  R_AUTH --> S_AUTH
  R_USER --> S_USER
  S_AUTH --> RE_AUTH
  S_AUTH --> RE_AUDIT
  S_USER --> RE_USER
  S_USER --> RE_AUTH
  S_USER --> RE_AUDIT
  MW_AUTH --> RE_AUTH
  RE_AUTH --> DB
  RE_USER --> DB
  RE_AUDIT --> DB
```

---

## 4. Security Architecture Overview

| Threat | Mitigation |
|---|---|
| Credential stuffing / brute force | `express-rate-limit` on `/login` & `/refresh` + per-account lockout (`failed_login_attempts` / `locked_until`) |
| User enumeration via timing | Dummy `bcryptjs` compare when phone does not exist or account is inactive; generic `401` message |
| Stolen database dump | `bcryptjs` salted hashes for passwords; SHA-256 hashes only for refresh tokens; zero secrets in repo |
| Refresh token theft / replay | Rotation on every refresh + `token_family_id` reuse detection revoking the entire family & bumping `token_version` (committed before returning `401`) |
| Revoked/deactivated user still using JWT | Live check of `auth_sessions.revoked_at`, `expires_at`, `users.is_active`, and `users.token_version` on every protected request |
| Privilege escalation / horizontal IDOR | Server-side `requirePermission(code)` + `assertSelfOrPermission()` helper; client never supplies roles/permissions |
| CSRF | Access token in Bearer header (not cookie); cookie-reading `/refresh` & `/logout` enforce `SameSite=Lax`, `Secure` (prod), strict CORS, and `Origin` validation |
| Accidental lockout of entire business | `pg_advisory_xact_lock` prevents deactivating or stripping `OWNER` from the last active owner |
| Credential leaks in logs/audit | Pino redaction + `audit.repository` forbidden-key sanitizer |
| Phone format mismatch duplicates | Canonical E.164 normalization (`normalizePhone`) applied before Zod output, lookup, and insert |

---

## 5. Key Lifecycle Decisions

- **Bootstrap & Employee Provisioning:** Initial `OWNER` is created strictly via `npm run bootstrap:owner` using env vars (idempotent, serialized with advisory lock `42081902`). Employees (`MANAGER`, `STAFF`, `OPERATOR`, `MECHANIC`) are provisioned by the Owner with a one-time generated temporary password and mandatory first-login change (`must_change_password = true`, backend `403 PASSWORD_CHANGE_REQUIRED` guard).
- **Farmer Registration & Unlinked Accounts:** Farmers self-register at `/register` (`FARMER` hardcoded) and can sign in immediately (`verification_status = 'ACTIVE'`, `verified_at = NULL`). Staff identity verification is preserved for safely linking pre-existing private farmer business records in Module 02. Farmers without login accounts remain supported.
- **Soft deactivation & reactivation:** Users are never hard-deleted because historical records reference `users.id`; Owner can deactivate (revoking sessions immediately) and reactivate accounts.
- **Development demo seed (`npm run seed:demo`):** Refuses to run in production; creates idempotent fictional demo accounts (1 Manager, 2 Staff, 10 Operators, 1 Mechanic, 5 Farmers) while preserving existing Owner/accounts, writing credentials to git-ignored `DEMO_CREDENTIALS.local.md`. Demo quantities are not workforce limits.
- **Concurrent browser tabs:** Backend serializes refresh calls with `FOR UPDATE`; the frontend uses a **single-flight refresh promise** (`apiClient.js`) and `bootstrapPromiseRef` (`authContext.jsx`) so React 19 `StrictMode` and parallel `401` responses share one refresh call and never hang on loading.

---

## 6. Operational & Failure Modes

- **Database unavailable:** `/api/health` returns `503`; auth requests fail closed (`500`/`503`), never granting access.
- **Invalid env configuration:** Server refuses to start (`Zod` validation in `env.js`), including requiring `COOKIE_SECURE=true` in `production`.
- **Duplicate/edited migration:** Migration runner aborts loudly on SHA-256 checksum mismatch and prevents concurrent runs via `pg_advisory_lock(42081901)`.
