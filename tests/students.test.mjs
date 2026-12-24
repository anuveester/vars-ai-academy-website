import test from "node:test";
import assert from "node:assert/strict";
import { buildStudentsReport } from "../functions/lib/students.js";
import { onRequestGet } from "../functions/api/admin/students.js";

const env = { RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s" };
const t = (iso) => Math.floor(Date.parse(iso) / 1000);

const payments = [
  // website checkout: product only on the order notes
  { id: "pay_1", order_id: "order_1", status: "captured", amount: 900, currency: "INR", created_at: t("2026-12-24T05:00:00Z"), notes: { webinar: "VARS AI Webinar" }, contact: "+919876500001" },
  // tried, timed out, then paid later -> counts once, as paid
  { id: "pay_2", order_id: "order_2", status: "failed", amount: 900, currency: "INR", created_at: t("2026-12-24T03:00:00Z"), notes: { webinar: "VARS AI Webinar" }, contact: "+919876500002", error_description: "Payment timed out" },
  { id: "pay_3", order_id: "order_3", status: "captured", amount: 900, currency: "INR", created_at: t("2026-12-24T03:10:00Z"), notes: { webinar: "VARS AI Webinar" }, contact: "+919876500002" },
  // tried, never paid
  { id: "pay_4", order_id: "order_4", status: "failed", amount: 900, currency: "INR", created_at: t("2026-12-24T04:00:00Z"), notes: { webinar: "VARS AI Webinar" }, contact: "+919876500003" },
  // founder's own test, refunded test, and an unrelated payment
  { id: "pay_5", order_id: "order_5", status: "captured", amount: 9900, currency: "INR", created_at: t("2026-12-22T10:00:00Z"), notes: { webinar: "VARS AI Webinar" }, contact: "+919560141243" },
  { id: "pay_6", order_id: "order_6", status: "refunded", amount: 9900, currency: "INR", created_at: t("2026-12-21T10:00:00Z"), notes: { webinar: "VARS AI Webinar" }, contact: "+919876500009" },
  { id: "pay_7", order_id: "order_7", status: "captured", amount: 123400, currency: "INR", created_at: t("2026-12-24T06:00:00Z"), notes: {}, contact: "+919876500010" }
];
const orderNotes = (id) => ({ product: "VARS AI Webinar", customer_name: "Name " + id, customer_email: id + "@x.com", customer_whatsapp: "" });

function mockRazorpay() {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/v1/payments?")) return new Response(JSON.stringify({ items: payments }), { status: 200 });
    const m = u.match(/\/v1\/orders\/(order_\d+)/);
    if (m) return new Response(JSON.stringify({ id: m[1], notes: orderNotes(m[1]) }), { status: 200 });
    return new Response("{}", { status: 404 });
  };
}

test("students report: paid once per person, tried-not-paid, refunds and own tests separated", async () => {
  mockRazorpay();
  const r = await buildStudentsReport(env, Date.parse("2026-12-24T07:00:00Z"));
  assert.equal(r.totals.paid, 2);
  assert.equal(r.totals.revenue, 18);
  assert.equal(r.totals.seatsLeft, 48);
  assert.equal(r.totals.triedNotPaid, 1);
  assert.equal(r.tried[0].phone, "9876500003");
  assert.equal(r.totals.refunded, 1);
  assert.ok(!r.paid.some((p) => p.phone === "9560141243"));
  assert.equal(r.paid[0].name, "Name order_3");
});

test("admin students endpoint needs a session", async () => {
  const res = await onRequestGet({ request: new Request("https://x/api/admin/students"), env: { ...env, ADMIN_SESSION_SECRET: "a", ADMIN_EMAIL: "a@b.c" } });
  assert.equal(res.status, 401);
});
