import { getEventConfig, defaultEventConfig } from "../../lib/event-config.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function checkAuth(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const header = request.headers.get("Authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  return safeEqual(given, env.ADMIN_PASSWORD);
}

export async function onRequestGet({ request, env }) {
  if (!checkAuth(request, env)) return json({ error: "Unauthorised." }, 401);
  const config = await getEventConfig(env);
  return json({ config });
}

export async function onRequestPost({ request, env }) {
  if (!checkAuth(request, env)) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ error: "Database is not bound yet." }, 503);

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const dateISO = String(data.dateISO || "").trim();
  const dateLabel = String(data.dateLabel || "").trim().slice(0, 100);
  const timeLabel = String(data.timeLabel || "").trim().slice(0, 50);
  const mode = String(data.mode || "").trim().slice(0, 50) || defaultEventConfig.mode;
  const zoomJoinLink = String(data.zoomJoinLink || "").trim().slice(0, 500);

  if (!dateISO || Number.isNaN(Date.parse(dateISO))) {
    return json({ error: "Please enter a valid date and time." }, 400);
  }
  if (!dateLabel || !timeLabel) {
    return json({ error: "Please fill in the date and time labels." }, 400);
  }
  if (zoomJoinLink && !/^https:\/\/([a-z0-9-]+\.)?zoom\.us\//i.test(zoomJoinLink)) {
    return json({ error: "The Zoom link must be a zoom.us meeting URL." }, 400);
  }

  await env.NOTIFICATIONS_DB.prepare(
    `INSERT INTO event_config (id, date_iso, date_label, time_label, mode, zoom_join_link, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
       date_iso = excluded.date_iso,
       date_label = excluded.date_label,
       time_label = excluded.time_label,
       mode = excluded.mode,
       zoom_join_link = excluded.zoom_join_link,
       updated_at = excluded.updated_at`
  ).bind(dateISO, dateLabel, timeLabel, mode, zoomJoinLink).run();

  const config = await getEventConfig(env);
  return json({ config });
}
