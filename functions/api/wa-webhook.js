import { handleWebhook, verifySignature } from "../lib/vars-whatsapp.js";

// Meta webhook for the VARS API number only (per-WABA override_callback_uri, set by /api/wa-setup).
// The app-level callback stays on the UrbanLoot POS system and is never touched from here.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

// GET = Meta's subscription check: echo hub.challenge when the verify token matches.
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const token = url.searchParams.get("hub.verify_token");
  if (url.searchParams.get("hub.mode") === "subscribe" && env.WA_VERIFY_TOKEN && token === env.WA_VERIFY_TOKEN) {
    return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function onRequestPost({ request, env }) {
  // Without the app secret nothing can be verified, so nothing is processed (no auto-replies to forged posts).
  if (!env.META_APP_SECRET || !env.NOTIFICATIONS_DB) return json({ error: "Not configured." }, 503);
  const raw = await request.text();
  if (!(await verifySignature(raw, request.headers.get("x-hub-signature-256"), env.META_APP_SECRET))) {
    return json({ error: "Invalid signature." }, 401);
  }
  let payload;
  try { payload = JSON.parse(raw); } catch { return json({ error: "Invalid JSON." }, 400); }
  try {
    const summary = await handleWebhook(payload, env);
    return json({ ok: true, ...summary });
  } catch (error) {
    // 200 anyway: a 5xx makes Meta retry the same event for hours; the row-level state is idempotent.
    return json({ ok: false, error: String(error?.message || error) });
  }
}
