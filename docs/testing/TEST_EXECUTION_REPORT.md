# Dharti Agri Rentals — Test Execution Report

**Date:** 2026-12-27  
**Branch:** `develop` (`main` untouched; zero commits/pushes)  
**Test Database:** `dharti_agri_test` (`dharti_agri_dev` untouched)  
**Migrations:** `001–014`

---

## 1. Summary Metrics

| Metric | Result |
|---|---:|
| Total automated test suites | **10** |
| Total automated test cases | **76** |
| Executed | **76** |
| **Passed** | **76** |
| **Failed** | **0** |
| **Skipped** | **0** |
| Blocked (external gateway / browser) | **Online payment gateway** (`BLK-01`), **Live Chrome E2E** (`BLK-02`) |
| Single-command runtime (`npm test`) | **41.31s** |
| Frontend production build (`vite build`) | **PASSED** (`3061 modules`, `2.01s`, code-split) |

## 2. Suite-by-Suite Results

| Suite | Passed / Total | Duration |
|---|---:|---:|
| `tests/auth.integration.test.js` | 9 / 9 | 6,287 ms |
| `tests/workflow.integration.test.js` | 8 / 8 | 5,937 ms |
| `tests/fleetOperators.integration.test.js` | 4 / 4 | 5,128 ms |
| `tests/fuel.integration.test.js` | 10 / 10 | 4,522 ms |
| `tests/qaMasterSuite.integration.test.js` | 5 / 5 | 4,230 ms |
| `tests/modules09to14.integration.test.js` | 5 / 5 | 4,036 ms |
| `tests/masterData.integration.test.js` | 6 / 6 | 3,760 ms |
| `tests/unit.test.js` | 17 / 17 | 366 ms |
| `tests/frontendValidation.test.js` | 5 / 5 | 40 ms |
| `tests/geo.test.js` | 7 / 7 | 10 ms |

## 3. Financial, Concurrency & Security Highlights

- **Defects discovered & fixed during QA:** **4 new HIGH-severity billing/payment/refund defects** (`BUG-QA-01`, `BUG-QA-02`, `BUG-QA-04`, `BUG-QA-05`) plus **2 prior fuel defects** (`BUG-QA-03`, `BUG-QA-06`) — all documented in [BUG_REPORT.md](file:///D:/ODOO/dharti-agri-rentals/docs/testing/BUG_REPORT.md) and locked down with regression tests.
- **Concurrency verified (`dharti_agri_test`):** double bookings, operator unlink vs `startJob`, parallel `depot-issue`, parallel `completeJob` vs `depot-issue`, double tool checkout, duplicate wage generation, parallel partial payments after credit note, parallel refund execution, and parallel spare-parts stock deduction — zero deadlocks, zero negative inventory, zero overcollection.
- **Performance measurements (`QA-PERF-01`):**
  - `GET /api/reports/overview`: **`364 ms`** (multi-table aggregate across all operational & financial tables)
  - `GET /api/farmers?search=Ramesh&page=1&limit=10`: **`41 ms`**
  - `EXPLAIN ANALYZE` (`farmers` `ILIKE`): **`0.035 ms`**
- **Frontend bundle:** Main `index` chunk `960.61 kB` (gzip `278.93 kB`); all feature routes split into lazy chunks (`3.70 kB – 64.57 kB`; `CoverageMap` `164.45 kB`).

## 4. Final Release Readiness Verdict

**`AUTOMATED_BACKEND_AND_BUILD_VERIFIED — MANUAL_BROWSER_QA_PENDING`**

Ready for **interactive manual browser QA** (using [MANUAL_E2E_CHECKLIST.md](file:///D:/ODOO/dharti-agri-rentals/docs/testing/MANUAL_E2E_CHECKLIST.md)) and hackathon demo walkthrough. Not cleared for real-money production payments until an online payment gateway provider & credentials are configured (`BLK-01`).
