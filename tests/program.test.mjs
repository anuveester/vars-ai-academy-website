import test from "node:test";
import assert from "node:assert/strict";
import { PROGRAM, quote, isProgramOrder, recordEnrollment, programReport } from "../functions/lib/program.js";
import { onRequestPost as programOrder } from "../functions/api/program-order.js";
import { onRequestPost as programVerify } from "../functions/api/program-verify.js";
import { hmacSha256Hex } from "../functions/lib/admin-auth.js";
import { createSqliteD1 } from "./helpers/sqlite-d1.mjs";

const beforeDeadline = new Date("2026-12-27T13:00:00+05:30");
const afterDeadline = new Date("2026-12-28T11:00:01+05:30");

test("quote: no code = ₹2,999; right code before 28 Dec 11:00 = ₹2,500; wrong or expired code = ₹2,999 with a reason", () => {
  assert.deepEqual(quote("", beforeDeadline), { amount: 299900, creditApplied: false });
  assert.deepEqual(quote(" webinar01499 ", beforeDeadline), { amount: 250000, creditApplied: true });
  assert.equal(quote("FREE100", beforeDeadline).codeError, "This code is not valid.");
  const expired = quote("WEBINAR01499", afterDeadline);
  assert.equal(expired.amount, 299900);
  assert.match(expired.codeError, /expired/);
});

test("isProgramOrder only accepts the program product at one of the two real prices", () => {
  const base = { currency: "INR", notes: { product: PROGRAM.product } };
  assert.equal(isProgramOrder({ ...base, amount: 299900 }), true);
  assert.equal(isProgramOrder({ ...base, amount: 250000 }), true);
  assert.equal(isProgramOrder({ ...base, amount: 100 }), false);
  assert.equal(isProgramOrder({ currency: "INR", amount: 299900, notes: { product: "VARS AI Webinar" } }), false);
});

test("program-order never lets the browser choose the amount and keeps the code server-side", async () => {
  let sentBody;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sentBody = JSON.parse(init.body); return new Response(JSON.stringify({ id: "order_p1", amount: sentBody.amount, currency: "INR" })); };
  try {
    const request = new Request("https://academy.example/api/program-order", {
      method: "POST",
      body: JSON.stringify({ name: "Rahul Kumar", email: "r@example.com", whatsapp: "9876543210", amount: 100 })
    });
    // 26 Dec: orders now need D1 (server seat hold, fail closed without it), so a real SQLite D1 is passed.
    const res = await programOrder({ request, env: { RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s", NOTIFICATIONS_DB: createSqliteD1() } });
    const data = await res.json();
    assert.equal(sentBody.amount, 299900);
    assert.equal(sentBody.notes.product, PROGRAM.product);
    assert.equal(data.orderId, "order_p1");
    assert.equal(JSON.stringify(data).includes(PROGRAM.creditCode), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("program-order rejects an invalid code instead of silently charging full price", async () => {
  const request = new Request("https://academy.example/api/program-order", {
    method: "POST",
    body: JSON.stringify({ name: "Rahul", email: "r@example.com", whatsapp: "9876543210", code: "WRONG" })
  });
  const res = await programOrder({ request, env: { RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s" } });
  assert.equal(res.status, 400);
});

function fakeEnrollDb() {
  const rows = new Map();
  return {
    rows,
    prepare() {
      return { bind(...args) { return { async run() {
        if (rows.has(args[0])) return { meta: { changes: 0 } };
        rows.set(args[0], args);
        return { meta: { changes: 1 } };
      } }; } };
    }
  };
}

test("recordEnrollment inserts once and emails the Founder once, even if called twice", async () => {
  const db = fakeEnrollDb();
  let emails = 0;
  const fetchImpl = async () => { emails += 1; return new Response("{}"); };
  const env = { NOTIFICATIONS_DB: db, RESEND_API_KEY: "r", ADMIN_EMAIL: "a@b.c" };
  const order = { id: "order_p1", notes: { customer_name: "Rahul", credit_applied: "true" } };
  const payment = { id: "pay_p1", amount: 250000 };
  assert.equal(await recordEnrollment(payment, order, env, fetchImpl), true);
  assert.equal(await recordEnrollment(payment, order, env, fetchImpl), false);
  assert.equal(db.rows.size, 1);
  assert.equal(emails, 1);
});

test("program-verify confirms a correctly signed captured payment and records it", async () => {
  const db = fakeEnrollDb();
  const env = { RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "secret", NOTIFICATIONS_DB: db };
  const order = { id: "order_p1", amount: 299900, currency: "INR", notes: { product: PROGRAM.product, customer_name: "Rahul" } };
  const payment = { id: "pay_p1", order_id: "order_p1", amount: 299900, currency: "INR", status: "captured" };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => new Response(JSON.stringify(String(url).includes("/orders/") ? order : payment));
  try {
    const signature = await hmacSha256Hex("secret", "order_p1|pay_p1");
    const request = new Request("https://academy.example/api/program-verify", {
      method: "POST",
      body: JSON.stringify({ razorpay_payment_id: "pay_p1", razorpay_order_id: "order_p1", razorpay_signature: signature })
    });
    const data = await (await programVerify({ request, env })).json();
    assert.equal(data.verified, true);
    assert.equal(db.rows.size, 1);

    const forged = new Request("https://academy.example/api/program-verify", {
      method: "POST",
      body: JSON.stringify({ razorpay_payment_id: "pay_p1", razorpay_order_id: "order_p1", razorpay_signature: "0".repeat(64) })
    });
    assert.equal((await programVerify({ request: forged, env })).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("webhook records a program payment whose product note is only on the order (browser callback lost)", async () => {
  const { onRequestPost: webhook } = await import("../functions/api/webhook-razorpay.js");
  const db = fakeEnrollDb();
  const env = { RAZORPAY_WEBHOOK_SECRET: "whsec_test", RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "secret", NOTIFICATIONS_DB: db };
  const order = { id: "order_p2", amount: 250000, currency: "INR", notes: { product: PROGRAM.product, customer_name: "Asha", credit_applied: "true" } };
  const payment = { id: "pay_p2", order_id: "order_p2", amount: 250000, currency: "INR", status: "captured", notes: {} };
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: payment } } });
  const signature = await hmacSha256Hex("whsec_test", body);
  const originalFetch = globalThis.fetch;
  // 26 Dec: the webhook now also fetches the payment from the Razorpay API (independent verification).
  globalThis.fetch = async (url) => new Response(JSON.stringify(String(url).includes("/orders/") ? order : String(url).includes("/payments/") ? payment : {}));
  try {
    const request = new Request("https://academy.example/api/webhook-razorpay", { method: "POST", headers: { "X-Razorpay-Signature": signature }, body });
    const data = await (await webhook({ request, env })).json();
    assert.equal(data.handled, "program payment.captured");
    assert.equal(db.rows.size, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("programReport counts seats, revenue and code use, and flags a missing table", async () => {
  const rows = [
    { payment_id: "pay_b", amount: 250000, credit_applied: 1, customer_name: "B", created_at: "2026-12-27 06:00:00" },
    { payment_id: "pay_a", amount: 299900, credit_applied: 0, customer_name: "A", created_at: "2026-12-26 06:00:00" }
  ];
  const db = { prepare() { return { async all() { return { results: rows }; } }; } };
  const report = await programReport(db);
  assert.equal(report.enrolled, 2);
  assert.equal(report.seatsLeft, PROGRAM.seats - 2);
  assert.equal(report.revenue, 5499);
  assert.equal(report.withCode, 1);
  assert.equal(report.tableMissing, false);
  const broken = { prepare() { return { async all() { throw new Error("no such table"); } }; } };
  assert.equal((await programReport(broken)).tableMissing, true);
  assert.equal((await programReport(undefined)).seatsLeft, PROGRAM.seats);
});

test("coupon: batch-01 code only, valid for 24 hours after the 27 Dec webinar starts (till 28 Dec 11:00 IST)", () => {
  assert.equal(quote("WEBINAR499", beforeDeadline).creditApplied, false); // old code retired
  assert.equal(quote("WEBINAR01499", new Date("2026-12-28T11:00:00+05:30")).amount, 250000);
  assert.equal(quote("WEBINAR01499", new Date("2026-12-28T11:00:01+05:30")).amount, 299900);
});
