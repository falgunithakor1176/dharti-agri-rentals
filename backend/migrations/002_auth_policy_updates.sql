-- 002_auth_policy_updates.sql
-- Applies Final Authentication & Account Creation Policy without modifying 001_auth_rbac.sql:
-- 1. First-login forced password change (`must_change_password`)
-- 2. Staff-assisted verification for public self-registered farmers (`verification_status`, `verified_by`, `verified_at`, `village_name`)
-- 3. `PASSWORD_RESET` session revocation reason

ALTER TABLE users
  ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN verification_status  VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN verified_by          BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN verified_at          TIMESTAMPTZ NULL,
  ADD COLUMN village_name         TEXT NULL;

-- Backfill any pre-existing deactivated rows before enforcing consistency check
UPDATE users
   SET verification_status = 'DEACTIVATED'
 WHERE is_active = false;

ALTER TABLE users
  ADD CONSTRAINT chk_users_verification_status CHECK (
    verification_status IN ('ACTIVE', 'PENDING_VERIFICATION', 'DEACTIVATED')
  ),
  ADD CONSTRAINT chk_users_active_matches_verification CHECK (
    (verification_status = 'DEACTIVATED') = (NOT is_active)
  ),
  ADD CONSTRAINT chk_users_verified_pair CHECK (
    (verified_at IS NULL) = (verified_by IS NULL)
  );

CREATE INDEX idx_users_verification_status
  ON users (verification_status)
  WHERE verification_status = 'PENDING_VERIFICATION';

-- Expand allowed revoked_reason values on auth_sessions to distinguish owner password resets
ALTER TABLE auth_sessions
  DROP CONSTRAINT chk_auth_sessions_revoked_reason;

ALTER TABLE auth_sessions
  ADD CONSTRAINT chk_auth_sessions_revoked_reason CHECK (
    revoked_reason IS NULL OR revoked_reason IN (
      'LOGOUT',
      'ROTATED',
      'REUSE_DETECTED',
      'PASSWORD_CHANGED',
      'PASSWORD_RESET',
      'USER_DEACTIVATED',
      'ROLE_CHANGED',
      'ADMIN_REVOKED'
    )
  );
