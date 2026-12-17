// MSG91 delivery-status webhook handler (design: docs/PHASE2_REMAINING_DESIGN.md, P2-4).
// Updates a notification row's status (sent -> delivered -> read, or failed) as MSG91
// reports it. Never touches the registration/payment path.
import { verifyWebhook, parseStatus } from "../lib/msg91-adapter.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  if (!verifyWebhook(request, env)) {
    return json({ error: "Invalid webhook credentials." }, 403);
  }

  let payload;
  try { payload = await request.json(); } catch { return json({ error: "Invalid payload." }, 400); }

  const db = env.NOTIFICATIONS_DB;
  if (!db) return json({ ok: false, reason: "Notifications DB not configured yet." }, 200);

  const providerMessageId = String(payload.messageId || payload.request_id || "");
  if (!providerMessageId) return json({ ok: true, ignored: "no message id" }, 200);

  const status = parseStatus(payload);
  await db.prepare(
    `UPDATE notifications SET status=?, updated_at=datetime('now') WHERE provider_message_id=?`
  ).bind(status, providerMessageId).run().catch(() => {});

  return json({ ok: true });
}
