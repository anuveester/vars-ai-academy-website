import { validateLead, saveLead } from "../lib/leads.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

// POST { name, whatsapp, laptop, source, website } from the landing-page popup.
// `website` is a hidden honeypot: bots fill it, people don't.
export async function onRequestPost({ request, env }) {
  let data;
  try {
    data = await request.json();
  } catch {
    return json({ ok: false, error: "Kuch gadbad hui, dobara try kariye." }, 400);
  }
  if (data && data.website) return json({ ok: true });
  const { lead, error } = validateLead(data || {});
  if (error) return json({ ok: false, error }, 400);
  if (!env.NOTIFICATIONS_DB) return json({ ok: false, error: "Abhi save nahi ho paya, neeche se seedha seat book kar lijiye." }, 503);
  try {
    await saveLead(env.NOTIFICATIONS_DB, lead);
  } catch {
    return json({ ok: false, error: "Abhi save nahi ho paya, neeche se seedha seat book kar lijiye." }, 503);
  }
  return json({ ok: true });
}
