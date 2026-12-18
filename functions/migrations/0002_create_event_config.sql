-- Single-row table holding the webinar date/time/Zoom link. The admin endpoint
-- (functions/api/admin/event-config.js) always UPSERTs id=1; nothing else inserts rows.
CREATE TABLE IF NOT EXISTS event_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  date_iso TEXT NOT NULL,
  date_label TEXT NOT NULL,
  time_label TEXT NOT NULL,
  mode TEXT NOT NULL,
  zoom_join_link TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO event_config (id, date_iso, date_label, time_label, mode, zoom_join_link)
VALUES (
  1,
  '2026-12-20T11:00:00+05:30',
  'Sunday, 20 December 2026',
  '11:00 AM IST',
  'Live Online',
  'https://us05web.zoom.us/j/86052926073?pwd=aEeDc8LXFAXusjhAcdvTZVpLy7yaSY.1'
);
