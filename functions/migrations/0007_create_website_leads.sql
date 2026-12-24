-- Leads from the website popup form (Founder decision 2026-12-24): visitors who leave a name and
-- WhatsApp number without paying, so they can be followed up. Personal data: lives only in D1,
-- never in the repo. One row per WhatsApp number (a repeat submit updates the row).
--
-- Apply in the Cloudflare dashboard: D1 -> vars-ai-notifications -> Console, paste this file.

CREATE TABLE IF NOT EXISTS website_leads (
  whatsapp    TEXT PRIMARY KEY,           -- 10-digit Indian mobile, no +91
  name        TEXT NOT NULL,
  laptop      TEXT NOT NULL,              -- yes | mobile
  source      TEXT NOT NULL DEFAULT '',   -- utm_source / fb / ig / direct
  created_at  TEXT NOT NULL,              -- ISO UTC, first submit
  updated_at  TEXT NOT NULL,              -- ISO UTC, last submit
  submits     INTEGER NOT NULL DEFAULT 1
);
