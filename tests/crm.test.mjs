import test from "node:test";
import assert from "node:assert/strict";
import { normalizeIncomingLead, updateCrmLead } from "../functions/lib/crm.js";
import { dedupeByPhone, onRequestGet } from "../functions/api/admin/crm.js";
import { onRequestPost as ingest } from "../functions/api/ingest-leads.js";

test("normalizeIncomingLead maps a Meta lead-form sheet row", () => {
  const l = normalizeIncomingLead({ id: "l:123", created_time: "2026-12-23T21:05:05-05:00", platform: "fb", full_name: "Asha  Rani", phone_number: "p:+919876543210", email: "a@b.c", laptop: "nahi,_sirf_mobile_hai", occupation: "job_/_working_professional" });
  assert.equal(l.lead_key, "l:123");
  assert.equal(l.phone, "9876543210");
  assert.equal(l.laptop, "mobile");
  assert.equal(l.source, "fb");
  assert.equal(l.name, "Asha Rani");
  assert.equal(l.created_at, "2026-12-24T02:05:05.000Z");
  assert.equal(normalizeIncomingLead({}), null);
});

test("dedupeByPhone keeps the form row and merges the website source", () => {
  const out = dedupeByPhone([
    { lead_key: "web:9876543210", phone: "9876543210", source: "website" },
    { lead_key: "l:1", phone: "9876543210", source: "fb" },
    { lead_key: "l:2", phone: "9000000000", source: "ig" }
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].lead_key, "l:1");
  assert.equal(out[0].source, "fb+website");
});

test("updateCrmLead rejects unknown statuses", async () => {
  const db = { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }) };
  assert.equal(await updateCrmLead(db, "l:1", { status: "bogus" }), false);
  assert.equal(await updateCrmLead(db, "l:1", { status: "called", note: "callback 6pm" }), true);
});

test("ingest-leads needs the shared secret", async () => {
  const env = { LEADS_INGEST_SECRET: "s3cret", NOTIFICATIONS_DB: { prepare: () => ({ bind: () => ({ run: async () => ({}) }) }) } };
  const post = (body) => new Request("https://x/api/ingest-leads", { method: "POST", body: JSON.stringify(body) });
  assert.equal((await ingest({ request: post({ secret: "nope", leads: [] }), env })).status, 401);
  const ok = await ingest({ request: post({ secret: "s3cret", leads: [{ id: "l:1", phone_number: "p:+919876543210" }, {}] }), env });
  assert.deepEqual(await ok.json(), { ok: true, received: 2, saved: 1 });
});

test("admin crm endpoint needs a session", async () => {
  const res = await onRequestGet({ request: new Request("https://x/api/admin/crm"), env: { ADMIN_SESSION_SECRET: "a", ADMIN_EMAIL: "a@b.c" } });
  assert.equal(res.status, 401);
});
