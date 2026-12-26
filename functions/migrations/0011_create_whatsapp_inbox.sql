-- VARS API number 8318352008 (26 Dec 2026): inbound replies, Founder-window state, bulk invite log.
-- Additive only; times are epoch milliseconds. Numbered 0011 because 0010 is taken on feature/program-booking.
CREATE TABLE IF NOT EXISTS wa_inbound (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_message_id TEXT NOT NULL UNIQUE,
  from_number TEXT NOT NULL,
  profile_name TEXT,
  body TEXT,
  received_at INTEGER NOT NULL,
  auto_replied_at INTEGER,
  forwarded_at INTEGER,
  forward_method TEXT,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_wa_inbound_pending ON wa_inbound (forwarded_at, received_at);
CREATE INDEX IF NOT EXISTS idx_wa_inbound_from ON wa_inbound (from_number);

CREATE TABLE IF NOT EXISTS wa_state (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS wa_outbound (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_number TEXT NOT NULL,
  template_name TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_message_id TEXT,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wa_outbound_to ON wa_outbound (to_number, template_name, status);
