-- 005_fleet_services_rates_operators.sql
-- Module 02B (Fleet, Equipment, Services & Versioned Rates)
-- Module 02C (Operators, Skills, Wage Rates & Unavailability)
-- Additive migration — does NOT modify 001–004.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Extend master_data_audit_logs entity_type for 02B/02C auditing
ALTER TABLE master_data_audit_logs
  DROP CONSTRAINT IF EXISTS master_data_audit_logs_entity_type_check;

ALTER TABLE master_data_audit_logs
  ADD CONSTRAINT master_data_audit_logs_entity_type_check
  CHECK (entity_type IN (
    'VILLAGE', 'FARMER', 'FIELD',
    'EQUIPMENT', 'SERVICE', 'RATE',
    'OPERATOR', 'WAGE_RATE', 'UNAVAILABILITY'
  ));

-- 1. equipment_categories
CREATE TABLE equipment_categories (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code         VARCHAR(40) NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]*$'),
  name         TEXT NOT NULL CHECK (btrim(name) <> ''),
  kind         VARCHAR(20) NOT NULL CHECK (kind IN ('MACHINE', 'IMPLEMENT', 'TOOL')),
  tracks_hours BOOLEAN NOT NULL DEFAULT false,
  image_path   TEXT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_equipment_categories_code ON equipment_categories (code);
CREATE UNIQUE INDEX uq_equipment_categories_name ON equipment_categories (lower(btrim(name)));

CREATE TRIGGER trg_equipment_categories_set_updated_at
  BEFORE UPDATE ON equipment_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. equipment (one row per physical unit)
CREATE TABLE equipment (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category_id            BIGINT NOT NULL REFERENCES equipment_categories(id) ON DELETE RESTRICT,
  asset_code             VARCHAR(30) NOT NULL CHECK (btrim(asset_code) <> ''),
  name                   TEXT NOT NULL CHECK (btrim(name) <> ''),
  brand_model            TEXT NULL,
  status                 VARCHAR(20) NOT NULL DEFAULT 'IN_SERVICE'
                           CHECK (status IN ('IN_SERVICE', 'OUT_OF_SERVICE', 'RETIRED')),
  tracks_hours           BOOLEAN NOT NULL DEFAULT false,
  current_hours          NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (current_hours >= 0),
  service_interval_hours NUMERIC(8,2) NULL CHECK (service_interval_hours IS NULL OR service_interval_hours > 0),
  purchase_year          SMALLINT NULL CHECK (purchase_year IS NULL OR (purchase_year >= 1980 AND purchase_year <= 2100)),
  notes                  TEXT NULL,
  is_active              BOOLEAN NOT NULL DEFAULT true,
  deactivated_at         TIMESTAMPTZ NULL,
  created_by             BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by             BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_equipment_active_pair CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX uq_equipment_asset_code ON equipment (upper(btrim(asset_code)));
CREATE INDEX idx_equipment_category_status ON equipment (category_id, status, is_active);
CREATE INDEX idx_equipment_name_trgm ON equipment USING gin (name gin_trgm_ops);

CREATE TRIGGER trg_equipment_set_updated_at
  BEFORE UPDATE ON equipment
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. rental_services (what a farmer actually books and pays for)
CREATE TABLE rental_services (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code           VARCHAR(40) NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]*$'),
  name           TEXT NOT NULL CHECK (btrim(name) <> ''),
  description    TEXT NULL,
  billing_unit   VARCHAR(10) NOT NULL CHECK (billing_unit IN ('HOUR', 'ACRE', 'DAY')),
  needs_operator BOOLEAN NOT NULL DEFAULT true,
  image_path     TEXT NULL,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  deactivated_at TIMESTAMPTZ NULL,
  created_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_rental_services_active_pair CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX uq_rental_services_code ON rental_services (code);
CREATE UNIQUE INDEX uq_rental_services_name ON rental_services (lower(btrim(name)));

CREATE TRIGGER trg_rental_services_set_updated_at
  BEFORE UPDATE ON rental_services
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. service_requirements (composite asset requirements per service)
CREATE TABLE service_requirements (
  service_id  BIGINT NOT NULL REFERENCES rental_services(id) ON DELETE RESTRICT,
  category_id BIGINT NOT NULL REFERENCES equipment_categories(id) ON DELETE RESTRICT,
  quantity    SMALLINT NOT NULL DEFAULT 1 CHECK (quantity > 0),
  PRIMARY KEY (service_id, category_id)
);

-- 5. rental_rates (versioned, non-overlapping price periods per service)
CREATE TABLE rental_rates (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id     BIGINT NOT NULL REFERENCES rental_services(id) ON DELETE RESTRICT,
  rate           NUMERIC(10,2) NOT NULL CHECK (rate >= 0),
  deposit_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  late_fee_per_day NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (late_fee_per_day >= 0),
  effective_from DATE NOT NULL,
  effective_to   DATE NULL CHECK (effective_to IS NULL OR effective_to > effective_from),
  notes          TEXT NULL,
  is_demo        BOOLEAN NOT NULL DEFAULT false,
  created_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT excl_rental_rates_no_overlap
    EXCLUDE USING gist (service_id WITH =, daterange(effective_from, effective_to, '[)') WITH &&)
);

CREATE INDEX idx_rental_rates_service_from ON rental_rates (service_id, effective_from DESC);

CREATE TRIGGER trg_rental_rates_set_updated_at
  BEFORE UPDATE ON rental_rates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 6. operators (linked optionally to existing OPERATOR login users)
CREATE TABLE operators (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id           BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  full_name         TEXT NOT NULL CHECK (btrim(full_name) <> ''),
  phone             VARCHAR(15) NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{9,14}$'),
  license_no        VARCHAR(40) NULL,
  employment_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                      CHECK (employment_status IN ('ACTIVE', 'ON_LEAVE', 'INACTIVE')),
  notes             TEXT NULL,
  is_active         BOOLEAN NOT NULL DEFAULT true,
  deactivated_at    TIMESTAMPTZ NULL,
  created_by        BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by        BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_operators_active_pair CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX uq_operators_user_id ON operators (user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX uq_operators_phone ON operators (phone);
CREATE INDEX idx_operators_name_trgm ON operators USING gin (full_name gin_trgm_ops);

CREATE TRIGGER trg_operators_set_updated_at
  BEFORE UPDATE ON operators
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 7. operator_skills (which equipment categories an operator is certified to operate)
CREATE TABLE operator_skills (
  operator_id  BIGINT NOT NULL REFERENCES operators(id) ON DELETE RESTRICT,
  category_id  BIGINT NOT NULL REFERENCES equipment_categories(id) ON DELETE RESTRICT,
  certified_at DATE NULL,
  PRIMARY KEY (operator_id, category_id)
);

-- 8. operator_wage_rates (versioned, non-overlapping pay rates)
CREATE TABLE operator_wage_rates (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id    BIGINT NOT NULL REFERENCES operators(id) ON DELETE RESTRICT,
  basis          VARCHAR(10) NOT NULL CHECK (basis IN ('HOUR', 'ACRE', 'DAY')),
  rate           NUMERIC(10,2) NOT NULL CHECK (rate >= 0),
  effective_from DATE NOT NULL,
  effective_to   DATE NULL CHECK (effective_to IS NULL OR effective_to > effective_from),
  notes          TEXT NULL,
  is_demo        BOOLEAN NOT NULL DEFAULT false,
  created_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT excl_operator_wage_no_overlap
    EXCLUDE USING gist (operator_id WITH =, basis WITH =, daterange(effective_from, effective_to, '[)') WITH &&)
);

CREATE INDEX idx_operator_wage_rates_op ON operator_wage_rates (operator_id, basis, effective_from DESC);

CREATE TRIGGER trg_operator_wage_rates_set_updated_at
  BEFORE UPDATE ON operator_wage_rates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 9. operator_unavailability (leave / sick / training blocks for scheduling conflict checks)
CREATE TABLE operator_unavailability (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id BIGINT NOT NULL REFERENCES operators(id) ON DELETE RESTRICT,
  start_at    TIMESTAMPTZ NOT NULL,
  end_at      TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  kind        VARCHAR(20) NOT NULL DEFAULT 'LEAVE'
                CHECK (kind IN ('LEAVE', 'SICK', 'TRAINING', 'OTHER')),
  reason      TEXT NULL,
  status      VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                CHECK (status IN ('ACTIVE', 'CANCELLED')),
  created_by  BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT excl_operator_unavailability_active
    EXCLUDE USING gist (operator_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
    WHERE (status = 'ACTIVE')
);

CREATE INDEX idx_operator_unavail_op_range ON operator_unavailability (operator_id, start_at, end_at)
  WHERE status = 'ACTIVE';

CREATE TRIGGER trg_operator_unavailability_set_updated_at
  BEFORE UPDATE ON operator_unavailability
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
