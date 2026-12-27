# Requirement Traceability Matrix (All 14 Core Modules)

| Core # | Requirement / Business Rule | Implementation Path | Automated Test Suite(s) | Status |
|---:|---|---|---|---|
| **01** | Auth, JWT + rotating refresh cookie, lockout, employee temp password, last-Owner lock | `auth/`, `users/`, `001–003` | `auth.integration.test.js`, `unit.test.js` | `AUTOMATED_TESTS_PASSED` |
| **02** | Villages, farmers, fields, exact bigha conversion, shared phones, safe login linking | `villages/`, `farmers/`, `fields/`, `004` | `masterData.integration.test.js`, `geo.test.js` | `AUTOMATED_TESTS_PASSED` |
| **03** | Equipment CRUD, status transitions, active assignment block, `consumes_fuel` (D10) | `equipment/`, `services/`, `005`, `009`, `010` | `fleetOperators.integration.test.js`, `frontendValidation.test.js`, `fuel.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **04** | Operators, skills, GiST leave, 1:1 login linking, wage calc/review/approve/pay, `/wages/my` | `operators/`, `wages/`, `005`, `012` | `fleetOperators.integration.test.js`, `modules09to14.integration.test.js`, `qaMasterSuite.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **05** | Booking creation, rate snapshot lock, FIFO queue, cancel request/approve/reject | `bookings/`, `006`, `008` | `workflow.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **06** | GiST conflict-free scheduling, IST guards, concurrent double-booking prevention | `bookings/`, `006–008` | `workflow.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **07** | Operator-first execution, P0 IDOR fix, assisted workflow, farmer confirm/dispute | `jobs/`, `006–008` | `workflow.integration.test.js`, `fuel.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **08** | Direct + optional depot fuel (D1–D10), WAC, `paid_at` cash flow, `PAID` block, fill-to-fill `L/hr` | `fuel/`, `009` | `fuel.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **09** | Breakdowns, preventive alerts, mechanic isolation, verify/close, spare parts WAC | `maintenance/`, `010` | `modules09to14.integration.test.js`, `qaMasterSuite.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **10** | Tool rental checkout race guard, partial/full return, deposit separation, shared invoice | `tools/`, `011` | `modules09to14.integration.test.js`, `qaMasterSuite.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **11** | 0% GST auto-invoicing (`SAVEPOINT`), tool invoices (`LEFT JOIN`), credit notes, cancel guard | `billing/`, `billingExtensions`, `006`, `008`, `011`, `013` | `workflow.integration.test.js`, `modules09to14.integration.test.js`, `qaMasterSuite.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **12** | Cash/UPI partial payments, overcollection block after credit note, deposit refund cap, Owner refunds | `billing/`, `billingExtensions`, `006`, `011`, `013` | `workflow.integration.test.js`, `modules09to14.integration.test.js`, `qaMasterSuite.integration.test.js` | `AUTOMATED_TESTS_PASSED` (`BLOCKED`: online gateway) |
| **13** | Subsidy claim tracking (user-entered) & straw reaper/farmer follow-ups | `subsidy/`, `014` | `modules09to14.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
| **14** | Role-scoped PostgreSQL analytics, honest Operating Margin, CSV export, perf check | `reports/` | `modules09to14.integration.test.js`, `qaMasterSuite.integration.test.js` | `AUTOMATED_TESTS_PASSED` |
