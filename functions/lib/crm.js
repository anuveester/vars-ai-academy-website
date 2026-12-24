// Leads CRM for /admin (24 Dec 2026): one row per lead in D1 crm_leads.
import { normalizeWhatsapp } from "./leads.js";

export const CRM_STATUSES = ["new", "messaged", "called", "interested", "not_interested", "free_seat"];
const clip = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

// Normalises one row from the leads Google Sheet (Meta lead form columns) or the popup.
export function normalizeIncomingLead(raw = {}) {
  const phone = normalizeWhatsapp(raw.phone || raw.phone_number || raw.whatsapp);
  const leadId = clip(raw.lead_id || raw.id, 60);
  if (!phone && !leadId) return null;
  const laptopRaw = String(raw.laptop || "").toLowerCase();
  const created = Date.parse(raw.created_at || raw.created_time || "");
  const platform = String(raw.source || raw.platform || "").toLowerCase();
  return {
    lead_key: leadId || "web:" + phone,
    created_at: Number.isNaN(created) ? new Date().toISOString() : new Date(created).toISOString(),
    source: ["fb", "ig", "website"].includes(platform) ? platform : platform ? "other" : "",
    name: clip(raw.name || raw.full_name, 80),
    phone,
    email: clip(raw.email, 120),
    laptop: laptopRaw.startsWith("haan") || laptopRaw === "yes" ? "yes" : laptopRaw.startsWith("nahi") || laptopRaw === "mobile" ? "mobile" : "",
    occupation: clip(raw.occupation, 60).replace(/_/g, " ")
  };
}

// Insert or refresh the lead's own details; Founder-set fields are left alone.
export async function upsertCrmLead(db, lead, now = Date.now()) {
  const at = new Date(now).toISOString();
  await db.prepare(
    `INSERT INTO crm_leads (lead_key, created_at, source, name, phone, email, laptop, occupation, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(lead_key) DO UPDATE SET
       name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE crm_leads.name END,
       phone = CASE WHEN excluded.phone <> '' THEN excluded.phone ELSE crm_leads.phone END,
       email = CASE WHEN excluded.email <> '' THEN excluded.email ELSE crm_leads.email END,
       laptop = CASE WHEN excluded.laptop <> '' THEN excluded.laptop ELSE crm_leads.laptop END,
       occupation = CASE WHEN excluded.occupation <> '' THEN excluded.occupation ELSE crm_leads.occupation END,
       updated_at = excluded.updated_at`
  ).bind(lead.lead_key, lead.created_at, lead.source, lead.name, lead.phone, lead.email, lead.laptop, lead.occupation, at).run();
}

export async function listCrmLeads(db, limit = 500) {
  const { results } = await db.prepare(
    `SELECT lead_key, created_at, source, name, phone, email, laptop, occupation, status, note, last_action, last_action_at
     FROM crm_leads ORDER BY created_at DESC LIMIT ?`
  ).bind(limit).all();
  return results || [];
}

// Founder updates from /admin: status, note, or "I just sent L1/P1 / called".
export async function updateCrmLead(db, leadKey, change = {}, now = Date.now()) {
  const at = new Date(now).toISOString();
  const sets = [];
  const args = [];
  if (change.status !== undefined) {
    if (!CRM_STATUSES.includes(change.status)) return false;
    sets.push("status = ?"); args.push(change.status);
  }
  if (change.note !== undefined) { sets.push("note = ?"); args.push(clip(change.note, 500)); }
  if (change.action !== undefined) {
    sets.push("last_action = ?", "last_action_at = ?"); args.push(clip(change.action, 20), at);
  }
  if (!sets.length) return false;
  sets.push("updated_at = ?"); args.push(at);
  const result = await db.prepare(`UPDATE crm_leads SET ${sets.join(", ")} WHERE lead_key = ?`).bind(...args, leadKey).run();
  return (result?.meta?.changes ?? 1) > 0;
}
