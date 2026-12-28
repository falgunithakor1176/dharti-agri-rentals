-- 015_notifications.sql
-- Minimal database-backed, role-scoped in-app notifications (no external SMS/WhatsApp providers).
-- Deduplication via optional unique dedup_key prevents duplicate rows on retried requests.

CREATE TABLE IF NOT EXISTS notifications (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category    VARCHAR(40) NOT NULL
                CHECK (category IN (
                  'BOOKING_SCHEDULED',
                  'BOOKING_RESCHEDULED',
                  'BOOKING_CANCELLED',
                  'WORK_COMPLETED',
                  'CONFIRMATION_REQUIRED',
                  'INVOICE_GENERATED',
                  'PAYMENT_RECORDED',
                  'TOOL_RETURN_DUE',
                  'REFUND_UPDATED',
                  'SUPPORT_UPDATED',
                  'GENERAL'
                )),
  title_en    VARCHAR(160) NOT NULL CHECK (btrim(title_en) <> ''),
  title_hi    VARCHAR(160) NOT NULL CHECK (btrim(title_hi) <> ''),
  message_en  TEXT NOT NULL,
  message_hi  TEXT NOT NULL,
  entity_type VARCHAR(40) NULL,
  entity_id   BIGINT NULL,
  link_path   VARCHAR(160) NULL,
  dedup_key   VARCHAR(160) NULL,
  is_read     BOOLEAN NOT NULL DEFAULT false,
  read_at     TIMESTAMPTZ NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_dedup_key
  ON notifications (dedup_key)
  WHERE dedup_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id, is_read, created_at DESC, id DESC);
