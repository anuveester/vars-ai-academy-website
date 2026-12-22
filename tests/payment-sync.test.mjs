import test from "node:test";
import assert from "node:assert/strict";
import { syncPaymentToRegistrationSheet } from "../functions/lib/payment-sync.js";

const env = { REGISTRATION_SYNC_URL: "https://script.google.com/macros/s/x/exec", REGISTRATION_SYNC_SECRET: "s" };

test("payment-link payments: customer details come from the payment when the order has none", async () => {
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ ok: true, matched: true }), { status: 200 });
  };
  const payment = {
    id: "pay_link1", amount: 9900, currency: "INR", status: "captured",
    email: "lead@example.com", contact: "+919999999999",
    notes: { product: "VARS AI Webinar", customer_name: "Lead Person" }
  };
  const result = await syncPaymentToRegistrationSheet(payment, { id: "order_link1", notes: {} }, env);
  assert.equal(result.synced, true);
  assert.equal(sent.payment.name, "Lead Person");
  assert.equal(sent.payment.email, "lead@example.com");
  assert.equal(sent.payment.whatsapp, "+919999999999");
  assert.equal(sent.payment.orderId, "order_link1");
});

test("website orders: order notes still win over the payment's own fields", async () => {
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ ok: true, matched: true }), { status: 200 });
  };
  const payment = { id: "pay_site1", amount: 9900, currency: "INR", status: "captured", email: "rzp@example.com", contact: "+910000000000", notes: {} };
  const order = { id: "order_site1", notes: { customer_name: "Site User", customer_email: "site@example.com", customer_whatsapp: "9876543210" } };
  await syncPaymentToRegistrationSheet(payment, order, env);
  assert.equal(sent.payment.email, "site@example.com");
  assert.equal(sent.payment.whatsapp, "9876543210");
});
