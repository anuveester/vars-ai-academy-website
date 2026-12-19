// Meta WhatsApp Cloud API adapter — sends approved templates straight through Meta
// (replaces MSG91 as the provider; same sendTemplate shape as msg91-adapter.js).
//
// Number: +91 95601 41243, connected 2026-12-19 by coexistence (it also stays usable in the
// WhatsApp Business app on the phone). WABA 1361357169486198 in the UrbanLoot Ventures portfolio.
// Needs:
//   WHATSAPP_TOKEN            secret, System User token (vars-whatsapp-sender)
//   WHATSAPP_PHONE_NUMBER_ID  var, 1385390761315195
//   WHATSAPP_GRAPH_VERSION    var, optional, defaults to DEFAULT_GRAPH_VERSION
// Never throws: a send failure is returned as { ok: false, error } for the caller to log.

const DEFAULT_GRAPH_VERSION = "v23.0";

// toWhatsAppNumber — Meta wants digits only, with country code. The checkout collects a
// 10-digit Indian number, so a bare 10-digit number gets the 91 prefix.
export function toWhatsAppNumber(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10) return "91" + digits;
  if (digits.length === 11 && digits.startsWith("0")) return "91" + digits.slice(1);
  return digits;
}

// sendTemplate — bodyParams is a plain list of strings, in {{1}}, {{2}}, ... order.
// fetchImpl defaults to a wrapper: the Workers runtime rejects a detached `fetch` reference.
export async function sendTemplate({ to, templateName, bodyParams = [], env, fetchImpl = (...args) => fetch(...args) }) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    return { ok: false, error: "WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID are not configured." };
  }

  const template = { name: templateName, language: { code: "en" } };
  if (bodyParams.length) {
    template.components = [{
      type: "body",
      parameters: bodyParams.map((text) => ({ type: "text", text: String(text) }))
    }];
  }

  const url = "https://graph.facebook.com/" + (env.WHATSAPP_GRAPH_VERSION || DEFAULT_GRAPH_VERSION) +
    "/" + env.WHATSAPP_PHONE_NUMBER_ID + "/messages";

  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + env.WHATSAPP_TOKEN
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: toWhatsAppNumber(to),
        type: "template",
        template
      })
    });
  } catch (error) {
    return { ok: false, error: "Meta could not be reached: " + String(error?.message || error) };
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) {
    return { ok: false, error: String(result.error?.message || "WhatsApp send failed (HTTP " + response.status + ").") };
  }
  return { ok: true, providerMessageId: String(result.messages?.[0]?.id || "") };
}
