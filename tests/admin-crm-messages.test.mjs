import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

globalThis.window = {};
globalThis.document = { querySelector: () => null };
globalThis.localStorage = { getItem: () => "https://chat.whatsapp.com/TEST", setItem() {} };
createRequire(import.meta.url)("../assets/admin-crm.js");

test("L1 uses first name, platform word, laptop note for mobile-only, website and community", () => {
  const text = window.varsCrm.message("L1", { name: "asha rani", source: "ig", laptop: "mobile" });
  assert.match(text, /^Hi Asha ji 👋/);
  assert.match(text, /Instagram pe/);
  assert.match(text, /Mobile se sirf dekh paoge/);
  assert.match(text, /varsaiacademy\.com/);
  assert.match(text, /chat\.whatsapp\.com\/TEST/);
});

test("nickname names fall back to plain Hi; laptop leads get no mobile note", () => {
  const text = window.varsCrm.message("L1", { name: "кαммυ", source: "fb", laptop: "yes" });
  assert.match(text, /^Hi 👋/);
  assert.match(text, /Facebook pe/);
  assert.doesNotMatch(text, /Mobile se sirf/);
});

test("P1 carries the community line for payers", () => {
  assert.match(window.varsCrm.message("P1", { name: "Naitik" }), /Zoom link ke liye yeh group/);
});
