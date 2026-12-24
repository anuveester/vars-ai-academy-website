import { adminFromRequest } from "../../lib/admins.js";
import { funnelByDay } from "../../lib/funnel.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function checkAuth(request, env) {
  return Boolean(await adminFromRequest(request, env));
}

export async function onRequestGet({ request, env }) {
  if (!(await checkAuth(request, env))) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ ok: false, error: "Database not connected." });
  try {
    return json({ ok: true, days: await funnelByDay(env.NOTIFICATIONS_DB) });
  } catch {
    return json({ ok: false, error: "Funnel table not created yet (migration 0006)." });
  }
}
