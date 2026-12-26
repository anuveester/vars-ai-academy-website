import { flushForwards } from "../lib/vars-whatsapp.js";
import { safeEqual } from "../lib/admin-auth.js";

// Called every 10 minutes by the vars-wa-flush Worker (workers/wa-flush) so held replies reach the
// Founder after the 1-hour hold even when no new webhook arrives.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  const secret = request.headers.get("x-cron-secret") || "";
  if (!env.WA_CRON_SECRET || !safeEqual(secret, env.WA_CRON_SECRET)) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ error: "Not configured." }, 503);
  return json({ ok: true, ...(await flushForwards(env)) });
}
