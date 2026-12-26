-- 003_user_search_indexes.sql
-- Adds pg_trgm extension and targeted indexes for efficient server-side user searching & pagination.
-- Existing B-tree indexes preserved: users_pkey (id), users_phone_key (phone), uq_users_email_lower (lower(email)).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- GIN trigram index for case-insensitive substring matching on full_name (ILIKE '%term%')
CREATE INDEX IF NOT EXISTS idx_users_full_name_trgm
  ON users USING gin (full_name gin_trgm_ops);

-- Partial GIN trigram index for village_name searches (only rows with a village_name)
CREATE INDEX IF NOT EXISTS idx_users_village_name_trgm
  ON users USING gin (village_name gin_trgm_ops)
  WHERE village_name IS NOT NULL;

-- Composite B-tree supporting status filtering + deterministic ORDER BY id ASC pagination
CREATE INDEX IF NOT EXISTS idx_users_active_id
  ON users (is_active, id);
