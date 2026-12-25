import { adminFromRequest } from "../../lib/admins.js";
import { adminAction } from "../../lib/enrollment-admin.js";

// POST { enrollmentId, action, ... } — audited admin actions on one enrolment:
// note · resume_link · revoke_links · resend_email · refund_requested · refunded (Razorpay refund id
// verified via API) · resolve_conflict (extra_seat | refund | transfer) · transfer.
// There is no mark-paid, no price override and no bulk action.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  const actor = await adminFromRequest(request, env);
  if (!actor) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ error: "Database is not configured." }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  try {
    const result = await adminAction(env, actor, body, { origin: new URL(request.url).origin });
    return json(result, result.ok ? 200 : (result.status || 400));
  } catch {
    return json({ error: "Action failed. Nothing was changed if the database was unavailable." }, 503);
  }
}
