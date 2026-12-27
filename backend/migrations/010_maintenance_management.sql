-- 010_maintenance_management.sql
-- Core Module 09: Maintenance Management (Preventive, Corrective, Breakdowns & Spare Parts)
-- Additive, backward-safe migration.

CREATE SEQUENCE IF NOT EXISTS maintenance_ticket_no_seq START 1;

-- 1. Extend master_data_audit_logs entity_type
ALTER TABLE master_data_audit_logs
  DROP CONSTRAINT IF EXISTS master_data_audit_logs_entity_type_check;

ALTER TABLE master_data_audit_logs
  ADD CONSTRAINT master_data_audit_logs_entity_type_check
  CHECK (entity_type IN (
    'VILLAGE', 'FARMER', 'FIELD',
    'EQUIPMENT', 'SERVICE', 'RATE',
    'OPERATOR', 'WAGE_RATE', 'UNAVAILABILITY',
    'BOOKING', 'SCHEDULE', 'JOB', 'INVOICE', 'PAYMENT',
    'FUEL_SUPPLIER', 'FUEL_TANK', 'FUEL_PURCHASE', 'FUEL_LOG', 'FUEL_STOCK_ADJUSTMENT',
    'MAINTENANCE_TICKET', 'SPARE_PART', 'SPARE_PART_MOVEMENT'
  ));

-- 2. Preventive service schedule tracking columns on equipment
ALTER TABLE equipment
  ADD COLUMN IF NOT EXISTS last_service_hours NUMERIC(10,2) NULL CHECK (last_service_hours IS NULL OR last_service_hours >= 0),
  ADD COLUMN IF NOT EXISTS last_service_date DATE NULL,
  ADD COLUMN IF NOT EXISTS next_service_due_hours NUMERIC(10,2) NULL CHECK (next_service_due_hours IS NULL OR next_service_due_hours >= 0),
  ADD COLUMN IF NOT EXISTS next_service_due_date DATE NULL;

-- 3. Spare parts master (exact NUMERIC qty & WAC inventory value)
CREATE TABLE spare_parts (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  part_code           VARCHAR(40) NOT NULL CHECK (btrim(part_code) <> ''),
  name                VARCHAR(140) NOT NULL CHECK (btrim(name) <> ''),
  category            VARCHAR(60) NULL,
  unit                VARCHAR(20) NOT NULL DEFAULT 'PCS' CHECK (btrim(unit) <> ''),
  current_qty         NUMERIC(10,3) NOT NULL DEFAULT 0 CHECK (current_qty >= 0),
  inventory_value     NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (inventory_value >= 0),
  low_stock_threshold NUMERIC(10,3) NULL CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0),
  notes               TEXT NULL,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  deactivated_at      TIMESTAMPTZ NULL,
  created_by          BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by          BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_spare_parts_zero_pair CHECK (
    (current_qty = 0 AND inventory_value = 0)
    OR (current_qty > 0 AND inventory_value >= 0)
  ),
  CONSTRAINT chk_spare_parts_active_pair CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX uq_spare_parts_code ON spare_parts (upper(btrim(part_code)));
CREATE UNIQUE INDEX uq_spare_parts_name ON spare_parts (lower(btrim(name)));

CREATE TRIGGER trg_spare_parts_set_updated_at
  BEFORE UPDATE ON spare_parts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE VIEW v_spare_part_summary AS
SELECT
  p.id,
  p.part_code,
  p.name,
  p.category,
  p.unit,
  p.current_qty,
  p.inventory_value,
  CASE
    WHEN p.current_qty = 0 THEN 0::NUMERIC(12,4)
    ELSE ROUND(p.inventory_value / p.current_qty, 4)
  END AS avg_unit_cost,
  p.low_stock_threshold,
  (p.is_active AND p.low_stock_threshold IS NOT NULL AND p.current_qty <= p.low_stock_threshold) AS is_low_stock,
  p.notes,
  p.is_active,
  p.deactivated_at,
  p.created_at,
  p.updated_at
FROM spare_parts p;

-- 4. Maintenance tickets (corrective breakdown, preventive service, inspection)
CREATE TABLE maintenance_tickets (
  id                         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_no                  VARCHAR(30) NOT NULL UNIQUE,
  equipment_id               BIGINT NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  job_id                     BIGINT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  ticket_type                VARCHAR(20) NOT NULL CHECK (ticket_type IN ('BREAKDOWN', 'PREVENTIVE', 'INSPECTION')),
  severity                   VARCHAR(15) NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status                     VARCHAR(30) NOT NULL DEFAULT 'REPORTED'
                               CHECK (status IN ('REPORTED', 'ASSIGNED', 'IN_PROGRESS', 'READY_FOR_VERIFICATION', 'CLOSED', 'CANCELLED')),
  title                      VARCHAR(160) NOT NULL CHECK (btrim(title) <> ''),
  description                TEXT NULL,
  reported_by_user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_mechanic_user_id  BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  meter_reading              NUMERIC(10,2) NULL CHECK (meter_reading IS NULL OR meter_reading >= 0),
  diagnosis                  TEXT NULL,
  repair_notes               TEXT NULL,
  labor_cost                 NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (labor_cost >= 0),
  external_service_cost      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (external_service_cost >= 0),
  started_at                 TIMESTAMPTZ NULL,
  completed_by_user_id       BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  completed_at               TIMESTAMPTZ NULL,
  verified_by_user_id        BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  verified_at                TIMESTAMPTZ NULL,
  verification_note          TEXT NULL,
  next_service_due_hours     NUMERIC(10,2) NULL CHECK (next_service_due_hours IS NULL OR next_service_due_hours >= 0),
  next_service_due_date      DATE NULL,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_maint_tickets_equipment ON maintenance_tickets (equipment_id, id DESC);
CREATE INDEX idx_maint_tickets_status ON maintenance_tickets (status, severity, id DESC);
CREATE INDEX idx_maint_tickets_mechanic ON maintenance_tickets (assigned_mechanic_user_id, status) WHERE assigned_mechanic_user_id IS NOT NULL;

CREATE TRIGGER trg_maintenance_tickets_set_updated_at
  BEFORE UPDATE ON maintenance_tickets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. Immutable append-only spare parts movement ledger
CREATE TABLE spare_part_movements (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  part_id             BIGINT NOT NULL REFERENCES spare_parts(id) ON DELETE RESTRICT,
  movement_type       VARCHAR(25) NOT NULL CHECK (movement_type IN (
                        'OPENING_STOCK_IN',
                        'PURCHASE_IN',
                        'CONSUME_OUT',
                        'CONSUME_REVERSAL_IN',
                        'ADJUSTMENT_IN',
                        'ADJUSTMENT_OUT'
                      )),
  qty_delta           NUMERIC(10,3) NOT NULL CHECK (qty_delta <> 0),
  value_delta         NUMERIC(14,4) NOT NULL,
  balance_after       NUMERIC(10,3) NOT NULL CHECK (balance_after >= 0),
  value_balance_after NUMERIC(14,4) NOT NULL CHECK (value_balance_after >= 0),
  unit_cost           NUMERIC(12,4) NOT NULL CHECK (unit_cost >= 0),
  ticket_id           BIGINT NULL REFERENCES maintenance_tickets(id) ON DELETE RESTRICT,
  supplier_name       VARCHAR(120) NULL,
  receipt_ref         VARCHAR(80) NULL,
  reason              TEXT NULL,
  idempotency_key     UUID NULL UNIQUE,
  request_hash        CHAR(64) NULL,
  created_by          BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_spm_sign CHECK (
    (movement_type IN ('OPENING_STOCK_IN', 'PURCHASE_IN', 'CONSUME_REVERSAL_IN', 'ADJUSTMENT_IN') AND qty_delta > 0 AND value_delta >= 0)
    OR (movement_type IN ('CONSUME_OUT', 'ADJUSTMENT_OUT') AND qty_delta < 0 AND value_delta <= 0)
  ),
  CONSTRAINT chk_spm_zero_pair CHECK (
    (balance_after = 0 AND value_balance_after = 0)
    OR (balance_after > 0 AND value_balance_after >= 0)
  ),
  CONSTRAINT chk_spm_reason CHECK (
    movement_type IN ('PURCHASE_IN', 'CONSUME_OUT')
    OR btrim(coalesce(reason, '')) <> ''
  )
);

CREATE INDEX idx_spm_part ON spare_part_movements (part_id, id DESC);
CREATE INDEX idx_spm_ticket ON spare_part_movements (ticket_id) WHERE ticket_id IS NOT NULL;

CREATE TRIGGER trg_spare_part_movements_immutable
  BEFORE UPDATE OR DELETE ON spare_part_movements
  FOR EACH ROW EXECUTE FUNCTION prevent_row_modification();

-- 6. Spare parts consumed per maintenance ticket (historical WAC cost snapshot)
CREATE TABLE maintenance_parts_used (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id           BIGINT NOT NULL REFERENCES maintenance_tickets(id) ON DELETE RESTRICT,
  part_id             BIGINT NOT NULL REFERENCES spare_parts(id) ON DELETE RESTRICT,
  qty                 NUMERIC(10,3) NOT NULL CHECK (qty > 0),
  unit_cost_snapshot  NUMERIC(12,4) NOT NULL CHECK (unit_cost_snapshot >= 0),
  total_cost_snapshot NUMERIC(14,2) NOT NULL CHECK (total_cost_snapshot >= 0),
  status              VARCHAR(15) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
  reversal_reason     TEXT NULL,
  reversed_by         BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reversed_at         TIMESTAMPTZ NULL,
  idempotency_key     UUID NULL UNIQUE,
  request_hash        CHAR(64) NULL,
  notes               TEXT NULL,
  recorded_by         BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_mpu_ticket ON maintenance_parts_used (ticket_id, id DESC);
CREATE INDEX idx_mpu_part ON maintenance_parts_used (part_id, id DESC);
