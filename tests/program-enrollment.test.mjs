// Builder Program enrolment upgrade (₹499 booking / full / balance). Runs against a real in-memory SQLite
// with the actual migrations, a fake Razorpay API and a fake Resend. Case numbers = Founder brief Part 15.
import test from "node:test";
import assert from "node:assert/strict";
import { createSqliteD1 } from "./helpers/sqlite-d1.mjs";
import { hmacSha256Hex, signSession } from "../functions/lib/admin-auth.js";
import { COHORT } from "../functions/lib/program.js";
import { issueResumeToken, verifyResumeToken } from "../functions/lib/resume-token.js";
import { enrollmentReport } from "../functions/lib/enrollment.js";
import { onRequestPost as programOrder } from "../functions/api/program-order.js";
import { onRequestPost as programVerify } from "../functions/api/program-verify.js";
import * as statusModule from "../functions/api/program-status.js";
const programStatus = statusModule.onRequestPost;
import { onRequestPost as programRecover } from "../functions/api/program-recover.js";
import { onRequestPost as webhook } from "../functions/api/webhook-razorpay.js";
import { onRequestPost as adminActionApi } from "../functions/api/admin/program-action.js";
import { onRequestPost as backfillApi } from "../functions/api/admin/program-backfill.js";
import { onRequestGet as adminProgramApi } from "../functions/api/admin/program.js";

const T = (isoIst) => Date.parse(isoIst);
const BEFORE_DEADLINE = T("2026-12-28T10:00:00+05:30");
const DEADLINE_SEC = T("2026-12-29T11:00:00+05:30") / 1000;
const ORIGIN = "https://varsaiacademy.com";
const ADMIN = "founder@example.com";

// ---------- fakes ----------
function setup(t, { now = BEFORE_DEADLINE, secret = "s".repeat(64), resendOk = true } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now });
  const db = createSqliteD1();
  const rz = { orders: new Map(), payments: new Map(), refunds: new Map(), emails: [], resendOk, seq: 0 };
  const env = {
    NOTIFICATIONS_DB: db, RAZORPAY_KEY_ID: "rzp_test", RAZORPAY_KEY_SECRET: "keysecret", RAZORPAY_WEBHOOK_SECRET: "whsec",
    RESEND_API_KEY: "re_test", ADMIN_EMAIL: ADMIN, ADMIN_SESSION_SECRET: "adminsecret", ENROLLMENT_LINK_SECRET: secret
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u === "https://api.razorpay.com/v1/orders" && init.method === "POST") {
      const body = JSON.parse(init.body);
      const order = { id: "order_T" + (++rz.seq), amount: body.amount, currency: body.currency, notes: body.notes, status: "created" };
      rz.orders.set(order.id, order);
      return new Response(JSON.stringify(order));
    }
    let m;
    if ((m = u.match(/\/v1\/orders\/(.+)$/))) return rz.orders.has(m[1]) ? new Response(JSON.stringify(rz.orders.get(m[1]))) : new Response("{}", { status: 404 });
    if ((m = u.match(/\/v1\/payments\/(.+)$/))) return rz.payments.has(m[1]) ? new Response(JSON.stringify(rz.payments.get(m[1]))) : new Response("{}", { status: 404 });
    if ((m = u.match(/\/v1\/refunds\/(.+)$/))) return rz.refunds.has(m[1]) ? new Response(JSON.stringify(rz.refunds.get(m[1]))) : new Response("{}", { status: 404 });
    if (u === "https://api.resend.com/emails") {
      const body = JSON.parse(init.body);
      rz.emails.push({ ...body, idempotencyKey: (init.headers || {})["Idempotency-Key"] });
      return rz.resendOk ? new Response(JSON.stringify({ id: "email_" + rz.emails.length })) : new Response(JSON.stringify({ message: "down" }), { status: 500 });
    }
    return new Response("{}", { status: 404 });
  };
  t.after(() => { globalThis.fetch = original; });
  return { db, rz, env };
}

const req = (path, body, headers = {}) => new Request(ORIGIN + path, { method: "POST", headers, body: JSON.stringify(body) });
const student = (n = 1, extra = {}) => ({ name: "Student " + n, email: `s${n}@example.com`, whatsapp: "98765" + String(43200 + n).padStart(5, "0"), ...extra });

async function order(env, body) {
  const res = await programOrder({ request: req("/api/program-order", body), env });
  return { status: res.status, data: await res.json() };
}
function pay(rz, orderId, overrides = {}) {
  const o = rz.orders.get(orderId);
  const payment = { id: "pay_T" + (++rz.seq), order_id: orderId, amount: o.amount, currency: "INR", status: "captured", created_at: 1, notes: {}, ...overrides };
  rz.payments.set(payment.id, payment);
  return payment;
}
async function callback(env, payment) {
  const signature = await hmacSha256Hex(env.RAZORPAY_KEY_SECRET, payment.order_id + "|" + payment.id);
  const res = await programVerify({ request: req("/api/program-verify", { razorpay_payment_id: payment.id, razorpay_order_id: payment.order_id, razorpay_signature: signature }), env });
  return { status: res.status, data: await res.json() };
}
async function hook(env, payment, { event = "payment.captured", createdAt = DEADLINE_SEC - 3600 } = {}) {
  const body = JSON.stringify({ event, created_at: createdAt, payload: { payment: { entity: payment } } });
  const signature = await hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, body);
  const res = await webhook({ request: new Request(ORIGIN + "/api/webhook-razorpay", { method: "POST", headers: { "X-Razorpay-Signature": signature }, body }), env });
  return { status: res.status, data: await res.json() };
}
const row = (db, id) => db.raw.prepare("SELECT * FROM program_students WHERE enrollment_id = ?").get(id);
const count = (db, sql, ...a) => Number(Object.values(db.raw.prepare(sql).get(...a))[0]);
async function status(env, id, token) {
  const res = await programStatus({ request: req("/api/program-status", { e: id, t: token }), env });
  return { status: res.status, data: await res.json() };
}
const tokenFromLink = (link) => new URLSearchParams(new URL(link).hash.slice(1)).get("t");
async function adminHeaders(env) {
  return { Authorization: "Bearer " + (await signSession(ADMIN, env.ADMIN_SESSION_SECRET)) };
}

// ---------- 1–6: payment journeys ----------
test("1. regular full payment: ₹2,999 → ENROLLED_PAID, seat reserved, confirmation email with resume link", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "full", ...student(1) });
  assert.equal(o.status, 200);
  assert.equal(o.data.amount, 299900);
  const p = pay(rz, o.data.orderId);
  const v = await callback(env, p);
  assert.equal(v.data.verified, true);
  const e = row(db, o.data.enrollmentId);
  assert.equal(e.status, "ENROLLED_PAID");
  assert.equal(e.final_amount, 299900);
  assert.equal(e.seat_state, "RESERVED");
  assert.ok(v.data.resumeUrl.startsWith(ORIGIN + "/program#e="), "token in the fragment, never the query");
  assert.equal(rz.emails.filter((m) => m.subject.includes("enrolment is confirmed")).length, 1);
});

test("2. coupon full payment: callback leaves price pending; verified webhook ≤ deadline locks ₹2,500", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "full", ...student(2), code: "webinar01499" });
  assert.equal(o.data.amount, 250000);
  const p = pay(rz, o.data.orderId);
  await callback(env, p);
  let e = row(db, o.data.enrollmentId);
  assert.equal(e.status, "PENDING_VERIFICATION");
  assert.equal(e.final_amount, null);
  assert.equal(e.price_lock, "PENDING_CAPTURE_EVENT");
  assert.equal(e.seat_state, "RESERVED");
  const h = await hook(env, p, { createdAt: DEADLINE_SEC - 10 });
  assert.equal(h.data.handled, "program payment.captured");
  e = row(db, o.data.enrollmentId);
  assert.equal(e.status, "ENROLLED_PAID");
  assert.equal(e.final_amount, 250000);
  assert.equal(count(db, "SELECT COUNT(*) FROM coupon_usage WHERE enrollment_id = ?", e.enrollment_id), 1);
});

test("3 + 5. regular booking ₹499 → balance ₹2,500 by 5 Jan 8 PM → balance paid → ENROLLED_PAID", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(3) });
  assert.equal(o.data.amount, 49900);
  const v = await callback(env, pay(rz, o.data.orderId));
  assert.equal(v.data.enrollment.status, "SEAT_RESERVED_BALANCE_PENDING");
  assert.equal(v.data.enrollment.finalAmount, 299900);
  assert.equal(v.data.enrollment.balance, 250000);
  assert.equal(v.data.enrollment.balanceDueAt, new Date(T("2027-01-05T20:00:00+05:30")).toISOString());
  assert.equal(rz.emails.filter((m) => m.subject.includes("seat is reserved")).length, 1);

  const token = tokenFromLink(v.data.resumeUrl);
  const b = await order(env, { type: "balance", enrollmentId: o.data.enrollmentId, token });
  assert.equal(b.status, 200);
  assert.equal(b.data.amount, 250000);
  await callback(env, pay(rz, b.data.orderId));
  const e = row(db, o.data.enrollmentId);
  assert.equal(e.status, "ENROLLED_PAID");
  assert.equal(e.amount_paid, 299900);
});

test("4 + 6. coupon booking: price pending until webhook, then ₹2,500 locked, balance ₹2,001 paid", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(4), code: "WEBINAR01499" });
  assert.equal(o.data.amount, 49900);
  const p = pay(rz, o.data.orderId);
  const v = await callback(env, p);
  assert.equal(v.data.enrollment.pricePending, true);
  assert.equal(v.data.enrollment.balance, null);
  const token = tokenFromLink(v.data.resumeUrl);
  const early = await order(env, { type: "balance", enrollmentId: o.data.enrollmentId, token });
  assert.equal(early.status, 409, "no balance before the price is locked");
  await hook(env, p, { createdAt: DEADLINE_SEC });
  const e = row(db, o.data.enrollmentId);
  assert.equal(e.final_amount, 250000);
  assert.equal(e.final_amount - e.amount_paid, 200100);
  assert.equal(rz.emails.filter((m) => m.subject.includes("fee is confirmed")).length, 1);
  const b = await order(env, { type: "balance", enrollmentId: o.data.enrollmentId, token });
  assert.equal(b.data.amount, 200100);
  await callback(env, pay(rz, b.data.orderId));
  assert.equal(row(db, o.data.enrollmentId).status, "ENROLLED_PAID");
});

// ---------- 7–9: coupon ----------
test("7. invalid coupon is refused before any seat hold or order", async (t) => {
  const { db, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(7), code: "FREE100" });
  assert.equal(o.status, 400);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_students"), 0);
});

test("8. expired coupon: no ₹2,500 order after 29 Dec 11:00; capture event after deadline locks ₹2,999 + flag", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(8), code: "WEBINAR01499" });
  const p = pay(rz, o.data.orderId);
  await hook(env, p, { createdAt: DEADLINE_SEC + 1 }); // 29 Dec 11:00:01 IST
  const e = row(db, o.data.enrollmentId);
  assert.equal(e.final_amount, 299900);
  assert.match(e.flags, /COUPON_EXPIRED_AT_CAPTURE/);
  assert.equal(count(db, "SELECT COUNT(*) FROM coupon_usage"), 0);
  t.mock.timers.setTime(T("2026-12-29T11:00:01+05:30"));
  const late = await order(env, { type: "full", ...student(81), code: "WEBINAR01499" });
  assert.equal(late.status, 400);
  assert.match(late.data.error, /expired/);
});

test("9. a coupon cannot be reused: one live enrolment per email, one coupon_usage row per email", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "full", ...student(9), code: "WEBINAR01499" });
  const p = pay(rz, o.data.orderId);
  await hook(env, p);
  const again = await order(env, { type: "full", ...student(9), code: "WEBINAR01499" });
  assert.equal(again.status, 409);
  assert.equal(count(db, "SELECT COUNT(*) FROM coupon_usage"), 1);
  assert.throws(() => db.raw.prepare("INSERT INTO coupon_usage (coupon_code, enrollment_id, email_key, discount_amount, used_at) VALUES ('WEBINAR01499','x','s9@example.com',49900,'t')").run(), /UNIQUE/);
});

// ---------- 10–15: idempotency and failures ----------
test("10 + 11. duplicate callbacks and duplicate webhooks apply money once and email once", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(10) });
  const p = pay(rz, o.data.orderId);
  await callback(env, p); await callback(env, p);
  await hook(env, p); await hook(env, p);
  const e = row(db, o.data.enrollmentId);
  assert.equal(e.amount_paid, 49900);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_payments"), 1);
  assert.equal(rz.emails.filter((m) => m.subject.includes("seat is reserved")).length, 1);
  assert.equal(rz.emails.filter((m) => m.to[0] === ADMIN).length, 1);
});

test("12. browser closed after paying: the webhook alone records it and emails the resume link", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "full", ...student(12) });
  const h = await hook(env, pay(rz, o.data.orderId));
  assert.equal(h.data.handled, "program payment.captured");
  assert.equal(row(db, o.data.enrollmentId).status, "ENROLLED_PAID");
  const mail = rz.emails.find((m) => m.to[0] === "s12@example.com");
  assert.match(mail.html, /program#e=enr_/);
});

test("13 + 14. authorized/pending and failed payments are never treated as paid", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(13) });
  const pending = pay(rz, o.data.orderId, { status: "authorized" });
  assert.equal((await callback(env, pending)).status, 409);
  assert.equal((await hook(env, pending, { event: "payment.authorized" })).data.ignored, "payment.authorized");
  const failed = pay(rz, o.data.orderId, { status: "failed" });
  const h = await hook(env, failed, { event: "payment.failed" });
  assert.equal(h.data.ignored, "program payment not captured");
  assert.equal(count(db, "SELECT COUNT(*) FROM program_payments"), 0);
  assert.equal(row(db, o.data.enrollmentId).amount_paid, 0);
});

test("15. D1 unavailable: program webhook answers 500 (Razorpay retries), callback 503; retry records once", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "full", ...student(15) });
  const p = pay(rz, o.data.orderId);
  db.failNext(1);
  assert.equal((await hook(env, p)).status, 500);
  db.failNext(1);
  const c = await callback(env, p);
  assert.equal(c.status, 503);
  assert.equal(c.data.paymentReceived, true);
  assert.equal((await hook(env, p)).status, 200);
  assert.equal(row(db, o.data.enrollmentId).amount_paid, 299900);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_payments"), 1);
});

// ---------- 16–21 ----------
test("16. booking paid, balance pending: the resume link shows fee, paid, balance and due date (no email/phone)", async (t) => {
  const { rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(16) });
  const v = await callback(env, pay(rz, o.data.orderId));
  const s = await status(env, o.data.enrollmentId, tokenFromLink(v.data.resumeUrl));
  assert.equal(s.status, 200);
  assert.deepEqual(Object.keys(s.data.enrollment).sort(), ["amountPaid", "balance", "balanceDueAt", "finalAmount", "firstName", "pricePending", "scheduleLabel", "seatConflict", "status"]);
  assert.equal(s.data.enrollment.balance, 250000);
  assert.equal(JSON.stringify(s.data).includes("example.com"), false);
});

test("18. balance can never exceed the outstanding amount; a second paid balance order is recorded and flagged OVERPAID", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(18) });
  const v = await callback(env, pay(rz, o.data.orderId));
  const token = tokenFromLink(v.data.resumeUrl);
  const b1 = await order(env, { type: "balance", enrollmentId: o.data.enrollmentId, token, amount: 100 });
  assert.equal(b1.data.amount, 250000, "browser amount ignored");
  const b2 = await order(env, { type: "balance", enrollmentId: o.data.enrollmentId, token });
  assert.equal(b2.data.orderId, b1.data.orderId, "open balance order reused, not duplicated");
  // Simulate a second balance order existing anyway (two devices) and both being paid.
  const extra = { id: "order_EXTRA", amount: 250000, currency: "INR", notes: { ...rz.orders.get(b1.data.orderId).notes } };
  rz.orders.set(extra.id, extra);
  await callback(env, pay(rz, b1.data.orderId));
  await callback(env, pay(rz, "order_EXTRA"));
  const e = row(db, o.data.enrollmentId);
  assert.equal(e.amount_paid, 549900);
  assert.match(e.flags, /OVERPAID/);
  assert.equal(e.status, "ENROLLED_PAID");
  const afterPaid = await order(env, { type: "balance", enrollmentId: o.data.enrollmentId, token });
  assert.equal(afterPaid.status, 409);
});

test("19 + 20. full payment after booking is refused; a duplicate captured booking is recorded and flagged", async (t) => {
  const { db, rz, env } = setup(t);
  const o1 = await order(env, { type: "booking", ...student(19) });
  const o2 = await order(env, { type: "booking", ...student(19) }); // second tab before paying: same enrolment
  assert.equal(o2.data.enrollmentId, o1.data.enrollmentId);
  await callback(env, pay(rz, o1.data.orderId));
  const full = await order(env, { type: "full", ...student(19) });
  assert.equal(full.status, 409);
  await callback(env, pay(rz, o2.data.orderId)); // the other tab also paid
  const e = row(db, o1.data.enrollmentId);
  assert.equal(e.amount_paid, 99800);
  assert.match(e.flags, /DUPLICATE_BOOKING/);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_payments WHERE enrollment_id = ?", e.enrollment_id), 2);
});

test("21 + 22. amount or currency mismatch is never recorded", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "full", ...student(21) });
  assert.equal((await callback(env, pay(rz, o.data.orderId, { amount: 100 }))).status, 409);
  assert.equal((await callback(env, pay(rz, o.data.orderId, { currency: "USD" }))).status, 409);
  const h = await hook(env, pay(rz, o.data.orderId, { amount: 100 }));
  assert.match(h.data.ignored, /not_captured/);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_payments"), 0);
});

// ---------- 23: resume link security ----------
test("23. resume link: bad, foreign, expired, revoked and unsigned tokens get 404; missing secret fails closed", async (t) => {
  const { db, rz, env } = setup(t);
  const a = await order(env, { type: "booking", ...student(231) });
  const b = await order(env, { type: "booking", ...student(232) });
  const va = await callback(env, pay(rz, a.data.orderId));
  await callback(env, pay(rz, b.data.orderId));
  const tokenA = tokenFromLink(va.data.resumeUrl);
  assert.equal((await status(env, a.data.enrollmentId, tokenA)).status, 200);
  assert.equal((await status(env, b.data.enrollmentId, tokenA)).status, 404, "token of A does not open B");
  assert.equal((await status(env, a.data.enrollmentId, tokenA.slice(0, -1) + (tokenA.endsWith("0") ? "1" : "0"))).status, 404);
  assert.equal((await status(env, a.data.enrollmentId, "")).status, 404);
  t.mock.timers.setTime(BEFORE_DEADLINE + 31 * 24 * 3600 * 1000);
  assert.equal((await status(env, a.data.enrollmentId, tokenA)).status, 404, "expired after 30 days");
  t.mock.timers.setTime(BEFORE_DEADLINE);
  const res = await adminActionApi({ request: req("/api/admin/program-action", { enrollmentId: a.data.enrollmentId, action: "revoke_links" }, await adminHeaders(env)), env });
  assert.equal(res.status, 200);
  assert.equal((await status(env, a.data.enrollmentId, tokenA)).status, 404, "revoked");
  assert.equal((await status({ ...env, ENROLLMENT_LINK_SECRET: "" }, a.data.enrollmentId, tokenA)).status, 503);
  assert.equal(await issueResumeToken("", a.data.enrollmentId, 1), "");
  assert.equal(await verifyResumeToken("", a.data.enrollmentId, tokenA, 1), false);
  assert.equal(row(db, a.data.enrollmentId).token_version, 2);
});

// ---------- 24: refunds ----------
test("24. refund: admin marks requested → REFUND_PENDING; REFUNDED only after Razorpay refund id is verified", async (t) => {
  const { db, rz, env } = setup(t);
  const headers = await adminHeaders(env);
  const o = await order(env, { type: "booking", ...student(24) });
  const p = pay(rz, o.data.orderId);
  await callback(env, p);
  const act = async (body) => {
    const r = await adminActionApi({ request: req("/api/admin/program-action", { enrollmentId: o.data.enrollmentId, ...body }, headers), env });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await act({ action: "refund_requested", reason: "cancel before 5 Jan" })).status, 200);
  assert.equal(row(db, o.data.enrollmentId).status, "REFUND_PENDING");
  assert.equal(row(db, o.data.enrollmentId).seat_state, "RELEASED");
  rz.refunds.set("rfnd_other", { id: "rfnd_other", payment_id: "pay_someone_else", amount: 49900, status: "processed" });
  assert.equal((await act({ action: "refunded", refundId: "rfnd_other" })).status, 409);
  rz.refunds.set("rfnd_ok", { id: "rfnd_ok", payment_id: p.id, amount: 49900, status: "pending" });
  assert.equal((await act({ action: "refunded", refundId: "rfnd_ok" })).status, 409, "not processed yet");
  rz.refunds.get("rfnd_ok").status = "processed";
  assert.equal((await act({ action: "refunded", refundId: "rfnd_ok" })).status, 200);
  assert.equal(row(db, o.data.enrollmentId).status, "REFUNDED");
  assert.ok(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'refund_verified'") === 1);
  const after = (await enrollmentReport(db)).kpis;
  assert.equal(after.refundsCompleted, 499);
  assert.equal(after.netCollected, 0);
  const unauth = await adminActionApi({ request: req("/api/admin/program-action", { enrollmentId: o.data.enrollmentId, action: "note", note: "x" }), env });
  assert.equal(unauth.status, 401);
});

test("money KPIs: Gross = captured payments, only Razorpay-verified refunds lower Net, pending refunds do not", async (t) => {
  const { db, rz, env } = setup(t);
  const headers = await adminHeaders(env);
  const act = async (enrollmentId, body) =>
    (await adminActionApi({ request: req("/api/admin/program-action", { enrollmentId, ...body }, headers), env })).status;
  const full = await order(env, { type: "full", ...student(700) });
  await callback(env, pay(rz, full.data.orderId)); // ₹2,999
  const booked = await order(env, { type: "booking", ...student(701) });
  await callback(env, pay(rz, booked.data.orderId)); // ₹499, balance ₹2,500 outstanding
  const refundA = await order(env, { type: "booking", ...student(702) });
  const pA = pay(rz, refundA.data.orderId);
  await callback(env, pA); // ₹499, refund verified below
  const refundB = await order(env, { type: "booking", ...student(703) });
  await callback(env, pay(rz, refundB.data.orderId)); // ₹499, refund only requested

  assert.equal(await act(refundA.data.enrollmentId, { action: "refund_requested", reason: "test" }), 200);
  assert.equal(await act(refundB.data.enrollmentId, { action: "refund_requested", reason: "test" }), 200);
  rz.refunds.set("rfnd_A", { id: "rfnd_A", payment_id: pA.id, amount: 49900, status: "processed" });
  assert.equal(await act(refundA.data.enrollmentId, { action: "refunded", refundId: "rfnd_A" }), 200);

  const { kpis, money } = await enrollmentReport(db);
  assert.equal(kpis.grossCollected, 2999 + 499 * 3);
  assert.equal(kpis.collected, kpis.grossCollected, "the legacy figure is unchanged and equals Gross");
  assert.equal(kpis.refundsCompleted, 499, "the requested-only refund is not counted");
  assert.equal(kpis.refundsCompletedCount, 1);
  assert.equal(kpis.refundPending, 1);
  assert.equal(kpis.netCollected, 2999 + 499 * 2);
  assert.equal(kpis.outstanding, 2500, "refund-pending and refunded enrolments are not outstanding");
  assert.equal(money.grossMatchesStudentTotals, true);
  assert.equal(money.capturedPayments, 4);
  assert.equal(money.verifiedRefunds, 1);
});

// ---------- 25: webinar regression ----------
test("25. a ₹9 webinar payment never touches the program tables (webinar branch unchanged)", async (t) => {
  const { db, env } = setup(t);
  const payment = { id: "pay_W1", order_id: "order_W1", amount: 900, currency: "INR", status: "captured", notes: { product: "VARS AI Webinar" } };
  const body = JSON.stringify({ event: "payment.captured", created_at: 1, payload: { payment: { entity: payment } } });
  const signature = await hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, body);
  await webhook({ request: new Request(ORIGIN + "/api/webhook-razorpay", { method: "POST", headers: { "X-Razorpay-Signature": signature }, body }), env });
  assert.equal(count(db, "SELECT COUNT(*) FROM program_payments"), 0);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_students"), 0);
});

// ---------- seats ----------
test("seat cap: 21 simultaneous checkouts → exactly 20 holds, 1 refused; expiry after 15 min frees a seat", async (t) => {
  const { db, env } = setup(t);
  const results = await Promise.all(Array.from({ length: 21 }, (_, i) => order(env, { type: "booking", ...student(100 + i) })));
  assert.equal(results.filter((r) => r.status === 200).length, 20);
  const refused = results.find((r) => r.status === 409);
  assert.equal(refused.data.seatsFull, true);
  t.mock.timers.setTime(BEFORE_DEADLINE + 16 * 60 * 1000);
  const later = await order(env, { type: "booking", ...student(200) });
  assert.equal(later.status, 200, "expired holds no longer count");
  const quoteRes = await order(env, { quoteOnly: true });
  assert.equal(quoteRes.data.seatsLeft, 19);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_students WHERE seat_state = 'RESERVED'"), 0);
});

test("SEAT_CONFLICT: capture after the hold expired with 20 seats reserved → recorded, flagged, no refund, admin resolves", async (t) => {
  const { db, rz, env } = setup(t);
  const late = await order(env, { type: "booking", ...student(300) });
  t.mock.timers.setTime(BEFORE_DEADLINE + 16 * 60 * 1000);
  for (let i = 0; i < 20; i++) {
    const o = await order(env, { type: "booking", ...student(400 + i) });
    await callback(env, pay(rz, o.data.orderId));
  }
  const v = await callback(env, pay(rz, late.data.orderId));
  assert.equal(v.data.verified, true);
  assert.equal(v.data.enrollment.seatConflict, true);
  let e = row(db, late.data.enrollmentId);
  assert.equal(e.amount_paid, 49900);
  assert.notEqual(e.seat_state, "RESERVED");
  assert.match(e.flags, /SEAT_CONFLICT/);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_payments WHERE payment_type = 'REFUND'"), 0);
  const r = await adminActionApi({ request: req("/api/admin/program-action", { enrollmentId: late.data.enrollmentId, action: "resolve_conflict", resolution: "extra_seat" }, await adminHeaders(env)), env });
  assert.equal(r.status, 200);
  e = row(db, late.data.enrollmentId);
  assert.equal(e.seat_state, "RESERVED");
  assert.doesNotMatch(e.flags, /SEAT_CONFLICT/);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'seat_conflict_resolved'"), 1);
});

// ---------- overdue, price pending, report ----------
test("overdue: at 5 Jan 20:00:01 IST an unpaid balance becomes PAYMENT_OVERDUE, seat released, balance refused", async (t) => {
  const { db, rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(500) });
  const v = await callback(env, pay(rz, o.data.orderId));
  t.mock.timers.setTime(T("2027-01-05T20:00:01+05:30"));
  const s = await status(env, o.data.enrollmentId, tokenFromLink(v.data.resumeUrl));
  assert.equal(s.data.enrollment.status, "PAYMENT_OVERDUE");
  assert.equal(row(db, o.data.enrollmentId).seat_state, "RELEASED");
  const b = await order(env, { type: "balance", enrollmentId: o.data.enrollmentId, token: tokenFromLink(v.data.resumeUrl) });
  assert.equal(b.status, 409);
  assert.equal(row(db, o.data.enrollmentId).amount_paid, 49900, "nothing forfeited or refunded automatically");
});

test("price pending > 30 minutes shows PRICE_PENDING_TOO_LONG in the admin report; KPIs add up", async (t) => {
  const { db, rz, env } = setup(t);
  const a = await order(env, { type: "booking", ...student(600), code: "WEBINAR01499" });
  await callback(env, pay(rz, a.data.orderId)); // no webhook
  const b = await order(env, { type: "full", ...student(601) });
  await callback(env, pay(rz, b.data.orderId));
  t.mock.timers.setTime(BEFORE_DEADLINE + 31 * 60 * 1000);
  const report = await enrollmentReport(db);
  const pending = report.rows.find((r) => r.enrollment_id === a.data.enrollmentId);
  assert.ok(pending.flags.includes("PRICE_PENDING_TOO_LONG"));
  assert.equal(report.kpis.fullyPaid, 1);
  assert.equal(report.kpis.pricePending, 1);
  assert.equal(report.kpis.collected, 3498);
  assert.equal(report.kpis.seatsReserved, 2);
  const api = await adminProgramApi({ request: new Request(ORIGIN + "/api/admin/program", { headers: await adminHeaders(env) }), env });
  assert.equal(api.status, 200);
  assert.equal((await adminProgramApi({ request: new Request(ORIGIN + "/api/admin/program"), env })).status, 401);
});

// ---------- emails ----------
test("email: Resend down never fails the payment; the failed email is retried later, still at most once", async (t) => {
  const { db, rz, env } = setup(t, { resendOk: false });
  const o = await order(env, { type: "booking", ...student(700) });
  const p = pay(rz, o.data.orderId);
  const v = await callback(env, p);
  assert.equal(v.data.verified, true);
  assert.equal(db.raw.prepare("SELECT status FROM program_email_log WHERE dedupe_key = ?").get("booking:" + p.id).status, "failed");
  const { sendProgramEmail } = await import("../functions/lib/program-email.js");
  rz.resendOk = true;
  const message = { dedupeKey: "booking:" + p.id, kind: "booking", to: "s700@example.com", subject: "x", html: "x" };
  assert.equal(await sendProgramEmail(env, message), "sent");
  assert.equal(await sendProgramEmail(env, message), "skipped");
  const logRow = db.raw.prepare("SELECT status, attempts, provider_message_id FROM program_email_log WHERE dedupe_key = ?").get("booking:" + p.id);
  assert.equal(logRow.status, "sent");
  assert.equal(logRow.attempts, 2);
  assert.ok(logRow.provider_message_id);
});

test("recovery: generic answer either way, link only to the stored email, rate limited, fail closed without secret", async (t) => {
  const { rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(800) });
  await callback(env, pay(rz, o.data.orderId));
  const ask = async (email, e = env) => {
    const r = await programRecover({ request: req("/api/program-recover", { email }, { "CF-Connecting-IP": "1.2.3.4" }), env: e });
    return { status: r.status, data: await r.json() };
  };
  const before = rz.emails.length;
  const unknown = await ask("nobody@example.com");
  const known = await ask("S800@example.com");
  assert.equal(unknown.data.message, known.data.message);
  const sent = rz.emails.slice(before);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to[0], "s800@example.com");
  assert.match(sent[0].html, /program#e=enr_/);
  await ask("S800@example.com"); await ask("S800@example.com");
  assert.equal((await ask("S800@example.com")).status, 429);
  assert.equal((await ask("x@example.com", { ...env, ENROLLMENT_LINK_SECRET: "" })).status, 503);
});

test("missing ENROLLMENT_LINK_SECRET: booking still works, no link issued, balance and status fail closed", async (t) => {
  const { db, rz, env } = setup(t, { secret: "" });
  const o = await order(env, { type: "booking", ...student(900) });
  const v = await callback(env, pay(rz, o.data.orderId));
  assert.equal(v.data.verified, true);
  assert.equal(v.data.resumeUrl, "");
  assert.equal(row(db, o.data.enrollmentId).status, "SEAT_RESERVED_BALANCE_PENDING");
  assert.equal((await order(env, { type: "balance", enrollmentId: o.data.enrollmentId, token: "v1.1.x" })).status, 503);
});

// ---------- legacy backfill ----------
function insertLegacy(db, rows) {
  const stmt = db.raw.prepare(`INSERT INTO program_enrollments (payment_id, order_id, amount, credit_applied, customer_name, customer_email, customer_whatsapp) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  for (const r of rows) stmt.run(...r);
}

test("backfill: admin-only, dry-run writes nothing, import preserves the verified amount (no new balance), re-run is idempotent, exceptions reported", async (t) => {
  const { db, rz, env } = setup(t, { now: T("2026-12-30T12:00:00+05:30") }); // after the coupon deadline on purpose
  insertLegacy(db, [
    ["pay_L1", "order_L1", 250000, 1, "Asha", "asha@example.com", "9876500001"],
    ["pay_L2", "order_L2", 299900, 0, "Ravi", "ravi@example.com", "9876500002"],
    ["pay_L3", "order_L3", 250000, 1, "Asha again", "ASHA@example.com", "9876500001"],
    ["pay_L4", "order_L4", 12345, 0, "Odd", "odd@example.com", "9876500004"],
    ["pay_L5", "order_L5", 299900, 0, "No email", "", "9876500005"]
  ]);
  const headers = await adminHeaders(env);
  const call = async (body, h = headers) => {
    const r = await backfillApi({ request: req("/api/admin/program-backfill", body, h), env });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await call({ mode: "dry-run" }, {})).status, 401);
  const dry = await call({ mode: "dry-run" });
  assert.equal(dry.data.dryRun, true);
  assert.deepEqual(dry.data.counts, { scanned: 5, imported: 2, alreadyImported: 0, exceptions: { AMOUNT_UNKNOWN: 1, NO_EMAIL: 1, DUPLICATE_EMAIL: 1, SEAT_CONFLICT: 0 } });
  assert.equal(count(db, "SELECT COUNT(*) FROM program_students"), 0, "dry-run writes nothing");
  assert.deepEqual(dry.data.reconciliation, { legacyPayments: 5, legacyAmount: 11121.45, legacyAlreadyInNewModel: 0, legacyAmountInNewModel: 0, wouldImportNow: 2,
    exceptionsThisRun: 3, openExceptions: 0, newModelCapturedPayments: 0, newModelCapturedAmount: 0, balanced: true });
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit"), 0);
  assert.equal((await call({ mode: "import" })).status, 400, "import needs explicit confirm");

  const imp = await call({ mode: "import", confirm: "IMPORT" });
  assert.deepEqual(imp.data.counts, dry.data.counts);
  assert.equal(imp.data.reconciliation.legacyAlreadyInNewModel, 2);
  assert.equal(imp.data.reconciliation.legacyAmountInNewModel, 5499);
  assert.equal(imp.data.reconciliation.openExceptions, 3);
  assert.equal(imp.data.reconciliation.balanced, true);
  const asha = db.raw.prepare("SELECT * FROM program_students WHERE email_key = 'asha@example.com'").get();
  assert.equal(asha.status, "ENROLLED_PAID");
  assert.equal(asha.final_amount, 250000, "verified ₹2,500 kept even though the coupon deadline has passed");
  assert.equal(asha.final_amount - asha.amount_paid, 0, "no balance generated");
  assert.equal(asha.seat_state, "RESERVED");
  assert.equal(count(db, "SELECT COUNT(*) FROM program_backfill_exceptions"), 3);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'backfill_import'"), 2);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'backfill_exception'"), 3);

  const again = await call({ mode: "import", confirm: "IMPORT" });
  assert.equal(again.data.counts.imported, 0);
  assert.equal(again.data.counts.alreadyImported, 2);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_students"), 2, "same payment id never imported twice");
  assert.equal(count(db, "SELECT COUNT(*) FROM program_payments"), 2);
  assert.equal(rz.emails.length, 0, "backfill sends no emails");
});

test("backfill: an import that would exceed 20 seats is still imported (money taken) and reported as SEAT_CONFLICT", async (t) => {
  const { db, rz, env } = setup(t);
  for (let i = 0; i < 20; i++) {
    const o = await order(env, { type: "full", ...student(1000 + i) });
    await callback(env, pay(rz, o.data.orderId));
  }
  insertLegacy(db, [["pay_L9", "order_L9", 299900, 0, "Late legacy", "late@example.com", "9876500009"]]);
  const r = await backfillApi({ request: req("/api/admin/program-backfill", { mode: "import", confirm: "IMPORT" }, await adminHeaders(env)), env });
  const data = await r.json();
  assert.equal(data.counts.imported, 1);
  assert.equal(data.counts.exceptions.SEAT_CONFLICT, 1);
  const e = db.raw.prepare("SELECT * FROM program_students WHERE email_key = 'late@example.com'").get();
  assert.match(e.flags, /SEAT_CONFLICT/);
  assert.equal(e.status, "ENROLLED_PAID");
});

test("a legacy order (pre-upgrade page, no enrolment id) paid after go-live is recorded and imported automatically", async (t) => {
  const { db, rz, env } = setup(t);
  const legacyOrder = { id: "order_OLD", amount: 250000, currency: "INR", notes: { product: COHORT.product, customer_name: "Old Page", customer_email: "old@example.com", customer_whatsapp: "9876500010", credit_applied: "true" } };
  rz.orders.set(legacyOrder.id, legacyOrder);
  const p = pay(rz, legacyOrder.id);
  const v = await callback(env, p);
  assert.equal(v.data.verified, true);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_enrollments"), 1);
  const e = db.raw.prepare("SELECT * FROM program_students WHERE email_key = 'old@example.com'").get();
  assert.equal(e.status, "ENROLLED_PAID");
  assert.equal(e.final_amount, 250000);
  await hook(env, p);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_students"), 1, "webhook after callback does not duplicate");
});

// ---------- hardening (Founder review, 25 Dec night) ----------
const crash = () => { throw new Error("simulated crash"); };
const emailRow = (db, key) => db.raw.prepare("SELECT * FROM program_email_log WHERE dedupe_key = ?").get(key);
const providerCalls = (rz, to) => rz.emails.filter((m) => m.to[0] === to).length;

test("email: crash after claim but before the provider call → lease expires → retried and sent exactly once", async (t) => {
  const { db, rz, env } = setup(t);
  const { sendProgramEmail } = await import("../functions/lib/program-email.js");
  const m = { dedupeKey: "test:crash-before", kind: "test", to: "a@example.com", subject: "s", html: "h" };
  await assert.rejects(sendProgramEmail(env, m, undefined, undefined, { hooks: { afterClaim: crash } }));
  assert.equal(emailRow(db, m.dedupeKey).status, "sending");
  assert.equal(emailRow(db, m.dedupeKey).provider_requested_at, null);
  assert.equal(await sendProgramEmail(env, m), "skipped", "a live lease is respected (no parallel send)");
  t.mock.timers.setTime(BEFORE_DEADLINE + 3 * 60 * 1000);
  assert.equal(await sendProgramEmail(env, m), "sent");
  assert.equal(providerCalls(rz, "a@example.com"), 1, "no loss, no duplicate");
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'email_requeued'"), 1);
});

test("email: crash after the provider call → outcome unknown → never auto-resent; admin retry carries the Idempotency-Key", async (t) => {
  const { db, rz, env } = setup(t);
  const { sendProgramEmail, processEmailOutbox } = await import("../functions/lib/program-email.js");
  const o = await order(env, { type: "booking", ...student(1100) });
  await callback(env, pay(rz, o.data.orderId)); // creates enrolment + emails
  const m = { dedupeKey: "test:crash-after", enrollmentId: o.data.enrollmentId, kind: "test", to: "b@example.com", subject: "s", html: "h" };
  await assert.rejects(sendProgramEmail(env, m, undefined, undefined, { hooks: { afterProvider: crash } }));
  assert.equal(providerCalls(rz, "b@example.com"), 1);
  t.mock.timers.setTime(BEFORE_DEADLINE + 3 * 60 * 1000);
  assert.equal(await sendProgramEmail(env, m), "skipped");
  await processEmailOutbox(env);
  assert.equal(emailRow(db, m.dedupeKey).status, "unknown");
  assert.equal(providerCalls(rz, "b@example.com"), 1, "unknown outcome is not blindly resent");
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'email_unknown'"), 1);

  const headers = await adminHeaders(env);
  const res = await adminActionApi({ request: req("/api/admin/program-action", { enrollmentId: o.data.enrollmentId, action: "email_retry", dedupeKey: m.dedupeKey }, headers), env });
  assert.equal((await res.json()).emailStatus, "sent");
  const retried = rz.emails.filter((x) => x.to[0] === "b@example.com");
  assert.equal(retried.length, 2);
  assert.ok(retried.every((x) => x.idempotencyKey === m.dedupeKey), "same Idempotency-Key on both provider calls");
  assert.equal(emailRow(db, m.dedupeKey).status, "sent");
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'email_retry_approved'"), 1);
});

test("email: no response from the provider (network error) → unknown, not retried by the outbox sweep", async (t) => {
  const { db, rz, env } = setup(t);
  const { sendProgramEmail, processEmailOutbox } = await import("../functions/lib/program-email.js");
  const m = { dedupeKey: "test:net", kind: "test", to: "c@example.com", subject: "s", html: "h" };
  const throwing = async () => { throw new Error("socket hang up"); };
  assert.equal(await sendProgramEmail(env, m, throwing), "unknown");
  t.mock.timers.setTime(BEFORE_DEADLINE + 10 * 60 * 1000);
  await processEmailOutbox(env);
  assert.equal(providerCalls(rz, "c@example.com"), 0);
  assert.equal(emailRow(db, m.dedupeKey).status, "unknown");
  assert.match(emailRow(db, m.dedupeKey).last_error, /no response/);
});

test("email: a failed email (provider said no) is retried by the outbox sweep, at most 3 attempts in total", async (t) => {
  const { db, rz, env } = setup(t, { resendOk: false });
  const { sendProgramEmail, processEmailOutbox } = await import("../functions/lib/program-email.js");
  const m = { dedupeKey: "test:fail", kind: "test", to: "d@example.com", subject: "s", html: "h" };
  assert.equal(await sendProgramEmail(env, m), "failed");
  for (let i = 1; i <= 4; i++) { t.mock.timers.setTime(BEFORE_DEADLINE + i * 2 * 60 * 1000); await processEmailOutbox(env); }
  assert.equal(emailRow(db, m.dedupeKey).attempts, 3);
  assert.equal(providerCalls(rz, "d@example.com"), 3);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'email_attempt' AND detail LIKE 'test:fail%'"), 3);
});

test("privacy: an enrolled email gets the same generic answer as any refusal, no confirmation; the student is emailed a link", async (t) => {
  const { rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(1200) });
  await callback(env, pay(rz, o.data.orderId));
  const before = rz.emails.length;
  const again = await order(env, { type: "full", ...student(1200) });
  assert.equal(again.status, 409);
  assert.equal(again.data.notStarted, true);
  assert.doesNotMatch(again.data.error, /already|exists|enrolled with/i);
  const { GENERIC_NOT_STARTED } = await import("../functions/api/program-order.js");
  assert.equal(again.data.error, GENERIC_NOT_STARTED);
  const sent = rz.emails.slice(before);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to[0], "s1200@example.com");
  for (let i = 0; i < 3; i++) await order(env, { type: "full", ...student(1200) });
  assert.equal(rz.emails.length - before, 1, "recovery emails share the 3-per-hour limit (and 10-minute dedupe)");
});

test("privacy: checkout starts are rate limited per IP (30/hour)", async (t) => {
  const { env } = setup(t);
  const results = [];
  for (let i = 0; i < 31; i++) {
    const res = await programOrder({ request: req("/api/program-order", { type: "booking", ...student(1300 + i) }, { "CF-Connecting-IP": "9.9.9.9" }), env });
    results.push(res.status);
  }
  assert.equal(results.filter((s) => s === 429).length, 1);
  assert.equal(results[30], 429);
});

test("resume token is never in a query string: links use the fragment and status is POST-only", async (t) => {
  const { rz, env } = setup(t);
  const o = await order(env, { type: "booking", ...student(1400) });
  const v = await callback(env, pay(rz, o.data.orderId));
  assert.equal(new URL(v.data.resumeUrl).search, "");
  assert.match(new URL(v.data.resumeUrl).hash, /^#e=enr_.+&t=v1\./);
  assert.equal(statusModule.onRequestGet, undefined);
  const mails = rz.emails.filter((m) => m.to[0] === "s1400@example.com");
  assert.ok(mails.every((m) => !/program\?e=/.test(m.html)));
});

// ---------- Resend idempotency window (Founder-verified: same key + same payload, 24-hour retention) ----------
test("email: every retry sends the payload stored on the first attempt (same key ⇒ same payload)", async (t) => {
  const { rz, env } = setup(t, { resendOk: false });
  const { sendProgramEmail, processEmailOutbox } = await import("../functions/lib/program-email.js");
  const first = { dedupeKey: "test:payload", kind: "test", to: "p@example.com", subject: "Original", html: "<p>v1</p>" };
  assert.equal(await sendProgramEmail(env, first), "failed");
  rz.resendOk = true;
  t.mock.timers.setTime(BEFORE_DEADLINE + 2 * 60 * 1000);
  assert.equal(await sendProgramEmail(env, { ...first, subject: "Rebuilt", html: "<p>v2</p>" }), "sent");
  await processEmailOutbox(env);
  const calls = rz.emails.filter((m) => m.to[0] === "p@example.com");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((m) => m.subject === "Original" && m.html === "<p>v1</p>" && m.idempotencyKey === "test:payload"));
});

test("email: an UNKNOWN email past 24 hours is not retried without an explicit Resend check; then a new, audited key is used", async (t) => {
  const { db, rz, env } = setup(t);
  const { sendProgramEmail } = await import("../functions/lib/program-email.js");
  const o = await order(env, { type: "booking", ...student(1500) });
  await callback(env, pay(rz, o.data.orderId));
  const m = { dedupeKey: "test:old-unknown", enrollmentId: o.data.enrollmentId, kind: "test", to: "u@example.com", subject: "s", html: "h" };
  assert.equal(await sendProgramEmail(env, m, async () => { throw new Error("timeout"); }), "unknown");
  t.mock.timers.setTime(BEFORE_DEADLINE + 25 * 3600 * 1000);
  const headers = await adminHeaders(env);
  const act = async (extra) => {
    const r = await adminActionApi({ request: req("/api/admin/program-action", { enrollmentId: o.data.enrollmentId, action: "email_retry", dedupeKey: m.dedupeKey, ...extra }, headers), env });
    return { status: r.status, data: await r.json() };
  };
  const blocked = await act({});
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.needsReview, true);
  assert.equal(rz.emails.filter((x) => x.to[0] === "u@example.com").length, 0);
  const approved = await act({ confirmChecked: true });
  assert.equal(approved.data.emailStatus, "sent");
  const sent = rz.emails.filter((x) => x.to[0] === "u@example.com");
  assert.equal(sent.length, 1);
  assert.match(sent[0].idempotencyKey, /^test:old-unknown:after24h:/);
  assert.equal(count(db, "SELECT COUNT(*) FROM program_audit WHERE action = 'email_retry_after_window_confirmed'"), 1);
});

test("email: an UNKNOWN email within 24 hours is retried by admin with the same key (Resend deduplicates)", async (t) => {
  const { rz, env } = setup(t);
  const { sendProgramEmail } = await import("../functions/lib/program-email.js");
  const o = await order(env, { type: "booking", ...student(1600) });
  await callback(env, pay(rz, o.data.orderId));
  const m = { dedupeKey: "test:fresh-unknown", enrollmentId: o.data.enrollmentId, kind: "test", to: "w@example.com", subject: "s", html: "h" };
  assert.equal(await sendProgramEmail(env, m, async () => { throw new Error("timeout"); }), "unknown");
  t.mock.timers.setTime(BEFORE_DEADLINE + 2 * 3600 * 1000);
  const r = await adminActionApi({ request: req("/api/admin/program-action", { enrollmentId: o.data.enrollmentId, action: "email_retry", dedupeKey: m.dedupeKey }, await adminHeaders(env)), env });
  assert.equal((await r.json()).emailStatus, "sent");
  assert.equal(rz.emails.find((x) => x.to[0] === "w@example.com").idempotencyKey, m.dedupeKey);
});
