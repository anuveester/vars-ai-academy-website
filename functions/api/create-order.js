import { getEventConfig } from "../lib/event-config.js";
import { WEBINAR_FEE_PAISE } from "../lib/fee.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

const clean = (value, max) => String(value || "").trim().replace(/[<>]/g, "").slice(0, max);

export async function onRequestPost({ request, env }) {
  const eventConfig = await getEventConfig(env);
  const formUrl = "https://docs.google.com/forms/d/e/1FAIpQLSffOTwbBHT5GzhiTG3Vd6bjRVmynpf0ixiIn-aLzAclNq31xw/viewform";
  const validFormUrl = formUrl.startsWith("https://docs.google.com/forms/") || formUrl.startsWith("https://forms.gle/");
  const syncUrl = env.REGISTRATION_SYNC_URL || "";
  const validSyncUrl = syncUrl.startsWith("https://script.google.com/macros/s/") && syncUrl.endsWith("/exec");
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !validFormUrl || !validSyncUrl || !env.REGISTRATION_SYNC_SECRET) {
    return json({ error: "Online payment is not configured yet. Please try again later." }, 503);
  }

  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Request origin not allowed." }, 403);
  }

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const name = clean(data.name, 80);
  const email = clean(data.email, 120).toLowerCase();
  const whatsapp = clean(data.whatsapp, 16).replace(/[^0-9+]/g, "");
  const whatsappConsent = data.whatsappConsent === true;

  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+?[0-9]{10,15}$/.test(whatsapp)) {
    return json({ error: "Please enter a valid name, email and WhatsApp number." }, 400);
  }
  // WhatsApp consent is optional (Founder, 2026-12-22): it was blocking checkout. It is still
  // recorded on the order, and automatic WhatsApp sends still go only to consented payers.

  const receipt = "varsai_" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  const payload = {
    amount: WEBINAR_FEE_PAISE,
    currency: "INR",
    receipt,
    notes: {
      product: "VARS AI Webinar",
      customer_name: name,
      customer_email: email,
      customer_whatsapp: whatsapp,
      customer_whatsapp_consent: String(whatsappConsent),
      webinar_date: eventConfig.dateLabel,
      webinar_time: eventConfig.timeLabel
    }
  };

  let response;
  try {
    response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "authorization": "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET),
        "content-type": "application/json"
      },
      body: JSON.stringify(payload)
    });
  } catch {
    return json({ error: "Razorpay could not be reached. Please try again." }, 502);
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) {
    return json({ error: "Unable to create a payment order. Please retry or contact VARS AI." }, 502);
  }

  return json({
    orderId: result.id,
    amount: result.amount,
    currency: result.currency,
    keyId: env.RAZORPAY_KEY_ID,
    name,
    email,
    whatsapp
  });
}
