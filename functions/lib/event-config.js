// Single source for the webinar date/time. Update here only — create-order.js,
// config.js and the frontend (via /api/config) all read from this one object.
export const eventConfig = {
  dateISO: "2026-12-20T11:00:00+05:30",
  dateLabel: "Sunday, 20 December 2026",
  timeLabel: "11:00 AM IST",
  mode: "Live Online",
  // Zoom meeting created 2026-12-17 (Meeting ID 860 5292 6073, Basic plan). Used by the
  // "reminder" WhatsApp template (docs/PHASE4_WHATSAPP_TEMPLATES.md). Nothing reads this
  // yet — the reminder template itself isn't wired to send automatically (no scheduled job
  // built). NOTE: Basic plan caps this meeting at 40 minutes; the webinar is 2-2.5 hours —
  // upgrade to Zoom Workplace Pro before go-live or the call will be cut off mid-session.
  zoomJoinLink: "https://us05web.zoom.us/j/86052926073?pwd=aEeDc8LXFAXusjhAcdvTZVpLy7yaSY.1"
};
