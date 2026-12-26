import test from "node:test";
import assert from "node:assert/strict";
import { COMMUNITY_INVITE_URL, onRequest } from "../functions/group.js";

test("/group redirects (302, no-store) to the WhatsApp Community invite", () => {
  const res = onRequest({ request: new Request("https://varsaiacademy.com/group") });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), COMMUNITY_INVITE_URL);
  assert.match(COMMUNITY_INVITE_URL, /^https:\/\/chat\.whatsapp\.com\//);
  assert.equal(res.headers.get("cache-control"), "no-store");
});
