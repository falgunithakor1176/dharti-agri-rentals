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

## 4. Module Roadmap (Gated Documentation & Build Order)

| # | Module | HLD | LLD | Implementation Status |
|---|---|---|---|---|
| 01 | **Authentication & RBAC** | [01-auth-rbac-hld.md](modules/01-auth-rbac-hld.md) | [01-auth-rbac-lld.md](modules/01-auth-rbac-lld.md) | Implemented & verified (Module 01 complete) |
| 02A | **Villages, Farmers & Fields** | [02a-villages-farmers-fields-hld.md](modules/02a-villages-farmers-fields-hld.md) | [02a-villages-farmers-fields-lld.md](modules/02a-villages-farmers-fields-lld.md) | Accepted (36/36 backend tests, frontend build & smoke test; interactive browser E2E pending) |
| 02B | Fleet, Equipment, Services & Rates | Implemented | Implemented | Backend (39/39 tests) & Frontend (`/equipment`, `/services`) verified by build |
| 02C | Operators, Skills & Availability | Implemented | Implemented | Backend (39/39 tests) & Frontend (`/operators`) verified by build |
| 05 | Bookings, Groups & Fair Queue | Planned | Planned | Not started |
| 06 | Scheduling & Travel Buffers | Planned | Planned | Not started |
| 07 | Field Jobs, Meters, Fuel & Follow-Ups | Planned | Planned | Not started |
| 08 | Small Tools & Deposits | Planned | Planned | Not started |
| 09 | Maintenance, Breakdowns & Spare Parts | Planned | Planned | Not started |
| 10 | Billing, Payments, Refunds & Dues | Planned | Planned | Not started |
| 11 | Operator Wages | Planned | Planned | Not started |
| 12 | Financing (EMIs), Subsidy & Analytics | Planned | Planned | Not started |

*(Each module will get its own `<NN>-<module>-hld.md` and `<NN>-<module>-lld.md` before implementation.)*

---

## 5. Cross-Cutting Concerns

| Concern | Approach |
|---|---|
| **Migrations** | Hand-written `.sql` files + `schema_migrations` checksum tracking + `pg_advisory_lock` + transactional execution |
| **Security** | Short-lived JWT + rotating opaque refresh token in `auth_sessions`, live DB revocation check, RBAC permissions, anti-IDOR object checks, Zod validation, parameterized SQL, Helmet, CORS allowlist, rate limiting, append-only audit logs |
| **Observability** | Structured `pino` / `pino-http` logs with correlation `requestId` and automatic redaction of passwords/tokens/cookies |
| **Error Handling** | Typed `AppError` hierarchy → consistent `{ error: { code, message, details? }, requestId }` response; raw SQL errors mapped safely without leaking internals |
| **Concurrency** | PostgreSQL `READ COMMITTED` + explicit `FOR UPDATE` row locks + `pg_advisory_xact_lock` + exclusion constraints (for scheduling) + idempotency keys (for finance/bookings) |
