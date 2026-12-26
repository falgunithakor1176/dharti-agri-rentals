-- 006_bookings_scheduling_jobs_billing.sql
-- Module 03: Bookings, Groups, FIFO Queue & Conflict-Free Scheduling
-- Module 04: Field Job Execution, Hour Meter Readings & Farmer Confirmation
-- Module 05: 0% GST Itemized Invoices, Cash/UPI Payments, Deposits & Dues
-- Additive migration — does NOT modify 001–005.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Extend audit entity types
ALTER TABLE master_data_audit_logs
  DROP CONSTRAINT IF EXISTS master_data_audit_logs_entity_type_check;

ALTER TABLE master_data_audit_logs
  ADD CONSTRAINT master_data_audit_logs_entity_type_check
  CHECK (entity_type IN (
    'VILLAGE', 'FARMER', 'FIELD',
    'EQUIPMENT', 'SERVICE', 'RATE',
    'OPERATOR', 'WAGE_RATE', 'UNAVAILABILITY',
    'BOOKING', 'SCHEDULE', 'JOB', 'INVOICE', 'PAYMENT'
  ));

-- 1. booking_groups (group / Sarpanch bookings sharing a label; individual bills)
CREATE TABLE booking_groups (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_farmer_id BIGINT NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  name           TEXT NOT NULL CHECK (btrim(name) <> ''),
  notes          TEXT NULL,
  created_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. bookings (demand request; reserves resources only via schedule_slots + assignments)
CREATE TABLE bookings (
  id                       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_no               VARCHAR(30) NOT NULL UNIQUE,
  farmer_id                BIGINT NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  field_id                 BIGINT NULL REFERENCES fields(id) ON DELETE RESTRICT,
  service_id               BIGINT NOT NULL REFERENCES rental_services(id) ON DELETE RESTRICT,
  rate_id                  BIGINT NOT NULL REFERENCES rental_rates(id) ON DELETE RESTRICT,
  group_id                 BIGINT NULL REFERENCES booking_groups(id) ON DELETE RESTRICT,
  requested_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  preferred_date           DATE NULL,
  estimated_units          NUMERIC(10,3) NULL CHECK (estimated_units IS NULL OR estimated_units > 0),
  priority_override_rank   INT NOT NULL DEFAULT 0,
  priority_override_reason TEXT NULL,
  priority_override_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status                   VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                             CHECK (status IN ('PENDING', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  source                   VARCHAR(20) NOT NULL DEFAULT 'DESK'
                             CHECK (source IN ('DESK', 'FARMER_PORTAL', 'PHONE', 'WHATSAPP')),
  cancellation_reason      TEXT NULL,
  notes                    TEXT NULL,
  idempotency_key          UUID NULL UNIQUE,
  created_by               BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by               BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_bookings_fifo_queue
  ON bookings (priority_override_rank DESC, requested_at ASC, id ASC)
  WHERE status = 'PENDING';
CREATE INDEX idx_bookings_farmer_created ON bookings (farmer_id, created_at DESC);
CREATE INDEX idx_bookings_status ON bookings (status, id DESC);

CREATE TRIGGER trg_bookings_set_updated_at
  BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. booking_status_history (append-only trail)
CREATE TABLE booking_status_history (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  BIGINT NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  from_status VARCHAR(20) NULL,
  to_status   VARCHAR(20) NOT NULL,
  event_type  VARCHAR(40) NOT NULL,
  reason      TEXT NULL,
  changed_by  BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_booking_history_booking ON booking_status_history (booking_id, created_at DESC);

CREATE TRIGGER trg_booking_history_immutable
  BEFORE UPDATE OR DELETE ON booking_status_history
  FOR EACH ROW EXECUTE FUNCTION prevent_row_modification();

-- 4. schedule_slots (planned execution window; rescheduling creates a new row)
CREATE TABLE schedule_slots (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id         BIGINT NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  start_at           TIMESTAMPTZ NOT NULL,
  end_at             TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  travel_buffer_mins INT NOT NULL DEFAULT 30 CHECK (travel_buffer_mins >= 0 AND travel_buffer_mins <= 240),
  status             VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                       CHECK (status IN ('ACTIVE', 'RESCHEDULED', 'CANCELLED', 'COMPLETED')),
  replaces_slot_id   BIGINT NULL UNIQUE REFERENCES schedule_slots(id) ON DELETE RESTRICT,
  reschedule_reason  TEXT NULL,
  created_by         BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_schedule_slots_booking ON schedule_slots (booking_id, created_at DESC);
CREATE INDEX idx_schedule_slots_active_range ON schedule_slots (start_at, end_at) WHERE status = 'ACTIVE';

CREATE TRIGGER trg_schedule_slots_set_updated_at
  BEFORE UPDATE ON schedule_slots
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. equipment_assignments (DB-enforced zero double-booking via GiST EXCLUDE!)
CREATE TABLE equipment_assignments (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slot_id      BIGINT NOT NULL REFERENCES schedule_slots(id) ON DELETE RESTRICT,
  equipment_id BIGINT NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  start_at     TIMESTAMPTZ NOT NULL,
  end_at       TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  status       VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RELEASED')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_equipment_assignment_slot UNIQUE (slot_id, equipment_id),
  CONSTRAINT excl_equipment_no_double_booking
    EXCLUDE USING gist (equipment_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
    WHERE (status = 'ACTIVE')
);

CREATE INDEX idx_equip_assign_slot ON equipment_assignments (slot_id);

-- 6. operator_assignments (DB-enforced zero operator double-booking via GiST EXCLUDE!)
CREATE TABLE operator_assignments (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slot_id     BIGINT NOT NULL REFERENCES schedule_slots(id) ON DELETE RESTRICT,
  operator_id BIGINT NOT NULL REFERENCES operators(id) ON DELETE RESTRICT,
  start_at    TIMESTAMPTZ NOT NULL,
  end_at      TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  status      VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RELEASED')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_operator_assignment_slot UNIQUE (slot_id, operator_id),
  CONSTRAINT excl_operator_no_double_booking
    EXCLUDE USING gist (operator_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
    WHERE (status = 'ACTIVE')
);

CREATE INDEX idx_op_assign_operator_active ON operator_assignments (operator_id, start_at) WHERE status = 'ACTIVE';

-- 7. jobs (Module 04: actual field execution vs planned schedule_slot)
CREATE TABLE jobs (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slot_id              BIGINT NOT NULL UNIQUE REFERENCES schedule_slots(id) ON DELETE RESTRICT,
  booking_id           BIGINT NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  status               VARCHAR(20) NOT NULL DEFAULT 'IN_PROGRESS'
                         CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  started_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at             TIMESTAMPTZ NULL CHECK (ended_at IS NULL OR ended_at >= started_at),
  start_meter          NUMERIC(10,2) NULL CHECK (start_meter IS NULL OR start_meter >= 0),
  end_meter            NUMERIC(10,2) NULL CHECK (end_meter IS NULL OR (start_meter IS NULL OR end_meter >= start_meter)),
  actual_hours         NUMERIC(10,2) NULL CHECK (actual_hours IS NULL OR actual_hours >= 0),
  downtime_hours       NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (downtime_hours >= 0),
  billable_hours       NUMERIC(10,2) NULL CHECK (billable_hours IS NULL OR billable_hours >= 0),
  payable_hours        NUMERIC(10,2) NULL CHECK (payable_hours IS NULL OR payable_hours >= 0),
  completed_area_acres NUMERIC(10,3) NULL CHECK (completed_area_acres IS NULL OR completed_area_acres >= 0),
  rental_days          NUMERIC(10,2) NULL CHECK (rental_days IS NULL OR rental_days > 0),
  diesel_liters        NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (diesel_liters >= 0),
  farmer_confirmed     BOOLEAN NOT NULL DEFAULT false,
  confirmed_at         TIMESTAMPTZ NULL,
  confirmed_by_note    TEXT NULL,
  notes                TEXT NULL,
  created_by           BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by           BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_jobs_booking ON jobs (booking_id);
CREATE INDEX idx_jobs_status ON jobs (status, id DESC);

CREATE TRIGGER trg_jobs_set_updated_at
  BEFORE UPDATE ON jobs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 8. hour_meter_readings (immutable engine meter history)
CREATE TABLE hour_meter_readings (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  equipment_id  BIGINT NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  job_id        BIGINT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  reading_value NUMERIC(10,2) NOT NULL CHECK (reading_value >= 0),
  reading_type  VARCHAR(20) NOT NULL CHECK (reading_type IN ('JOB_START', 'JOB_END', 'MANUAL')),
  recorded_by   BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_meter_equipment_time ON hour_meter_readings (equipment_id, recorded_at DESC);

-- 9. invoices (Module 05: 0% GST agricultural rental invoices)
CREATE TABLE invoices (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_no   VARCHAR(30) NOT NULL UNIQUE,
  booking_id   BIGINT NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  farmer_id    BIGINT NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  status       VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED', 'CANCELLED')),
  issued_at    TIMESTAMPTZ NULL,
  subtotal     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_rate     NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate = 0),
  tax_amount   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (tax_amount = 0),
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  due_date     DATE NULL,
  notes        TEXT NULL,
  created_by   BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoices_farmer ON invoices (farmer_id, created_at DESC);
CREATE INDEX idx_invoices_booking ON invoices (booking_id);

CREATE TRIGGER trg_invoices_set_updated_at
  BEFORE UPDATE ON invoices
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 10. invoice_lines
CREATE TABLE invoice_lines (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id  BIGINT NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  job_id      BIGINT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  line_type   VARCHAR(20) NOT NULL DEFAULT 'RENTAL'
                CHECK (line_type IN ('RENTAL', 'LATE_FEE', 'DAMAGE', 'ADJUSTMENT')),
  description TEXT NOT NULL CHECK (btrim(description) <> ''),
  quantity    NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
  unit        VARCHAR(15) NOT NULL,
  unit_rate   NUMERIC(10,2) NOT NULL CHECK (unit_rate >= 0),
  amount      NUMERIC(12,2) NOT NULL,
  is_void     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoice_lines_invoice ON invoice_lines (invoice_id);

-- 11. payments (CASH & UPI receipts; deposits strictly separated from invoice payments!)
CREATE TABLE payments (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_no      VARCHAR(30) NOT NULL UNIQUE,
  farmer_id       BIGINT NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  booking_id      BIGINT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  invoice_id      BIGINT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  payment_kind    VARCHAR(20) NOT NULL DEFAULT 'INVOICE_PAYMENT'
                    CHECK (payment_kind IN ('INVOICE_PAYMENT', 'DEPOSIT_RECEIVED', 'DEPOSIT_REFUND')),
  method          VARCHAR(10) NOT NULL CHECK (method IN ('CASH', 'UPI')),
  amount          NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reference_no    TEXT NULL,
  paid_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  idempotency_key UUID NULL UNIQUE,
  notes           TEXT NULL,
  received_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_payment_target CHECK (
    (payment_kind = 'INVOICE_PAYMENT' AND invoice_id IS NOT NULL)
    OR (payment_kind IN ('DEPOSIT_RECEIVED', 'DEPOSIT_REFUND') AND booking_id IS NOT NULL)
  )
);

CREATE INDEX idx_payments_invoice ON payments (invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX idx_payments_farmer ON payments (farmer_id, paid_at DESC);

-- Derived balance view (single source of truth for dues!)
CREATE OR REPLACE VIEW v_invoice_balance AS
SELECT
  i.id AS invoice_id,
  i.invoice_no,
  i.booking_id,
  i.farmer_id,
  i.status,
  i.total_amount,
  COALESCE(SUM(p.amount) FILTER (WHERE p.payment_kind = 'INVOICE_PAYMENT'), 0)::NUMERIC(12,2) AS paid_amount,
  GREATEST(
    i.total_amount - COALESCE(SUM(p.amount) FILTER (WHERE p.payment_kind = 'INVOICE_PAYMENT'), 0),
    0
  )::NUMERIC(12,2) AS balance_due
FROM invoices i
LEFT JOIN payments p ON p.invoice_id = i.id AND p.payment_kind = 'INVOICE_PAYMENT'
GROUP BY i.id;

CREATE OR REPLACE VIEW v_booking_deposit_held AS
SELECT
  booking_id,
  (
    COALESCE(SUM(amount) FILTER (WHERE payment_kind = 'DEPOSIT_RECEIVED'), 0)
    - COALESCE(SUM(amount) FILTER (WHERE payment_kind = 'DEPOSIT_REFUND'), 0)
  )::NUMERIC(12,2) AS deposit_held
FROM payments
WHERE booking_id IS NOT NULL
GROUP BY booking_id;
