import test from "node:test";
import assert from "node:assert/strict";
import { sendTemplate, verifyWebhook, parseStatus } from "../functions/lib/msg91-adapter.js";

test("sendTemplate fails closed without MSG91_AUTH_KEY, never calls fetch", async () => {
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCalled = true; throw new Error("should not be called"); };
  try {
    const result = await sendTemplate({ to: "919999999999", templateName: "x", params: [], env: {} });
    assert.equal(result.ok, false);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("sendTemplate returns ok:true with providerMessageId on a successful MSG91 response", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ messageId: "msg_123" }), { status: 200 });
  try {
    const result = await sendTemplate({
      to: "919999999999", templateName: "payment_successful", params: [],
      env: { MSG91_AUTH_KEY: "fake-key" }
    });
    assert.equal(result.ok, true);
    assert.equal(result.providerMessageId, "msg_123");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("sendTemplate returns ok:false on a non-2xx MSG91 response, never throws", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "invalid template" }), { status: 400 });
  try {
    const result = await sendTemplate({
      to: "919999999999", templateName: "payment_successful", params: [],
      env: { MSG91_AUTH_KEY: "fake-key" }
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /invalid template/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verifyWebhook requires both the secret to be configured and to match", () => {
  const env = { MSG91_WEBHOOK_SECRET: "topsecret" };
  const matching = new Request("https://example.com/api/webhook-msg91", { method: "POST", headers: { "X-Webhook-Secret": "topsecret" } });
  const mismatched = new Request("https://example.com/api/webhook-msg91", { method: "POST", headers: { "X-Webhook-Secret": "wrong" } });
  assert.equal(verifyWebhook(matching, env), true);
  assert.equal(verifyWebhook(mismatched, env), false);
  assert.equal(verifyWebhook(matching, {}), false); // no secret configured at all
});

test("verifyWebhook supports a custom header name via MSG91_WEBHOOK_HEADER_NAME", () => {
  const env = { MSG91_WEBHOOK_SECRET: "topsecret", MSG91_WEBHOOK_HEADER_NAME: "X-MSG91-Auth" };
  const request = new Request("https://example.com/api/webhook-msg91", { method: "POST", headers: { "X-MSG91-Auth": "topsecret" } });
  assert.equal(verifyWebhook(request, env), true);
});

test("parseStatus normalizes MSG91's status strings to the notifications.status enum", () => {
  assert.equal(parseStatus({ status: "READ" }), "read");
  assert.equal(parseStatus({ status: "delivered" }), "delivered");
  assert.equal(parseStatus({ event: "message_failed" }), "failed");
  assert.equal(parseStatus({ status: "sent" }), "sent");
  assert.equal(parseStatus({ status: "something_unknown" }), "pending");
  assert.equal(parseStatus({}), "pending");
});
