-- 009_diesel_fuel_management.sql
-- Core Module 08: Diesel & Fuel Management
-- Additive, backward-safe migration. Preserves all existing tables, rows, and jobs.diesel_liters.
-- Optional central depot: NO fictional tanks seeded by default (Decision D1).

-- 1. Non-truncating document sequences (matching invoice_no_seq pattern from 008)
CREATE SEQUENCE IF NOT EXISTS fuel_purchase_no_seq START 1;
CREATE SEQUENCE IF NOT EXISTS fuel_log_no_seq START 1;

-- 2. Explicit fuel-consuming flag on categories & equipment (Decision D10)
ALTER TABLE equipment_categories
  ADD COLUMN IF NOT EXISTS consumes_fuel BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE equipment
  ADD COLUMN IF NOT EXISTS consumes_fuel BOOLEAN NOT NULL DEFAULT false;

-- Backfill ONLY motorized MACHINE categories (TRACTOR, COMBINE_HARVESTER).
-- Implements, battery sprayers, and unverified water pumps remain false until explicitly enabled.
UPDATE equipment_categories
   SET consumes_fuel = true
 WHERE kind = 'MACHINE';

UPDATE equipment e
   SET consumes_fuel = true
  FROM equipment_categories c
 WHERE e.category_id = c.id
   AND c.kind = 'MACHINE';

-- 3. Extend hour_meter_readings.reading_type to allow 'REFUEL'
ALTER TABLE hour_meter_readings
  DROP CONSTRAINT IF EXISTS hour_meter_readings_reading_type_check;

ALTER TABLE hour_meter_readings
  ADD CONSTRAINT hour_meter_readings_reading_type_check
  CHECK (reading_type IN ('JOB_START', 'JOB_END', 'MANUAL', 'REFUEL'));

-- 4. Extend master_data_audit_logs.entity_type for Core Module 08 entities
ALTER TABLE master_data_audit_logs
  DROP CONSTRAINT IF EXISTS master_data_audit_logs_entity_type_check;

ALTER TABLE master_data_audit_logs
  ADD CONSTRAINT master_data_audit_logs_entity_type_check
  CHECK (entity_type IN (
    'VILLAGE', 'FARMER', 'FIELD',
    'EQUIPMENT', 'SERVICE', 'RATE',
    'OPERATOR', 'WAGE_RATE', 'UNAVAILABILITY',
    'BOOKING', 'SCHEDULE', 'JOB', 'INVOICE', 'PAYMENT',
    'FUEL_SUPPLIER', 'FUEL_TANK', 'FUEL_PURCHASE', 'FUEL_LOG', 'FUEL_STOCK_ADJUSTMENT'
  ));

-- 5. Normalized petrol pump / diesel supplier master (Decision D6)
CREATE TABLE fuel_suppliers (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           VARCHAR(120) NOT NULL CHECK (btrim(name) <> ''),
  phone          VARCHAR(20) NULL CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{9,14}$'),
  address        TEXT NULL,
  notes          TEXT NULL,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  deactivated_at TIMESTAMPTZ NULL,
  created_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fuel_suppliers_active_pair CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX uq_fuel_suppliers_name ON fuel_suppliers (lower(btrim(name)));
CREATE INDEX idx_fuel_suppliers_active ON fuel_suppliers (is_active, name);

CREATE TRIGGER trg_fuel_suppliers_set_updated_at
  BEFORE UPDATE ON fuel_suppliers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 6. Optional central depot tanks (Decision D1 & D2)
-- Derived running caches (current_liters, inventory_value) are maintained strictly inside
-- FOR UPDATE transactions alongside the immutable fuel_stock_movements ledger.
CREATE TABLE fuel_tanks (
  id                         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tank_code                  VARCHAR(30) NOT NULL CHECK (btrim(tank_code) <> ''),
  name                       VARCHAR(120) NOT NULL CHECK (btrim(name) <> ''),
  location_note              TEXT NULL,
  capacity_liters            NUMERIC(10,3) NOT NULL CHECK (capacity_liters > 0),
  current_liters             NUMERIC(10,3) NOT NULL DEFAULT 0,
  inventory_value            NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (inventory_value >= 0),
  low_stock_threshold_liters NUMERIC(10,3) NULL CHECK (low_stock_threshold_liters IS NULL OR low_stock_threshold_liters >= 0),
  is_active                  BOOLEAN NOT NULL DEFAULT true,
  deactivated_at             TIMESTAMPTZ NULL,
  deactivated_reason         TEXT NULL,
  created_by                 BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by                 BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fuel_tanks_capacity CHECK (current_liters >= 0 AND current_liters <= capacity_liters),
  CONSTRAINT chk_fuel_tanks_value_zero_pair CHECK (
    (current_liters = 0 AND inventory_value = 0)
    OR (current_liters > 0 AND inventory_value >= 0)
  ),
  CONSTRAINT chk_fuel_tanks_threshold CHECK (
    low_stock_threshold_liters IS NULL OR low_stock_threshold_liters <= capacity_liters
  ),
  CONSTRAINT chk_fuel_tanks_active_pair CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX uq_fuel_tanks_code ON fuel_tanks (upper(btrim(tank_code)));
CREATE UNIQUE INDEX uq_fuel_tanks_name ON fuel_tanks (lower(btrim(name)));

CREATE TRIGGER trg_fuel_tanks_set_updated_at
  BEFORE UPDATE ON fuel_tanks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 7. Fuel purchases (financial acquisition event; completely separate from farmer payments!)
CREATE TABLE fuel_purchases (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_no     VARCHAR(30) NOT NULL UNIQUE,
  purchase_type   VARCHAR(20) NOT NULL CHECK (purchase_type IN ('DEPOT_BULK', 'DIRECT_FILL')),
  tank_id         BIGINT NULL REFERENCES fuel_tanks(id) ON DELETE RESTRICT,
  supplier_id     BIGINT NULL REFERENCES fuel_suppliers(id) ON DELETE RESTRICT,
  receipt_ref     VARCHAR(80) NULL,
  liters          NUMERIC(10,3) NOT NULL CHECK (liters > 0),
  unit_price      NUMERIC(10,2) NOT NULL CHECK (unit_price > 0),
  total_cost      NUMERIC(14,2) NOT NULL CHECK (total_cost = round(liters * unit_price, 2) AND total_cost > 0),
  payment_method  VARCHAR(10) NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'CREDIT')),
  payment_status  VARCHAR(10) NOT NULL CHECK (payment_status IN ('PAID', 'UNPAID')),
  settled_method  VARCHAR(10) NULL CHECK (settled_method IS NULL OR settled_method IN ('CASH', 'UPI')),
  settled_ref     VARCHAR(80) NULL,
  paid_at         TIMESTAMPTZ NULL,
  purchased_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  status          VARCHAR(15) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
  reversal_reason TEXT NULL,
  reversed_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reversed_at     TIMESTAMPTZ NULL,
  idempotency_key UUID NULL UNIQUE,
  request_hash    CHAR(64) NULL,
  notes           TEXT NULL,
  recorded_by     BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_purchase_tank_match CHECK (
    (purchase_type = 'DEPOT_BULK' AND tank_id IS NOT NULL)
    OR (purchase_type = 'DIRECT_FILL' AND tank_id IS NULL)
  ),
  CONSTRAINT chk_purchase_payment_state CHECK (
    (payment_method IN ('CASH', 'UPI') AND payment_status = 'PAID' AND paid_at IS NOT NULL)
    OR (payment_method = 'CREDIT' AND payment_status = 'UNPAID' AND paid_at IS NULL AND settled_method IS NULL)
    OR (payment_method = 'CREDIT' AND payment_status = 'PAID' AND paid_at IS NOT NULL AND settled_method IS NOT NULL)
  ),
  CONSTRAINT chk_purchase_reversal CHECK (
    (status = 'POSTED' AND reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL)
    OR (status = 'REVERSED' AND reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND btrim(coalesce(reversal_reason, '')) <> '')
  ),
  CONSTRAINT chk_purchase_idempotency_hash CHECK (
    (idempotency_key IS NULL AND request_hash IS NULL)
    OR (idempotency_key IS NOT NULL AND request_hash IS NOT NULL)
  )
);

CREATE INDEX idx_fuel_purchases_time ON fuel_purchases (purchased_at DESC, id DESC);
CREATE INDEX idx_fuel_purchases_tank ON fuel_purchases (tank_id, purchased_at DESC) WHERE tank_id IS NOT NULL;
CREATE INDEX idx_fuel_purchases_supplier ON fuel_purchases (supplier_id, purchased_at DESC) WHERE supplier_id IS NOT NULL;
CREATE INDEX idx_fuel_purchases_status_pay ON fuel_purchases (status, payment_status, purchased_at DESC);

CREATE TRIGGER trg_fuel_purchases_set_updated_at
  BEFORE UPDATE ON fuel_purchases
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 8. Fuel logs (equipment refueling/issuance operational event)
-- Note: jobs.diesel_liters is preserved strictly as deprecated historical estimates (D9).
-- Never sum jobs.diesel_liters with fuel_logs.liters.
CREATE TABLE fuel_logs (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fuel_log_no         VARCHAR(30) NOT NULL UNIQUE,
  source_type         VARCHAR(20) NOT NULL CHECK (source_type IN ('DEPOT_TANK', 'DIRECT_PURCHASE')),
  tank_id             BIGINT NULL REFERENCES fuel_tanks(id) ON DELETE RESTRICT,
  purchase_id         BIGINT NULL REFERENCES fuel_purchases(id) ON DELETE RESTRICT,
  equipment_id        BIGINT NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  operator_id         BIGINT NULL REFERENCES operators(id) ON DELETE RESTRICT,
  job_id              BIGINT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  meter_reading_id    BIGINT NULL UNIQUE REFERENCES hour_meter_readings(id) ON DELETE RESTRICT,
  meter_value         NUMERIC(10,2) NULL CHECK (meter_value IS NULL OR meter_value >= 0),
  liters              NUMERIC(10,3) NOT NULL CHECK (liters > 0),
  unit_cost_snapshot  NUMERIC(12,4) NOT NULL CHECK (unit_cost_snapshot >= 0),
  total_cost_snapshot NUMERIC(14,2) NOT NULL CHECK (total_cost_snapshot >= 0),
  is_full_tank        BOOLEAN NOT NULL DEFAULT false,
  fueled_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  status              VARCHAR(15) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
  reversal_reason     TEXT NULL,
  reversed_by         BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reversed_at         TIMESTAMPTZ NULL,
  idempotency_key     UUID NULL UNIQUE,
  request_hash        CHAR(64) NULL,
  notes               TEXT NULL,
  recorded_by         BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fuel_log_source_xor CHECK (
    (source_type = 'DEPOT_TANK' AND tank_id IS NOT NULL AND purchase_id IS NULL)
    OR (source_type = 'DIRECT_PURCHASE' AND purchase_id IS NOT NULL AND tank_id IS NULL)
  ),
  CONSTRAINT chk_fuel_log_reversal CHECK (
    (status = 'POSTED' AND reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL)
    OR (status = 'REVERSED' AND reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND btrim(coalesce(reversal_reason, '')) <> '')
  ),
  CONSTRAINT chk_fuel_log_idempotency_hash CHECK (
    (idempotency_key IS NULL AND request_hash IS NULL)
    OR (idempotency_key IS NOT NULL AND request_hash IS NOT NULL)
  )
);

CREATE UNIQUE INDEX uq_fuel_logs_direct_purchase ON fuel_logs (purchase_id) WHERE purchase_id IS NOT NULL;
CREATE INDEX idx_fuel_logs_equipment_time ON fuel_logs (equipment_id, fueled_at ASC, id ASC) WHERE status = 'POSTED';
CREATE INDEX idx_fuel_logs_equipment_desc ON fuel_logs (equipment_id, fueled_at DESC, id DESC);
CREATE INDEX idx_fuel_logs_job ON fuel_logs (job_id, fueled_at DESC) WHERE job_id IS NOT NULL;
CREATE INDEX idx_fuel_logs_operator ON fuel_logs (operator_id, fueled_at DESC) WHERE operator_id IS NOT NULL;
CREATE INDEX idx_fuel_logs_tank ON fuel_logs (tank_id, fueled_at DESC) WHERE tank_id IS NOT NULL;
CREATE INDEX idx_fuel_logs_status_time ON fuel_logs (status, fueled_at DESC);

CREATE TRIGGER trg_fuel_logs_set_updated_at
  BEFORE UPDATE ON fuel_logs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 9. Immutable append-only depot stock movement ledger (exact volume & value tracking)
CREATE TABLE fuel_stock_movements (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tank_id             BIGINT NOT NULL REFERENCES fuel_tanks(id) ON DELETE RESTRICT,
  movement_type       VARCHAR(25) NOT NULL CHECK (movement_type IN (
                        'OPENING_STOCK_IN',
                        'PURCHASE_IN',
                        'ISSUE_OUT',
                        'PURCHASE_REVERSAL_OUT',
                        'ISSUE_REVERSAL_IN',
                        'ADJUSTMENT_IN',
                        'ADJUSTMENT_OUT',
                        'SUPPLIER_RETURN_OUT'
                      )),
  liters_delta        NUMERIC(10,3) NOT NULL CHECK (liters_delta <> 0),
  value_delta         NUMERIC(14,4) NOT NULL,
  balance_after       NUMERIC(10,3) NOT NULL CHECK (balance_after >= 0),
  value_balance_after NUMERIC(14,4) NOT NULL CHECK (value_balance_after >= 0),
  unit_cost           NUMERIC(12,4) NOT NULL CHECK (unit_cost >= 0),
  purchase_id         BIGINT NULL REFERENCES fuel_purchases(id) ON DELETE RESTRICT,
  fuel_log_id         BIGINT NULL REFERENCES fuel_logs(id) ON DELETE RESTRICT,
  reverses_movement_id BIGINT NULL REFERENCES fuel_stock_movements(id) ON DELETE RESTRICT,
  reason              TEXT NULL,
  idempotency_key     UUID NULL UNIQUE,
  request_hash        CHAR(64) NULL,
  created_by          BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fsm_sign_matches_type CHECK (
    (movement_type IN ('OPENING_STOCK_IN', 'PURCHASE_IN', 'ISSUE_REVERSAL_IN', 'ADJUSTMENT_IN') AND liters_delta > 0 AND value_delta >= 0)
    OR (movement_type IN ('ISSUE_OUT', 'PURCHASE_REVERSAL_OUT', 'ADJUSTMENT_OUT', 'SUPPLIER_RETURN_OUT') AND liters_delta < 0 AND value_delta <= 0)
  ),
  CONSTRAINT chk_fsm_balance_value_zero_pair CHECK (
    (balance_after = 0 AND value_balance_after = 0)
    OR (balance_after > 0 AND value_balance_after >= 0)
  ),
  CONSTRAINT chk_fsm_ref_consistency CHECK (
    (movement_type IN ('PURCHASE_IN', 'PURCHASE_REVERSAL_OUT') AND purchase_id IS NOT NULL AND fuel_log_id IS NULL)
    OR (movement_type IN ('ISSUE_OUT', 'ISSUE_REVERSAL_IN') AND fuel_log_id IS NOT NULL AND purchase_id IS NULL)
    OR (movement_type IN ('OPENING_STOCK_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'SUPPLIER_RETURN_OUT') AND fuel_log_id IS NULL)
  ),
  CONSTRAINT chk_fsm_reason_required CHECK (
    movement_type IN ('PURCHASE_IN', 'ISSUE_OUT')
    OR btrim(coalesce(reason, '')) <> ''
  ),
  CONSTRAINT chk_fsm_idempotency_hash CHECK (
    (idempotency_key IS NULL AND request_hash IS NULL)
    OR (idempotency_key IS NOT NULL AND request_hash IS NOT NULL)
  )
);

CREATE INDEX idx_fuel_stock_movements_tank ON fuel_stock_movements (tank_id, id DESC);
CREATE INDEX idx_fuel_stock_movements_purchase ON fuel_stock_movements (purchase_id) WHERE purchase_id IS NOT NULL;
CREATE INDEX idx_fuel_stock_movements_log ON fuel_stock_movements (fuel_log_id) WHERE fuel_log_id IS NOT NULL;

CREATE TRIGGER trg_fuel_stock_movements_immutable
  BEFORE UPDATE OR DELETE ON fuel_stock_movements
  FOR EACH ROW EXECUTE FUNCTION prevent_row_modification();

-- 10. Database-level financial reconciliation view (single source of truth; no double-counting)
CREATE OR REPLACE VIEW v_fuel_tank_summary AS
SELECT
  t.id AS tank_id,
  t.tank_code,
  t.name,
  t.location_note,
  t.capacity_liters,
  t.current_liters,
  t.inventory_value,
  CASE
    WHEN t.current_liters = 0 THEN 0::NUMERIC(12,4)
    ELSE ROUND(t.inventory_value / t.current_liters, 4)
  END AS avg_unit_cost,
  t.low_stock_threshold_liters,
  (t.is_active AND t.low_stock_threshold_liters IS NOT NULL AND t.current_liters <= t.low_stock_threshold_liters) AS is_low_stock,
  t.is_active,
  t.deactivated_at,
  t.deactivated_reason,
  t.created_at,
  t.updated_at
FROM fuel_tanks t;
