# Security Review — Module 01 (Authentication, RBAC & Foundation)

**Date:** 2026-12-26  
**Reviewer Role:** Senior Application Security Engineer (initial focused review)  
**Scope:** Module 01 (`backend/` Auth, Users, Audit, DB migrations/seeders, Express middleware; `frontend/` Auth context, API client, routes, UI; repository & dependency hygiene).  
**Branch:** `develop` (merged to `main` after passing all verification checks)

> **Honest Disclaimer:** This focused review verifies the implemented controls for Module 01 in a local development/test environment. It does **not** certify the application as completely secure or production-ready — production deployment still requires TLS termination, database SSL configuration, reverse-proxy `trust proxy`, external monitoring/alerting, backups, and full penetration testing after business modules are built.

---

## 1. Summary of Security Findings & Fixes Applied

| ID | Severity | Area | Finding | Status |
|---|---|---|---|---|
| `SEC-F01` | **Medium** | Rate Limiting / Auth | `POST /api/auth/change-password` had no route-level rate limiter, allowing repeated `currentPassword` guesses with a stolen short-lived token. | ✅ **Fixed** — attached `authLimiter`. |
| `SEC-F02` | **Medium** | Availability / NAT DoS | `/api/auth/refresh` shared the strict `20 / 15 min` `authLimiter` with `/login` and `/register`; multiple staff behind one office/farm NAT could exhaust each other's login quota during routine token refreshes. | ✅ **Fixed** — added separate `createRefreshRateLimiter` (`max: Math.max(AUTH_RATE_LIMIT_MAX * 6, 120)`). |
| `SEC-F03` | **Medium** | CSRF Defense-in-Depth | `assertTrustedOrigin` checked `Origin` only when present, without inspecting browser Fetch Metadata (`Sec-Fetch-Site`). | ✅ **Fixed** — rejects `Sec-Fetch-Site: cross-site` with `403 CSRF_ORIGIN_BLOCKED` while preserving non-browser API clients. |
| `SEC-F04` | **Medium** | Account Enumeration | Deactivated accounts returned `401 ACCOUNT_INACTIVE` ("Account is deactivated. Contact the owner."), revealing that a phone number exists and is deactivated. | ✅ **Fixed** — returns generic `401 INVALID_CREDENTIALS` externally while still recording `LOGIN_BLOCKED_INACTIVE` in `auth_audit_logs`. |
| `SEC-F05` | **Low** | JWT Hardening | Access tokens enforced `HS256` algorithm allowlist but lacked `issuer` (`iss`) and `audience` (`aud`) validation. | ✅ **Fixed** — enforced `issuer: 'dharti-agri-rentals'` and `audience: 'dharti-api'` in `signAccessToken` and `verifyAccessToken`. |
| `SEC-F06` | **Low** | Input / Search Hardening | Raw `%` and `_` characters in `ILIKE` user searches acted as SQL LIKE wildcards. | ✅ **Fixed** — added `escapeLikePattern()` and `ESCAPE '\'` on all `ILIKE` search clauses. |
| `SEC-F07` | **Low** | Dev Dependencies | `npm audit` reported **2 moderate** advisories in `minimatch` (`7.0.0–11.0.7`) pulled transitively by **`nodemon`** (dev-only). Production backend (`--omit=dev`) and frontend both have **0 vulnerabilities**. | ℹ️ **Accepted / Monitored** — no breaking `--force` downgrade to `nodemon@3.1.11`; revisit when `nodemon` updates. |
| `SEC-F08` | **Medium** | Production Config *(Pending Deploy)* | `pg` pool does not yet configure TLS (`ssl`) and Express does not yet configure `app.set('trust proxy', 1)` for deployments behind Nginx/cloud load balancers. | ⏳ **Open (Pre-Production)** — configure before any non-local deployment. |
| `SEC-F09` | **Low** | Enumeration Trade-Off | `POST /api/auth/register` returns `409 PHONE_ALREADY_REGISTERED` and locked accounts return `401 ACCOUNT_LOCKED`. | ℹ️ **Accepted Trade-Off** — UX clarity for legitimate farmers/locked staff, mitigated by strict rate limiting. |
| `SEC-F10` | **Low** | CSP / Inline Styles | Helmet defaults include `'unsafe-inline'` in `style-src` for dev convenience; no `script-src` inline scripts allowed. | ⏳ **Open (Pre-Production)** — tighten CSP when deploying behind HTTPS CDN. |

*(Critical findings found: **0**. High findings found: **0**. All actionable Medium/Low code issues fixed on `develop`.)*

---

## 2. Controls Verified (Checklist & Evidence)

### Authentication Security
- **Password hashing:** `bcryptjs` with configurable rounds (`BCRYPT_ROUNDS=12` in `.env`, `10` in fast tests); dummy bcrypt compare shields unknown/inactive phone timing (`backend/src/utils/password.js`).
- **Access tokens:** `HS256` algorithm allowlist, `15m` expiry, minimal claims (`sub`, `sid`, `tv`, `roles`), `iss`/`aud` verified (`backend/src/utils/tokens.js`).
- **Refresh rotation & replay detection:** 32-byte random opaque tokens stored solely as 64-char hex SHA-256 digests in `auth_sessions`; `FOR UPDATE` row locking serializes concurrent refreshes; replaying a rotated token revokes the entire `token_family_id`, bumps `users.token_version`, logs `REFRESH_REUSE_DETECTED`, and **commits before returning `401`**.
- **Immediate revocation:** Every protected request runs one indexed DB check (`getActiveAuthContext`) confirming `auth_sessions.revoked_at IS NULL`, `expires_at > now()`, `users.is_active = true`, `verification_status = 'ACTIVE'`, and `token_version = jwt.tv`.
- **Temp password & forced change:** `generateTemporaryPassword()` uses `crypto.randomInt`; displayed **once** on `POST /api/users` and `POST /api/users/:id/reset-password`; `requirePasswordChanged` blocks `/api/users/*` with `403 PASSWORD_CHANGE_REQUIRED` until updated.
- **Rate limiting & lockout:** Strict `authLimiter` on `/login`, `/register`, `/change-password`; dedicated higher `refreshLimiter` on `/refresh`; atomic SQL counter locks account after `AUTH_MAX_FAILED_ATTEMPTS`.

### Authorization Security
- Backend RBAC enforced via `requirePermission(...)` on every `/api/users` route; anti-IDOR helper `assertSelfOrPermission` ready for scoped business modules.
- Public `/api/auth/register` uses `.strict()` Zod schema rejecting any injected `role`/`roleCodes` field and hardcodes `FARMER`.
- `POST /api/users` allows **only** `MANAGER`, `STAFF`, `OPERATOR`, `MECHANIC` (rejects `OWNER`/`FARMER` with `400 ROLE_NOT_ASSIGNABLE`).
- Role-changing endpoint `PUT /api/users/:id/roles` is **unmounted (`404`)** for this MVP.
- Last active `OWNER` protected against deactivation via `pg_advisory_xact_lock(42081902)` (`409 LAST_OWNER_PROTECTED`).
- Self-registered farmers keep `verified_at = NULL` so future private farmer records cannot be claimed without staff identity verification.

### Database Security
- **100% parameterized SQL** (`$1, $2...`) — zero string concatenation of user input; LIKE wildcards escaped.
- Strict DB constraints: normalized E.164 phone regex, `token_version >= 1`, `is_active = (deactivated_at IS NULL)`, composite FK on `auth_sessions (replaced_by_session_id, user_id, token_family_id)`, append-only `auth_audit_logs` trigger.
- Advisory-locked, checksum-verified transactional migration runner (`migrate.js`).
- Separate `dharti_agri_dev` and `dharti_agri_test` databases; `seedDemo.js` refuses to run in `production` or non-`dev`/`test` DB names.

### Frontend, API & Repository Hygiene
- Access tokens stored **strictly in JS memory** (zero `localStorage`/`sessionStorage` tokens).
- Refresh token in `HttpOnly; SameSite=Lax; Path=/api/auth` cookie (`Secure` enforced in production by `env.js`).
- Zero `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval`, or `new Function` hits across `frontend/src/`.
- `helmet()` headers verified (`x-content-type-options: nosniff`, `x-frame-options: SAMEORIGIN`, `x-powered-by` removed).
- `CORS` restricted to exact `CORS_ORIGINS` allowlist with `credentials: true`.
- Git history & index contain **zero** `.env` files, `DEMO_CREDENTIALS.local.md`, `node_modules/`, `dist/`, or DB dumps.
- Pino logger redacts `authorization`, `cookie`, `set-cookie`, passwords, and tokens; `audit.repository.js` strips sensitive keys before inserting JSONB metadata.

---

## 3. Dependency Vulnerability Audit (Read-Only)

| Package Set | Result |
|---|---|
| `backend` production (`npm audit --omit=dev`) | **0 vulnerabilities** |
| `frontend` all (`npm audit`) | **0 vulnerabilities** |
| `backend` dev (`npm audit`) | **2 moderate** (`minimatch` via dev-only `nodemon >= 3.1.12`; fix requires breaking downgrade to `nodemon@3.1.11` — intentionally not forced) |

---

## 4. Test & Build Verification Results

- **Backend tests (`npx vitest run` on `dharti_agri_test`):** **24/24 passed** (`7.63 s` — `unit.test.js` 17/17, `auth.integration.test.js` 7/7), including `Sec-Fetch-Site: cross-site`, deactivated-login generic `401`, wrong JWT `iss`/`aud`, `escapeLikePattern`, `%` wildcard search, and Helmet security headers.
- **Frontend production build (`npm run build`):** **Passed** (`3.83 s` — `dist/index.html`, CSS `33.76 kB`, JS `502.21 kB`).

---

## 5. Remaining Pre-Production Limitations

1. Enable PostgreSQL TLS (`ssl`) and configure `DATABASE_URL` with least-privilege DB role (not `postgres` superuser) in production.
2. Set `app.set('trust proxy', 1)` when running behind Nginx/cloud load balancers so rate limiting tracks real client IPs.
3. Add expired-session cleanup job (`DELETE FROM auth_sessions WHERE expires_at < now() - interval '30 days'`).
4. Add real SMS/WhatsApp verification or invitation links if moving beyond temporary password handover.
5. Revisit CSP headers and centralized error/security alerting before public launch.
6. Code-split large frontend bundles if needed after business modules are added.

---

## 6. Technical Interview Q&A

1. **Why validate `Sec-Fetch-Site` in addition to `Origin`?** Some browsers or edge cases omit `Origin` on certain requests; Fetch Metadata (`Sec-Fetch-Site: cross-site`) is browser-controlled and cannot be spoofed by JavaScript, giving strong CSRF defense-in-depth while leaving non-browser API tests unaffected.
2. **Why separate `refreshLimiter` from `authLimiter`?** Login/register/password-change are credential-guessing targets and need tight limits. Silent refreshes happen routinely for legitimate users — sharing one IP bucket behind a shared farm/office NAT causes self-inflicted lockouts.
3. **Why escape `%` and `_` in `ILIKE` even with parameterized SQL?** Parameterization prevents SQL injection (altering query structure), *not* LIKE-pattern wildcard expansion. Escaping `\%` and `\_` ensures searching `"%"` matches a literal percent sign instead of scanning and returning every row.
4. **Why verify `iss` and `aud` on JWTs even with a strong secret?** If another internal tool or future service ever shares a signing key, `iss`/`aud` stops a token minted for Service B from being accepted by Service A.
5. **Why not run `npm audit fix --force` on the `nodemon` warning?** `nodemon` is a local dev-only file watcher never shipped to production; `--force` introduces breaking version downgrades (`nodemon@3.1.11`) without reducing production attack surface.

---

## 7. Addendum — Priority 0 Job-Level Authorization & Operator Account Linking (2026-12-27)

### Findings Fixed
| ID | Severity | Area | Finding & Fix |
|---|---|---|---|
| `SEC-F11` | **High** | Object-Level Authorization (IDOR) | `OPERATOR` requests against `/api/jobs`, `/api/jobs/:id`, `/api/jobs/start`, `/api/jobs/:id/complete`, `/api/bookings/operator-assignments`, and `/api/operators/me` lacked transactional ownership and active-profile enforcement. **Fixed** by adding `isDeskUser()` and `assertOperatorAssignedToSlot()` in `backend/src/modules/jobs/jobs.service.js` (locks `operators WHERE user_id = $1 FOR SHARE`, validates `is_active = true`, `employment_status <> 'INACTIVE'`, and active `operator_assignments` inside the mutation transaction), passing `req.auth` from `jobs.routes.js`, and filtering eligible active profiles in `bookings.service.js` (`getOperatorAssignments`) and `operators.service.js` (`getMyOperatorProfile`). |
| `SEC-F12` | **Medium** | Operator Account Linking Integrity | Added safe 1:1 linking (`GET /api/operators/unlinked-users`, `POST /api/operators/from-user`, `POST /api/operators/:id/link-user`, `DELETE /api/operators/:id/link-user`) with active `OPERATOR`-role checks, explicit `identityConfirmed: true`, no automatic phone-based linking, no overwriting of mismatched phones/names, `OWNER`-only unlink with mandatory `reason`, `409 OPERATOR_HAS_ACTIVE_JOB` block during `IN_PROGRESS` jobs, strict deadlock-free lock order (`users FOR NO KEY UPDATE -> operators FOR UPDATE`, preventing an FK `FOR KEY SHARE` deadlock against concurrent `startJob` inserts caught by regression tests), specific `23505` constraint mapping, and append-only `master_data_audit_logs` records (`OPERATOR_CREATED_FROM_USER`, `OPERATOR_LINKED_USER`, `OPERATOR_UNLINKED_USER`). |

### Verification Notes
- Automated regression tests added in `backend/tests/workflow.integration.test.js` (IDOR, unlinked, inactive, `IN_PROGRESS` unlink block, concurrent `startJob` vs `unlinkUser` race, immediate JWT revocation on unlink) and `backend/tests/fleetOperators.integration.test.js` (eligibility filters, negative linking checks, phone-mismatch non-overwrite, Race A & Race B concurrency, `OWNER`-only unlink, audit log verification).
- Interactive browser E2E testing remains pending (Chrome remote debugging unavailable in the test environment).
