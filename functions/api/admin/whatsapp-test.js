import { verifySession } from "../../lib/admin-auth.js";
import { sendTemplate } from "../../lib/whatsapp-cloud-adapter.js";

// Admin-only: sends one approved "update" template to a number the admin types, to prove
// the Meta Cloud API setup (token, phone number ID, template approval) end to end.
// Bypasses the notifications table on purpose — a test is not a customer notification.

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

export async function onRequestPost({ request, env }) {
  if (!(await checkAuth(request, env))) return json({ error: "Unauthorised." }, 401);

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const to = String(data.to || "").replace(/\D/g, "");
  if (to.length < 10 || to.length > 13) return json({ error: "Enter a valid WhatsApp number." }, 400);

  const result = await sendTemplate({
    to,
    templateName: "update",
    bodyParams: ["there", "This is a test message from the VARS AI Academy website. WhatsApp updates are working."],
    env
  });
  // 200 even on failure: a 5xx from a Pages Function can be swapped for Cloudflare's own
  // error page, which hides Meta's message from the admin.
  if (!result.ok) return json({ ok: false, error: result.error });
  return json({ ok: true, messageId: result.providerMessageId });
}
