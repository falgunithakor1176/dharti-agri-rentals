# Dharti Agri Rentals — Master Business Workflow, Role Responsibilities & RBAC Specification

**Document Role:** Canonical Approved Business & Authorization Source of Truth  
**Status:** All 14 Core Business Modules Implemented on `develop` (Migrations `001–014`)  
**Branch:** `develop` (all existing uncommitted changes preserved; `main` untouched)  
**Architecture:** Modular Monolith · React + Vite + Tailwind CSS · Node.js + Express 5 · PostgreSQL 16 (`pg`, parameterized SQL)

---

## 1. Business Overview

**Dharti Agri Rentals** hires out agricultural machinery, implements, operators, and small tools to ~1,200 small farmers across ~40 villages near Indore (soybean in monsoon, wheat in winter). Core fleet baseline (demo-seeded, configurable): 8 tractors, 5 rotavators, 5 seed drills, 2 combine harvesters, 2 straw reapers, small tools (sprayers & water pumps), and 10 operators.

Core operational realities guiding this specification:
- **Role separation:** Owner governs the business; Manager runs daily operations; Staff handles routine office desk work; Operator executes field work; Mechanic maintains machines; Farmer consumes and pays for services; the System automates repetitive validation, math, and document generation.
- **Rural offline reality:** Some farmers and operators lack smartphones, internet, or login accounts. Offline records and explicitly audited assisted workflows remain first-class — never bypassed silently and never fabricated.
- **Financial integrity:** 0% GST on agricultural machinery hire, historical rates locked at booking creation, exact PostgreSQL `NUMERIC` math, Cash/UPI payments strictly separated from deferred dues and refundable deposits, zero gateway-verification claims on manually entered UPI references.

---

## 2. Original 14-Core-Module Roadmap vs. Technical Numbering

> **Important:** Business module numbers (**1–14**) are distinct from technical implementation docs (`01`, `02A–02C`, ...) and PostgreSQL migration filenames (`001–014`). Existing migrations are **never** renamed or renumbered.

| Core # | Business Module | Current Tech / Migration Mapping | Implementation Status |
|---:|---|---|---|
| **1** | **Authentication & RBAC** | `auth/`, `users/` · Migrations `001–003` | Implemented & verified |
| **2** | **Farmer Management** *(incl. Villages & Fields)* | `villages/`, `farmers/`, `fields/` · Migration `004` | Implemented & stabilized (EN/HI, GPS map w/ clustering & outlier framing) |
| **3** | **Equipment Management** | `equipment/`, `services/` · Migration `005` | Implemented & stabilized (transition matrix, active-assignment guard, full audit diff) |
| **4** | **Operator Management** | `operators/`, `wages/` · Migrations `005`, `012` | Implemented & tested (skills, wage versions, leave GiST, 1:1 login linking, `OWNER`-only unlink, work-based wage entries, duplicate-safe generation, review/approve/pay, operator self-service `/wages`) |
| **5** | **Booking Management** | `bookings/` · Migrations `006`, `008` | Implemented & tested (FIFO queue, priority overrides, searchable farmer picker, cancel-request/approve/reject) |
| **6** | **Scheduling & Allocation** | `bookings/` · Migrations `006`, `007`, `008` | Implemented & tested (GiST conflict-free allocation, IST timing rules, `allowPast` override, `CANCELLATION_PENDING` guard) |
| **7** | **Job Management** | `jobs/` · Migrations `006`, `007`, `008` | Implemented & tested (operator-first P0 IDOR fix, explicit assisted execution, independent `FARMER` confirm/dispute, `LEGACY_UNVERIFIED` backfill, `review-adjust`) |
| **8** | **Diesel & Fuel Management** | `fuel/` · Migration `009` | Implemented & tested (direct refuels, optional depot tanks w/ WAC, normalized suppliers, credit paid/unpaid tracking, fill-to-fill consumption, `paid_at` cash flow, `PAID` purchase reversal blocked w/o refund workflow, immutable ledger) |
| **9** | **Maintenance Management** *(incl. Breakdowns & Spares)* | `maintenance/` · Migration `010` | Implemented & tested (breakdowns, preventive hour/date alerts, mechanic assignment, separation of repair vs verification closure, spare parts WAC & immutable ledger) |
| **10** | **Tool Rental Management** *(Checkout, Late/Damage, Deposits)* | `tools/` · Migration `011` | Implemented & tested (concurrency-safe checkout, partial/full return, late/damage fees, deposit separation, reuses shared `invoices` engine) |
| **11** | **Invoice & Billing** | `billing/`, `billingExtensions` · Migrations `006`, `008`, `011`, `013` | Implemented & tested (0% GST, auto-issue on confirm w/ `SAVEPOINT`, tool rental invoices, A4 print/PDF, immutable credit notes, guarded cancellation) |
| **12** | **Payment Management** | `billing/`, `billingExtensions` · Migrations `006`, `011`, `013` | Offline implemented & tested (Cash/UPI partial payments, idempotency, receipts, deposit separation, Owner-approved refund requests). *Online payment gateway BLOCKED — no provider credentials configured.* |
| **13** | **Subsidy & Follow-up Management** | `subsidy/` · Migration `014` | Implemented & tested (user-entered subsidy claim tracking + straw reaper/farmer follow-ups; no fabricated govt schemes) |
| **14** | **Reports & Analytics** | `reports/` · All tables | Implemented & tested (role-scoped live PostgreSQL KPIs, honest Operating Margin w/ disclaimer, machine-wise running costs, IST filters, formula-safe CSV export) |

---

## 3. Organizational Responsibilities

| Role | Primary Business Responsibility | What They Must **NOT** Routinely Do |
|---|---|---|
| **OWNER** | Business administration, employee onboarding, rates & policies, major expense/discount/refund approvals, escalated disputes, capital loans/EMIs, harvester subsidy, business-wide profitability. | Routine booking intake, manual field-job start/complete, manual generation of every normal invoice. |
| **MANAGER** | Daily operations: approve/prioritize/schedule bookings, resolve conflicts, rescheduling & approved cancellations, monitor ongoing/delayed jobs, breakdown replacement, investigate disputes & abnormal readings, manage ops expenses within limits, review wages, track collections & dues, resolve `PENDING_REVIEW` exceptions. | Create/delete Owner accounts, alter system RBAC, retire/restore equipment (Owner-only), silent bypass of operator assignment checks. |
| **STAFF** | Routine office operations: register offline farmers, maintain village/farmer/field records (within permissions), phone/desk booking entry, customer inquiries, record authorized offline Cash/UPI payments, assist farmers with invoices/receipts, record approved assisted farmer confirmations. | Schedule/override FIFO queues, run field jobs, retire equipment, adjust disputed billing, approve refunds, manage employees/rates. |
| **OPERATOR** | Field execution: view **only own assigned jobs**, start/complete assigned jobs, record start/end hour meter readings, actual area/duration/downtime, diesel fills, report breakdowns, view own authorized wage/employment info (when implemented). | Access unrelated jobs/full farmer directory, approve own billing exceptions, issue refunds, change rates/schedules. |
| **MECHANIC** | Maintenance execution: view assigned maintenance tickets, inspect faulty machines, record repairs/servicing, record spare parts consumed, report readiness. | View farmer PII/financials, manage bookings/jobs/invoices, permanently retire/restore equipment without Owner approval. |
| **FARMER** | Customer: self-register/login, view own profile & fields, request bookings, track own scheduled/active work, confirm completed work, raise disputes, view own invoices, pay (online when supported), view/download own receipts. | View any other farmer's profile, fields, bookings, invoices, or receipts; modify rates or execute internal workflows. |

---

## 4. End-to-End Business Workflow

```mermaid
flowchart TD
  A["1. Booking Request (FARMER portal or STAFF desk)"] --> B["2. Review & FIFO Queue (MANAGER)"]
  B --> C["3. Schedule Equipment + Operator (MANAGER/OWNER)"]
  C --> D["4. System Validates Availability, IST Rules & Locks (GiST)"]
  D --> E["5. Assigned OPERATOR Views Slot"]
  E --> F["6. Start Job (OPERATOR normal | OWNER/MANAGER assisted w/ reason)"]
  F --> G["7. Record Meters, Area, Downtime, Diesel"]
  G --> H["8. Complete Job (OPERATOR normal | OWNER/MANAGER assisted w/ reason)"]
  H --> I{"9. Farmer Confirmed & Valid Qty?"}
  I -->|"Yes (no dispute)"| J["10–11. System Calculates Historical Rate & Auto-Issues 0% GST Invoice (Planned)"]
  I -->|"No / Disputed / Qty Invalid"| K["PENDING_REVIEW Queue (MANAGER resolves)"]
  K --> J
  J --> L["12. Farmer Views Invoice (My Bills & Receipts)"]
  L --> M["13. Pay (Online future | STAFF/DESK records Cash/UPI)"]
  M --> N["14. System Updates Balance & Generates Receipt"]
  N --> O["15–16. MANAGER Exceptions · OWNER Profitability & Analytics"]
```

### Status: Existing vs. Proposed Steps
- **Confirmed Implemented (Migrations `001–009`):** Steps 1, 3–14 — including operator-first + explicit assisted execution, IST rules, **independent farmer confirmation/disputes** (`CONFIRMED_BY_FARMER`, `CONFIRMED_ASSISTED`, `LEGACY_UNVERIFIED`, `DISPUTED`), `review-adjust` (resets to `PENDING`, blocked post-invoice), **auto-invoice generation on confirmation** (`SAVEPOINT` recovery for classified business errors only, SQL `NUMERIC`, `invoice_no_seq`, `uq_invoices_booking_active`, historical rate/unit immutability triggers), **booking cancellation request/approve/reject**, A4 invoice/receipt print-to-PDF, `OWNER`-only `rates:manage` / `wages:manage` / `refunds:approve`, and **Core Module 08 Diesel & Fuel Management** (`009`: direct refuels, optional depot storage, WAC, normalized suppliers, credit paid/unpaid tracking, fill-to-fill consumption, financial/inventory reconciliation, immutable stock movements, and `OPERATOR` scoped logs without costs).
- **Planned / Not Started:** Online payment gateway + webhook verification, operator assignment accept/decline (deferred), maintenance tickets (Core Module 09), small tool checkouts, full vendor AP / supplier refunds, subsidy/follow-ups, full profitability analytics, and post-invoice financial credit notes.
- **Verification Status:** Automated backend Vitest suite (65+ tests across 8 files on `dharti_agri_test`) and `vite build` pass. **Interactive browser verification remains pending** (Chrome remote debugging unavailable in this environment).

---

## 5. Master RBAC Permission Matrix (All 6 Roles × 14 Core Modules)

Legend: `✅` Allowed · `🔒` Scoped to **own/assigned** record (backend object-level check) · `🟡` Assisted / exception only (mandatory reason + audit) · `❌` Denied (`403`) · `⏳` Planned (not yet built).  
*Security rule:* **Frontend-hidden buttons are never a security boundary.** Every rule below must be enforced in Express middleware and transactional service queries.

| Module | Action | Permission | OWNER | MANAGER | STAFF | OPERATOR | MECHANIC | FARMER | Ownership / Status / Audit |
|---|---|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| **1. Auth & RBAC** | Self-login / refresh / logout / change-pwd | *(authenticated)* | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | Live DB session revocation + `token_version` |
| **1. Auth & RBAC** | Public registration | *(public)* | — | — | — | — | — | ✅ | Hardcodes `FARMER` only |
| **1. Auth & RBAC** | List users / create employee / reset pwd / deactivate | `users:read`, `users:manage` | ✅ | `read` only | ❌ | ❌ | ❌ | ❌ | `OWNER` cannot assign `OWNER`/`FARMER`; last-Owner lock |
| **1. Auth & RBAC** | Verify pending farmer login | `users:verify` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | Audited in `auth_audit_logs` |
| **1. Auth & RBAC** | Role-changing API (`PUT /users/:id/roles`) | *(disabled)* | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | Unmounted (`404`) for MVP |
| **2. Farmers & Villages** | Village lookup (minimal dropdown) | *(auth/public)* | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | No counts/business stats leaked |
| **2. Farmers & Villages** | Villages directory & map summary | *(role guard)* | ✅ | ✅ | `list` only | ❌ | ❌ | ❌ | Map summary `OWNER`/`MANAGER` only |
| **2. Farmers & Villages** | Create/edit/deactivate villages | `villages:manage` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | Audited in `master_data_audit_logs` |
| **2. Farmers & Villages** | Farmers & fields directory / CRUD | `farmers:read`, `farmers:write` | ✅ | ✅ | ✅ | ❌ | ❌ | 🔒 `/me` | Farmer reads only own profile & fields |
| **2. Farmers & Villages** | Link farmer login account | `farmers:write` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | Explicit identity verify; never auto-link on phone |
| **2. Farmers & Villages** | Unlink farmer login account | *(role guard)* | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | Mandatory reason + audit |
| **3. Equipment & Rates** | View equipment categories & fleet | `equipment:read` | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | `OPERATOR` blocked from full fleet list |
| **3. Equipment & Rates** | Create/edit/OOS/in-service equipment | `equipment:manage` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | Mandatory reason on status change; `409` if assigned |
| **3. Equipment & Rates** | Retire / Restore retired equipment | *(role guard)* | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | `OWNER`-only + mandatory reason + audit |
| **3. Equipment & Rates** | View services & active rates | `rates:read` | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ | Versioned rates |
| **3. Equipment & Rates** | Add/update versioned rental rates | `rates:manage` | ✅ | ❌ *(view only)* | ❌ | ❌ | ❌ | ❌ | **Decision 3:** `OWNER`-only; historical rate snapshots immutable |
| **4. Operators** | View own operator profile (`/me`) | *(role guard)* | — | — | — | 🔒 | — | — | Requires `is_active = true` |
| **4. Operators** | View operator directory | `operators:read` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | Includes `hasLogin` status |
| **4. Operators** | Create/edit/leave/link operator login | `operators:manage` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | Requires `OPERATOR` role + `identityConfirmed: true` |
| **4. Operators** | Unlink operator login | *(role guard)* | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | Mandatory reason; `409` during `IN_PROGRESS` job |
| **4. Operators** | Manage operator wage rates | `wages:manage` | ✅ | ❌ *(review only)* | ❌ | ❌ | ❌ | ❌ | **Decision 3:** `OWNER`-only; GiST non-overlapping |
| **5. Bookings** | Create booking request | `bookings:create` | ✅ | ✅ | ✅ | ❌ | ❌ | 🔒 own | Locks current `rate_id` |
| **5. Bookings** | View bookings / FIFO queue | `bookings:read` | ✅ | ✅ | ✅ | 🔒 assigned | ❌ | 🔒 own | Farmer/Operator scoped in service |
| **5. Bookings** | Override FIFO priority | `queue:override` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | Mandatory reason + history |
| **5. Bookings** | Approve / execute cancellation | `bookings:update` | ✅ | ✅ | ❌ *(request only)* | ❌ | ❌ | ❌ *(request only)* | **Decision 4:** `STAFF`/Farmer request cancellation; `OWNER`/`MANAGER` approve within state rules |
| **6. Scheduling** | Check resource availability | *(role guard)* | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | `excludeSlotId` honored for preview only |
| **6. Scheduling** | Schedule / Reschedule (future/current) | `schedule:manage` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | GiST locks; blocks `>15m` past |
| **6. Scheduling** | Historical/past slot backfill | `schedule:manage` | 🟡 | 🟡 | ❌ | ❌ | ❌ | ❌ | `allowPast: true` + mandatory reason |
| **7. Jobs** | View jobs | `jobs:read` | ✅ | ✅ | ✅ | 🔒 assigned | ❌ | ⏳ 🔒 own | P0 IDOR fix enforced inside DB queries |
| **7. Jobs** | Normal Start / Complete assigned job | `jobs:execute` | ❌† | ❌† | ❌ | 🔒 assigned | ❌ | ❌ | †Supervisors get `403 USE_ASSISTED_EXECUTION`; `60m` early-start guard |
| **7. Jobs** | Assisted Start / Complete on behalf | *(role guard)* | 🟡 | 🟡 | ❌ | ❌ | ❌ | ❌ | `confirmOnBehalf: true` + mandatory reason; records actor ≠ operator |
| **7. Jobs** | Review / adjust disputed job | `jobs:adjust` | ⏳ ✅ | ⏳ ✅ | ❌ | ❌ | ❌ | ❌ | Mandatory reason + before/after audit |
| **7. Jobs** | Farmer confirm / dispute completed work | *(planned)* | — | 🟡 investigate | 🟡 assisted offline | — | — | ⏳ 🔒 own | **Decision 2:** Separate confirmation state; never auto-confirm |
| **8. Diesel & Fuel** | View summary, reconciliation, consumption report | `fuel_logs:read` *(desk)* | ✅ (₹) | ✅ (₹) | Qty only | ❌ | ❌ | ❌ | `paid_at` cash flow vs `purchased_at` liabilities; no double-count |
| **8. Diesel & Fuel** | Suppliers, depot tanks, stock adjustments | `fuel_suppliers:*`, `fuel_tanks:*`, `fuel_stock:adjust` | ✅ | Suppliers + Read tanks | Read only | Options only | ❌ | ❌ | D1 optional depot; D5 `OWNER`-only adjustments; D6 normalized suppliers |
| **8. Diesel & Fuel** | Record fuel fill / depot issue | `fuel_logs:create` | ✅ | ✅ | Cash/UPI only | 🔒 assigned | ❌ | ❌ | D3: `OPERATOR` requires `receiptRef` on direct fill; `CREDIT` restricted to `OWNER`/`MANAGER` |
| **8. Diesel & Fuel** | Bulk purchase / mark paid / reversals | `fuel_purchases:*`, `fuel_logs:reverse` | ✅ | Bulk/Paid/Log rev | ❌ | ❌ | ❌ | ❌ | Safe WAC reversal block; `PAID` reversal flags external refund check |
| **9. Maintenance** | Report breakdown | `breakdowns:report` | ⏳ ✅ | ⏳ ✅ | ⏳ ✅ | ⏳ ✅ | ⏳ ✅ | ❌ | Triggers mechanic alert |
| **9. Maintenance** | Log repairs / consume spares | `maintenance:manage`, `spare_parts:consume` | ⏳ ✅ | ⏳ ✅ | ❌ | ❌ | ⏳ ✅ | ❌ | Links equipment + hour meter |
| **9. Maintenance** | Restock spares | `spare_parts:restock` | ⏳ ✅ | ⏳ ✅ | ❌ | ❌ | ❌ | ❌ | Inventory ledger |
| **10. Small Tools** | Checkout / check-in & inspect | `tools:checkout`, `tools:checkin` | ⏳ ✅ | ⏳ ✅ | ⏳ ✅ | ❌ | ❌ | ❌ | Condition + deposit tracking |
| **10. Small Tools** | Override late/damage fee | `tools:override_fee` | ⏳ ✅ | ⏳ recommend | ❌ | ❌ | ❌ | ❌ | **Decision 6:** Sensitive adjustments approved by `OWNER` |
| **11. Billing** | View invoices & printable documents | `invoices:read` | ✅ | ✅ | ✅ | ❌ | ❌ | 🔒 own | Strict `403 INVOICE_ACCESS_DENIED` |
| **11. Billing** | Auto-generate & issue eligible invoice | *(system + recovery)* | ✅ recovery | ✅ recovery | ❌ *(view/assist)* | ❌ | ❌ | ❌ | **Decision 1:** Auto after completion + confirmation; `NUMERIC` + seq + partial unique index |
| **11. Billing** | Cancel invoice | `invoices:cancel` | ⏳ ✅ | ⏳ recommend | ❌ | ❌ | ❌ | ❌ | Mandatory reason; never hard-delete |
| **12. Payments** | View payment receipts & documents | `payments:read` | ✅ | ✅ | ✅ | ❌ | ❌ | 🔒 own | Strict `403 RECEIPT_ACCESS_DENIED` |
| **12. Payments** | Record offline Cash / manual UPI | `payments:record` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | Idempotency UUID; UPI tagged `MANUAL_ENTRY` |
| **12. Payments** | Approve refund / deposit settlement | `refunds:approve`, `deposits:settle` | ⏳ ✅ | ⏳ recommend | ⏳ approved only | ❌ | ❌ | ⏳ request | **Decision 6:** `OWNER` approves refunds; no arbitrary threshold |
| **13. Subsidy & Follow-up** | Straw reaper follow-ups | `follow_ups:manage` | ⏳ ✅ | ⏳ ✅ | ⏳ ✅ | ⏳ ✅ | ❌ | ❌ | Prompted after harvest completion |
| **13. Subsidy & Follow-up** | Harvester subsidy & loans/EMIs | `subsidy:*`, `loans:*` | ⏳ ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | Capital finance separated from ops profit |
| **14. Reports** | Ops utilization & queue analytics | `analytics:read_ops` | ✅ (partial) | ✅ (partial) | ✅ (partial) | ❌ | ❌ | ❌ | Only real DB metrics |
| **14. Reports** | Profit, cost, village dues, export | `analytics:read_financial`, `reports:export` | ⏳ ✅ | ⏳ ops/export | ❌ | ❌ | ❌ | ❌ | Financial P&L restricted to Owner |

---

## 6. Role-Specific Workspace Requirements

Only display **real DB data** and **implemented features**. Planned widgets remain clearly labeled or hidden until built.

- **OWNER (`/workspace`):** Revenue collected, outstanding dues, active fleet, mapped villages coverage map, top villages chart, linked vs. offline farmers, quick admin links. *Planned:* Profitability per machine, fuel spend, major expenses, EMIs/subsidy, escalated exceptions.
- **MANAGER (`/workspace`):** Pending FIFO bookings, scheduled/active jobs, coverage map, fleet status, overdue/delayed jobs, quick link to exceptions. *Planned:* Breakdowns, disputes, `PENDING_REVIEW` billing queue, daily collections.
- **STAFF (`/workspace`):** Today's booking counts, quick actions (Add Farmer, New Booking, Billing & Payments), farmer directory. *Planned:* Customer inquiry tracker, small tool checkouts.
- **OPERATOR (`/workspace`):** Compact mobile-friendly **My Assignments** (`/bookings`) and **Field Jobs** (`/jobs`) links (only assigned records). *Planned:* Fuel fill & breakdown shortcut, own payable hours/wages.
- **MECHANIC (`/workspace`):** Fleet/equipment operational view (`/equipment`). *Planned:* Assigned repair tickets, preventive service alerts, spare parts stock.
- **FARMER (`/workspace`):** **My Farm** (`/my-farm`), **Services & Rates** (`/services`), **My Bookings** (`/bookings`), **My Bills & Receipts** (`/billing`). *Planned:* Work confirmation & dispute button, online payment.

---

## 7. State Transition Rules

| Entity | States | Core Rules |
|---|---|---|
| `equipment.status` | `IN_SERVICE`, `OUT_OF_SERVICE`, `RETIRED` | `IN_SERVICE ↔ OUT_OF_SERVICE` (`OWNER`/`MANAGER` + reason; `409` if assigned); `RETIRED` & `/restore` (`OWNER` only + reason); `is_active` strictly separate |
| `bookings.status` | `PENDING → SCHEDULED → IN_PROGRESS → COMPLETED` / `CANCELLED` | `CANCELLED` allowed from `PENDING`/`SCHEDULED` only; releases slots/assignments atomically |
| `schedule_slots.status` | `ACTIVE → COMPLETED \| RESCHEDULED \| CANCELLED` | `RESCHEDULED` links `replaces_slot_id`; `is_historical_entry` flags past backfills |
| `jobs.status` | `IN_PROGRESS → COMPLETED` *(no delete)* | Normal: assigned `OPERATOR` only. Assisted: `OWNER`/`MANAGER` + `confirmOnBehalf + reason`. Early start `>60m` blocked unless override; late start always allowed |
| `bookings.cancel_request_status` | `NONE`, `PENDING`, `APPROVED`, `REJECTED` | `STAFF` / owning `FARMER` request cancellation; `booking.status` stays intact until `OWNER`/`MANAGER` approves. `PENDING` blocks `startJob`, `assistedStartJob`, and `rescheduleBooking` (`409 CANCELLATION_PENDING`) |
| `jobs.confirmation_status` | `PENDING`, `LEGACY_UNVERIFIED`, `CONFIRMED_BY_FARMER`, `CONFIRMED_ASSISTED`, `DISPUTED` | Strictly separate from operational `jobs.status`. Completion always leaves `PENDING`. `review-adjust` resets `DISPUTED` → `PENDING` (never silently confirms) |
| `jobs.billing_status` | `NOT_READY`, `PENDING_REVIEW`, `INVOICED` | Auto-issues on confirmation via `createInvoiceFromJobOnClient()` + `SAVEPOINT auto_invoice_sp` for recoverable business errors only |
| `invoices.status` | `DRAFT → ISSUED` / `CANCELLED` *(cancel API planned)* | `0% GST`; immutable once issued; `uq_invoices_booking_active` partial unique index; `invoice_no_seq` non-truncating; dues derived from `v_invoice_balance` |

---

## 8. Automation Responsibilities

| Automated by System | Guard / Exception Path |
|---|---|
| Input validation (Zod) & phone normalization (`+91` `[6–9]`) | Clear `400` field-level errors |
| Resource availability & double-booking prevention | PostgreSQL GiST exclusion constraints (`23P01 → 409`) |
| Historical rate snapshot & 0% GST invoice math | Locked `bookings.rate_id`; SQL `NUMERIC` rounding (planned upgrade from JS `Number()`) |
| Auto-invoice on eligible completion *(proposed)* | `SAVEPOINT` rolls back only invoice step → `PENDING_REVIEW` |
| Derived dues & deposit separation | Views `v_invoice_balance` & `v_booking_deposit_held` (never mutable balance columns) |
| Receipt generation & idempotent payments | `idempotency_key UUID UNIQUE`; repeated `GET` reads never mutate |
| Audit logging | Append-only `auth_audit_logs` & `master_data_audit_logs` triggers |
| Dashboard metrics & map clustering | Live PostgreSQL aggregates; zero hardcoded fallback numbers |

---

## 9. Assisted Workflows (Rural Offline Reality)

| Assisted Flow | Who May Execute | Mandatory Safeguards | Status |
|---|---|---|---|
| Register offline farmer (`user_id = NULL`) | `OWNER`, `MANAGER`, `STAFF` | Duplicate detection + explicit acknowledgement for shared phones | Implemented |
| Create booking on phone / desk | `OWNER`, `MANAGER`, `STAFF` | `source` logged (`DESK`/`PHONE`/`WHATSAPP`) | Implemented |
| Link existing offline farmer to login | `OWNER`, `MANAGER`, `STAFF` | Explicit identity verification; never auto-link on phone | Implemented |
| Start / Complete job for offline operator | `OWNER`, `MANAGER` only | `confirmOnBehalf: true`, mandatory `reason`, `execution_mode = 'ASSISTED_BY_DESK'`, actor stored separately from `assigned_operator_id` | Implemented |
| Assisted farmer confirmation on completion | Assigned `OPERATOR` or `OWNER`/`MANAGER` | Unchecked by default (`farmerConfirmed: false`), optional `confirmedByNote` | Implemented |
| Post-completion confirmation / billing review | Pending approval (`OWNER`/`MANAGER`/`STAFF`) | Explicit confirmation note + audit before issuing invoice | Designed |

*Explicit rule:* **Staff may NOT perform assisted job execution** unless business policy is formally updated.

---

## 10. Financial Approval, Billing Integrity & Exception Handling

1. **Separate concepts:** Invoice generation, invoice issuance, offline payment recording, online payment processing (future, **must** verify provider webhook signature server-side — never trust frontend status!), partial payments, refundable deposits, refunds, and adjustments are distinct records/actions.
2. **Manual UPI honesty:** `verificationStatus: 'MANUAL_ENTRY'` — UI and documents explicitly state manually entered UPI receipts are not independently verified by a payment gateway.
3. **No fabricated historical snapshots:** Receipts clearly distinguish **live current outstanding balance** from non-existent balance-at-payment-time (`historicalBalanceSnapshot: null`).
4. **No silent deletes:** Posted invoices, payments, and future fuel/stock movements are corrected via reversals/adjustments with mandatory `reason` and append-only audit logs.

---

## 11. Security & Audit Requirements

- Short-lived JWT (`15m`, `HS256`, `iss`/`aud` validated) in memory + rotating opaque refresh token in `HttpOnly; SameSite=Lax` cookie (`Secure` in production), live DB revocation check on every protected request.
- CSRF defense (`Origin` + `Sec-Fetch-Site: cross-site`), Helmet headers, strict CORS allowlist, separate `authLimiter` and `refreshLimiter`, `escapeLikePattern` on `ILIKE`.
- Object-level authorization enforced inside backend services/transactions:
  - `FARMER`: own profile, own fields, own bookings, own invoices, own receipts.
  - `OPERATOR`: own profile (`/me`), own active/assigned bookings and jobs (`FOR SHARE` lock on `operators`).
- Append-only `auth_audit_logs` & `master_data_audit_logs` (`prevent_row_modification()` trigger); zero passwords, hashes, or tokens written to logs.
- Deadlock-free global lock order documented across `operators.service.js`, `jobs.service.js`, `bookings.service.js`, and `equipment.service.js`.

---

## 12. Existing Implementation Gap Report (Verified Audit)

| Area | Classification | Finding | Impact / Risk |
|---|---|---|---|
| `jobs` auto-invoicing | **Proposed Business Change** | Manual `Generate Invoice` button still required on completed jobs; no `PENDING_REVIEW` workflow yet. | Medium — extra desk toil; design ready (`008`) |
| `invoices` uniqueness | **Integrity Gap** | Active invoice uniqueness per booking checked via `SELECT` only (no partial unique index `WHERE status <> 'CANCELLED'`). | Medium — concurrent retry could duplicate |
| `billing.service.js` rounding & codes | **Technical Debt** | Uses JS `Number((qty * unitRate).toFixed(2))` and random 4-digit suffix `INV-YYMMDD-XXXX`. | Low-Med — replace with SQL `NUMERIC` + sequence |
| `FARMER` job confirmation / dispute | **Missing Requirement** (PDF p.4) | Farmers cannot view completed job metrics or independently confirm/dispute in portal; only assisted checkbox exists. | Medium — key rural trust feature |
| `OPERATOR` permissions in `seed.js` | **Minor Inconsistency** | `OPERATOR` has `farmers:read`, `equipment:read`, `operators:read` in `seed.js`, though routes block full directories (`403`); lacks `fuel_logs:read`. | Low — keep route guards strict; clean up before Module 08 |
| Route guard style | **Optional Improvement** | `villages`/`farmers`/`fields` use `requireAnyRole(...)`; other modules mix `requirePermission(...)` and `requireAnyRole(...)`. | Low — consistent enforcement, easier auditing if unified |
| `docs/00-system-hld.md` roadmap | **Documentation Drift** | Lists `08 Small Tools`, `09 Maintenance`, `10 Billing`, `11 Wages`, `12 Financing` — differs from canonical 14-core-module roadmap. | Low — sync doc in next doc update |
| `HomePage.jsx` manager/staff workspaces | **Optional Improvement** | `OWNER`/`MANAGER`/`STAFF` share mostly identical `/workspace` cards; `STAFF` still sees broad stats. | Low — tailor per §6 when adding ops exceptions |
| Interactive browser E2E testing | **Verification Pending** | Automated suite passes (`55/55` Vitest, `vite build`), but interactive browser testing across all 6 roles remains pending (Chrome remote debugging unavailable in agent environment). | Medium — manual QA required before submission |

---

## 13. HLD / LLD Documentation Synchronization Plan

*(No existing HLD/LLD files were duplicated or overwritten in this audit; propose syncing when approved:)*
1. Update `docs/00-system-hld.md` §4 table to match the **canonical 14-core-module roadmap** and link `docs/BUSINESS_WORKFLOW_AND_RBAC.md` + `docs/modules/02c-operators-hld-lld.md`.
2. Add short cross-reference in `docs/modules/02c-operators-hld-lld.md` for `007` assisted execution (`JOB_STARTED_ASSISTED`, `JOB_COMPLETED_ASSISTED`).
3. Create `docs/modules/08-diesel-fuel-hld-lld.md` and `docs/modules/11-auto-invoice-hld-lld.md` only after design approval.

---

## 14. Approved Business Decisions (Locked 2026-12-27)

1. **Decision 1 — Automatic Invoice Generation:** Approved with safeguards. Auto-generate & issue eligible invoices after validated job completion **and** approved farmer confirmation, using locked immutable rates, PostgreSQL `NUMERIC` math, sequence-based numbering (`invoice_no_seq`), partial unique index `uq_invoices_booking_active` (verified safe on `dharti_agri_dev`: 0 duplicate active invoices, 0 multi-job bookings), idempotent execution, and recoverable `PENDING_REVIEW` state. Keep job completion state (`jobs.status`), farmer confirmation state (`jobs.confirmation_status`), and billing state (`jobs.billing_status`) strictly separate. Never swallow unexpected infrastructure errors.
2. **Decision 2 — Farmer Confirmation & Disputes:** Approved. Add independent linked-farmer **Confirm Work** / **Raise Dispute** workflow (own completed jobs only) alongside authorized assisted confirmation for offline farmers (recording actor, method, timestamp, reason). Never treat unchecked/default fields as independent farmer approval. Manager handles disputes.
3. **Decision 3 — Rental Rates & Operator Wages:** `rates:manage` and `wages:manage` are **`OWNER`-only**. `MANAGER` can view rates, review calculated wages, and manage daily operations. Historical rate snapshots and effective dates remain immutable.
4. **Decision 4 — Booking Cancellation:** `OWNER` and `MANAGER` approve/execute cancellations within allowed states (`PENDING` / `SCHEDULED` — never unauthorized direct cancellation of `IN_PROGRESS` work). `STAFF` and `FARMER` (own booking) may **request** cancellation for approval. Approved cancellations release slots/resources transactionally and preserve full history.
5. **Decision 5 — Diesel & Fuel Management (Core Module 08):** Support **direct equipment refueling** AND **optional central depot inventory** (never force all purchases through central storage). Clearly separate purchased, stored, issued, and actually consumed fuel. `OPERATOR` may record and view only own/assigned equipment/job fuel records (no business-wide expenses).
6. **Decision 6 — Refunds & Financial Adjustments:** **`OWNER` approves** financial refunds and sensitive adjustments; `MANAGER` investigates and recommends; `STAFF` records approved transactions within permissions; `FARMER` can request refund/dispute a bill. **No monetary threshold** added without separate approval.
7. **Decision 7 — Operator Assignment Acceptance:** **Deferred.** Keep scheduled assignment and operator-first execution workflow unchanged until booking-to-payment lifecycle is complete.
8. **Decision 8 — Git Checkpoint:** Prepare verified checkpoint (fresh Vitest + `vite build`, `007` check, secrets scan, logical commit groups) **before** migration `008` or new development; stop for explicit approval before committing or pushing.

### Remaining Open Detail (Before Core Module 08)
- Exact depot tank capacity/low-stock threshold defaults and credit pump purchase AP depth (finalize during Core Module 08 implementation review).

---

## 15. Prioritized Stabilization & Implementation Roadmap

| Priority | Item | Scope |
|---|---|---|
| **P0** | Approve §14 decisions + manual 6-role browser smoke test on `localhost:5173` (incl. `CoverageMap`, `BookingsPage` IST/assisted, `JobsPage`, A4 invoice/receipt print-to-PDF). | QA / Alignment |
| **P1** | **Core Module 11 Enhancement:** Migration `008` (`uq_invoices_booking_active`, `invoice_no_seq`, `jobs.billing_status`), SQL `NUMERIC` math, auto-invoice on eligible completion + `PENDING_REVIEW` recovery/adjust UI. | High business value, low risk |
| **P2** | **Core Module 08 — Diesel & Fuel Management:** `fuel_tanks`, `fuel_purchases`, `fuel_logs`, `fuel_stock_movements`, WAC costing, `FuelPage.jsx` + `JobsPage` quick-log drawer. | Confirmed PDF requirement |
| **P3** | **Core Module 09 — Maintenance & Breakdowns** (service schedules by engine hours, repair tickets, spare parts ledger, mechanic workspace). | Confirmed PDF requirement |
| **P4** | **Core Module 10 — Tool Rental Management** (checkout/return condition, late fees, damage deduction from ₹1,000 deposit, refund receipts). | Confirmed PDF requirement |
| **P5** | **Core Modules 13 & 14 — Subsidy, Straw Reaper Follow-up & Owner Analytics** (EMIs, 40% subsidy, per-machine profitability separating ops vs. financing/subsidy, village dues, CSV/PDF export). | Hackathon demo finish |
| **P6** | **Pre-Production Hardening:** Sync `00-system-hld.md`, unify `requirePermission` vs. `requireAnyRole`, PostgreSQL TLS, `trust proxy`, session cleanup cron, optional online payment gateway integration. | Production readiness |
