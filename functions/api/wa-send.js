import { sendInviteOnce, VARS_PHONE_NUMBER_ID, VARS_WABA_ID } from "../lib/vars-whatsapp.js";
import { safeEqual } from "../lib/admin-auth.js";

// Operator endpoints for the VARS API number, protected by WA_SEND_SECRET (kept only in Cloudflare and
// in the Founder's private/ folder). Lead lists never live in the repo: the local script posts one
// recipient at a time.
//   POST {action:"invite", to:"91XXXXXXXXXX", name:"…"}  → approved invite template, once per number
//   POST {action:"setup"}  → points the VARS WABA's webhook at /api/wa-webhook (override_callback_uri)
//   POST {action:"status"} → which apps/callback the VARS WABA is subscribed to

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function graph(method, path, body, env) {
  const response = await fetch("https://graph.facebook.com/v23.0" + path, {
    method,
    headers: { "content-type": "application/json", authorization: "Bearer " + env.WHATSAPP_TOKEN },
    body: body ? JSON.stringify(body) : undefined
  });
  return response.json().catch(() => ({ error: { message: "HTTP " + response.status } }));
}

export async function onRequestPost({ request, env }) {
  const secret = request.headers.get("x-send-secret") || "";
  if (!env.WA_SEND_SECRET || !safeEqual(secret, env.WA_SEND_SECRET)) return json({ error: "Unauthorised." }, 401);
  if (!env.WHATSAPP_TOKEN || !env.NOTIFICATIONS_DB) return json({ error: "Not configured." }, 503);

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  if (data.action === "invite") {
    const to = String(data.to || "").replace(/\D/g, "");
    if (!/^91\d{10}$/.test(to)) return json({ ok: false, error: "Number must be 91 + 10 digits." }, 400);
    return json(await sendInviteOnce(to, data.name, env));
  }
  if (data.action === "setup") {
    if (!env.WA_VERIFY_TOKEN) return json({ ok: false, error: "WA_VERIFY_TOKEN is not configured." });
    const result = await graph("POST", "/" + VARS_WABA_ID + "/subscribed_apps", {
      override_callback_uri: new URL("/api/wa-webhook", request.url).toString(),
      verify_token: env.WA_VERIFY_TOKEN
    }, env);
    return json({ ok: !result.error, result });
  }
  if (data.action === "templates") {
    const result = await graph("GET", "/" + VARS_WABA_ID + "/message_templates?fields=name,status,category,rejected_reason&limit=20", null, env);
    return json({ templates: (result.data || []).map((t) => ({ name: t.name, status: t.status, category: t.category, rejected_reason: t.rejected_reason })), error: result.error?.message });
  }
  if (data.action === "status") {
    // Who the token is, whether it can see the VARS number, and the WABA's subscriptions.
    const [me, phone, apps] = await Promise.all([
      graph("GET", "/me?fields=id,name", null, env),
      graph("GET", "/" + VARS_PHONE_NUMBER_ID + "?fields=display_phone_number,verified_name,name_status,quality_rating", null, env),
      graph("GET", "/" + (/^\d+$/.test(String(data.waba || "")) ? data.waba : VARS_WABA_ID) + "/subscribed_apps", null, env)
    ]);
    return json({ me, phone, apps });
  }
  return json({ ok: false, error: "Unknown action." }, 400);
}
