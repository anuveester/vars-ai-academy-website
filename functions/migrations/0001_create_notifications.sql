-- D1 migration for the WhatsApp notification tracking table.
-- Design: docs/PHASE2_D1_NOTIFICATIONS_SCHEMA.md
--
-- To apply: create a D1 database in the Cloudflare dashboard (or `wrangler d1 create`),
-- bind it to the Pages project as NOTIFICATIONS_DB, then run:
--   wrangler d1 execute <db-name> --file=functions/migrations/0001_create_notifications.sql
-- This is a dashboard/CLI action, not something this codebase can do on its own.

CREATE TABLE IF NOT EXISTS notifications (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key         TEXT NOT NULL UNIQUE,
  notification_type  TEXT NOT NULL CHECK (notification_type IN (
                        'registration_received',
                        'payment_successful',
                        'reminder',
                        'update',
                        'payment_failed'
                      )),
  recipient_whatsapp TEXT NOT NULL,
  recipient_name     TEXT,
  payment_id         TEXT,
  order_id           TEXT,
  template_name      TEXT,
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                        'pending', 'sent', 'delivered', 'read', 'failed'
                      )),
  provider_message_id TEXT,
  attempt_count      INTEGER NOT NULL DEFAULT 0,
  last_error         TEXT,
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notifications_payment_id ON notifications(payment_id);
CREATE INDEX IF NOT EXISTS idx_notifications_status     ON notifications(status);
