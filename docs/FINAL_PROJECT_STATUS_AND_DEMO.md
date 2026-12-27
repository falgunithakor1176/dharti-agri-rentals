# Dharti Agri Rentals — Final Project Status Matrix & Demo Walkthrough

**Branch:** `develop` (`main` untouched; no commits or pushes performed without explicit approval)  
**Migrations Applied (`dharti_agri_dev` & `dharti_agri_test`):** `001` through `014`  
**Stack:** React + Vite (code-split) + Tailwind CSS · Node.js + Express 5 · PostgreSQL 16 (`pg` parameterized SQL) · Zod · TanStack Query · Leaflet · Vitest + Supertest

---

## 1. Master 14-Module Status Matrix

| # | Core Module | Migration(s) | Automated Status | Manual Browser QA | Notes |
|---:|---|---|---|---|---|
| 01 | Authentication & RBAC | `001–003` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | JWT + rotating HttpOnly refresh cookie, lockout, temp-pwd reset, role-aware post-login redirects |
| 02 | Farmer Management (Villages & Fields) | `004` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | 1,201 dev farmers, 41 villages, Leaflet coverage map w/ clustering & outlier framing |
| 03 | Equipment Management | `005`, `009`, `010` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | Status transitions, `consumes_fuel` (D10), preventive service tracking, active-assignment guards |
| 04 | Operator Management & Wages | `005`, `012` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | Skills, wage versions, GiST leave, 1:1 login linking, duplicate-safe wage calc, review/approve/pay, `/wages` self-service |
| 05 | Booking Management | `006`, `008` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | FIFO queue, priority override, searchable farmer picker, cancel request/approve/reject |
| 06 | Scheduling & Allocation | `006–008` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | GiST conflict-free allocation, IST timing rules, `allowPast` override |
| 07 | Job Management | `006–008` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | Operator-first P0 IDOR fix, explicit assisted execution, farmer confirm/dispute, `FuelLogDrawer` integration |
| 08 | Diesel & Fuel Management | `009` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | Direct + optional depot (D1–D10), WAC, `paid_at` cash flow, `PAID` reversal blocked (`409`), immutable ledger, fill-to-fill `L/hr` |
| 09 | Maintenance Management | `010` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | Breakdowns, preventive hour/date alerts, mechanic assignment & isolation, verify/close separation, spare parts WAC |
| 10 | Tool Rental Management | `011` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | Concurrency-safe checkout, partial/full return, late/damage fees, deposit separation, shared `invoices` engine |
| 11 | Invoice & Billing | `006`, `008`, `011`, `013` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | 0% GST, auto-issue on confirm (`SAVEPOINT`), tool rental invoices, A4 print/PDF, immutable credit notes, guarded cancel |
| 12 | Payment Management | `006`, `011`, `013` | `AUTOMATED_TESTS_PASSED` | `BLOCKED` (online gateway) | Offline Cash/UPI + receipts + Owner-approved refunds implemented. **Online payment gateway blocked: no provider/credentials configured.** |
| 13 | Subsidy & Follow-up Management | `014` | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | Internal user-entered tracking for subsidy claims & post-harvest straw reaper follow-ups |
| 14 | Reports & Analytics | All | `AUTOMATED_TESTS_PASSED` | `MANUAL_QA_PENDING` | Role-scoped live PostgreSQL KPIs, honest Operating Margin disclaimer, machine running costs, formula-safe CSV export |

---

## 2. Explicit Blockers & Honest Limitations

1. **Online Payment Gateway (`Module 12`):** No provider (e.g., Razorpay) or API credentials are configured. `/api/billing/payment-capabilities` explicitly returns `onlineGatewayEnabled: false`. Manual UPI references are honestly tagged `MANUAL_ENTRY` and never presented as gateway-verified.
2. **Interactive Browser QA:** Chrome remote debugging is unavailable in this environment, so live click-through across all 6 roles, mobile viewports, and EN/HI toggles remains `MANUAL_QA_PENDING`.
3. **Paid Fuel Purchase Refund Workflow (`Module 08`):** Reversing a `PAID` diesel purchase is **blocked (`409 PAID_PURCHASE_REVERSAL_BLOCKED`)** so real cash outflows never disappear from historical reports. Only `UNPAID` erroneous bills or `DEPOT_TANK` issues may be reversed.
4. **Full Vendor AP / Partial Supplier Settlements:** Deferred by approved Decision **D7**.
5. **Operating Margin Disclaimer (`Module 14`):** `Billed Rental Revenue − Fuel Expense − Closed Maintenance − Operator Wages` excludes loan EMIs, depreciation, and taxes. Never labeled "net profit."
6. **Non-fabricated data:** Zero fake subsidy schemes, penalties, salaries, or depot tanks are seeded.

---

## 3. Odoo Hackathon End-to-End Demo Walkthrough

1. **Public Landing → Farmer Self-Registration:** Register a farmer account (`/register`), browse services & active versioned rates.
2. **Offline Farmer → Assisted Booking (`/farmers` → `/bookings`):** Staff searches 1,201 seeded farmers, books `Tractor + Rotavator`, verifies FIFO queue & rate snapshot lock.
3. **Manager Scheduling (`/bookings`):** Assigns eligible tractor, rotavator & operator with GiST conflict-free slot check.
4. **Operator Execution (`/jobs` → `/fuel`):** Operator logs in (redirects straight to `/workspace`), starts assigned job, records a direct pump diesel refuel with receipt reference inside `JobsPage`, completes job with end meter.
5. **Farmer Confirmation / Dispute → Auto-Invoice (`/jobs` → `/billing`):** Farmer confirms completed work → system auto-issues 0% GST invoice (`INV-00001`). Staff records partial UPI (`MANUAL_ENTRY`) + final Cash payment → printable A4 receipt.
6. **Breakdown → Mechanic Repair (`/maintenance`):** Operator reports breakdown → Manager assigns Mechanic → Mechanic logs spare part consumed & marks `READY_FOR_VERIFICATION` → Manager verifies & closes ticket.
7. **Tool Rental (`/tools`):** Staff checks out Battery Sprayer w/ refundable deposit → returns tool → shared `invoices` table issues 0% GST bill while keeping deposit separate.
8. **Operator Wages (`/wages`):** Manager calculates wage from completed job (historical rate snapshot) & reviews → Owner approves/adjusts & pays → Operator views own wage history.
9. **Owner Analytics (`/reports`):** View live Operating Margin (with honest disclaimer), machine-wise revenue vs fuel/maintenance cost, subsidy receivables, pending follow-ups, and download formula-safe `invoices.csv`.

---

## 4. Technical-Round Defense Highlights

- **Modular monolith, zero unnecessary infra:** Express 5 + PostgreSQL 16 (`pg` parameterized SQL) — no Redis, Kafka, or microservices overhead.
- **Exact decimal accounting:** Every monetary/litre/WAC/reconciliation calculation uses PostgreSQL `NUMERIC` (never JS floats).
- **Concurrency safety:** GiST exclusion constraints (`bookings` & `rates` & `leave`), partial unique indexes (`uq_invoices_booking_active`, `uq_tool_rental_active_unit`, `uq_operator_wage_job`), `FOR UPDATE` row locks, `FOR NO KEY UPDATE` on `users`, and consistent global lock order (`fuel_tanks → fuel_purchases → fuel_logs → bookings → jobs → operators → equipment → users`).
- **Immutability & auditability:** Append-only triggers (`prevent_row_modification()`) on `auth_audit_logs`, `master_data_audit_logs`, `fuel_stock_movements`, and `spare_part_movements`; immutable `invoice_credit_notes`.
- **Frontend performance:** Route-level `React.lazy()` + `Suspense` code splitting keeps every module page as its own small chunk (`3.7–64 kB`).
