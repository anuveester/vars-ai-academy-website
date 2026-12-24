import { verifySession } from "../../lib/admin-auth.js";
import { buildStudentsReport } from "../../lib/students.js";
import { recentLeads } from "../../lib/leads.js";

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
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return json({ ok: false, error: "Razorpay not configured." });
  let report;
  try {
    report = await buildStudentsReport(env);
  } catch {
    return json({ ok: false, error: "Could not read payments from Razorpay. Try again." });
  }
  let popupLeads = [];
  try {
    if (env.NOTIFICATIONS_DB) popupLeads = await recentLeads(env.NOTIFICATIONS_DB, 200);
  } catch { /* table missing: show none */ }
  const paidPhones = new Set(report.paid.map((r) => r.phone));
  const popupNotPaid = popupLeads.filter((l) => !paidPhones.has(l.whatsapp));
  return json({
    ok: true,
    ...report,
    totals: { ...report.totals, popupLeads: popupLeads.length, popupNotPaid: popupNotPaid.length }
  });
}
