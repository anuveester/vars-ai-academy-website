import { verifySession } from "../../lib/admin-auth.js";
import { listCrmLeads, updateCrmLead, upsertCrmLead } from "../../lib/crm.js";
import { recentLeads } from "../../lib/leads.js";
import { buildStudentsReport } from "../../lib/students.js";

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

// Same person via the form and the website popup: keep one row (the form row), note both sources.
export function dedupeByPhone(leads) {
  const byPhone = new Map();
  const out = [];
  for (const l of leads) {
    if (!l.phone) { out.push(l); continue; }
    const prev = byPhone.get(l.phone);
    if (!prev) { byPhone.set(l.phone, l); out.push(l); continue; }
    const keepNew = prev.lead_key.startsWith("web:") && !l.lead_key.startsWith("web:");
    const keep = keepNew ? l : prev;
    const drop = keepNew ? prev : l;
    keep.source = [...new Set([keep.source, drop.source].filter(Boolean))].join("+");
    if (keepNew) { out[out.indexOf(prev)] = l; byPhone.set(l.phone, l); }
  }
  return out;
}

// GET: every lead with its live payment state (from Razorpay) merged in.
export async function onRequestGet({ request, env }) {
  if (!(await checkAuth(request, env))) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ ok: false, error: "Database not connected." });
  const db = env.NOTIFICATIONS_DB;
  let leads;
  try {
    // Popup leads from before the CRM existed: fold them in once (idempotent).
    for (const w of await recentLeads(db, 500).catch(() => [])) {
      await upsertCrmLead(db, { lead_key: "web:" + w.whatsapp, created_at: w.created_at, source: "website", name: w.name, phone: w.whatsapp, email: "", laptop: w.laptop, occupation: "" });
    }
    leads = dedupeByPhone(await listCrmLeads(db));
  } catch {
    return json({ ok: false, error: "CRM table not created yet (migration 0008)." });
  }
  let report = { paid: [], tried: [], refunded: [], totals: {} };
  let paymentsError = "";
  try {
    if (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET) report = await buildStudentsReport(env);
  } catch {
    paymentsError = "Razorpay could not be read just now; payment status may be missing.";
  }
  const paidBy = new Map(report.paid.map((p) => [p.phone, p]));
  const triedBy = new Map(report.tried.map((p) => [p.phone, p]));
  const rows = leads.map((l) => ({
    ...l,
    payment: paidBy.has(l.phone) ? "paid" : triedBy.has(l.phone) ? "tried" : "none",
    paidAt: paidBy.get(l.phone)?.at || "",
    paymentId: paidBy.get(l.phone)?.paymentId || ""
  }));
  // Payers who never filled a form (e.g. came straight to the website) still get a row.
  const known = new Set(leads.map((l) => l.phone));
  for (const p of report.paid) {
    if (!known.has(p.phone)) rows.push({ lead_key: "pay:" + p.paymentId, created_at: p.at, source: "website", name: p.name, phone: p.phone, email: p.email, laptop: "", occupation: "", status: "", note: "", last_action: "", last_action_at: "", payment: "paid", paidAt: p.at, paymentId: p.paymentId });
  }
  rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const count = (fn) => rows.filter(fn).length;
  return json({
    ok: true,
    paymentsError,
    totals: {
      leads: rows.length,
      paid: count((r) => r.payment === "paid"),
      tried: count((r) => r.payment === "tried"),
      notPaid: count((r) => r.payment !== "paid"),
      notMessaged: count((r) => r.payment !== "paid" && !r.last_action && r.status !== "not_interested"),
      notInterested: count((r) => r.status === "not_interested"),
      seatsLeft: Math.max(0, 50 - count((r) => r.payment === "paid")),
      revenue: report.totals.revenue || 0
    },
    rows
  });
}

// POST { leadKey, status?, note?, action? } from the admin table.
export async function onRequestPost({ request, env }) {
  if (!(await checkAuth(request, env))) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ ok: false, error: "Database not connected." });
  let data;
  try { data = await request.json(); } catch { return json({ ok: false, error: "Invalid body." }, 400); }
  const leadKey = String(data.leadKey || "");
  if (!leadKey || leadKey.startsWith("pay:")) return json({ ok: false, error: "This row cannot be edited." }, 400);
  const ok = await updateCrmLead(env.NOTIFICATIONS_DB, leadKey, { status: data.status, note: data.note, action: data.action });
  return ok ? json({ ok: true }) : json({ ok: false, error: "Nothing saved." }, 400);
}
