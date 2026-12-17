// Single source for the webinar date/time. Update here only — create-order.js,
// config.js and the frontend (via /api/config) all read from this one object.
export const eventConfig = {
  dateISO: "2026-12-20T11:00:00+05:30",
  dateLabel: "Sunday, 20 December 2026",
  timeLabel: "11:00 AM IST",
  mode: "Live Online",
  // Founder to fill in once the Zoom meeting is created (used by the "reminder" WhatsApp
  // template, docs/PHASE4_WHATSAPP_TEMPLATES.md). Empty until then — nothing reads this yet,
  // the reminder template itself isn't wired to send automatically (no scheduled job built).
  zoomJoinLink: ""
};
