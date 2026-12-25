import { adminFromRequest } from "../../lib/admins.js";
import { programReport } from "../../lib/program.js";

// GET — Builder Program enrolments for the admin panel (seats, revenue, who paid).

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  if (!(await adminFromRequest(request, env))) return json({ error: "Unauthorised." }, 401);
  return json({ ok: true, ...(await programReport(env.NOTIFICATIONS_DB)) });
}
