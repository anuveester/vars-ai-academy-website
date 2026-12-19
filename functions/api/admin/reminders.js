import { verifySession } from "../../lib/admin-auth.js";
import { listReminderRecipients, sendWebinarReminders, REMINDER_STAGES } from "../../lib/notifications.js";

// Admin-only webinar reminders. GET previews who would get them (numbers masked);
// POST { stage: "day_before" | "same_day" } sends the approved "reminder" template.
// Errors come back as 200 + { ok:false } so Cloudflare never swaps in its own error page.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function checkAuth(request, env) {
  if (!env.ADMIN_SESSION_SECRET || !env.ADMIN_EMAIL) return false;
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return verifySession(token, env.ADMIN_SESSION_SECRET, env.ADMIN_EMAIL);
}

function mask(number) {
  const digits = String(number || "").replace(/\D/g, "");
  return digits.length > 4 ? "•••• " + digits.slice(-4) : "••••";
}

export async function onRequestGet({ request, env }) {
  if (!(await checkAuth(request, env))) return json({ error: "Unauthorised." }, 401);
  const rows = await listReminderRecipients(env).catch(() => []);
  return json({
    ok: true,
    count: rows.length,
    recipients: rows.map((row) => ({ name: String(row.recipient_name || "").split(/\s+/)[0], whatsapp: mask(row.recipient_whatsapp) }))
  });
}

export async function onRequestPost({ request, env }) {
  if (!(await checkAuth(request, env))) return json({ error: "Unauthorised." }, 401);
  let data;
  try { data = await request.json(); } catch { return json({ ok: false, error: "Invalid request." }); }
  if (!REMINDER_STAGES[data.stage]) return json({ ok: false, error: "Choose which reminder to send." });
  try {
    return json({ ok: true, summary: await sendWebinarReminders(env, data.stage) });
  } catch (error) {
    return json({ ok: false, error: String(error?.message || error) });
  }
}
