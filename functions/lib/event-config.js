// Single source for the webinar date/time/Zoom link. The authoritative copy lives in the
// `event_config` table (D1, binding env.NOTIFICATIONS_DB, migration 0002). This object is
// only the seed/fallback used the first time (before that row exists) or if the DB read fails.
export const defaultEventConfig = {
  dateISO: "2026-12-20T11:00:00+05:30",
  dateLabel: "Sunday, 20 December 2026",
  timeLabel: "11:00 AM IST",
  mode: "Live Online",
  zoomJoinLink: "https://us05web.zoom.us/j/86052926073?pwd=aEeDc8LXFAXusjhAcdvTZVpLy7yaSY.1"
};

// getEventConfig — every caller (create-order.js, config.js, verify-payment.js, the admin
// endpoint) reads through this so a save from /admin always takes effect everywhere without
// a redeploy. Falls back to defaultEventConfig if the DB isn't bound yet or the row is missing.
export async function getEventConfig(env) {
  const db = env.NOTIFICATIONS_DB;
  if (!db) return defaultEventConfig;

  try {
    const row = await db.prepare(
      `SELECT date_iso, date_label, time_label, mode, zoom_join_link FROM event_config WHERE id = 1`
    ).first();
    if (!row) return defaultEventConfig;
    return {
      dateISO: row.date_iso,
      dateLabel: row.date_label,
      timeLabel: row.time_label,
      mode: row.mode,
      zoomJoinLink: row.zoom_join_link || ""
    };
  } catch {
    return defaultEventConfig; // table missing (migration not yet applied) or any D1 error
  }
}
