import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost as syncPayment } from "../functions/api/sync-payment.js";
import { onRequestPost as webhook } from "../functions/api/webhook-razorpay.js";
import { isWebinarProduct } from "../functions/lib/payment-sync.js";

const env = { RAZORPAY_KEY_ID: "rzp_test", RAZORPAY_KEY_SECRET: "sec", REGISTRATION_SYNC_URL: "https://sync.example/exec", REGISTRATION_SYNC_SECRET: "s" };
const post = (body) => new Request("https://x/api/sync-payment", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// Website-checkout shape: product only on the ORDER notes.
const payment = { id: "pay_ABC123xyz", order_id: "order_1", status: "captured", amount: 900, currency: "INR", notes: { webinar: "VARS AI Webinar" }, email: "a@b.c", contact: "+919876543210" };
const order = { id: "order_1", amount: 900, notes: { product: "VARS AI Webinar", customer_name: "Asha", customer_email: "a@b.c", customer_whatsapp: "9876543210" } };

function mockFetch(overrides = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    if (String(url).includes("/v1/payments/")) return new Response(JSON.stringify(overrides.payment || payment), { status: 200 });
    if (String(url).includes("/v1/orders/")) return new Response(JSON.stringify(overrides.order || order), { status: 200 });
    if (String(url).startsWith("https://sync.example")) return new Response(JSON.stringify({ ok: true, matched: false }), { status: 200 });
    return new Response("{}", { status: 404 });
  };
  return calls;
}

test("isWebinarProduct accepts product or webinar note on payment or order", () => {
  assert.equal(isWebinarProduct({ webinar: "VARS AI Webinar" }), true);
  assert.equal(isWebinarProduct({}, { product: "VARS AI Webinar" }), true);
  assert.equal(isWebinarProduct({ product: "x" }, {}), false);
  assert.equal(isWebinarProduct(undefined, null), false);
});

test("sync-payment pushes a captured website payment to the Sheet", async () => {
  const calls = mockFetch();
  const res = await syncPayment({ request: post({ paymentId: "pay_ABC123xyz" }), env });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.synced, true);
  assert.ok(calls.some((u) => u.startsWith("https://sync.example")));
});

test("sync-payment refuses bad ids and non-captured payments, and never syncs them", async () => {
  let calls = mockFetch();
  let res = await syncPayment({ request: post({ paymentId: "order_1" }), env });
  assert.equal(res.status, 400);
  calls = mockFetch({ payment: { ...payment, status: "failed" } });
  res = await syncPayment({ request: post({ paymentId: "pay_ABC123xyz" }), env });
  assert.equal(res.status, 422);
  assert.ok(!calls.some((u) => u.startsWith("https://sync.example")));
});

async function sign(secret, body) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

test("webhook now records a website payment whose product is only on the order notes", async () => {
  const calls = mockFetch();
  const wenv = { ...env, RAZORPAY_WEBHOOK_SECRET: "wh" };
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: payment } } });
  const res = await webhook({ request: new Request("https://x/api/webhook-razorpay", { method: "POST", headers: { "X-Razorpay-Signature": await sign("wh", body) }, body }), env: wenv });
  const data = await res.json();
  assert.equal(data.handled, "payment.captured");
  assert.ok(calls.some((u) => u.startsWith("https://sync.example")));
});
