import { syncPaymentToRegistrationSheet } from "../lib/payment-sync.js";
import { notifyPaymentCaptured, notifyRegistrationReceived } from "../lib/notifications.js";
import { getEventConfig } from "../lib/event-config.js";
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

export async function onRequestPost({ request, env }) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json({ error: "Payment verification is not configured." }, 503);
  }

  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Request origin not allowed." }, 403);
  }

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const paymentId = String(data.razorpay_payment_id || "");
  const orderId = String(data.razorpay_order_id || "");
  const signature = String(data.razorpay_signature || "");

  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^order_[A-Za-z0-9]+$/.test(orderId) || !/^[a-f0-9]{64}$/i.test(signature)) {
    return json({ error: "Payment details are incomplete. Do not retry payment yet; contact support with your order reference." }, 400);
  }

  const auth = "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET);
  const headers = { "authorization": auth, "content-type": "application/json" };

  let orderResponse;
  try {
    orderResponse = await fetch("https://api.razorpay.com/v1/orders/" + encodeURIComponent(orderId), { headers });
  } catch {
    return json({ error: "Could not verify the order with Razorpay. Please contact support before trying again." }, 502);
  }
  const order = await orderResponse.json().catch(() => ({}));
  if (!orderResponse.ok || order.id !== orderId || !isWebinarAmount(order.amount) || order.currency !== "INR" || order.notes?.product !== "VARS AI Webinar") {
    return json({ error: "The Razorpay order could not be validated." }, 400);
  }

  const expectedSignature = await hmacSha256Hex(env.RAZORPAY_KEY_SECRET, order.id + "|" + paymentId);
  if (!safeEqual(expectedSignature, signature.toLowerCase())) {
    return json({ error: "Payment signature verification failed. Please do not share payment credentials; contact VARS AI with your order reference." }, 400);
  }

  let paymentResponse;
  try {
    paymentResponse = await fetch("https://api.razorpay.com/v1/payments/" + encodeURIComponent(paymentId), { headers });
  } catch {
    return json({ error: "Could not check the payment status with Razorpay. Please contact support before retrying." }, 502);
  }
  const payment = await paymentResponse.json().catch(() => ({}));

  if (!paymentResponse.ok || payment.order_id !== order.id || payment.amount !== order.amount || payment.currency !== "INR" || payment.status !== "captured") {
    return json({ error: "Payment is not yet marked as captured by Razorpay. Please check your payment status before retrying." }, 409);
  }

  // Save the captured payment to the existing Google Apps Script registration system.
  // A successful gateway capture remains verified even if the Sheet sync is temporarily delayed.
  const registrationSync = await syncPaymentToRegistrationSheet(payment, order, env);

  // Fire the payment-successful WhatsApp notification. Never let this affect the
  // response below — the gateway capture is already verified regardless of send outcome.
  // Deduped (pay:<payment_id>:success) against the Razorpay webhook firing for the same payment.
  try {
    await notifyPaymentCaptured(payment, order, env);
    if (registrationSync.matched) await notifyRegistrationReceived(order, env);
  } catch {
    // Notification failures are logged inside notifyPaymentCaptured; never surfaced here.
  }

  const eventConfig = await getEventConfig(env);

  return json({
    verified: true,
    registrationSync,
    paymentId: payment.id,
    orderId: order.id,
    amount: payment.amount,
    currency: payment.currency,
    customer: {
      name: order.notes?.customer_name || "",
      email: order.notes?.customer_email || "",
      whatsapp: order.notes?.customer_whatsapp || ""
    },
    registrationFormUrl: "https://docs.google.com/forms/d/e/1FAIpQLSffOTwbBHT5GzhiTG3Vd6bjRVmynpf0ixiIn-aLzAclNq31xw/viewform",
    eventDateLabel: eventConfig.dateLabel,
    eventTimeLabel: eventConfig.timeLabel,
    zoomJoinLink: eventConfig.zoomJoinLink || ""
  });
}
