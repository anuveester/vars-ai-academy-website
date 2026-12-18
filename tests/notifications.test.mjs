import test from "node:test";
import assert from "node:assert/strict";
import { notifyPaymentCaptured, notifyRegistrationReceived } from "../functions/lib/notifications.js";
import { createFakeD1 } from "./helpers/fake-d1.mjs";

function fakePayment(overrides = {}) {
  return { id: "pay_abc123", order_id: "order_abc123", amount: 49900, currency: "INR", status: "captured", ...overrides };
}
function fakeOrder(overrides = {}) {
  return {
    id: "order_abc123",
    notes: {
      product: "VARS AI Webinar",
      customer_name: "Test User",
      customer_whatsapp: "919999999999",
      customer_whatsapp_consent: "true",
      ...overrides
    }
  };
}

test("notifyPaymentCaptured no-ops when NOTIFICATIONS_DB is not bound (Phase 3 pre-D1 state)", async () => {
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCalled = true; return new Response("{}"); };
  try {
    await notifyPaymentCaptured(fakePayment(), fakeOrder(), { MSG91_AUTH_KEY: "k" });
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("notifyPaymentCaptured skips sending when consent was not given", async () => {
  const db = createFakeD1();
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCalled = true; return new Response("{}"); };
  try {
    const order = fakeOrder({ customer_whatsapp_consent: "false" });
    await notifyPaymentCaptured(fakePayment(), order, { MSG91_AUTH_KEY: "k", NOTIFICATIONS_DB: db });
    assert.equal(fetchCalled, false);
    assert.equal(db._rows.size, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("notifyPaymentCaptured sends exactly once even if called twice for the same payment (dedupe)", async () => {
  const db = createFakeD1();
  let sendCount = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { sendCount += 1; return new Response(JSON.stringify({ messageId: "m1" })); };
  try {
    const env = { MSG91_AUTH_KEY: "k", NOTIFICATIONS_DB: db };
    const payment = fakePayment();
    const order = fakeOrder();
    await notifyPaymentCaptured(payment, order, env);
    await notifyPaymentCaptured(payment, order, env); // simulates webhook + client callback both firing
    assert.equal(sendCount, 1);
    const row = db._rows.get("pay:pay_abc123:success");
    assert.equal(row.status, "sent");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("notifyRegistrationReceived uses its own dedupe key, independent of payment_successful", async () => {
  const db = createFakeD1();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ messageId: "m2" }));
  try {
    const env = { MSG91_AUTH_KEY: "k", NOTIFICATIONS_DB: db };
    const payment = fakePayment();
    const order = fakeOrder();
    await notifyPaymentCaptured(payment, order, env);
    await notifyRegistrationReceived(order, env);
    assert.ok(db._rows.has("pay:pay_abc123:success"));
    assert.ok(db._rows.has("reg:order_abc123"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
