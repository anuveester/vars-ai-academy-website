const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestGet({ env }) {
  const keyId = env.RAZORPAY_KEY_ID || "";
  return json({
    paymentReady: Boolean(keyId && env.RAZORPAY_KEY_SECRET),
    keyId,
    amount: 39900,
    currency: "INR",
    productName: "VARS AI – First App Building Live Practical Webinar",
    registrationFormUrl: env.REGISTRATION_FORM_URL || ""
  });
}
