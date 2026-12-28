// VARS AI Academy API number +91 83183 52008 (Cloud API only, no phone app; Founder decision 26 Dec).
// Handles its webhook: every user who writes to it gets an instant auto-reply pointing to the Founder's
// own WhatsApp (6393539579 since 28 Dec; was 9560141243, restricted 27 Dec), and their message is forwarded to that number:
//   - free-form text while the Founder's 24 h customer-service window is open (the Founder wrote to
//     8318352008 within the last ~24 h),
//   - otherwise held for HOLD_MS (so a "hi" from the Founder can still make it free), then ONE paid
//     `vars_reply_alert` template carrying every held reply.
// Needs: WHATSAPP_TOKEN (system user vars-whatsapp-sender, full access to the VARS WABA),
// META_APP_SECRET (webhook signatures), NOTIFICATIONS_DB (D1, migration 0011).
// Never throws on a send failure: errors are stored on the row and retried on the next flush.

export const VARS_PHONE_NUMBER_ID = "1561650860357898";
export const VARS_WABA_ID = "1144944881840321";
export const FOUNDER_NUMBER = "916393539579"; // Founder, 28 Dec: forward here instead of 9560141243
export const HOLD_MS = 60 * 60 * 1000;            // Founder decision: wait 1 hour for a free window
export const WINDOW_MS = 23.5 * 60 * 60 * 1000;   // a little under Meta's 24 h, to be safe
export const AUTO_REPLY_GAP_MS = 12 * 60 * 60 * 1000;
export const INVITE_TEMPLATE = "vars_free_webinar_27dec";
export const ALERT_TEMPLATE = "vars_reply_alert";
export const AUTO_REPLY_TEXT =
  "Namaste! Is number par hum WhatsApp messages nahi dekh paate. Kripya 6393539579 par WhatsApp karein, " +
  "wahan aapko jawab milega 👉 https://wa.me/916393539579\n– VARS AI Academy";

const GRAPH = "https://graph.facebook.com/v23.0";
const defaultFetch = (...args) => fetch(...args);

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

// verifySignature — Meta signs the raw body with the app secret: X-Hub-Signature-256: sha256=<hex>.
export async function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || typeof header !== "string" || !header.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const expected = "sha256=" + bytesToHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  if (expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  return diff === 0;
}

// Meta refuses template parameters that contain newlines, tabs or 4+ spaces in a row.
export function cleanParam(text, max = 900) {
  const flat = String(text ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return (flat.length > max ? flat.slice(0, max - 1) + "…" : flat) || "-";
}

// cleanFirstName — lead names come from Meta forms with decorated fonts ("【ᴹʳ_ˢᵘʳᵃʲ】", "𝒜𝓃𝒿𝒶𝓁𝒾").
// NFKC turns those into plain letters; keep the first real word (titles skipped), title-cased;
// "" when nothing readable is left.
const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "er", "sir", "shri", "smt"]);
export function cleanFirstName(raw) {
  const word = String(raw || "").normalize("NFKC").split(/[^A-Za-z]+/)
    .find((w) => w.length >= 2 && !TITLES.has(w.toLowerCase()));
  if (!word || word.length > 20) return "";
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
}

async function graphPost(path, payload, env, fetchImpl = defaultFetch) {
  if (!env.WHATSAPP_TOKEN) return { ok: false, error: "WHATSAPP_TOKEN is not configured." };
  let response;
  try {
    response = await fetchImpl(GRAPH + path, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + env.WHATSAPP_TOKEN },
      body: JSON.stringify(payload)
    });
  } catch (error) {
    return { ok: false, error: "Meta could not be reached: " + String(error?.message || error) };
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) {
    return { ok: false, error: String(result.error?.message || "HTTP " + response.status), code: result.error?.code };
  }
  return { ok: true, id: String(result.messages?.[0]?.id || ""), result };
}

export function sendText(to, text, env, fetchImpl) {
  return graphPost("/" + VARS_PHONE_NUMBER_ID + "/messages", {
    messaging_product: "whatsapp", to, type: "text", text: { body: text, preview_url: false }
  }, env, fetchImpl);
}

function sendTemplate(to, name, bodyParams, env, fetchImpl) {
  return graphPost("/" + VARS_PHONE_NUMBER_ID + "/messages", {
    messaging_product: "whatsapp", to, type: "template",
    template: {
      name, language: { code: "en" },
      components: [{ type: "body", parameters: bodyParams.map((t) => ({ type: "text", text: cleanParam(t) })) }]
    }
  }, env, fetchImpl);
}

// The invite's {{1}} sits in "Namaste {{1}} ji,", so an unreadable name becomes "Namaste - ji" unless
// we drop to a neutral word; "dost" reads naturally in Hinglish.
export function sendInvite(to, rawName, env, fetchImpl) {
  return sendTemplate(to, INVITE_TEMPLATE, [cleanFirstName(rawName) || "dost"], env, fetchImpl);
}

export function sendAlert(name, number, message, env, fetchImpl) {
  return sendTemplate(FOUNDER_NUMBER, ALERT_TEMPLATE, [name, number, message], env, fetchImpl);
}

async function founderLastAt(db) {
  const row = await db.prepare("SELECT value FROM wa_state WHERE key='founder_last_at'").first();
  return row ? Number(row.value) : 0;
}

function messageText(msg) {
  if (msg.type === "text") return msg.text?.body || "";
  if (msg.type === "button") return msg.button?.text || "";
  if (msg.type === "interactive") return msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || "";
  return "[" + (msg.type || "message") + "]";
}

// handleWebhook — payload is Meta's parsed JSON. Only events for the VARS number are touched, so a
// shared app subscription can never act on the UrbanLoot POS number.
export async function handleWebhook(payload, env, now = Date.now(), fetchImpl = defaultFetch) {
  const db = env.NOTIFICATIONS_DB;
  const summary = { stored: 0, autoReplied: 0, founder: 0 };
  for (const entry of payload?.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      if (value.metadata?.phone_number_id !== VARS_PHONE_NUMBER_ID || !Array.isArray(value.messages)) continue;
      const names = new Map((value.contacts || []).map((c) => [c.wa_id, c.profile?.name || ""]));
      for (const msg of value.messages) {
        const from = String(msg.from || "");
        if (!from || !msg.id) continue;
        if (from === FOUNDER_NUMBER) {
          await db.prepare("INSERT INTO wa_state (key, value) VALUES ('founder_last_at', ?) " +
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(now)).run();
          summary.founder++;
          continue;
        }
        const inserted = await db.prepare(
          "INSERT OR IGNORE INTO wa_inbound (wa_message_id, from_number, profile_name, body, received_at) VALUES (?, ?, ?, ?, ?)"
        ).bind(msg.id, from, names.get(from) || "", messageText(msg), now).run();
        if (!inserted.meta?.changes) continue; // Meta re-delivery
        summary.stored++;

        const last = await db.prepare("SELECT MAX(auto_replied_at) AS t FROM wa_inbound WHERE from_number=?").bind(from).first();
        if (!last?.t || now - Number(last.t) >= AUTO_REPLY_GAP_MS) {
          const sent = await sendText(from, AUTO_REPLY_TEXT, env, fetchImpl);
          if (sent.ok) {
            await db.prepare("UPDATE wa_inbound SET auto_replied_at=? WHERE wa_message_id=?").bind(now, msg.id).run();
            summary.autoReplied++;
          }
        }
      }
    }
  }
  summary.flush = await flushForwards(env, now, fetchImpl);
  return summary;
}

// flushForwards — called after every webhook and by the cron Worker every 10 minutes. Several calls can
// run at once (Meta sends the inbound message and the auto-reply's status event as separate POSTs), so
// rows are claimed with one atomic UPDATE before anything is sent; a claim older than CLAIM_TTL_MS
// (a crash mid-send) becomes claimable again. forward_method holds "claim:<ms>:<random>" while claimed.
const CLAIM_TTL_MS = 10 * 60 * 1000;

export async function flushForwards(env, now = Date.now(), fetchImpl = defaultFetch) {
  const db = env.NOTIFICATIONS_DB;
  const claim = "claim:" + now + ":" + crypto.randomUUID().slice(0, 8);
  await db.prepare(
    "UPDATE wa_inbound SET forward_method=? WHERE forwarded_at IS NULL AND (forward_method IS NULL OR " +
    "(forward_method LIKE 'claim:%' AND CAST(substr(forward_method, 7, 13) AS INTEGER) < ?))"
  ).bind(claim, now - CLAIM_TTL_MS).run();
  const pending = (await db.prepare(
    "SELECT * FROM wa_inbound WHERE forward_method=? ORDER BY received_at"
  ).bind(claim).all()).results || [];
  if (!pending.length) return { forwarded: 0, method: null };
  const release = (row, error) => db.prepare(
    "UPDATE wa_inbound SET forward_method=NULL, last_error=COALESCE(?, last_error) WHERE id=? AND forward_method=?"
  ).bind(error ?? null, row.id, claim).run();

  const windowOpen = now - (await founderLastAt(db)) < WINDOW_MS;
  if (windowOpen) {
    let forwarded = 0;
    for (const row of pending) {
      // Format fixed by the Founder (26 Dec): plain +91 number on the last line, no wa.me link.
      const text = "📩 Naya reply 8318352008 par\nNaam: " + (row.profile_name || "Naam nahi") +
        "\nMessage: \"" + row.body + "\"\n👉 Reply karein: +" + row.from_number;
      const sent = await sendText(FOUNDER_NUMBER, text, env, fetchImpl);
      if (sent.ok) {
        await db.prepare("UPDATE wa_inbound SET forwarded_at=?, forward_method='free', last_error=NULL WHERE id=?").bind(now, row.id).run();
        forwarded++;
      } else {
        await release(row, sent.error);
      }
    }
    return { forwarded, method: "free" };
  }

  if (now - Number(pending[0].received_at) < HOLD_MS) {
    for (const row of pending) await release(row);
    return { forwarded: 0, method: "held" };
  }

  // One paid alert for everything waiting (Founder: batch to save cost).
  const names = pending.map((r) => r.profile_name || "Naam nahi");
  const nameParam = names.length === 1 ? names[0] : names[0] + " + " + (names.length - 1) + " aur";
  const numberParam = pending.map((r) => "+" + r.from_number).join(", ");
  const messageParam = pending.map((r) => (r.profile_name || "+" + r.from_number) + ": " + r.body).join(" | ");
  const sent = await sendAlert(nameParam, numberParam, messageParam, env, fetchImpl);
  for (const row of pending) {
    if (sent.ok) {
      await db.prepare("UPDATE wa_inbound SET forwarded_at=?, forward_method='template', last_error=NULL WHERE id=?").bind(now, row.id).run();
    } else {
      await release(row, sent.error);
    }
  }
  return { forwarded: sent.ok ? pending.length : 0, method: "template", error: sent.ok ? undefined : sent.error };
}

// sendInviteOnce — the bulk invite goes through here so a retried script never messages a lead twice.
export async function sendInviteOnce(to, rawName, env, now = Date.now(), fetchImpl = defaultFetch) {
  const db = env.NOTIFICATIONS_DB;
  const already = await db.prepare(
    "SELECT id FROM wa_outbound WHERE to_number=? AND template_name=? AND status='sent'"
  ).bind(to, INVITE_TEMPLATE).first();
  if (already) return { ok: true, skipped: true };
  const sent = await sendInvite(to, rawName, env, fetchImpl);
  await db.prepare(
    "INSERT INTO wa_outbound (to_number, template_name, status, provider_message_id, error, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(to, INVITE_TEMPLATE, sent.ok ? "sent" : "failed", sent.id || null, sent.ok ? null : sent.error, now).run();
  return sent.ok ? { ok: true, id: sent.id } : { ok: false, error: sent.error, code: sent.code };
}
