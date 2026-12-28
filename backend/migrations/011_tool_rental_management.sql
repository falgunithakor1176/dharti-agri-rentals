-- 011_tool_rental_management.sql
-- Core Module 10: Tool Rental Management (Checkout, Partial Return, Late/Damage Fees, Deposit Separation)
-- Reuses equipment, farmers, rental_services, rental_rates, invoices, and payments (NO duplicate billing engine).

CREATE SEQUENCE IF NOT EXISTS tool_rental_no_seq START 1;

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
    'TOOL_RENTAL'
  ));

-- Optional tool_rental_id link on invoices & payments (reuses exact existing billing & deposit ledgers!)
ALTER TABLE invoices
  ALTER COLUMN booking_id DROP NOT NULL;

CREATE TABLE tool_rentals (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rental_no          VARCHAR(30) NOT NULL UNIQUE,
  farmer_id          BIGINT NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  equipment_id       BIGINT NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  service_id         BIGINT NOT NULL REFERENCES rental_services(id) ON DELETE RESTRICT,
  rate_id            BIGINT NOT NULL REFERENCES rental_rates(id) ON DELETE RESTRICT,
  qty                INT NOT NULL DEFAULT 1 CHECK (qty >= 1),
  returned_qty       INT NOT NULL DEFAULT 0 CHECK (returned_qty >= 0 AND returned_qty <= qty),
  status             VARCHAR(25) NOT NULL DEFAULT 'REQUESTED'
                       CHECK (status IN ('REQUESTED', 'CHECKED_OUT', 'PARTIALLY_RETURNED', 'RETURNED', 'CANCELLED')),
  rate_snapshot      NUMERIC(10,2) NOT NULL CHECK (rate_snapshot >= 0),
  deposit_snapshot   NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (deposit_snapshot >= 0),
  late_fee_snapshot  NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (late_fee_snapshot >= 0),
  expected_return_at TIMESTAMPTZ NOT NULL,
  checked_out_at     TIMESTAMPTZ NULL,
  returned_at        TIMESTAMPTZ NULL,
  condition_out      TEXT NULL,
  condition_in       TEXT NULL,
  damage_notes       TEXT NULL,
  rental_days        NUMERIC(10,2) NULL CHECK (rental_days IS NULL OR rental_days > 0),
  late_days          INT NOT NULL DEFAULT 0 CHECK (late_days >= 0),
  late_fee_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (late_fee_amount >= 0),
  damage_fee_amount  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (damage_fee_amount >= 0),
  deposit_collected  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deposit_collected >= 0),
  deposit_refunded   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deposit_refunded >= 0 AND deposit_refunded <= deposit_collected),
  deposit_deducted   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deposit_deducted >= 0 AND (deposit_refunded + deposit_deducted) <= deposit_collected),
  invoice_id         BIGINT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  notes              TEXT NULL,
  idempotency_key    UUID NULL UNIQUE,
  checked_out_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  checked_in_by      BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_by         BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevents double checkout of the same individually tracked tool unit!
CREATE UNIQUE INDEX uq_tool_rental_active_unit
  ON tool_rentals (equipment_id)
  WHERE status IN ('CHECKED_OUT', 'PARTIALLY_RETURNED');

CREATE INDEX idx_tool_rentals_farmer ON tool_rentals (farmer_id, id DESC);
CREATE INDEX idx_tool_rentals_status ON tool_rentals (status, expected_return_at ASC);

CREATE TRIGGER trg_tool_rentals_set_updated_at
  BEFORE UPDATE ON tool_rentals
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS tool_rental_id BIGINT NULL REFERENCES tool_rentals(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_tool_rental_active
  ON invoices (tool_rental_id)
  WHERE tool_rental_id IS NOT NULL AND status <> 'CANCELLED';

ALTER TABLE invoices
  DROP CONSTRAINT IF EXISTS chk_invoice_source_present;
ALTER TABLE invoices
  ADD CONSTRAINT chk_invoice_source_present CHECK (booking_id IS NOT NULL OR tool_rental_id IS NOT NULL);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS tool_rental_id BIGINT NULL REFERENCES tool_rentals(id) ON DELETE RESTRICT;

ALTER TABLE payments
  DROP CONSTRAINT IF EXISTS chk_payment_target;
ALTER TABLE payments
  ADD CONSTRAINT chk_payment_target CHECK (
    (payment_kind = 'INVOICE_PAYMENT' AND invoice_id IS NOT NULL)
    OR (payment_kind IN ('DEPOSIT_RECEIVED', 'DEPOSIT_REFUND') AND (booking_id IS NOT NULL OR tool_rental_id IS NOT NULL))
  );
