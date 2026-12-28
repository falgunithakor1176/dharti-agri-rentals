# Dharti Agri Rentals — Master Test Plan

**Environment:** `dharti_agri_test` (strictly isolated; `dharti_agri_dev` never reset/truncated)  
**Branch:** `develop` · **Migrations:** `001–014`  
**Frameworks:** Vitest + Supertest (backend API, DB, concurrency, security, perf) · Vite production build (frontend bundle & compile check) · Manual QA checklist (browser UI/E2E)

---

## 1. Scope & Strategy
- Cover all **14 Core Business Modules** end-to-end across positive, negative, boundary, authorization (RBAC + object-level IDOR), database constraint, concurrency, financial reconciliation, and performance layers.
- Never weaken, delete, or skip any of the **71 baseline automated tests**.
- Independently hand-calculate expected monetary decimals in tests — never call production helpers to assert expected values.
- Clearly distinguish **Automated Verified** from **Manual Browser QA Pending** and **External Blockers** (no online payment gateway configured).

## 2. Test Suites Inventory (`backend/tests/`)
| Suite File | Focus | Tests |
|---|---|---:|
| `unit.test.js` | Password hashing, tokens, phone normalization, Zod schemas | 17 |
| `geo.test.js` | Coordinate validation, bigha/acre exact decimal math | 7 |
| `frontendValidation.test.js` | Phone parity, equipment schema, GPS pairs, map clustering, IST dates | 5 |
| `auth.integration.test.js` | Migrations `001–014` idempotency, JWT/refresh rotation, replay, lockout, employee reset | 9 |
| `masterData.integration.test.js` | Villages, farmers, fields, duplicates, linking, `LIKE` escape, pagination, audit | 6 |
| `fleetOperators.integration.test.js` | Fleet CRUD, status transitions, versioned rates, operator linking & races | 4 |
| `workflow.integration.test.js` | Bookings, GiST scheduling, P0 job IDOR, assisted execution, `008` confirm/dispute/auto-invoice | 8 |
| `fuel.integration.test.js` | Module 08: D1–D10, WAC, safe reversal, `PAID` block, `paid_at` cash flow, concurrency, fill-to-fill | 10 |
| `modules09to14.integration.test.js` | Modules 09, 10, 04-Wages, 11–12-Ext, 13, 14 integration & concurrency | 5 |
| `qaMasterSuite.integration.test.js` | `BUG-QA-01/02/04/05` regressions, E2E-001/007/009, security, concurrency races, DB constraints, perf | 5 |
| **Total** | | **76** |

## 3. Safety Rules
- Every integration test asserts `SELECT current_database() AS name === 'dharti_agri_test'` before any cleanup.
- Zero real payments, zero SMS/WhatsApp notifications, zero credentials in test logs or commits.
