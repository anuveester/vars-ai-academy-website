import { normalizeIncomingLead, upsertCrmLead } from "../lib/crm.js";
import { safeEqual } from "../lib/admin-auth.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

// POST { secret, leads: [...] } from the leads Google Sheet's Apps Script (every few minutes).
// Idempotent: re-sending the same rows only refreshes them.
export async function onRequestPost({ request, env }) {
  if (!env.LEADS_INGEST_SECRET || !env.NOTIFICATIONS_DB) return json({ ok: false, error: "Not configured." }, 503);
  let data;
  try {
    data = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid body." }, 400);
  }
  if (!safeEqual(String(data?.secret || ""), env.LEADS_INGEST_SECRET)) return json({ ok: false, error: "Unauthorised." }, 401);
  const rows = Array.isArray(data.leads) ? data.leads.slice(0, 1000) : [];
  let saved = 0;
  for (const raw of rows) {
    const lead = normalizeIncomingLead(raw);
    if (!lead) continue;
    await upsertCrmLead(env.NOTIFICATIONS_DB, lead);
    saved++;
  }
  return json({ ok: true, received: rows.length, saved });
}
