// Shared by the client-callback path (functions/api/verify-payment.js) and the
// Razorpay server webhook (functions/api/webhook-razorpay.js) so both paths record a
// captured payment to the Google Apps Script registration system identically.
// A failure here must never change the caller's "payment verified" response —
// the gateway capture is authoritative regardless of Sheet sync success.
export const WEBINAR_PRODUCT = "VARS AI Webinar";

// Website checkout payments carry product only on the ORDER notes (the payment's own notes are
// the checkout's { webinar: ... }); payment links carry it on the payment notes. Accept either.
export function isWebinarProduct(...notesList) {
  return notesList.some((notes) => notes && (notes.product === WEBINAR_PRODUCT || notes.webinar === WEBINAR_PRODUCT));
}

export async function syncPaymentToRegistrationSheet(payment, order, env) {
  const syncUrl = env.REGISTRATION_SYNC_URL || "";
  const syncSecret = env.REGISTRATION_SYNC_SECRET || "";
  if (!syncUrl || !syncSecret) {
    return { synced: false, matched: false };
  }

  try {
    const syncResponse = await fetch(syncUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json" },
      redirect: "follow",
      body: JSON.stringify({
        action: "record_payment",
        secret: syncSecret,
        payment: {
          paymentId: payment.id,
          orderId: order.id,
          amount: payment.amount,
          currency: payment.currency,
          status: payment.status,
          // Razorpay Payment Links (sent to Meta leads) carry the customer details on the
          // payment's own notes/contact, not on an order we created — fall back to those.
          name: order.notes?.customer_name || payment.notes?.customer_name || "",
          email: order.notes?.customer_email || payment.notes?.customer_email || payment.email || "",
          whatsapp: order.notes?.customer_whatsapp || payment.notes?.customer_whatsapp || payment.contact || "",
          whatsappConsent: (order.notes?.customer_whatsapp_consent || payment.notes?.customer_whatsapp_consent) === "true"
        }
      })
    });
    const syncResult = await syncResponse.json().catch(() => ({}));
    return {
      synced: Boolean(syncResponse.ok && syncResult.ok === true),
      matched: Boolean(syncResult.matched),
      message: String(syncResult.message || syncResult.error || "")
    };
  } catch {
    return { synced: false, matched: false, message: "Google Sheet sync could not be reached. Do not retry the payment." };
  }
}
