// Server-side safety net for Razorpay payment capture (design: docs/PHASE2_REMAINING_DESIGN.md, P2-2).
// Additive only — functions/api/verify-payment.js (the client callback) keeps working
// exactly as before. This only covers the case where that call never happens (tab closed,
// network drop, crash) between a successful capture and the browser reporting it.
import { syncPaymentToRegistrationSheet, isWebinarProduct } from "../lib/payment-sync.js";
import { notifyPaymentCaptured, notifyPaymentFailed, notifyRegistrationReceived } from "../lib/notifications.js";
import { isProgramProductOrder } from "../lib/program.js";
import { applyCapturedPayment } from "../lib/enrollment.js";
import { isWebinarAmount } from "../lib/fee.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return bytesToHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

// handleProgramPayment — returns a Response for a Builder Program payment, or null if the order is not
// a program order (the caller then continues with its existing non-webinar handling).
async function handleProgramPayment(event, eventType, payment, env) {
  const auth = { authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET) };
  let order;
  try {
    const orderResponse = await fetch("https://api.razorpay.com/v1/orders/" + encodeURIComponent(payment.order_id), { headers: auth });
    order = orderResponse.ok ? await orderResponse.json() : {};
  } catch {
    return json({ error: "Could not verify the order with Razorpay." }, 502);
  }
  if (order.id !== payment.order_id || !isProgramProductOrder(order)) return null;
  if (eventType !== "payment.captured") return json({ ok: true, ignored: "program payment not captured" }, 200);

  let verified;
  try {
    const paymentResponse = await fetch("https://api.razorpay.com/v1/payments/" + encodeURIComponent(payment.id), { headers: auth });
    verified = paymentResponse.ok ? await paymentResponse.json() : {};
  } catch {
    return json({ error: "Could not verify the payment with Razorpay." }, 502);
  }
  const captureEventAt = Number(event.created_at);
  let result;
  try {
    result = await applyCapturedPayment(env, {
      order, payment: verified, via: "webhook",
      captureEventAt: Number.isFinite(captureEventAt) && captureEventAt > 0 ? captureEventAt : null
    });
  } catch {
    return json({ error: "Program payment could not be recorded; please retry." }, 500);
  }
  if (!result.ok) return json({ ok: true, ignored: "program payment " + result.reason }, 200);
  return json({ ok: true, handled: "program payment.captured" }, 200);
}

export async function onRequestPost({ request, env }) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    // Not configured yet — acknowledge so Razorpay doesn't retry, but do nothing.
    // See docs/PHASE2_REMAINING_DESIGN.md P2-2: Founder adds this in the Razorpay dashboard.
    return json({ ok: false, reason: "Webhook not configured." }, 200);
  }

  const rawBody = await request.text();
  const signature = request.headers.get("X-Razorpay-Signature") || "";
  const expectedSignature = await hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, rawBody);
  if (!safeEqual(expectedSignature, signature)) {
    return json({ error: "Invalid webhook signature." }, 400);
  }

  let event;
  try { event = JSON.parse(rawBody); } catch { return json({ error: "Invalid payload." }, 400); }

  const eventType = String(event.event || "");
  if (eventType !== "payment.captured" && eventType !== "payment.failed") {
    return json({ ok: true, ignored: eventType }, 200); // Ack-and-no-op for events we don't act on.
  }

  const payment = event.payload?.payment?.entity;
  if (!payment || !payment.order_id) {
    return json({ ok: true, ignored: "no payment entity" }, 200);
  }

  // Builder Program payments (booking ₹499, full, balance, or a legacy full payment). Webinar amounts
  // (₹9/₹99) never enter this branch, so the webinar path below is unchanged. The order AND the payment
  // are fetched from the Razorpay API; the coupon price is decided only from this verified
  // payment.captured event's top-level created_at (Founder D2). A D1 failure answers 500 so Razorpay
  // retries (the batch is a transaction: nothing is half-written).
  if (!isWebinarAmount(payment.amount) || payment.currency !== "INR") {
    const program = await handleProgramPayment(event, eventType, payment, env);
    if (program) return program;
  }

  if (!isWebinarAmount(payment.amount) || payment.currency !== "INR") {
    return json({ ok: true, ignored: "not a VARS AI webinar payment" }, 200);
  }

  if (eventType === "payment.failed") {
    if (!isWebinarProduct(payment.notes)) return json({ ok: true, ignored: "not a VARS AI webinar payment" }, 200);
    try { await notifyPaymentFailed(payment, env); } catch { /* logged inside, never fatal */ }
    return json({ ok: true, handled: "payment.failed" }, 200);
  }

  // payment.captured: run the same order lookup + Sheet sync as verify-payment.js.
  const auth = "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET);
  let orderResponse;
  try {
    orderResponse = await fetch("https://api.razorpay.com/v1/orders/" + encodeURIComponent(payment.order_id), {
      headers: { authorization: auth }
    });
  } catch {
    // Razorpay unreachable from our side — webhook will retry, acknowledge nothing yet.
    return json({ error: "Could not verify the order with Razorpay." }, 502);
  }
  const order = await orderResponse.json().catch(() => ({}));
  if (!orderResponse.ok || order.id !== payment.order_id) {
    return json({ ok: true, ignored: "order lookup failed" }, 200);
  }
  // 24 Dec fix: website checkout payments have product only on the order notes, so the old
  // payment-notes-only check ignored every one of them (a payer whose browser callback never
  // came back was never recorded).
  if (!isWebinarProduct(payment.notes, order.notes)) {
    return json({ ok: true, ignored: "not a VARS AI webinar payment" }, 200);
  }

  // Idempotent against verify-payment.js: the Apps Script sync matches by Razorpay
  // transaction reference (confirmed in the Apps Script audit), and the notification
  // dedupe_key (pay:<payment_id>:success) is identical in both code paths — whichever
  // of the two (this webhook or the client callback) runs first wins; the second is a no-op.
  const registrationSync = await syncPaymentToRegistrationSheet(payment, order, env);
  try {
    await notifyPaymentCaptured(payment, order, env);
    if (registrationSync.matched) await notifyRegistrationReceived(order, env);
  } catch { /* logged inside, never fatal */ }

  return json({ ok: true, handled: "payment.captured" }, 200);
}
