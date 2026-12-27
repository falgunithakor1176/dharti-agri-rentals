# Master Test Cases Catalog (Key New & Regression Cases)

| Test ID | Type | Module | Scenario & Expected Result | Suite |
|---|---|---|---|---|
| `QA-BUG-01` | Negative / Security | 12 | Cross-farmer refund request (`farmer2` → `farmer1` invoice) returns `403 REFUND_ACCESS_DENIED`; refund > eligible returns `400 REFUND_EXCEEDS_ELIGIBLE`. | `qaMasterSuite` |
| `QA-BUG-02` | Positive / Integration | 10, 11 | Tool rental invoice (`booking_id = NULL`) opens cleanly via `GET /api/billing/invoices/:id` with exact `350.00`; cross-farmer returns `403`. | `qaMasterSuite` |
| `QA-BUG-04` | Negative / Financial | 11, 12 | After ₹400 credit note on ₹2,000 invoice, paying ₹1,800 fails with `400 OVERPAYMENT_NOT_ALLOWED`; exact remaining is `1600.00`. | `qaMasterSuite` |
| `QA-BUG-05` | Negative / Financial | 12 | `DEPOSIT_REFUND` of ₹600 against ₹500 held deposit fails with `400 DEPOSIT_OVER_REFUND`. | `qaMasterSuite` |
| `QA-CONC-01` | Concurrency | 12 | Two parallel ₹1,000 partial payments against ₹1,600 balance: exactly one `201`, one `400`; final ₹600 brings balance to exact `0.00`. Parallel refund execution: one `200`, one `409`. | `qaMasterSuite` |
| `QA-CONC-02` | Concurrency | 09 | Two parallel 4-unit spare-part consumptions against 5 units: one `201`, one `409`; final stock exact `1.000` / `₹150.0000`. | `qaMasterSuite` |
| `QA-SEC-01` | Security | All | Malformed IDs return `400`, SQLi `' OR 1=1 --` returns empty `200`, `MECHANIC`/`OPERATOR`/`FARMER` get `403` on `/api/reports/overview`, `STAFF` gets `403` on `/api/wages`. | `qaMasterSuite` |
| `QA-DB-01` | DB Integrity | All | Immutable `master_data_audit_logs` rejects `DELETE`, negative `spare_parts.current_qty` rejected, orphan `invoices` (no booking/tool) rejected, wage adjustment w/o reason rejected. | `qaMasterSuite` |
| `QA-PERF-01` | Performance | 02, 14 | Measures `/api/reports/overview`, `/api/farmers?search=QA`, and `EXPLAIN ANALYZE` execution time on `farmers`. | `qaMasterSuite` |
| `FUEL-01..10` | Pos/Neg/Conc | 08 | D1 no fake tanks, D10 eligibility, D6 suppliers, D2/D5 depot, WAC + blocked reversal, direct refuel + credit/receipt + idempotency, `paid_at` cash flow, **`409 PAID_PURCHASE_REVERSAL_BLOCKED`**, concurrent issue race, concurrent `completeJob` vs fuel race, fill-to-fill `L/hr`. | `fuel` |
| `M09..M14` | Pos/Neg/Conc | 04,09–14 | Mechanic isolation & verify-close, tool double-checkout race, duplicate wage race, credit notes, honest gateway status, subsidy/follow-up, role-scoped reports & CSV. | `modules09to14` |
