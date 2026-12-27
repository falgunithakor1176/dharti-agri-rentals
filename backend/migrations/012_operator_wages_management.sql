-- 012_operator_wages_management.sql
-- Core Module 04 Completion: Operator Work-Based Wages, Review, Owner Adjustments & Payouts
-- Reuses operators & operator_wage_rates (immutable historical rate snapshots; no duplicate wage generation).

CREATE SEQUENCE IF NOT EXISTS wage_entry_no_seq START 1;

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
    'MAINTENANCE_TICKET', 'SPARE_PART', 'SPARE_PART_MOVEMENT',
    'TOOL_RENTAL', 'OPERATOR_WAGE'
  ));

CREATE TABLE operator_wage_entries (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wage_entry_no      VARCHAR(30) NOT NULL UNIQUE,
  operator_id        BIGINT NOT NULL REFERENCES operators(id) ON DELETE RESTRICT,
  job_id             BIGINT NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  wage_rate_id       BIGINT NOT NULL REFERENCES operator_wage_rates(id) ON DELETE RESTRICT,
  basis              VARCHAR(10) NOT NULL CHECK (basis IN ('HOUR', 'DAY', 'JOB', 'ACRE')),
  quantity           NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
  unit_rate_snapshot NUMERIC(10,2) NOT NULL CHECK (unit_rate_snapshot >= 0),
  gross_amount       NUMERIC(12,2) NOT NULL CHECK (gross_amount >= 0),
  adjustment_amount  NUMERIC(12,2) NOT NULL DEFAULT 0,
  adjustment_reason  TEXT NULL,
  net_amount         NUMERIC(12,2) NOT NULL CHECK (net_amount >= 0),
  status             VARCHAR(20) NOT NULL DEFAULT 'CALCULATED'
                       CHECK (status IN ('CALCULATED', 'REVIEWED', 'APPROVED', 'PAID')),
  work_date          DATE NOT NULL,
  reviewed_by        BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_at        TIMESTAMPTZ NULL,
  approved_by        BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_at        TIMESTAMPTZ NULL,
  paid_amount        NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  payment_method     VARCHAR(10) NULL CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'UPI')),
  payment_ref        VARCHAR(80) NULL,
  paid_at            TIMESTAMPTZ NULL,
  paid_by            BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  notes              TEXT NULL,
  created_by         BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_operator_wage_job UNIQUE (operator_id, job_id),
  CONSTRAINT chk_wage_adjustment_reason CHECK (
    adjustment_amount = 0 OR btrim(coalesce(adjustment_reason, '')) <> ''
  ),
  CONSTRAINT chk_wage_net_formula CHECK (net_amount = GREATEST(gross_amount + adjustment_amount, 0)),
  CONSTRAINT chk_wage_paid_consistency CHECK (
    (status <> 'PAID' AND paid_at IS NULL)
    OR (status = 'PAID' AND paid_at IS NOT NULL AND payment_method IS NOT NULL AND paid_amount = net_amount)
  )
);

CREATE INDEX idx_op_wages_operator ON operator_wage_entries (operator_id, work_date DESC);
CREATE INDEX idx_op_wages_status ON operator_wage_entries (status, work_date DESC);

CREATE TRIGGER trg_operator_wage_entries_set_updated_at
  BEFORE UPDATE ON operator_wage_entries
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
