// MSG91 WhatsApp provider adapter (design: docs/PHASE2_REMAINING_DESIGN.md, P2-4).
// Every MSG91-specific detail lives here. Callers only ever use these three functions —
// never the MSG91 REST API directly — so a vendor or API change only touches this file.
//
// Needs env.MSG91_AUTH_KEY and env.MSG91_WEBHOOK_SECRET, which are not configured yet
// (account not created — see docs/HANDOVER.md). Until then sendTemplate/verifyWebhook
// fail closed (ok:false / false) instead of throwing, so the rest of the notification
// pipeline can be built and deployed ahead of go-live.
//
// MSG91 support confirmed (2026-12-17, see docs/HANDOVER.md P1-4) that their webhook auth
// is a custom header configured in Dashboard > WhatsApp > Webhook, sent back unchanged with
// every callback — not HMAC-signed. We configure that header ourselves at setup time to be
// MSG91_WEBHOOK_SECRET's value under the MSG91_WEBHOOK_HEADER_NAME header name.

const MSG91_SEND_URL = "https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/";

// sendTemplate — fire one WhatsApp template message. Never throws.
export async function sendTemplate({ to, templateName, params, env }) {
  if (!env.MSG91_AUTH_KEY) {
    return { ok: false, error: "MSG91_AUTH_KEY is not configured yet." };
  }

  let response;
  try {
    response = await fetch(MSG91_SEND_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "authkey": env.MSG91_AUTH_KEY
      },
      body: JSON.stringify({
        integrated_number: env.MSG91_WHATSAPP_NUMBER || "",
        content_type: "template",
        payload: {
          to,
          type: "template",
          template: {
            name: templateName,
            language: { code: "en", policy: "deterministic" },
            components: params || []
          }
        }
      })
    });
  } catch (error) {
    return { ok: false, error: "MSG91 could not be reached: " + String(error?.message || error) };
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, error: String(result.message || result.error || "MSG91 send failed.") };
  }

  return { ok: true, providerMessageId: String(result.messageId || result.request_id || "") };
}

// verifyWebhook — validate an inbound MSG91 delivery-status webhook request by checking
// the custom header MSG91 is configured to echo back on every callback (confirmed scheme,
// see file header comment). The header's name is itself configurable in MSG91's dashboard,
// so it's an env var too — defaults to "X-Webhook-Secret", matching what we'll set there.
export function verifyWebhook(request, env) {
  if (!env.MSG91_WEBHOOK_SECRET) return false;
  const headerName = env.MSG91_WEBHOOK_HEADER_NAME || "X-Webhook-Secret";
  return request.headers.get(headerName) === env.MSG91_WEBHOOK_SECRET;
}

// parseStatus — normalize an MSG91 delivery webhook payload to this project's
// notifications.status enum: 'sent' | 'delivered' | 'read' | 'failed'.
export function parseStatus(payload) {
  const raw = String(payload?.status || payload?.event || "").toLowerCase();
  if (raw.includes("read")) return "read";
  if (raw.includes("deliver")) return "delivered";
  if (raw.includes("fail") || raw.includes("error")) return "failed";
  if (raw.includes("sent")) return "sent";
  return "pending";
}
