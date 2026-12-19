import test from "node:test";
import assert from "node:assert/strict";
import { sendTemplate, toWhatsAppNumber } from "../functions/lib/whatsapp-cloud-adapter.js";
import { notifyPaymentCaptured } from "../functions/lib/notifications.js";
import { createFakeD1 } from "./helpers/fake-d1.mjs";

const env = { WHATSAPP_TOKEN: "wa-token", WHATSAPP_PHONE_NUMBER_ID: "1385390761315195" };

test("toWhatsAppNumber adds 91 to a bare 10-digit Indian number and strips symbols", () => {
  assert.equal(toWhatsAppNumber("98765 43210"), "919876543210");
  assert.equal(toWhatsAppNumber("+91-98765-43210"), "919876543210");
  assert.equal(toWhatsAppNumber("09876543210"), "919876543210");
});

test("sendTemplate fails closed without a token and never calls Meta", async () => {
  let called = false;
  const result = await sendTemplate({ to: "9876543210", templateName: "x", env: {}, fetchImpl: async () => { called = true; } });
  assert.equal(result.ok, false);
  assert.equal(called, false);
});

test("sendTemplate posts the template with body parameters in order", async () => {
  let request;
  const fetchImpl = async (url, init) => {
    request = { url, init, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }));
  };
  const result = await sendTemplate({ to: "9876543210", templateName: "reminder", bodyParams: ["Rahul", "27 Dec"], env, fetchImpl });
  assert.deepEqual(result, { ok: true, providerMessageId: "wamid.1" });
  assert.equal(request.url, "https://graph.facebook.com/v23.0/1385390761315195/messages");
  assert.equal(request.init.headers.authorization, "Bearer wa-token");
  assert.equal(request.body.to, "919876543210");
  assert.deepEqual(request.body.template.components[0].parameters, [
    { type: "text", text: "Rahul" }, { type: "text", text: "27 Dec" }
  ]);
});

test("sendTemplate returns Meta's error message instead of throwing", async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: { message: "Template not approved" } }), { status: 400 });
  const result = await sendTemplate({ to: "9876543210", templateName: "x", env, fetchImpl });
  assert.deepEqual(result, { ok: false, error: "Template not approved" });
});

test("notifyPaymentCaptured fills all 6 payment_successful variables when WHATSAPP_TOKEN is set", async () => {
  const db = createFakeD1();
  let body;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { body = JSON.parse(init.body); return new Response(JSON.stringify({ messages: [{ id: "wamid.2" }] })); };
  try {
    const order = { id: "order_1", amount: 49900, notes: { customer_name: "Rahul Kumar", customer_whatsapp: "9876543210", customer_whatsapp_consent: "true" } };
    await notifyPaymentCaptured({ id: "pay_1", amount: 49900 }, order, { ...env, NOTIFICATIONS_DB: db });
    const values = body.template.components[0].parameters.map((p) => p.text);
    assert.equal(body.template.name, "payment_successful");
    assert.equal(values.length, 6);
    assert.deepEqual(values.slice(0, 3), ["Rahul", "499", "pay_1"]);
    assert.match(values[5], /^https:\/\/docs\.google\.com\/forms\//);
    assert.equal(db._rows.get("pay:pay_1:success").status, "sent");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
