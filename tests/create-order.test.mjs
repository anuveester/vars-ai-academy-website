import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/create-order.js";

function baseEnv() {
  return {
    RAZORPAY_KEY_ID: "rzp_test_key",
    RAZORPAY_KEY_SECRET: "rzp_test_secret",
    REGISTRATION_SYNC_URL: "https://script.google.com/macros/s/fake/exec",
    REGISTRATION_SYNC_SECRET: "sheet-secret"
  };
}

function makeRequest(body) {
  return new Request("https://example.com/api/create-order", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

test("accepts an order without WhatsApp consent and records consent as false", async () => {
  let sentPayload;
  globalThis.fetch = async (url, init) => {
    sentPayload = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: "order_noconsent", amount: 9900, currency: "INR" }), { status: 200 });
  };
  const response = await onRequestPost({
    request: makeRequest({ name: "Test User", email: "test@example.com", whatsapp: "9999999999" }),
    env: baseEnv()
  });
  assert.equal(response.status, 200);
  assert.equal(sentPayload.notes.customer_whatsapp_consent, "false");
});

test("accepts a valid order request with consent and sends the centralized event date/time to Razorpay", async () => {
  let sentPayload;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    sentPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({ id: "order_new1", amount: 9900, currency: "INR" }), { status: 200 });
  };
  try {
    const response = await onRequestPost({
      request: makeRequest({ name: "Test User", email: "test@example.com", whatsapp: "9999999999", whatsappConsent: true }),
      env: baseEnv()
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.orderId, "order_new1");
    assert.equal(sentPayload.notes.customer_whatsapp_consent, "true");
    assert.equal(sentPayload.notes.webinar_date, "Sunday, 27 December 2026");
    assert.equal(sentPayload.notes.webinar_time, "11:00 AM IST");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
