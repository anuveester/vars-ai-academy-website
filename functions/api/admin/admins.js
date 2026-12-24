import { adminFromRequest, listExtraAdmins, addAdmin, removeAdmin, normalizeEmail } from "../../lib/admins.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

// GET -> { owner, admins: [...] }   POST { email } adds   POST { email, remove: true } removes.
// Any admin can manage the list; the owner (ADMIN_EMAIL) is fixed and nobody can remove themselves.
export async function onRequestGet({ request, env }) {
  const me = await adminFromRequest(request, env);
  if (!me) return json({ error: "Unauthorised." }, 401);
  return json({ ok: true, me, owner: normalizeEmail(env.ADMIN_EMAIL), admins: await listExtraAdmins(env.NOTIFICATIONS_DB) });
}

export async function onRequestPost({ request, env }) {
  const me = await adminFromRequest(request, env);
  if (!me) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ ok: false, error: "Database not connected." });
  let data;
  try { data = await request.json(); } catch { return json({ ok: false, error: "Invalid body." }, 400); }
  const email = normalizeEmail(data.email);
  if (email === normalizeEmail(env.ADMIN_EMAIL)) return json({ ok: false, error: "Owner email hamesha admin rahega." }, 400);
  try {
    if (data.remove) {
      if (email === me) return json({ ok: false, error: "Apne aap ko remove nahi kar sakte." }, 400);
      return json(await removeAdmin(env.NOTIFICATIONS_DB, email));
    }
    const result = await addAdmin(env.NOTIFICATIONS_DB, email, me);
    return json(result, result.ok ? 200 : 400);
  } catch {
    return json({ ok: false, error: "Admins table not created yet (migration 0009)." });
  }
}
