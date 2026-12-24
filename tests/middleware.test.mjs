import test from "node:test";
import assert from "node:assert/strict";
import { isPrivatePath, onRequest } from "../functions/_middleware.js";

test("internal repo paths are private, including encoded and case-changed variants", () => {
  for (const path of ["/docs/HANDOVER.md", "/DOCS/handover.md", "/%64ocs/HANDOVER.md", "//docs/x",
    "/tests/notifications.test.mjs", "/workers/social-poster/worker.js", "/README.md", "/docs"]) {
    assert.equal(isPrivatePath(path), true, path);
  }
});

test("public site paths stay public", () => {
  for (const path of ["/", "/index.html", "/admin", "/social/20dec-am.jpg", "/assets/vars-ai-logo.svg",
    "/api/config", "/privacy.html", "/documents-not-real"]) {
    assert.equal(isPrivatePath(path), false, path);
  }
});

test("onRequest returns 404 for a private path and passes public paths through", async () => {
  const blocked = await onRequest({ request: new Request("https://academy.urbanlootventures.com/docs/HANDOVER.md"), next: () => new Response("asset") });
  assert.equal(blocked.status, 404);
  const passed = await onRequest({ request: new Request("https://academy.urbanlootventures.com/social/20dec-am.jpg"), next: () => new Response("asset") });
  assert.equal(await passed.text(), "asset");
});

test("old pages.dev host redirects, except the Razorpay webhook which is served in place", async () => {
  const next = () => new Response("handled");
  const page = await onRequest({ request: new Request("https://vars-ai-academy.pages.dev/program"), next });
  assert.equal(page.status, 301);
  assert.equal(page.headers.get("location"), "https://varsaiacademy.com/program");
  const hook = await onRequest({ request: new Request("https://vars-ai-academy.pages.dev/api/webhook-razorpay", { method: "POST", body: "{}" }), next });
  assert.equal(await hook.text(), "handled");
});

test("www redirects to the bare varsaiacademy.com; the urbanloot domain keeps serving in place", async () => {
  const next = () => new Response("handled");
  const www = await onRequest({ request: new Request("https://www.varsaiacademy.com/?utm_source=ig"), next });
  assert.equal(www.status, 301);
  assert.equal(www.headers.get("location"), "https://varsaiacademy.com/?utm_source=ig");
  const main = await onRequest({ request: new Request("https://varsaiacademy.com/?a=1"), next });
  // temporary forward to the Razorpay-approved domain (FORWARD_MAIN_TO_APPROVED)
  assert.equal(main.status, 302);
  assert.equal(main.headers.get("location"), "https://academy.urbanlootventures.com/?a=1");
  const legacy = await onRequest({ request: new Request("https://academy.urbanlootventures.com/"), next });
  assert.equal(await legacy.text(), "handled");
});
