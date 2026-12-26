-- 001_auth_rbac.sql
-- Authentication & RBAC foundation for Dharti Agri Rentals
-- Core approved tables: users, roles, user_roles, permissions, role_permissions, auth_sessions
-- Plus append-only auth_audit_logs to fulfill sensitive identity/role change auditing without storing credentials.

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION prevent_row_modification()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only and cannot be %', TG_TABLE_NAME, TG_OP;
END;
$$;

-- 1. users
CREATE TABLE users (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name             TEXT NOT NULL CHECK (btrim(full_name) <> ''),
  phone                 VARCHAR(15) NOT NULL UNIQUE CHECK (phone ~ '^\+[1-9][0-9]{9,14}$'),
  email                 TEXT NULL,
  password_hash         TEXT NOT NULL CHECK (length(password_hash) >= 20),
  preferred_language    VARCHAR(10) NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'hi')),
  is_active             BOOLEAN NOT NULL DEFAULT true,
  deactivated_at        TIMESTAMPTZ NULL,
  token_version         INTEGER NOT NULL DEFAULT 1 CHECK (token_version >= 1),
  failed_login_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until          TIMESTAMPTZ NULL,
  last_login_at         TIMESTAMPTZ NULL,
  password_changed_at   TIMESTAMPTZ NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_users_active_deactivated CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX uq_users_email_lower
  ON users (lower(email))
  WHERE email IS NOT NULL;

CREATE INDEX idx_users_active
  ON users (id)
  WHERE is_active;

CREATE TRIGGER trg_users_set_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 2. roles
CREATE TABLE roles (
  id          SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        VARCHAR(30) NOT NULL UNIQUE CHECK (code ~ '^[A-Z][A-Z0-9_]*$'),
  name        TEXT NOT NULL CHECK (btrim(name) <> ''),
  description TEXT NOT NULL DEFAULT '',
  is_system   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. user_roles (composite primary key preserved)
CREATE TABLE user_roles (
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_id     SMALLINT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  assigned_by BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

CREATE INDEX idx_user_roles_role_id
  ON user_roles (role_id);

-- 4. permissions
CREATE TABLE permissions (
  id          SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        VARCHAR(80) NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$'),
  module      VARCHAR(40) NOT NULL CHECK (btrim(module) <> ''),
  description TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_permissions_module
  ON permissions (module);

-- 5. role_permissions (composite primary key preserved)
CREATE TABLE role_permissions (
  role_id       SMALLINT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  permission_id SMALLINT NOT NULL REFERENCES permissions(id) ON DELETE RESTRICT,
  granted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE INDEX idx_role_permissions_permission_id
  ON role_permissions (permission_id);

-- 6. auth_sessions (refresh token rotation, replay detection, successor integrity)
CREATE TABLE auth_sessions (
  id                     UUID PRIMARY KEY,
  user_id                BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  refresh_token_hash     CHAR(64) NOT NULL UNIQUE CHECK (refresh_token_hash ~ '^[0-9a-f]{64}$'),
  token_family_id        UUID NOT NULL,
  replaced_by_session_id UUID NULL,
  device_label           VARCHAR(120) NULL,
  ip_address             INET NULL,
  user_agent             TEXT NULL,
  expires_at             TIMESTAMPTZ NOT NULL,
  last_used_at           TIMESTAMPTZ NULL,
  revoked_at             TIMESTAMPTZ NULL,
  revoked_reason         VARCHAR(50) NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_auth_sessions_id_user_family UNIQUE (id, user_id, token_family_id),
  CONSTRAINT fk_auth_sessions_replaced_by
    FOREIGN KEY (replaced_by_session_id, user_id, token_family_id)
    REFERENCES auth_sessions (id, user_id, token_family_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_auth_sessions_expiry CHECK (expires_at > created_at),
  CONSTRAINT chk_auth_sessions_revoked_pair CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL)),
  CONSTRAINT chk_auth_sessions_no_self_replace CHECK (
    replaced_by_session_id IS NULL OR replaced_by_session_id <> id
  ),
  CONSTRAINT chk_auth_sessions_revoked_reason CHECK (
    revoked_reason IS NULL OR revoked_reason IN (
      'LOGOUT',
      'ROTATED',
      'REUSE_DETECTED',
      'PASSWORD_CHANGED',
      'USER_DEACTIVATED',
      'ROLE_CHANGED',
      'ADMIN_REVOKED'
    )
  )
);

CREATE INDEX idx_auth_sessions_user_active
  ON auth_sessions (user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX idx_auth_sessions_family
  ON auth_sessions (token_family_id);

CREATE INDEX idx_auth_sessions_expires_at
  ON auth_sessions (expires_at);

-- Supporting append-only audit trail for identity & role changes (never stores credentials)
CREATE TABLE auth_audit_logs (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type     VARCHAR(60) NOT NULL CHECK (event_type ~ '^[A-Z][A-Z0-9_]*$'),
  actor_user_id  BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_user_id BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  session_id     UUID NULL REFERENCES auth_sessions(id) ON DELETE RESTRICT,
  ip_address     INET NULL,
  user_agent     TEXT NULL,
  metadata       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_auth_audit_target_created
  ON auth_audit_logs (target_user_id, created_at DESC);

CREATE INDEX idx_auth_audit_event_created
  ON auth_audit_logs (event_type, created_at DESC);

CREATE TRIGGER trg_auth_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON auth_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_row_modification();
