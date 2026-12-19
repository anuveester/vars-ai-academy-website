import { hmacSha256Hex, safeEqual } from "../lib/admin-auth.js";
import { PROGRAM, isProgramOrder, recordEnrollment } from "../lib/program.js";

// Client callback after Razorpay Checkout for the Builder Program: checks the signature,
// confirms the payment is captured for this order and amount, then records the enrolment.
// The Razorpay webhook does the same recording if this call never arrives.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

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
    return json({ error: "Payment details are incomplete. Please contact VARS AI with your order reference." }, 400);
  }

  const expected = await hmacSha256Hex(env.RAZORPAY_KEY_SECRET, orderId + "|" + paymentId);
  if (!safeEqual(expected, signature.toLowerCase())) {
    return json({ error: "Payment signature verification failed. Please contact VARS AI with your order reference." }, 400);
  }

  const headers = { authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET) };
  let order, payment;
  try {
    const [orderResponse, paymentResponse] = await Promise.all([
      fetch("https://api.razorpay.com/v1/orders/" + encodeURIComponent(orderId), { headers }),
      fetch("https://api.razorpay.com/v1/payments/" + encodeURIComponent(paymentId), { headers })
    ]);
    order = orderResponse.ok ? await orderResponse.json() : {};
    payment = paymentResponse.ok ? await paymentResponse.json() : {};
  } catch {
    return json({ error: "Could not check the payment with Razorpay. Please contact VARS AI before paying again." }, 502);
  }

  if (order.id !== orderId || !isProgramOrder(order)) {
    return json({ error: "The Razorpay order could not be validated." }, 400);
  }
  if (payment.order_id !== orderId || payment.amount !== order.amount || payment.status !== "captured") {
    return json({ error: "Payment is not yet marked as captured. Please check your payment status before retrying." }, 409);
  }

  await recordEnrollment(payment, order, env);
  return json({
    verified: true,
    paymentId: payment.id,
    amount: payment.amount,
    name: order.notes?.customer_name || "",
    startLabel: PROGRAM.startLabel,
    scheduleLabel: PROGRAM.scheduleLabel
  });
}
