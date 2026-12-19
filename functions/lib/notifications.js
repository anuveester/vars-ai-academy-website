// Notification service (design: docs/PHASE2_D1_NOTIFICATIONS_SCHEMA.md, P2-1/P2-3).
// The only thing callers (verify-payment.js, webhook-razorpay.js, webhook-msg91.js) touch.
// A send here must NEVER affect a caller's own response — every public function here
// swallows its own errors and only ever logs them.
//
// Needs env.NOTIFICATIONS_DB (a D1 binding) which does not exist yet — creating and
// binding the database is a Cloudflare dashboard action for the Founder (see
// functions/migrations/0001_create_notifications.sql). Until that binding exists, every
// function below no-ops instead of throwing, so this file is safe to deploy ahead of it.
import { sendTemplate as sendViaMsg91 } from "./msg91-adapter.js";
import { sendTemplate as sendViaMeta } from "./whatsapp-cloud-adapter.js";
import { getEventConfig } from "./event-config.js";

// Same Google Form the site links to after payment (functions/api/config.js).
const REGISTRATION_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSffOTwbBHT5GzhiTG3Vd6bjRVmynpf0ixiIn-aLzAclNq31xw/viewform";

// Provider choice: Meta Cloud API once WHATSAPP_TOKEN is set, else the (never activated)
// MSG91 path. bodyParams fill the approved templates' {{1}}, {{2}}, ... in order.
function sendTemplate({ to, templateName, bodyParams, env }) {
  if (env.WHATSAPP_TOKEN) return sendViaMeta({ to, templateName, bodyParams, env });
  return sendViaMsg91({ to, templateName, params: [], env });
}

// Dedupe key rule — identical to docs/PHASE2_D1_NOTIFICATIONS_SCHEMA.md so the
// Razorpay webhook and the client-callback path never send the same message twice.
function dedupeKeyFor(type, { paymentId, orderId, updateId, eventDateISO }) {
  switch (type) {
    case "payment_successful": return `pay:${paymentId}:success`;
    case "payment_failed": return `pay:${paymentId}:failed`;
    case "registration_received": return `reg:${orderId}`;
    case "reminder": return `reminder:${orderId}:${eventDateISO}`;
    case "update": return `update:${orderId}:${updateId}`;
    default: throw new Error("Unknown notification_type: " + type);
  }
}

// Templates greet by first name; Meta rejects empty parameters, so fall back to "there".
function firstName(fullName) {
  return String(fullName || "").trim().split(/\s+/)[0] || "there";
}

// send — the one entry point. Inserts the dedupe row first; if it already exists
// (UNIQUE constraint), stops before calling MSG91 at all.
async function send({ type, to, name, paymentId, orderId, templateName, bodyParams, env }) {
  const db = env.NOTIFICATIONS_DB;
  if (!db) return; // D1 not bound yet — nothing to do until Phase 6 setup.

  const dedupeKey = dedupeKeyFor(type, { paymentId, orderId });

  try {
    await db.prepare(
      `INSERT INTO notifications
         (dedupe_key, notification_type, recipient_whatsapp, recipient_name, payment_id, order_id, template_name, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
    ).bind(dedupeKey, type, to, name || null, paymentId || null, orderId || null, templateName).run();
  } catch {
    // UNIQUE constraint hit (or table missing before migration runs) — already attempted, stop.
    return;
  }

  const result = await sendTemplate({ to, templateName, bodyParams, env });

  if (result.ok) {
    await db.prepare(
      `UPDATE notifications SET status='sent', provider_message_id=?, attempt_count=attempt_count+1, updated_at=datetime('now') WHERE dedupe_key=?`
    ).bind(result.providerMessageId || null, dedupeKey).run().catch(() => {});
  } else {
    await db.prepare(
      `UPDATE notifications SET status='failed', last_error=?, attempt_count=attempt_count+1, updated_at=datetime('now') WHERE dedupe_key=?`
    ).bind(result.error || "unknown error", dedupeKey).run().catch(() => {});
  }
}

// notifyPaymentCaptured — called right after a Razorpay payment is verified as captured,
// from both verify-payment.js (client callback) and webhook-razorpay.js (server webhook).
// TEMPLATE_NAME is a placeholder until Phase 4 submits and Meta approves the real
// "payment_successful" template — sendTemplate will simply fail (logged, non-fatal) until then.
export async function notifyPaymentCaptured(payment, order, env) {
  const whatsapp = order.notes?.customer_whatsapp;
  if (!whatsapp) return;
  if (order.notes?.customer_whatsapp_consent !== "true") return; // P2-6: no consent, no send.
  const event = await getEventConfig(env);

  await send({
    type: "payment_successful",
    to: whatsapp,
    name: order.notes?.customer_name,
    paymentId: payment.id,
    orderId: order.id,
    templateName: env.MSG91_TEMPLATE_PAYMENT_SUCCESS || "payment_successful",
    bodyParams: [
      firstName(order.notes?.customer_name),
      String(Math.round((payment.amount || order.amount || 0) / 100)),
      payment.id,
      event.dateLabel,
      event.timeLabel,
      REGISTRATION_FORM_URL
    ],
    env
  });
}

// notifyRegistrationReceived — fires when the Google Sheet sync reports a matched
// registration (docs/PHASE4_WHATSAPP_TEMPLATES.md, template 3). Called right alongside
// notifyPaymentCaptured, from the same two call sites (verify-payment.js, webhook-razorpay.js),
// gated on registrationSync.matched === true.
//
// Known limitation (accepted, see docs/HANDOVER.md): this only catches the form-before-payment
// case, where the match already exists at the moment we check. It does NOT catch
// form-after-payment (the more common flow per the site's own copy: "pay first, then fill the
// form") — that match happens later, inside Apps Script's onVARSFormSubmit trigger, which has
// no path to call this site back. Closing that gap needs a new Apps Script -> Cloudflare call,
// out of scope for this pass.
export async function notifyRegistrationReceived(order, env) {
  const whatsapp = order.notes?.customer_whatsapp;
  if (!whatsapp) return;
  if (order.notes?.customer_whatsapp_consent !== "true") return;
  const event = await getEventConfig(env);

  await send({
    type: "registration_received",
    to: whatsapp,
    name: order.notes?.customer_name,
    orderId: order.id,
    templateName: env.MSG91_TEMPLATE_REGISTRATION_RECEIVED || "registration_received",
    bodyParams: [firstName(order.notes?.customer_name), event.dateLabel, event.timeLabel],
    env
  });
}

// notifyPaymentFailed — same shape, for the webhook's payment.failed event (P2-2).
export async function notifyPaymentFailed(payment, env) {
  const whatsapp = payment.notes?.customer_whatsapp;
  if (!whatsapp) return;
  if (payment.notes?.customer_whatsapp_consent !== "true") return;

  await send({
    type: "payment_failed",
    to: whatsapp,
    name: payment.notes?.customer_name,
    paymentId: payment.id,
    orderId: payment.order_id,
    templateName: env.MSG91_TEMPLATE_PAYMENT_FAILED || "payment_failed",
    bodyParams: [firstName(payment.notes?.customer_name)],
    env
  });
}
