# Dharti Agri Rentals — System High-Level Design (HLD)

**Status:** Draft v1.0 (Auth & RBAC foundation designed; business modules pending gated approval)  
**Architecture Style:** Modular Monolith · Layered Backend · Feature-Based Frontend  
**Stack:** React + Vite (JS) + Tailwind CSS · Node.js (ESM) + Express 5 · PostgreSQL 16 (`pg`, native SQL)

---

## 1. System Purpose

**Dharti Agri Rentals** digitizes the full operational lifecycle of an agricultural machinery and small-tool rental business serving ~1,200 small farmers across 40 villages near Indore (soybean & wheat seasons):

- Booking intake (calls, missed calls, WhatsApp voice notes, Sarpanch group bookings)
- Fair FIFO scheduling with composite asset locking (tractor + implement + operator + travel buffer)
- Field execution logging (meter readings, working/billable/downtime/payable hours, photos, assisted farmer confirmation)
- Small-tool checkout, ₹1,000 refundable deposits, late fees, and damage settlements
- Engine-hour preventive maintenance, spare parts, breakdowns, and post-harvest Straw Reaper follow-up prompts
- 0% GST itemized invoicing, Cash/UPI payments, deferred post-mandi dues, operator wages, tractor loan EMIs, and 40% harvester subsidy tracking
- Owner analytics (operating profit vs. financing/subsidy, utilization, village-wise dues)

---

## 2. High-Level Architecture

```mermaid
flowchart TD
  subgraph Clients["Users (Role-Based Web UI)"]
    U1["Owner"]
    U2["Manager"]
    U3["Staff"]
    U4["Operator (Mobile Web)"]
    U5["Mechanic"]
  end

  subgraph Frontend["Frontend — React + Vite + Tailwind CSS"]
    FE["Feature Modules + TanStack Query + RHF/Zod + Single-Flight API Client"]
  end

  subgraph Backend["Backend — Node.js + Express 5 Modular Monolith"]
    MW["Middleware: Helmet, CORS, Pino, Rate Limit, Validate, Authenticate, Authorize"]
    CTRL["Controllers (HTTP Mapping)"]
    SVC["Services (Business Rules + Transactions)"]
    REPO["Repositories (Parameterized Native SQL)"]
    MW --> CTRL --> SVC --> REPO
  end

  subgraph Data["Persistence Layer"]
    PG[("PostgreSQL 16 (pg Pool)")]
    FS[("Local/Object File Storage (field & tool photos)")]
  end

  Clients --> FE
  FE -->|"HTTPS / REST JSON + Bearer JWT + HttpOnly Refresh Cookie"| MW
  REPO -->|"Parameterized SQL + Transactions + Locks"| PG
  SVC -.->|"Planned: Field/Tool Photos"| FS
```

### Why Modular Monolith (Not Microservices)?
- **Solo developer + hackathon deadline:** Single deployment unit, one database, instant refactoring, zero distributed-transaction headaches.
- **Strict domain integrity:** Composite scheduling, deposits, billing, and auth revocation rely on real PostgreSQL ACID transactions and row locks.
- **Clean boundaries:** Each business capability lives in `backend/src/modules/<module>/` and `frontend/src/features/<module>/`, so extraction later remains possible if scale ever demands it.

---

## 3. Core Architectural Principles (Baseline v1.1)

1. **Cash & UPI = payments; deferred credit = outstanding dues** (never mixed).
2. **Refundable deposits separated from rental revenue** via allocation ledger entries.
3. **Configurable *bigha* → acre conversion** preserving original farmer measurements.
4. **Soft duplicate detection on `farmers.phone`** (supports shared family phones); strict uniqueness on **`users.phone`** (login handle).
5. **Five distinct hour concepts:** meter readings, actual working hours, billable hours, downtime hours, and operator payable hours.
6. **Derived resource availability** (reservations + operator leave + travel buffer + maintenance + breakdowns).
7. **Financial separation:** operating expenses vs. tractor loan EMIs vs. capital subsidy receipts.
8. **All unspecified values configurable**; demo seed data clearly labeled.
9. **Simulated integrations for MVP:** Hindi notification outbox, manual weather rescheduling, manual UPI UTR references, configurable travel times.
10. **Gated delivery:** DB design → Backend → Frontend → Verification, with explicit review before each module.

---

## 4. Module Roadmap (Canonical 14-Core-Module Roadmap)

See [BUSINESS_WORKFLOW_AND_RBAC.md](BUSINESS_WORKFLOW_AND_RBAC.md) for the approved organizational responsibilities, master RBAC matrix, and locked business decisions. Existing technical doc IDs and migrations (`001–007`) are preserved without renumbering.

| Core # | Business Module | Tech Docs / Migrations | Implementation Status |
|---:|---|---|---|
| **1** | **Authentication & RBAC** | [01-auth-rbac-hld.md](modules/01-auth-rbac-hld.md) · [LLD](modules/01-auth-rbac-lld.md) · `001–003` | Implemented & verified |
| **2** | **Farmer Management** *(Villages & Fields)* | [02a-villages-farmers-fields-hld.md](modules/02a-villages-farmers-fields-hld.md) · [LLD](modules/02a-villages-farmers-fields-lld.md) · `004` | Stabilized (EN/HI, GPS map w/ clustering & outlier framing) |
| **3** | **Equipment Management** *(Fleet & Rates)* | [02b-fleet-equipment-hld-lld.md](modules/02b-fleet-equipment-hld-lld.md) · `005` | Stabilized (transition matrix, active assignment guard, full audit diff) |
| **4** | **Operator Management** *(Skills & Leave)* | [02c-operators-hld-lld.md](modules/02c-operators-hld-lld.md) · `005` | Implemented (1:1 login linking, `OWNER`-only unlink) |
| **5** | **Booking Management** | `bookings/` · `006`, `008` | Implemented (FIFO queue, priority override, searchable picker, cancel-request/approve/reject) |
| **6** | **Scheduling & Allocation** | `bookings/` · `006`, `007`, `008` | Implemented (GiST conflict-free allocation, IST rules, `allowPast`, `CANCELLATION_PENDING` guard) |
| **7** | **Job Management** | `jobs/` · `006`, `007`, `008` | Implemented (P0 IDOR fix, operator-first + assisted, independent `FARMER` confirm/dispute, `review-adjust`) |
| **8** | **Diesel & Fuel Management** | Read-only design ready (`009` next) | Not started (`jobs.diesel_liters` completion estimate only) |
| **9** | **Maintenance Management** *(Breakdowns & Spares)* | Planned | Not started |
| **10** | **Tool Rental Management** *(Deposits & Fees)* | Planned | Not started |
| **11** | **Invoice & Billing** | `billing/` · `006`, `008` | Implemented (0% GST, A4 print/PDF, farmer ownership, auto-issue w/ `SAVEPOINT`, `NUMERIC`, seq, rate immutability) |
| **12** | **Payment Management** | `billing/` · `006` | Implemented (Cash/manual UPI, partial payments, idempotency, A4 receipts; refunds pending) |
| **13** | **Subsidy & Follow-up Management** | Planned | Not started |
| **14** | **Reports & Analytics** | Partial (`HomePage.jsx` live DB KPIs & map) | Basic real-DB overview implemented; full P&L/exports planned |

---

## 5. Cross-Cutting Concerns

| Concern | Approach |
|---|---|
| **Migrations** | Hand-written `.sql` files + `schema_migrations` checksum tracking + `pg_advisory_lock` + transactional execution |
| **Security** | Short-lived JWT + rotating opaque refresh token in `auth_sessions`, live DB revocation check, RBAC permissions, anti-IDOR object checks, Zod validation, parameterized SQL, Helmet, CORS allowlist, rate limiting, append-only audit logs |
| **Observability** | Structured `pino` / `pino-http` logs with correlation `requestId` and automatic redaction of passwords/tokens/cookies |
| **Error Handling** | Typed `AppError` hierarchy → consistent `{ error: { code, message, details? }, requestId }` response; raw SQL errors mapped safely without leaking internals |
| **Concurrency** | PostgreSQL `READ COMMITTED` + explicit `FOR UPDATE` row locks + `pg_advisory_xact_lock` + exclusion constraints (for scheduling) + idempotency keys (for finance/bookings) |
