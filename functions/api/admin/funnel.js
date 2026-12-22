import { verifySession } from "../../lib/admin-auth.js";
import { funnelByDay } from "../../lib/funnel.js";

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

export async function onRequestGet({ request, env }) {
  if (!(await checkAuth(request, env))) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ ok: false, error: "Database not connected." });
  try {
    return json({ ok: true, days: await funnelByDay(env.NOTIFICATIONS_DB) });
  } catch {
    return json({ ok: false, error: "Funnel table not created yet (migration 0006)." });
  }
}
