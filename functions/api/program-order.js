import { PROGRAM, quote } from "../lib/program.js";

// POST { name, email, whatsapp, code?, quoteOnly? } — creates a Razorpay order for the
// Builder Program. The amount is always decided here from the code, never by the browser.
// With quoteOnly: true it just returns the price for the code (for the "Apply" button).

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

const clean = (value, max) => String(value || "").trim().replace(/[<>]/g, "").slice(0, max);

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Request origin not allowed." }, 403);
  }

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const price = quote(data.code);
  if (data.quoteOnly) {
    return json({ amount: price.amount, creditApplied: price.creditApplied, codeError: price.codeError || "" });
  }

  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json({ error: "Online payment is not configured yet. Please try again later." }, 503);
  }

  const name = clean(data.name, 80);
  const email = clean(data.email, 120).toLowerCase();
  const whatsapp = clean(data.whatsapp, 16).replace(/[^0-9+]/g, "");
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+?[0-9]{10,15}$/.test(whatsapp)) {
    return json({ error: "Please enter a valid name, email and WhatsApp number." }, 400);
  }
  if (data.code && price.codeError) {
    return json({ error: price.codeError + " Remove the code to pay the full fee." }, 400);
  }

  const receipt = "varsprog_" + crypto.randomUUID().replace(/-/g, "").slice(0, 22);
  let response;
  try {
    response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET),
        "content-type": "application/json"
      },
      body: JSON.stringify({
        amount: price.amount,
        currency: "INR",
        receipt,
        notes: {
          product: PROGRAM.product,
          customer_name: name,
          customer_email: email,
          customer_whatsapp: whatsapp,
          credit_applied: String(price.creditApplied),
          program_start: PROGRAM.startLabel
        }
      })
    });
  } catch {
    return json({ error: "Razorpay could not be reached. Please try again." }, 502);
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) {
    return json({ error: "Unable to create a payment order. Please retry or contact VARS AI." }, 502);
  }
  return json({ orderId: result.id, amount: result.amount, currency: result.currency, keyId: env.RAZORPAY_KEY_ID });
}
