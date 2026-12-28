-- 014_subsidy_followups.sql
-- Core Module 13: Subsidy Tracking & Farmer / Straw Reaper Follow-ups
-- Strictly tracks user-entered business records (NO fabricated govt schemes or percentages).

CREATE SEQUENCE IF NOT EXISTS subsidy_claim_no_seq START 1;
CREATE SEQUENCE IF NOT EXISTS follow_up_no_seq START 1;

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
    'CREDIT_NOTE', 'REFUND_REQUEST',
    'SUBSIDY_CLAIM', 'FOLLOW_UP'
  ));

CREATE TABLE subsidy_claims (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  claim_no           VARCHAR(30) NOT NULL UNIQUE,
  reference_no       VARCHAR(80) NULL,
  scheme_name        VARCHAR(160) NOT NULL CHECK (btrim(scheme_name) <> ''),
  equipment_id       BIGINT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  farmer_id          BIGINT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  application_date   DATE NOT NULL,
  claimed_amount     NUMERIC(14,2) NOT NULL CHECK (claimed_amount >= 0),
  approved_amount    NUMERIC(14,2) NULL CHECK (approved_amount IS NULL OR approved_amount >= 0),
  received_amount    NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (received_amount >= 0),
  received_date      DATE NULL,
  status             VARCHAR(25) NOT NULL DEFAULT 'DRAFT'
                       CHECK (status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'REJECTED', 'CANCELLED')),
  verification_note  TEXT NULL,
  rejection_reason   TEXT NULL,
  document_checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
  follow_up_history  JSONB NOT NULL DEFAULT '[]'::jsonb,
  next_follow_up_date DATE NULL,
  notes              TEXT NULL,
  created_by         BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by         BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_subsidy_claims_status ON subsidy_claims (status, next_follow_up_date ASC NULLS LAST);

CREATE TRIGGER trg_subsidy_claims_set_updated_at
  BEFORE UPDATE ON subsidy_claims
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE farmer_follow_ups (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  follow_up_no        VARCHAR(30) NOT NULL UNIQUE,
  farmer_id           BIGINT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  job_id              BIGINT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  follow_up_type      VARCHAR(25) NOT NULL DEFAULT 'STRAW_REAPER'
                        CHECK (follow_up_type IN ('STRAW_REAPER', 'GENERAL_INQUIRY', 'SUBSIDY', 'PAYMENT', 'BOOKING')),
  subject             VARCHAR(160) NOT NULL CHECK (btrim(subject) <> ''),
  contact_name        VARCHAR(120) NULL,
  contact_phone       VARCHAR(20) NULL,
  assigned_to_user_id BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  next_follow_up_date DATE NULL,
  status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED')),
  outcome             TEXT NULL,
  contact_history     JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes               TEXT NULL,
  created_by          BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by          BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_follow_ups_status_date ON farmer_follow_ups (status, next_follow_up_date ASC NULLS LAST);
CREATE INDEX idx_follow_ups_assigned ON farmer_follow_ups (assigned_to_user_id, status) WHERE assigned_to_user_id IS NOT NULL;

CREATE TRIGGER trg_farmer_follow_ups_set_updated_at
  BEFORE UPDATE ON farmer_follow_ups
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
