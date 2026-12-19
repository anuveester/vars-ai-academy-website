-- Queue for the FB + Instagram auto-poster (workers/social-poster/worker.js).
-- Plan: docs/SOCIAL_POSTING_PLAN.md
--
-- Apply in the Cloudflare dashboard: D1 -> vars-ai-notifications -> Console, paste this file.
-- Only rows with status='approved' are ever published; Claude inserts drafts, the Founder
-- approves a batch, then the rows are flipped to 'approved'.

CREATE TABLE IF NOT EXISTS social_posts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  scheduled_at TEXT NOT NULL,              -- UTC, 'YYYY-MM-DD HH:MM:SS'
  caption_fb   TEXT NOT NULL,
  caption_ig   TEXT NOT NULL,
  image_path   TEXT NOT NULL,              -- file name under /social/ on the site, JPEG
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
                  'draft', 'approved', 'posted', 'partial', 'failed'
                )),
  fb_post_id   TEXT,
  ig_media_id  TEXT,
  last_error   TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  posted_at    TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_social_posts_due ON social_posts(status, scheduled_at);
