# Core Module 08 — Diesel & Fuel Management (Corrected HLD & LLD)

**Status:** Implemented & verified on `dharti_agri_test` (all backend tests passing + `vite build` clean).  
**Technical Migration:** `backend/migrations/009_diesel_fuel_management.sql` (additive, backward-safe).  
**Canonical Policy:** `docs/BUSINESS_WORKFLOW_AND_RBAC.md` (Decisions **D1–D10** approved).

---

## 1. Approved Business Decisions (D1–D10)

| ID | Decision | Implementation |
| :--- | :--- | :--- |
| **D1** | Optional central depot, disabled by default | Zero fictional tanks seeded. UI displays direct-only mode until Owner adds a tank. |
| **D2** | Owner-configurable tank capacity & optional threshold | `fuel_tanks.capacity_liters` required; `low_stock_threshold_liters` optional (`NULL` = no alert). |
| **D3** | Operators may record direct refuels & depot issues for assigned equipment | Direct fills require `receipt_ref` for `OPERATOR`. `CREDIT` purchases restricted to `OWNER`/`MANAGER`. |
| **D4** | Weighted Average Cost (WAC) valuation | Exact PostgreSQL `NUMERIC(14,4)` running `inventory_value` + derived `avg_unit_cost` in `v_fuel_tank_summary`. |
| **D5** | Owner-only stock adjustments with mandatory reason | `OPENING_STOCK_IN`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`, `SUPPLIER_RETURN_OUT` via `fuel_stock:adjust`. |
| **D6** | Separate normalized `fuel_suppliers` table | Case-insensitive unique name index; operators receive minimal `{ id, name }` options only. |
| **D7** | Paid/unpaid credit tracking (AP deferred) | `payment_status IN ('PAID', 'UNPAID')`; `mark-paid` records settlement method, reference, timestamp. |
| **D8** | Fill-to-fill consumption with reliable meter readings | Bounded strictly between consecutive `POSTED` `is_full_tank = true` + non-null `meter_value` logs including intervening partial fills. |
| **D9** | Preserve `jobs.diesel_liters` as deprecated historical estimates | Never summed with `fuel_logs.liters` or fuel expense; labeled `"Legacy est. diesel"`. |
| **D10** | Permit fuel only on explicitly fuel-consuming equipment | `consumes_fuel` added to `equipment_categories` & `equipment`; backfilled `true` only for `kind = 'MACHINE'`. |

---

## 2. Database Schema & ER Diagram (3NF + Documented Ledgers)

- **`fuel_suppliers`**: Normalized petrol pump master (`id`, `name`, `phone`, `address`, `notes`, `is_active`, `deactivated_at`).
- **`fuel_tanks`**: Optional central depot (`id`, `tank_code`, `name`, `capacity_liters`, `current_liters`, `inventory_value NUMERIC(14,4)`, `low_stock_threshold_liters`, `is_active`). Running caches are locked `FOR UPDATE` inside every tank transaction and reconcilable against `fuel_stock_movements`.
- **`fuel_purchases`**: Financial acquisition (`DEPOT_BULK` requires `tank_id`, `DIRECT_FILL` forbids `tank_id`). `total_cost = round(liters * unit_price, 2)`. Strictly separate from farmer `payments`. `idempotency_key UUID UNIQUE` + SHA-256 `request_hash`.
- **`fuel_logs`**: Equipment refueling/issuance (`DEPOT_TANK` XOR `DIRECT_PURCHASE`). Locks historical `unit_cost_snapshot NUMERIC(12,4)` and `total_cost_snapshot NUMERIC(14,2)`. Optional `meter_reading_id` FK to `hour_meter_readings` (`reading_type = 'REFUEL'`).
- **`fuel_stock_movements`**: Append-only immutable ledger (`prevent_row_modification()` trigger). Tracks signed `liters_delta NUMERIC(10,3)` and `value_delta NUMERIC(14,4)`. Movement types distinguish `PURCHASE_REVERSAL_OUT` (erroneous entry reversal) from `SUPPLIER_RETURN_OUT` (physical return to supplier).
- **View `v_fuel_tank_summary`**: Single source of truth for `avg_unit_cost` and `is_low_stock`.
- **Sequences**: `fuel_purchase_no_seq` (`FP-YYMMDD-000001`), `fuel_log_no_seq` (`FL-YYMMDD-000001`).

```mermaid
erDiagram
    fuel_suppliers ||--o{ fuel_purchases : supplies
    fuel_tanks ||--o{ fuel_purchases : DEPOT_BULK
    fuel_tanks ||--o{ fuel_logs : DEPOT_TANK
    fuel_tanks ||--o{ fuel_stock_movements : ledger
    fuel_purchases ||--o| fuel_logs : DIRECT_FILL
    equipment ||--o{ fuel_logs : receives
    equipment ||--o{ hour_meter_readings : meters
    operators ||--o{ fuel_logs : logs
    jobs ||--o{ fuel_logs : optional_job
    hour_meter_readings ||--o| fuel_logs : REFUEL
```

---

## 3. Financial Reconciliation & Safe WAC Reversal Rules

- **Purchase vs Cash vs Credit (Invariant 1):**  
  `actualCashPaid + unpaidSupplierLiabilities == totalPurchasedValue` (for `status = 'POSTED'`). Unpaid `CREDIT` bills are **never** counted as cash outflow.
- **Depot Inventory Value Identity (Invariant 2):**  
  `openingValue + netBulkValue + gainValue - netIssuedValue - shortageValue - returnValue == SUM(fuel_tanks.inventory_value)` (exact in PostgreSQL `NUMERIC(14,4)`).
- **No Double-Counting:**  
  `Machine Fuel Expense = SUM(fuel_logs.total_cost_snapshot WHERE status = 'POSTED')`. `DEPOT_BULK` purchases enter inventory asset value and are **never** added on top of `DEPOT_TANK` issues.
- **Safe Bulk Purchase Reversal & Paid-Purchase Integrity Guard:**  
  `POST /api/fuel/purchases/:id/reverse` is strictly blocked with `409 PAID_PURCHASE_REVERSAL_BLOCKED` whenever `payment_status = 'PAID'` (so genuine historical cash payments never disappear from cash-flow reports without a supplier refund workflow), AND strictly blocked with `409 PURCHASE_REVERSAL_BLOCKED_BY_SUBSEQUENT_MOVEMENTS` whenever any non-reversed `ISSUE_OUT`, `ADJUSTMENT_*`, or `SUPPLIER_RETURN_OUT` occurred after `PURCHASE_IN`. Valuation is **never** clamped to zero. Only erroneous `UNPAID` credit bills or `DEPOT_TANK` issues may be reversed.
- **Valuation Rules for Stock Movements:**
  - `OPENING_STOCK_IN`: Mandatory explicit `unit_cost > 0`; allowed only once on a tank with zero prior movements.
  - `ADJUSTMENT_IN`: Defaults to current tank WAC; explicit `unit_cost > 0` mandatory when tank is empty.
  - `ADJUSTMENT_OUT` / `SUPPLIER_RETURN_OUT`: Valued at current tank WAC; full drain sweeps exact `inventory_value` leaving `0.0000`.
  - `ISSUE_REVERSAL_IN`: Restores exact historical `liters_delta` and `value_delta` of the original `ISSUE_OUT`.

---

## 4. Global Lock Order & Concurrency Safety

`fuel_tanks FOR UPDATE (id ASC)` → `fuel_purchases FOR UPDATE` → `fuel_logs FOR UPDATE` → `bookings FOR SHARE` → `jobs FOR SHARE` → `operators FOR SHARE` → `equipment FOR UPDATE` → `users FOR NO KEY UPDATE`.

- Parallel depot issuances competing for tank stock serialize cleanly (`201` + `409 INSUFFICIENT_TANK_STOCK`).
- Chronological meter validation locks `equipment FOR UPDATE` and validates both previous (`<= fueled_at`) and next (`> fueled_at`) readings inside `hour_meter_readings`.
- Idempotency keys verify canonical SHA-256 `request_hash` (`200 idempotentReplay: true` on exact match; `409 IDEMPOTENCY_KEY_REUSE_MISMATCH` on mismatch).

---

## 5. RBAC Summary (Enforced in Express + Services)

| Capability | OWNER | MANAGER | STAFF | OPERATOR | MECHANIC | FARMER |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Fuel overview & reconciliation (₹) | Yes | Yes | Qty only | 403 | 403 | 403 |
| Depot tanks CRUD (`fuel_tanks:manage`) | Yes | Read | Read | Options only (no ₹/qty) | 403 | 403 |
| Stock adjustments (`fuel_stock:adjust`) | Yes | 403 | 403 | 403 | 403 | 403 |
| Suppliers CRUD (`fuel_suppliers:manage`) | Yes | Yes | Read | `{id, name}` only | 403 | 403 |
| Bulk purchase (`fuel_purchases:create`) | Yes | Yes | 403 | 403 | 403 | 403 |
| Reverse bulk purchase (`fuel_purchases:reverse`) | Yes | 403 | 403 | 403 | 403 | 403 |
| Mark credit paid (`fuel_purchases:manage`) | Yes | Yes | 403 | 403 | 403 | 403 |
| Depot issue (`fuel_logs:create`) | Yes | Yes | Yes | Own/assigned only | 403 | 403 |
| Direct pump fill (`CASH`/`UPI`) | Yes | Yes | Yes | Assigned + `receiptRef` | 403 | 403 |
| Direct pump fill (`CREDIT`) | Yes | Yes | 403 | 403 | 403 | 403 |
| View fuel logs (`fuel_logs:read`) | All (₹) | All (₹) | All (no ₹) | Own/assigned (no ₹) | 403 | 403 |
| Reverse fuel log (`fuel_logs:reverse`) | Yes | Yes | 403 | 403 | 403 | 403 |
| Consumption report | Yes (₹) | Yes (₹) | Qty only | 403 | 403 | 403 |

---

## 6. Deferred Items / Known Limitations

- Full vendor Accounts Payable (partial supplier installments / multi-invoice settlements) deferred beyond D7 MVP.
- Physical supplier refund accounting (`refund_amount` vs WAC gain/loss) deferred to Finance module.
- Interactive browser E2E testing remains pending (Chrome remote debugging unavailable in agent environment).
