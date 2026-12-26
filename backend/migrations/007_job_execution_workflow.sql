-- Core Modules 5, 6 & 7: Role-based execution audit & scheduling timing policy
-- Additive only — preserves all existing rows, constraints, and indexes.

ALTER TABLE schedule_slots
  ADD COLUMN IF NOT EXISTS is_historical_entry BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS assigned_operator_id BIGINT NULL REFERENCES operators(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS started_execution_mode VARCHAR(20) NOT NULL DEFAULT 'OPERATOR'
    CHECK (started_execution_mode IN ('OPERATOR', 'ASSISTED_BY_DESK')),
  ADD COLUMN IF NOT EXISTS completed_execution_mode VARCHAR(20) NULL
    CHECK (completed_execution_mode IS NULL OR completed_execution_mode IN ('OPERATOR', 'ASSISTED_BY_DESK')),
  ADD COLUMN IF NOT EXISTS started_by_user_id BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS completed_by_user_id BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS start_override_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS complete_override_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS is_historical_entry BOOLEAN NOT NULL DEFAULT false;

-- Backfill unambiguous actor references for existing jobs without inventing execution mode claims
UPDATE jobs
   SET started_by_user_id = created_by
 WHERE started_by_user_id IS NULL AND created_by IS NOT NULL;

UPDATE jobs
   SET completed_by_user_id = updated_by
 WHERE completed_by_user_id IS NULL AND status = 'COMPLETED' AND updated_by IS NOT NULL;

UPDATE jobs j
   SET assigned_operator_id = oa.operator_id
  FROM operator_assignments oa
 WHERE j.assigned_operator_id IS NULL
   AND oa.slot_id = j.slot_id
   AND oa.status IN ('ACTIVE', 'RELEASED');
