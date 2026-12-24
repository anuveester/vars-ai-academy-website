-- Extra admin emails for /admin (Founder, 24 Dec 2026). The owner stays in the ADMIN_EMAIL env var.
--
-- Apply in the Cloudflare dashboard: D1 -> vars-ai-notifications -> Console, paste this file.

CREATE TABLE IF NOT EXISTS admin_users (
  email     TEXT PRIMARY KEY,   -- lower-case
  added_by  TEXT NOT NULL DEFAULT '',
  added_at  TEXT NOT NULL
);
