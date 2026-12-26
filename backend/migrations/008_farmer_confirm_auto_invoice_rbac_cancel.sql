-- Migration 008: Independent Farmer Confirmation & Disputes, Auto-Invoice Integrity,
-- Historical Rate Immutability, Booking Cancellation Requests & RBAC Permission Sync
-- Additive & backward-safe — preserves all existing rows, invoices, and historical truth.

-- 1. Sequence-based invoice numbering (never truncates values >= 100000)
CREATE SEQUENCE IF NOT EXISTS invoice_no_seq START 1;

-- 2. Database-level guard: at most ONE non-CANCELLED invoice per booking
-- (Verified zero duplicates in dharti_agri_dev prior to creation)
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_booking_active
  ON invoices (booking_id)
  WHERE status <> 'CANCELLED';

-- 3. Historical rental rate & service billing-unit immutability triggers
CREATE OR REPLACE FUNCTION prevent_referenced_rate_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF (
    NEW.rate IS DISTINCT FROM OLD.rate
    OR NEW.service_id IS DISTINCT FROM OLD.service_id
    OR NEW.deposit_amount IS DISTINCT FROM OLD.deposit_amount
    OR NEW.late_fee_per_day IS DISTINCT FROM OLD.late_fee_per_day
    OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
  ) AND EXISTS (SELECT 1 FROM bookings WHERE rate_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot mutate pricing fields on rental_rate % because bookings reference it. Create a new rate version instead.', OLD.id
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rental_rates_immutable_when_referenced ON rental_rates;
CREATE TRIGGER trg_rental_rates_immutable_when_referenced
  BEFORE UPDATE ON rental_rates
  FOR EACH ROW
  EXECUTE FUNCTION prevent_referenced_rate_mutation();

CREATE OR REPLACE FUNCTION prevent_referenced_service_unit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.billing_unit IS DISTINCT FROM OLD.billing_unit
     AND EXISTS (SELECT 1 FROM bookings WHERE service_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot change billing_unit on rental_service % because bookings reference it.', OLD.id
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rental_services_unit_immutable ON rental_services;
CREATE TRIGGER trg_rental_services_unit_immutable
  BEFORE UPDATE ON rental_services
  FOR EACH ROW
  EXECUTE FUNCTION prevent_referenced_service_unit_mutation();

-- 4. Separate job confirmation & billing states (operational jobs.status stays independent!)
ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS confirmation_status VARCHAR(30) NOT NULL DEFAULT 'PENDING'
    CHECK (confirmation_status IN ('PENDING', 'LEGACY_UNVERIFIED', 'CONFIRMED_BY_FARMER', 'CONFIRMED_ASSISTED', 'DISPUTED')),
  ADD COLUMN IF NOT EXISTS confirmation_method VARCHAR(25) NULL
    CHECK (confirmation_method IS NULL OR confirmation_method IN ('FARMER_PORTAL', 'PAPER_SLIP', 'PHONE_VERBAL', 'IN_PERSON')),
  ADD COLUMN IF NOT EXISTS confirmed_by_user_id BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS dispute_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS disputed_by_user_id BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS disputed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS billing_status VARCHAR(25) NOT NULL DEFAULT 'NOT_READY'
    CHECK (billing_status IN ('NOT_READY', 'PENDING_REVIEW', 'INVOICED')),
  ADD COLUMN IF NOT EXISTS billing_review_reason VARCHAR(40) NULL
    CHECK (billing_review_reason IS NULL OR billing_review_reason IN (
      'AWAITING_FARMER_CONFIRMATION',
      'MEASUREMENT_DISPUTED',
      'INVALID_BILLABLE_QUANTITY',
      'AUTO_INVOICE_FAILED'
    )),
  ADD COLUMN IF NOT EXISTS billing_review_note TEXT NULL,
  ADD COLUMN IF NOT EXISTS billing_last_error TEXT NULL,
  ADD COLUMN IF NOT EXISTS billing_attempts INT NOT NULL DEFAULT 0 CHECK (billing_attempts >= 0),
  ADD COLUMN IF NOT EXISTS last_billing_attempt_at TIMESTAMPTZ NULL;

-- Honest historical backfill (never invents independent farmer confirmation or creates invoices!)
UPDATE jobs
   SET confirmation_status = 'LEGACY_UNVERIFIED'
 WHERE status = 'COMPLETED'
   AND farmer_confirmed = true
   AND confirmation_status = 'PENDING';

UPDATE jobs j
   SET billing_status = 'INVOICED',
       billing_review_reason = NULL
 WHERE j.status = 'COMPLETED'
   AND EXISTS (
     SELECT 1 FROM invoices i
      WHERE i.booking_id = j.booking_id
        AND i.status <> 'CANCELLED'
   );

UPDATE jobs j
   SET billing_status = 'PENDING_REVIEW',
       billing_review_reason = 'AWAITING_FARMER_CONFIRMATION'
 WHERE j.status = 'COMPLETED'
   AND j.billing_status = 'NOT_READY'
   AND NOT EXISTS (
     SELECT 1 FROM invoices i
      WHERE i.booking_id = j.booking_id
        AND i.status <> 'CANCELLED'
   );

-- 5. Booking cancellation request workflow (keeps booking.status unchanged until approved!)
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS cancel_request_status VARCHAR(20) NOT NULL DEFAULT 'NONE'
    CHECK (cancel_request_status IN ('NONE', 'PENDING', 'APPROVED', 'REJECTED')),
  ADD COLUMN IF NOT EXISTS cancel_requested_by BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS cancel_requested_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancel_request_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS cancel_reviewed_by BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS cancel_reviewed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancel_review_note TEXT NULL;

-- 6. Targeted, repeatable RBAC permission sync (Decisions 3, 4 & 6)
-- Restricts rates:manage, wages:manage, and refunds:approve to OWNER only
-- and removes direct bookings:update (cancellation) from STAFF.
DELETE FROM role_permissions rp
 USING roles r, permissions p
 WHERE rp.role_id = r.id
   AND rp.permission_id = p.id
   AND (
     (r.code = 'MANAGER' AND p.code IN ('rates:manage', 'wages:manage', 'refunds:approve'))
     OR (r.code = 'STAFF' AND p.code IN ('bookings:update'))
   );
