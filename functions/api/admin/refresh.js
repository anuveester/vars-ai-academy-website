import { adminFromRequest } from "../../lib/admins.js";
import { signSession } from "../../lib/admin-auth.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

// POST with a still-valid session -> a fresh 2-hour token (sliding session, 24 Dec 2026).
// The admin page calls this while the admin is active, so they are only logged out after
// 2 hours without activity.
export async function onRequestPost({ request, env }) {
  const email = await adminFromRequest(request, env);
  if (!email) return json({ error: "Unauthorised." }, 401);
  return json({ token: await signSession(email, env.ADMIN_SESSION_SECRET), email });
}
