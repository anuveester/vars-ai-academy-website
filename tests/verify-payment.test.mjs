import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/verify-payment.js";

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, "0")).join("");
}

function baseEnv() {
  return {
    RAZORPAY_KEY_ID: "rzp_test_key",
    RAZORPAY_KEY_SECRET: "rzp_test_secret",
    REGISTRATION_SYNC_URL: "",
    REGISTRATION_SYNC_SECRET: ""
  };
}

function makeRequest(body) {
  return new Request("https://example.com/api/verify-payment", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

test("rejects an invalid signature exactly as before (unchanged core verification logic)", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/orders/")) {
      return new Response(JSON.stringify({ id: "order_abc1", amount: 39900, currency: "INR", notes: { product: "VARS AI Webinar" } }), { status: 200 });
    }
    throw new Error("Should not reach payment lookup with a bad signature");
  };
  try {
    const response = await onRequestPost({
      request: makeRequest({
        razorpay_payment_id: "pay_abc1234567890",
        razorpay_order_id: "order_abc1",
        razorpay_signature: "0".repeat(64)
      }),
      env: baseEnv()
    });
    assert.equal(response.status, 400);
    const data = await response.json();
    assert.equal(data.verified, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verifies a correctly signed captured payment and returns the same response shape as before", async () => {
  const env = baseEnv();
  const order = { id: "order_abc1", amount: 39900, currency: "INR", notes: { product: "VARS AI Webinar", customer_name: "Test User", customer_email: "t@example.com", customer_whatsapp: "919999999999" } };
  const payment = { id: "pay_abc1234567890", order_id: "order_abc1", amount: 39900, currency: "INR", status: "captured" };
  const signature = await hmacHex(env.RAZORPAY_KEY_SECRET, order.id + "|" + payment.id);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/orders/")) return new Response(JSON.stringify(order), { status: 200 });
    if (String(url).includes("/payments/")) return new Response(JSON.stringify(payment), { status: 200 });
    throw new Error("Unexpected fetch to " + url);
  };
  try {
    const response = await onRequestPost({
      request: makeRequest({ razorpay_payment_id: payment.id, razorpay_order_id: order.id, razorpay_signature: signature }),
      env
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    // Same response shape the client (script.js) has always relied on.
    assert.equal(data.verified, true);
    assert.equal(data.paymentId, payment.id);
    assert.equal(data.orderId, order.id);
    assert.deepEqual(data.customer, { name: "Test User", email: "t@example.com", whatsapp: "919999999999" });
    assert.deepEqual(data.registrationSync, { synced: false, matched: false });
    assert.ok(data.registrationFormUrl.startsWith("https://docs.google.com/forms/"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
