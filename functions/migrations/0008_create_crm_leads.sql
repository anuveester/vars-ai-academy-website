-- One CRM row per lead for /admin (Founder, 24 Dec 2026: "saara kaam website admin me").
-- Filled by: the leads Google Sheet (Apps Script pushes new rows to /api/ingest-leads) and the
-- website popup (/api/lead). Founder-set fields (status, note, l1_sent_at...) are never
-- overwritten by a re-push. Personal data: lives only in D1, never in the repo.
--
-- Apply in the Cloudflare dashboard: D1 -> vars-ai-notifications -> Console, paste this file.

CREATE TABLE IF NOT EXISTS crm_leads (
  lead_key     TEXT PRIMARY KEY,            -- Meta lead id (l:...) or 'web:<10-digit phone>'
  created_at   TEXT NOT NULL,               -- ISO UTC, when the lead came in
  source       TEXT NOT NULL DEFAULT '',    -- fb | ig | website
  name         TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT '',    -- 10-digit Indian mobile
  email        TEXT NOT NULL DEFAULT '',
  laptop       TEXT NOT NULL DEFAULT '',    -- yes | mobile | ''
  occupation   TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'new', -- new | messaged | called | interested | not_interested
  note         TEXT NOT NULL DEFAULT '',
  last_action  TEXT NOT NULL DEFAULT '',    -- e.g. 'L1', 'P1', 'call'
  last_action_at TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crm_leads_phone ON crm_leads (phone);
