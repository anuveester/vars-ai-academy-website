import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/webhook-razorpay.js";

async function signBody(secret, body) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, "0")).join("");
}

function makeRequest(body, signature) {
  return new Request("https://example.com/api/webhook-razorpay", {
    method: "POST",
    headers: signature ? { "X-Razorpay-Signature": signature } : {},
    body
  });
}

test("returns 200 no-op when RAZORPAY_WEBHOOK_SECRET is not configured yet", async () => {
  const response = await onRequestPost({ request: makeRequest("{}"), env: {} });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, false);
});

test("rejects a payload with an invalid signature", async () => {
  const env = { RAZORPAY_WEBHOOK_SECRET: "whsec_test" };
  const body = JSON.stringify({ event: "payment.captured" });
  const response = await onRequestPost({ request: makeRequest(body, "deadbeef"), env });
  assert.equal(response.status, 400);
});

test("acknowledges and ignores event types it doesn't act on", async () => {
  const env = { RAZORPAY_WEBHOOK_SECRET: "whsec_test" };
  const body = JSON.stringify({ event: "order.paid" });
  const signature = await signBody(env.RAZORPAY_WEBHOOK_SECRET, body);
  const response = await onRequestPost({ request: makeRequest(body, signature), env });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ignored, "order.paid");
});

test("ignores a captured payment that doesn't match the VARS AI webinar product/amount", async () => {
  const env = { RAZORPAY_WEBHOOK_SECRET: "whsec_test" };
  const body = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: "pay_x", order_id: "order_x", amount: 100, currency: "INR", notes: { product: "something_else" } } } }
  });
  const signature = await signBody(env.RAZORPAY_WEBHOOK_SECRET, body);
  const response = await onRequestPost({ request: makeRequest(body, signature), env });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ignored, "not a VARS AI webinar payment");
});

test("processes a valid payment.captured event: looks up the order and syncs to the Sheet", async () => {
  const env = {
    RAZORPAY_WEBHOOK_SECRET: "whsec_test",
    RAZORPAY_KEY_ID: "rzp_test_key",
    RAZORPAY_KEY_SECRET: "rzp_test_secret",
    REGISTRATION_SYNC_URL: "https://script.google.com/macros/s/fake/exec",
    REGISTRATION_SYNC_SECRET: "sheet-secret"
  };
  const payment = {
    id: "pay_live1", order_id: "order_live1", amount: 39900, currency: "INR",
    notes: { product: "VARS AI Webinar", customer_name: "Test User", customer_whatsapp: "919999999999", customer_whatsapp_consent: "false" }
  };
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: payment } } });
  const signature = await signBody(env.RAZORPAY_WEBHOOK_SECRET, body);

  const calledUrls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calledUrls.push(String(url));
    if (String(url).includes("api.razorpay.com/v1/orders/")) {
      return new Response(JSON.stringify({ id: "order_live1", notes: payment.notes }), { status: 200 });
    }
    if (String(url).includes("script.google.com")) {
      return new Response(JSON.stringify({ ok: true, matched: false }), { status: 200 });
    }
    throw new Error("Unexpected fetch to " + url);
  };
  try {
    const response = await onRequestPost({ request: makeRequest(body, signature), env });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.handled, "payment.captured");
    assert.ok(calledUrls.some(u => u.includes("api.razorpay.com")));
    assert.ok(calledUrls.some(u => u.includes("script.google.com")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
