import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWhatsapp, validateLead, saveLead } from "../functions/lib/leads.js";
import { onRequestPost as postLead } from "../functions/api/lead.js";
import { onRequestGet as getLeads } from "../functions/api/admin/leads.js";

// In-memory stand-in for website_leads (upsert on whatsapp only).
function fakeLeadsDb() {
  const rows = new Map();
  return {
    _rows: rows,
    prepare() {
      return {
        bind(...args) {
          return {
            async run() {
              const [whatsapp, name, laptop, source, createdAt, updatedAt] = args;
              const old = rows.get(whatsapp);
              rows.set(whatsapp, old
                ? { ...old, name, laptop, updated_at: updatedAt, submits: old.submits + 1 }
                : { whatsapp, name, laptop, source, created_at: createdAt, updated_at: updatedAt, submits: 1 });
              return { success: true };
            }
          };
        }
      };
    }
  };
}

const post = (body) => new Request("https://x/api/lead", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
});

test("normalizeWhatsapp accepts Indian mobiles with +91 / 0 prefixes only", () => {
  assert.equal(normalizeWhatsapp("98765 43210"), "9876543210");
  assert.equal(normalizeWhatsapp("+91-98765-43210"), "9876543210");
  assert.equal(normalizeWhatsapp("098765 43210"), "9876543210");
  assert.equal(normalizeWhatsapp("12345 67890"), "");
  assert.equal(normalizeWhatsapp("98765"), "");
});

test("validateLead needs name, number and laptop answer", () => {
  assert.ok(validateLead({ name: "A", whatsapp: "9876543210", laptop: "yes" }).error);
  assert.ok(validateLead({ name: "Asha", whatsapp: "123", laptop: "yes" }).error);
  assert.ok(validateLead({ name: "Asha", whatsapp: "9876543210", laptop: "" }).error);
  assert.deepEqual(validateLead({ name: "  Asha   Rani ", whatsapp: "+919876543210", laptop: "mobile", source: "fb<x>" }).lead,
    { name: "Asha Rani", whatsapp: "9876543210", laptop: "mobile", source: "fbx" });
});

test("saveLead upserts by WhatsApp number", async () => {
  const db = fakeLeadsDb();
  await saveLead(db, { name: "Asha", whatsapp: "9876543210", laptop: "yes", source: "" }, 1);
  await saveLead(db, { name: "Asha R", whatsapp: "9876543210", laptop: "mobile", source: "" }, 2);
  assert.equal(db._rows.size, 1);
  assert.equal(db._rows.get("9876543210").submits, 2);
  assert.equal(db._rows.get("9876543210").name, "Asha R");
});

test("POST /api/lead saves a valid lead, rejects bad input, ignores honeypot", async () => {
  const db = fakeLeadsDb();
  const env = { NOTIFICATIONS_DB: db };
  let res = await postLead({ request: post({ name: "Asha", whatsapp: "9876543210", laptop: "yes" }), env });
  assert.equal(res.status, 200);
  assert.equal(db._rows.size, 1);

  res = await postLead({ request: post({ name: "Asha", whatsapp: "12", laptop: "yes" }), env });
  assert.equal(res.status, 400);

  res = await postLead({ request: post({ name: "Bot", whatsapp: "9876500000", laptop: "yes", website: "spam.com" }), env });
  assert.equal(res.status, 200);
  assert.equal(db._rows.size, 1);
});

test("POST /api/lead without a database answers 503, never throws", async () => {
  const res = await postLead({ request: post({ name: "Asha", whatsapp: "9876543210", laptop: "yes" }), env: {} });
  assert.equal(res.status, 503);
});

test("GET /api/admin/leads needs an admin session", async () => {
  const res = await getLeads({ request: new Request("https://x/api/admin/leads"), env: { ADMIN_SESSION_SECRET: "s", ADMIN_EMAIL: "a@b.c" } });
  assert.equal(res.status, 401);
});
