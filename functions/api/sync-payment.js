// Re-sync one captured webinar payment to the Registration Tracker (24 Dec 2026).
// For payments whose browser callback never came back and whose webhook was skipped. Safe to
// call repeatedly: it only acts on a payment Razorpay itself reports as captured for the
// webinar, and the Apps Script sync is idempotent by payment id.
// POST { paymentId: "pay_..." }  ->  { ok, synced, matched }  (no customer data in the response)
import { syncPaymentToRegistrationSheet, isWebinarProduct } from "../lib/payment-sync.js";
import { notifyPaymentCaptured, notifyRegistrationReceived } from "../lib/notifications.js";
import { isWebinarAmount } from "../lib/fee.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return json({ ok: false, error: "Not configured." }, 503);

  let paymentId = "";
  try {
    paymentId = String((await request.json()).paymentId || "");
  } catch {
    return json({ ok: false, error: "Invalid body." }, 400);
  }
  if (!/^pay_[A-Za-z0-9]{6,30}$/.test(paymentId)) return json({ ok: false, error: "Invalid payment id." }, 400);

  const auth = "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET);
  let payment;
  try {
    const response = await fetch("https://api.razorpay.com/v1/payments/" + encodeURIComponent(paymentId), { headers: { authorization: auth } });
    payment = response.ok ? await response.json() : null;
  } catch {
    return json({ ok: false, error: "Razorpay could not be reached." }, 502);
  }
  if (!payment || payment.id !== paymentId) return json({ ok: false, error: "Payment not found." }, 404);
  if (payment.status !== "captured" || payment.currency !== "INR" || !isWebinarAmount(payment.amount) || !payment.order_id) {
    return json({ ok: false, error: "Not a captured webinar payment." }, 422);
  }

  let order;
  try {
    const response = await fetch("https://api.razorpay.com/v1/orders/" + encodeURIComponent(payment.order_id), { headers: { authorization: auth } });
    order = response.ok ? await response.json() : null;
  } catch {
    return json({ ok: false, error: "Razorpay could not be reached." }, 502);
  }
  if (!order || order.id !== payment.order_id || !isWebinarProduct(payment.notes, order.notes)) {
    return json({ ok: false, error: "Not a captured webinar payment." }, 422);
  }

  const registrationSync = await syncPaymentToRegistrationSheet(payment, order, env);
  try {
    await notifyPaymentCaptured(payment, order, env);
    if (registrationSync.matched) await notifyRegistrationReceived(order, env);
  } catch { /* logged inside, never fatal */ }

  return json({ ok: true, synced: registrationSync.synced, matched: registrationSync.matched });
}
