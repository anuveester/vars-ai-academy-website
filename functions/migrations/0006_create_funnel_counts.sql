-- Anonymous registration-funnel counters (Founder request 2026-12-22): how far visitors get.
-- One row per IST day + step; no names, emails, numbers, IPs or cookies are stored.
--
-- Apply in the Cloudflare dashboard: D1 -> vars-ai-notifications -> Console, paste this file.

CREATE TABLE IF NOT EXISTS funnel_counts (
  day   TEXT    NOT NULL,              -- IST date, 'YYYY-MM-DD'
  step  TEXT    NOT NULL,              -- page_view | book_click | form_start | pay_tap | pay_click
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, step)
);
