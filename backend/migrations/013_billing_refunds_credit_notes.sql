-- 013_billing_refunds_credit_notes.sql
-- Core Modules 11 & 12 Completion: Credit Notes, Invoice Cancellation Audit & Owner-Approved Refunds

CREATE SEQUENCE IF NOT EXISTS credit_note_no_seq START 1;
CREATE SEQUENCE IF NOT EXISTS refund_request_no_seq START 1;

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
    'TOOL_RENTAL', 'OPERATOR_WAGE',
    'CREDIT_NOTE', 'REFUND_REQUEST'
  ));

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancelled_by BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT NULL;

CREATE TABLE invoice_credit_notes (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  credit_note_no VARCHAR(30) NOT NULL UNIQUE,
  invoice_id     BIGINT NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  farmer_id      BIGINT NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  amount         NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason         TEXT NOT NULL CHECK (btrim(reason) <> ''),
  issued_by      BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  issued_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_credit_notes_invoice ON invoice_credit_notes (invoice_id);

CREATE TABLE refund_requests (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  refund_no        VARCHAR(30) NOT NULL UNIQUE,
  farmer_id        BIGINT NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  invoice_id       BIGINT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  booking_id       BIGINT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  payment_id       BIGINT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  amount           NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason           TEXT NOT NULL CHECK (btrim(reason) <> ''),
  status           VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                     CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXECUTED')),
  requested_by     BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  requested_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by      BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_at      TIMESTAMPTZ NULL,
  review_note      TEXT NULL,
  executed_method  VARCHAR(10) NULL CHECK (executed_method IS NULL OR executed_method IN ('CASH', 'UPI')),
  executed_ref     VARCHAR(80) NULL,
  executed_by      BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  executed_at      TIMESTAMPTZ NULL,
  idempotency_key  UUID NULL UNIQUE
);

CREATE INDEX idx_refund_requests_status ON refund_requests (status, id DESC);
CREATE INDEX idx_refund_requests_farmer ON refund_requests (farmer_id, id DESC);

-- Recompute v_invoice_balance subtracting issued credit notes (single source of truth!)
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
    i.total_amount
    - COALESCE(cn.credited_amount, 0)
    - COALESCE(SUM(p.amount) FILTER (WHERE p.payment_kind = 'INVOICE_PAYMENT'), 0),
    0
  )::NUMERIC(12,2) AS balance_due,
  COALESCE(cn.credited_amount, 0)::NUMERIC(12,2) AS credited_amount
FROM invoices i
LEFT JOIN payments p ON p.invoice_id = i.id AND p.payment_kind = 'INVOICE_PAYMENT'
LEFT JOIN (
  SELECT invoice_id, SUM(amount)::NUMERIC(12,2) AS credited_amount
    FROM invoice_credit_notes
   GROUP BY invoice_id
) cn ON cn.invoice_id = i.id
GROUP BY i.id, cn.credited_amount;
