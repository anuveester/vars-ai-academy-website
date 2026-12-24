// Website popup leads (Founder, 2026-12-24): name + WhatsApp + laptop, saved to D1 website_leads.

export function normalizeWhatsapp(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : "";
}

// Returns { lead } or { error } (Hinglish, shown to the visitor).
export function validateLead(data = {}) {
  const name = String(data.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const whatsapp = normalizeWhatsapp(data.whatsapp);
  const laptop = data.laptop === "yes" ? "yes" : data.laptop === "mobile" ? "mobile" : "";
  const source = String(data.source || "").replace(/[^\w.-]/g, "").slice(0, 40);
  if (name.length < 2) return { error: "Apna naam likhiye." };
  if (!whatsapp) return { error: "Sahi 10-digit WhatsApp number likhiye." };
  if (!laptop) return { error: "Laptop wala option chuniye." };
  return { lead: { name, whatsapp, laptop, source } };
}

export async function saveLead(db, lead, now = Date.now()) {
  const at = new Date(now).toISOString();
  await db.prepare(
    `INSERT INTO website_leads (whatsapp, name, laptop, source, created_at, updated_at, submits)
     VALUES (?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(whatsapp) DO UPDATE SET name = excluded.name, laptop = excluded.laptop,
       updated_at = excluded.updated_at, submits = submits + 1`
  ).bind(lead.whatsapp, lead.name, lead.laptop, lead.source, at, at).run();
}

export async function recentLeads(db, limit = 100) {
  const { results } = await db.prepare(
    `SELECT whatsapp, name, laptop, source, created_at, updated_at, submits
     FROM website_leads ORDER BY created_at DESC LIMIT ?`
  ).bind(limit).all();
  return results || [];
}
