-- 004_villages_farmers_fields.sql
-- Module 02A: Villages, Farmers, Fields & Master Data Audit Logs
-- Additive migration — does NOT modify 001, 002, or 003.
-- Reuses set_updated_at(), prevent_row_modification(), and pg_trgm from earlier migrations.

-- 1. villages
CREATE TABLE villages (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           TEXT NOT NULL CHECK (btrim(name) <> ''),
  block_name     TEXT NOT NULL DEFAULT '',
  district       TEXT NOT NULL DEFAULT 'Indore' CHECK (btrim(district) <> ''),
  state          TEXT NOT NULL DEFAULT 'Madhya Pradesh' CHECK (btrim(state) <> ''),
  acre_per_bigha NUMERIC(8,6) NULL CHECK (acre_per_bigha IS NULL OR acre_per_bigha > 0),
  bigha_label    TEXT NULL,
  latitude       NUMERIC(9,6) NULL CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  longitude      NUMERIC(9,6) NULL CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
  location_note  TEXT NULL,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  deactivated_at TIMESTAMPTZ NULL,
  created_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by     BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_villages_active_pair CHECK (is_active = (deactivated_at IS NULL)),
  CONSTRAINT chk_villages_lat_lng_pair CHECK ((latitude IS NULL) = (longitude IS NULL))
);

CREATE UNIQUE INDEX uq_villages_name_block_district
  ON villages (lower(btrim(name)), lower(btrim(block_name)), lower(btrim(district)));

CREATE INDEX idx_villages_name_trgm
  ON villages USING gin (name gin_trgm_ops);

CREATE INDEX idx_villages_active_id
  ON villages (is_active, id);

CREATE TRIGGER trg_villages_set_updated_at
  BEFORE UPDATE ON villages
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 2. farmers (intentionally NO UNIQUE on phone — supports shared family contacts)
CREATE TABLE farmers (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id                BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  village_id             BIGINT NOT NULL REFERENCES villages(id) ON DELETE RESTRICT,
  full_name              TEXT NOT NULL CHECK (btrim(full_name) <> ''),
  phone                  VARCHAR(15) NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{9,14}$'),
  phone_owner_note       TEXT NULL,
  preferred_language     VARCHAR(10) NOT NULL DEFAULT 'hi' CHECK (preferred_language IN ('en', 'hi')),
  notes                  TEXT NULL,
  duplicate_acknowledged BOOLEAN NOT NULL DEFAULT false,
  is_active              BOOLEAN NOT NULL DEFAULT true,
  deactivated_at         TIMESTAMPTZ NULL,
  created_by             BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by             BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_farmers_active_pair CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX uq_farmers_user_id
  ON farmers (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX idx_farmers_phone
  ON farmers (phone);

CREATE INDEX idx_farmers_full_name_trgm
  ON farmers USING gin (full_name gin_trgm_ops);

CREATE INDEX idx_farmers_village_active_id
  ON farmers (village_id, is_active, id);

CREATE INDEX idx_farmers_active_id
  ON farmers (is_active, id);

CREATE TRIGGER trg_farmers_set_updated_at
  BEFORE UPDATE ON farmers
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 3. fields (stores original measurement + conversion snapshot + generated canonical acres)
CREATE TABLE fields (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  farmer_id            BIGINT NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  village_id           BIGINT NOT NULL REFERENCES villages(id) ON DELETE RESTRICT,
  field_name           TEXT NOT NULL CHECK (btrim(field_name) <> ''),
  area_value           NUMERIC(10,3) NOT NULL CHECK (area_value > 0),
  area_unit            VARCHAR(10) NOT NULL CHECK (area_unit IN ('ACRE', 'BIGHA')),
  acre_per_bigha_used  NUMERIC(8,6) NULL CHECK (acre_per_bigha_used IS NULL OR acre_per_bigha_used > 0),
  area_acres           NUMERIC(10,3) GENERATED ALWAYS AS (
    CASE
      WHEN area_unit = 'BIGHA' THEN round(area_value * acre_per_bigha_used, 3)
      ELSE round(area_value, 3)
    END
  ) STORED,
  landmark             TEXT NULL,
  soil_type            TEXT NULL,
  latitude             NUMERIC(9,6) NULL CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  longitude            NUMERIC(9,6) NULL CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
  location_accuracy_m  NUMERIC(8,2) NULL CHECK (location_accuracy_m IS NULL OR location_accuracy_m >= 0),
  location_source      VARCHAR(20) NULL CHECK (
    location_source IS NULL OR location_source IN ('DEVICE_GPS', 'MAP_PIN', 'MANUAL_ENTRY')
  ),
  location_captured_at TIMESTAMPTZ NULL,
  is_active            BOOLEAN NOT NULL DEFAULT true,
  deactivated_at       TIMESTAMPTZ NULL,
  created_by           BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by           BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fields_active_pair CHECK (is_active = (deactivated_at IS NULL)),
  CONSTRAINT chk_fields_bigha_factor CHECK (
    (area_unit = 'BIGHA' AND acre_per_bigha_used IS NOT NULL)
    OR (area_unit = 'ACRE' AND acre_per_bigha_used IS NULL)
  ),
  CONSTRAINT chk_fields_lat_lng_pair CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CONSTRAINT chk_fields_location_meta CHECK (
    (latitude IS NULL AND location_accuracy_m IS NULL AND location_source IS NULL AND location_captured_at IS NULL)
    OR (latitude IS NOT NULL AND location_source IS NOT NULL)
  )
);

CREATE UNIQUE INDEX uq_fields_farmer_name_active
  ON fields (farmer_id, lower(btrim(field_name)))
  WHERE is_active;

CREATE INDEX idx_fields_farmer_active_id
  ON fields (farmer_id, is_active, id);

CREATE INDEX idx_fields_village_id
  ON fields (village_id);

CREATE INDEX idx_fields_mapped_village
  ON fields (village_id, id)
  WHERE is_active = true AND latitude IS NOT NULL;

CREATE TRIGGER trg_fields_set_updated_at
  BEFORE UPDATE ON fields
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 4. master_data_audit_logs (append-only)
CREATE TABLE master_data_audit_logs (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type   VARCHAR(30) NOT NULL CHECK (entity_type IN ('VILLAGE', 'FARMER', 'FIELD')),
  entity_id     BIGINT NOT NULL,
  action        VARCHAR(50) NOT NULL CHECK (action ~ '^[A-Z][A-Z0-9_]*$'),
  actor_user_id BIGINT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason        TEXT NULL,
  changes       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_md_audit_entity_created
  ON master_data_audit_logs (entity_type, entity_id, created_at DESC);

CREATE TRIGGER trg_master_data_audit_immutable
  BEFORE UPDATE OR DELETE ON master_data_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_row_modification();
