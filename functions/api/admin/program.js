import { adminFromRequest } from "../../lib/admins.js";
import { programReport } from "../../lib/program.js";
import { enrollmentReport } from "../../lib/enrollment.js";
import { processEmailOutbox } from "../../lib/program-email.js";

// GET — Builder Program admin view: enrolments (booking / full / balance lifecycle), KPIs, payments,
// exceptions, plus the legacy full-payment ledger (pre-upgrade checkout) for the backfill.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  if (!(await adminFromRequest(request, env))) return json({ error: "Unauthorised." }, 401);
  const db = env.NOTIFICATIONS_DB;
  // Email recovery sweep: requeue expired leases and retry a few pending/failed emails (never "unknown").
  try { await processEmailOutbox(env); } catch { /* tables may not exist yet */ }
  const [enrolment, legacy] = await Promise.all([enrollmentReport(db), programReport(db)]);
  return json({ ok: true, ...enrolment, legacy });
}
