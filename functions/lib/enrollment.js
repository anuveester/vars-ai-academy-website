// Builder Program enrolment lifecycle (design: docs/PROGRAM_ENROLLMENT_DESIGN.md, Founder-approved v2).
// All amounts and decisions are made here on the server. D1 is SQLite: a single statement is atomic and
// db.batch() runs as one transaction, so seat holds and payment application cannot race or half-apply.
import { COHORT, PROGRAM, balanceDueAt, isProgramProductOrder, recordEnrollment } from "./program.js";
import { resumeLink } from "./resume-token.js";
import { sendProgramEmail, bookingEmail, priceLockedEmail, enrolledEmail, founderEmail } from "./program-email.js";

export const TYPES = { BOOKING: "PROGRAM_BOOKING", FULL: "PROGRAM_FULL", BALANCE: "PROGRAM_BALANCE", REFUND: "REFUND" };
export const LIVE_STATUSES = ["PENDING_PAYMENT", "PENDING_VERIFICATION", "SEAT_RESERVED_BALANCE_PENDING", "ENROLLED_PAID", "PAYMENT_OVERDUE", "REFUND_PENDING"];
const CLOSED = "('REFUND_PENDING','REFUNDED','CANCELLED')";
export const COUPON_AMOUNT = COHORT.regularAmount - COHORT.coupon.discount; // ₹2,500
export const PRICE_PENDING_ALERT_MS = 30 * 60 * 1000;
export const DEFAULT_ORIGIN = "https://varsaiacademy.com";

const iso = (ms) => new Date(ms).toISOString();
const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export function newEnrollmentId() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return "enr_" + Array.from(bytes, (b) => ALNUM[b % ALNUM.length]).join("");
}
export const emailKey = (email) => String(email || "").trim().toLowerCase();
const clean = (value, max) => String(value || "").trim().replace(/[<>]/g, "").slice(0, max);
export const hasFlag = (e, flag) => String(e?.flags || "").includes("," + flag + ",");

// normalizeStudent — same validation as the existing program-order endpoint.
export function normalizeStudent(data) {
  const name = clean(data?.name, 80);
  const email = clean(data?.email, 120).toLowerCase();
  const whatsapp = clean(data?.whatsapp, 16).replace(/[^0-9+]/g, "");
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+?[0-9]{10,15}$/.test(whatsapp)) return null;
  return { name, email, email_key: emailKey(email), whatsapp };
}

// Seats taken = reserved seats + holds that have not expired (server clock only).
const SEATS_TAKEN = `(SELECT COUNT(*) FROM program_students s
  WHERE s.cohort_id = ? AND s.enrollment_id <> ? AND (s.seat_state = 'RESERVED' OR (s.seat_state = 'HOLD' AND s.hold_expires_at > ?)))`;

export async function getEnrollment(db, enrollmentId) {
  return db.prepare(`SELECT * FROM program_students WHERE enrollment_id = ?`).bind(enrollmentId).first();
}
export async function findLiveByEmail(db, key, cohort = COHORT) {
  return db.prepare(
    `SELECT * FROM program_students WHERE cohort_id = ? AND email_key = ? AND status IN (${LIVE_STATUSES.map(() => "?").join(",")})`
  ).bind(cohort.cohortId, key, ...LIVE_STATUSES).first();
}

// sweepOverdue — no cron on Pages: every read runs this first. Unpaid balance after the deadline →
// PAYMENT_OVERDUE and the seat is released. Nothing is cancelled, forfeited or refunded (Founder D1).
export async function sweepOverdue(db, nowMs = Date.now(), cohort = COHORT) {
  const now = iso(nowMs);
  await db.prepare(
    `UPDATE program_students SET status = 'PAYMENT_OVERDUE', seat_state = 'RELEASED', updated_at = ?
      WHERE cohort_id = ? AND status = 'SEAT_RESERVED_BALANCE_PENDING' AND balance_due_at < ?`
  ).bind(now, cohort.cohortId, now).run();
}

export async function seatsLeft(db, nowMs = Date.now(), cohort = COHORT) {
  const row = await db.prepare(
    `SELECT COUNT(*) AS taken FROM program_students
      WHERE cohort_id = ? AND (seat_state = 'RESERVED' OR (seat_state = 'HOLD' AND hold_expires_at > ?))`
  ).bind(cohort.cohortId, iso(nowMs)).first();
  return Math.max(0, cohort.seats - Number(row?.taken || 0));
}

// holdSeat — take (or renew) a 15-minute server hold before any Razorpay order exists. One conditional
// statement per attempt, so concurrent checkouts can never push taken seats above the cap.
// → { enrollment } | { error: "full" } | { error: "exists", enrollment }
export async function holdSeat(db, student, couponRequested, nowMs = Date.now(), cohort = COHORT) {
  await sweepOverdue(db, nowMs, cohort);
  const now = iso(nowMs);
  const expires = iso(nowMs + cohort.holdMinutes * 60 * 1000);
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await findLiveByEmail(db, student.email_key, cohort);
    if (existing) {
      if (existing.status !== "PENDING_PAYMENT") return { error: "exists", enrollment: existing };
      const renewed = await db.prepare(
        `UPDATE program_students SET student_name = ?, email = ?, whatsapp = ?, coupon_requested = ?, seat_state = 'HOLD',
                hold_expires_at = ?, updated_at = ?
          WHERE enrollment_id = ? AND status = 'PENDING_PAYMENT'
            AND ((seat_state = 'HOLD' AND hold_expires_at > ?) OR ${SEATS_TAKEN} < ?)`
      ).bind(student.name, student.email, student.whatsapp, couponRequested, expires, now,
        existing.enrollment_id, now, cohort.cohortId, existing.enrollment_id, now, cohort.seats).run();
      if (!renewed.meta?.changes) return { error: "full" };
      return { enrollment: await getEnrollment(db, existing.enrollment_id) };
    }
    const id = newEnrollmentId();
    try {
      const inserted = await db.prepare(
        `INSERT INTO program_students (enrollment_id, program_id, cohort_id, student_name, email, email_key, whatsapp,
                regular_amount, coupon_requested, status, seat_state, hold_expires_at, balance_due_at, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', 'HOLD', ?, ?, ?, ?
          WHERE ${SEATS_TAKEN} < ?`
      ).bind(id, cohort.programId, cohort.cohortId, student.name, student.email, student.email_key, student.whatsapp,
        cohort.regularAmount, couponRequested, expires, iso(balanceDueAt(cohort).getTime()), now, now,
        cohort.cohortId, id, now, cohort.seats).run();
      if (!inserted.meta?.changes) return { error: "full" };
      return { enrollment: await getEnrollment(db, id) };
    } catch (err) {
      if (!/UNIQUE/i.test(String(err?.message || err))) throw err;
      // Same email raced from another tab: loop once and reuse that row.
    }
  }
  return { error: "full" };
}

export async function recordOrder(db, { orderId, enrollmentId, paymentType, amount, couponApplied }, nowMs = Date.now()) {
  await db.prepare(
    `INSERT OR IGNORE INTO program_orders (order_id, enrollment_id, payment_type, amount, coupon_applied, created_at) VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(orderId, enrollmentId, paymentType, amount, couponApplied ? 1 : 0, iso(nowMs)).run();
}

// An unpaid balance order from the last hold window is reused instead of creating a second one.
export async function openBalanceOrder(db, enrollmentId, amount, nowMs = Date.now(), cohort = COHORT) {
  return db.prepare(
    `SELECT o.* FROM program_orders o
      WHERE o.enrollment_id = ? AND o.payment_type = ? AND o.amount = ? AND o.created_at > ?
        AND NOT EXISTS (SELECT 1 FROM program_payments p WHERE p.razorpay_order_id = o.order_id)
      ORDER BY o.created_at DESC LIMIT 1`
  ).bind(enrollmentId, TYPES.BALANCE, amount, iso(nowMs - cohort.holdMinutes * 60 * 1000)).first();
}

// checkProgramCapture — shared server-side validation for callback and webhook. Order and payment are
// fetched from the Razorpay API by the caller; nothing here trusts the browser.
export function checkProgramCapture(order, payment, cohort = COHORT) {
  if (!order?.id || payment?.order_id !== order.id || !isProgramProductOrder(order)) return { ok: false, reason: "order_invalid" };
  if (payment.status !== "captured" || payment.amount !== order.amount || payment.currency !== "INR") return { ok: false, reason: "not_captured" };
  const notes = order.notes || {};
  if (!notes.enrollment_id) {
    const okLegacy = order.amount === PROGRAM.fullAmount || order.amount === PROGRAM.creditAmount;
    return okLegacy ? { ok: true, legacy: true } : { ok: false, reason: "order_invalid" };
  }
  const type = notes.payment_type;
  const couponApplied = notes.coupon_applied === "1";
  const amountOk =
    (type === TYPES.BOOKING && order.amount === cohort.bookingAmount) ||
    (type === TYPES.FULL && (order.amount === cohort.regularAmount || (couponApplied && order.amount === COUPON_AMOUNT))) ||
    (type === TYPES.BALANCE && order.amount > 0 && order.amount <= cohort.regularAmount);
  if (!/^enr_[A-Za-z0-9]{20}$/.test(notes.enrollment_id) || !amountOk) return { ok: false, reason: "order_invalid" };
  return { ok: true, legacy: false, type, enrollmentId: notes.enrollment_id, couponApplied };
}

// applyCapturedPayment — the ONE idempotent path for callback and webhook (design §4, §6).
// captureEventAt: top-level created_at (unix seconds) of a VERIFIED payment.captured webhook event, or
// null from the client callback. A coupon price is decided only from captureEventAt (Founder D2);
// payment.created_at is never used. Throws on D1 failure so the webhook can answer 5xx for a retry.
export async function applyCapturedPayment(env, { order, payment, via, captureEventAt = null }, opts = {}) {
  const db = env.NOTIFICATIONS_DB;
  if (!db) throw new Error("D1 unavailable");
  const cohort = opts.cohort || COHORT;
  const nowMs = opts.nowMs ?? Date.now();
  const now = iso(nowMs);
  const check = checkProgramCapture(order, payment, cohort);
  if (!check.ok) return { ok: false, reason: check.reason };
  if (check.legacy) return applyLegacyCapture(env, order, payment, opts);

  const { type, enrollmentId, couponApplied } = check;
  const before = await getEnrollment(db, enrollmentId);
  if (!before) throw new Error("enrolment missing for captured payment " + payment.id);

  let final = null, discount = 0, decide = false, couponLocked = false, couponLate = false;
  if (type !== TYPES.BALANCE) {
    if (!couponApplied) { final = cohort.regularAmount; decide = true; }
    else if (Number.isFinite(captureEventAt)) {
      couponLocked = captureEventAt * 1000 <= Date.parse(cohort.coupon.validUntilISO);
      couponLate = !couponLocked;
      final = couponLocked ? COUPON_AMOUNT : cohort.regularAmount;
      discount = couponLocked ? cohort.coupon.discount : 0;
      decide = true;
    }
  }
  const evt = Number.isFinite(captureEventAt) ? iso(captureEventAt * 1000) : null;
  const pid = payment.id;
  const notApplied = `EXISTS (SELECT 1 FROM program_payments WHERE razorpay_payment_id = ? AND applied = 0)`;
  const canReserve = `(seat_state = 'RESERVED' OR (seat_state = 'HOLD' AND hold_expires_at > ?) OR ${SEATS_TAKEN} < ?)`;

  const statements = [
    db.prepare(`INSERT OR IGNORE INTO program_payments (razorpay_payment_id, razorpay_order_id, enrollment_id, payment_type, amount,
                  currency, capture_event_at, applied, verified_via, verified_at) VALUES (?, ?, ?, ?, ?, 'INR', ?, 0, ?, ?)`)
      .bind(pid, order.id, enrollmentId, type, payment.amount, evt, via, now),
    db.prepare(`UPDATE program_payments SET capture_event_at = COALESCE(capture_event_at, ?) WHERE razorpay_payment_id = ?`).bind(evt, pid),
    db.prepare(`INSERT INTO program_audit (enrollment_id, actor, action, detail, at) SELECT ?, ?, 'payment_applied', ?, ? WHERE ${notApplied}`)
      .bind(enrollmentId, "system:" + via, `${type} ${payment.amount} ${pid}`, now, pid),
    db.prepare(`UPDATE program_students SET amount_paid = amount_paid + ?, updated_at = ?,
                  seat_state = CASE WHEN status IN ${CLOSED} THEN seat_state WHEN ${canReserve} THEN 'RESERVED' ELSE 'RELEASED' END,
                  flags = CASE WHEN status IN ${CLOSED} OR ${canReserve} OR flags LIKE '%,SEAT_CONFLICT,%' THEN flags ELSE flags || 'SEAT_CONFLICT,' END
                WHERE enrollment_id = ? AND ${notApplied}`)
      .bind(payment.amount, now,
        now, cohort.cohortId, enrollmentId, now, cohort.seats,
        now, cohort.cohortId, enrollmentId, now, cohort.seats,
        enrollmentId, pid)
  ];
  if (type !== TYPES.BALANCE) {
    statements.push(decide
      ? db.prepare(`UPDATE program_students SET final_amount = ?, discount_amount = ?, price_lock = 'LOCKED', updated_at = ?,
                      flags = CASE WHEN ? = 1 AND flags NOT LIKE '%,COUPON_EXPIRED_AT_CAPTURE,%' THEN flags || 'COUPON_EXPIRED_AT_CAPTURE,' ELSE flags END
                    WHERE enrollment_id = ? AND final_amount IS NULL`).bind(final, discount, now, couponLate ? 1 : 0, enrollmentId)
      : db.prepare(`UPDATE program_students SET price_lock = 'PENDING_CAPTURE_EVENT', updated_at = ? WHERE enrollment_id = ? AND final_amount IS NULL`)
        .bind(now, enrollmentId));
  }
  const lockIndex = type !== TYPES.BALANCE ? statements.length - 1 : -1;
  if (couponLocked) {
    statements.push(db.prepare(`INSERT OR IGNORE INTO coupon_usage (coupon_code, enrollment_id, email_key, discount_amount, used_at)
                                SELECT ?, enrollment_id, email_key, ?, ? FROM program_students WHERE enrollment_id = ? AND final_amount = ?`)
      .bind(cohort.coupon.code, cohort.coupon.discount, now, enrollmentId, COUPON_AMOUNT));
  }
  statements.push(
    db.prepare(`UPDATE program_students SET
                  status = CASE
                    WHEN status IN ${CLOSED} OR amount_paid <= 0 THEN status
                    WHEN final_amount IS NULL THEN CASE WHEN amount_paid >= ? THEN 'PENDING_VERIFICATION' ELSE 'SEAT_RESERVED_BALANCE_PENDING' END
                    WHEN amount_paid >= final_amount THEN 'ENROLLED_PAID'
                    WHEN balance_due_at < ? THEN 'PAYMENT_OVERDUE'
                    ELSE 'SEAT_RESERVED_BALANCE_PENDING' END,
                  seat_state = CASE WHEN status NOT IN ${CLOSED} AND final_amount IS NOT NULL AND amount_paid < final_amount AND balance_due_at < ?
                                    THEN 'RELEASED' ELSE seat_state END,
                  flags = CASE WHEN final_amount IS NOT NULL AND amount_paid > final_amount AND flags NOT LIKE '%,OVERPAID,%' THEN flags || 'OVERPAID,' ELSE flags END,
                  hold_expires_at = CASE WHEN amount_paid > 0 THEN NULL ELSE hold_expires_at END,
                  updated_at = ?
                WHERE enrollment_id = ?`).bind(COUPON_AMOUNT, now, now, now, enrollmentId),
    db.prepare(`UPDATE program_students SET flags = flags || 'DUPLICATE_BOOKING,'
                WHERE enrollment_id = ? AND ? = 'PROGRAM_BOOKING' AND flags NOT LIKE '%,DUPLICATE_BOOKING,%'
                  AND (SELECT COUNT(*) FROM program_payments WHERE enrollment_id = ? AND payment_type = 'PROGRAM_BOOKING') > 1`)
      .bind(enrollmentId, type, enrollmentId),
    db.prepare(`UPDATE program_payments SET applied = 1 WHERE razorpay_payment_id = ? AND applied = 0`).bind(pid)
  );

  const results = await db.batch(statements);
  const appliedNow = Boolean(results[3]?.meta?.changes);
  const lockedNow = lockIndex >= 0 && decide && Boolean(results[lockIndex]?.meta?.changes);
  const after = await getEnrollment(db, enrollmentId);

  const origin = opts.origin || DEFAULT_ORIGIN;
  const link = await resumeLink(env.ENROLLMENT_LINK_SECRET, origin, enrollmentId, after.token_version, nowMs).catch(() => "");
  try {
    await sendStateEmails(env, { before, after, appliedNow, lockedNow, type, payment, link, cohort, opts });
  } catch { /* email must never affect payment processing */ }
  return { ok: true, appliedNow, lockedNow, enrollment: after, link };
}

async function sendStateEmails(env, { before, after, appliedNow, lockedNow, type, payment, link, cohort, opts }) {
  const send = (m) => sendProgramEmail(env, m, opts.fetchImpl, opts.nowMs ?? Date.now());
  if (appliedNow && env.ADMIN_EMAIL) {
    const m = founderEmail(after, { payment_type: type, amount: payment.amount, razorpay_payment_id: payment.id });
    await send({ ...m, dedupeKey: "founder:" + payment.id, enrollmentId: after.enrollment_id, kind: "founder_payment", to: env.ADMIN_EMAIL });
  }
  if (appliedNow && type === TYPES.BOOKING) {
    await send({ ...bookingEmail(after, link, cohort), dedupeKey: "booking:" + payment.id, enrollmentId: after.enrollment_id, kind: "booking", to: after.email });
  }
  if (lockedNow && after.status !== "ENROLLED_PAID" && !(appliedNow && type === TYPES.BOOKING)) {
    await send({ ...priceLockedEmail(after, link), dedupeKey: "lock:" + after.enrollment_id, enrollmentId: after.enrollment_id, kind: "price_locked", to: after.email });
  }
  if (before.status !== "ENROLLED_PAID" && after.status === "ENROLLED_PAID") {
    await send({ ...enrolledEmail(after, link, cohort), dedupeKey: "enrolled:" + after.enrollment_id, enrollmentId: after.enrollment_id, kind: "enrolled", to: after.email });
  }
}

// Orders created by the pre-upgrade page (no enrollment_id note): record exactly as before into the
// legacy ledger, then import that one row into the new model (same logic as the admin backfill; the
// verified amount is preserved, no coupon deadline is re-applied). Import errors are left to the backfill.
async function applyLegacyCapture(env, order, payment, opts) {
  const inserted = await recordEnrollment(payment, order, env, opts.fetchImpl);
  try {
    const { importLegacyRow } = await import("./enrollment-admin.js");
    const n = order.notes || {};
    await importLegacyRow(env.NOTIFICATIONS_DB, {
      id: null, payment_id: payment.id, order_id: order.id, amount: payment.amount,
      credit_applied: n.credit_applied === "true" ? 1 : 0, customer_name: n.customer_name || "",
      customer_email: n.customer_email || "", customer_whatsapp: n.customer_whatsapp || ""
    }, { dryRun: false, actor: "system:legacy", nowMs: opts.nowMs });
  } catch { /* the admin backfill imports it later; nothing is lost (row is in program_enrollments) */ }
  return { ok: true, legacy: true, appliedNow: inserted };
}

// publicView — what a student (resume link) may see. No email or phone.
export function publicView(e, cohort = COHORT) {
  if (!e) return null;
  const locked = e.final_amount != null;
  return {
    firstName: String(e.student_name || "").split(" ")[0],
    status: e.status,
    pricePending: !locked && e.amount_paid > 0,
    finalAmount: locked ? e.final_amount : null,
    amountPaid: e.amount_paid,
    balance: locked ? Math.max(0, e.final_amount - e.amount_paid) : null,
    balanceDueAt: e.balance_due_at,
    seatConflict: hasFlag(e, "SEAT_CONFLICT"),
    scheduleLabel: cohort.scheduleLabel
  };
}

// enrollmentReport — admin view (design §9): KPIs, every enrolment with its payments and audit,
// exceptions, coupon use and backfill exceptions.
export async function enrollmentReport(db, nowMs = Date.now(), cohort = COHORT) {
  const base = { seats: cohort.seats, scheduleLabel: cohort.scheduleLabel, balanceDueAt: iso(balanceDueAt(cohort).getTime()), couponValidUntil: cohort.coupon.validUntilISO, bookingEnabled: cohort.bookingEnabled };
  if (!db) return { ...base, tableMissing: true };
  try { await sweepOverdue(db, nowMs, cohort); } catch { return { ...base, tableMissing: true }; }
  const now = iso(nowMs);
  const [students, payments, audit, coupons, exceptions, emails] = await Promise.all([
    db.prepare(`SELECT * FROM program_students WHERE cohort_id = ? ORDER BY created_at DESC`).bind(cohort.cohortId).all(),
    db.prepare(`SELECT * FROM program_payments ORDER BY verified_at`).all(),
    db.prepare(`SELECT * FROM program_audit ORDER BY at`).all(),
    db.prepare(`SELECT COUNT(*) AS n FROM coupon_usage WHERE coupon_code = ?`).bind(cohort.coupon.code).first(),
    db.prepare(`SELECT * FROM program_backfill_exceptions WHERE resolved_at IS NULL ORDER BY created_at`).all(),
    db.prepare(`SELECT dedupe_key, enrollment_id, kind, status, attempts, last_error, updated_at FROM program_email_log ORDER BY created_at`).all()
  ]);
  const byEnrollment = (rows) => (rows?.results || []).reduce((map, r) => ((map[r.enrollment_id] ||= []).push(r), map), {});
  const pay = byEnrollment(payments), aud = byEnrollment(audit), mail = byEnrollment(emails);
  const rows = (students?.results || []).map((e) => {
    const pricePendingTooLong = e.price_lock === "PENDING_CAPTURE_EVENT" && Date.parse(e.updated_at) < nowMs - PRICE_PENDING_ALERT_MS;
    const flags = String(e.flags || ",").split(",").filter(Boolean);
    if (pricePendingTooLong) flags.push("PRICE_PENDING_TOO_LONG");
    const activeHold = e.seat_state === "HOLD" && e.hold_expires_at > now;
    return {
      ...e, flags, activeHold,
      balance: e.final_amount != null ? Math.max(0, e.final_amount - e.amount_paid) : null,
      payments: pay[e.enrollment_id] || [], audit: aud[e.enrollment_id] || [], emails: mail[e.enrollment_id] || []
    };
  });
  const paidRows = rows.filter((r) => r.amount_paid > 0);
  // Money KPIs come from the payment ledger. Refund rows exist only after the Razorpay API showed the
  // refund as processed (admin "refunded" action), so a refund that is merely requested never lowers Net.
  const ledger = payments?.results || [];
  const captured = ledger.filter((p) => p.payment_type !== TYPES.REFUND);
  const refunds = ledger.filter((p) => p.payment_type === TYPES.REFUND);
  const sumPaise = (list) => list.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const grossPaise = sumPaise(captured), refundPaise = sumPaise(refunds);
  const studentPaidPaise = paidRows.reduce((sum, r) => sum + r.amount_paid, 0);
  const kpis = {
    seatsReserved: rows.filter((r) => r.seat_state === "RESERVED").length,
    activeHolds: rows.filter((r) => r.activeHold).length,
    fullyPaid: rows.filter((r) => r.status === "ENROLLED_PAID").length,
    seatReserved: rows.filter((r) => r.status === "SEAT_RESERVED_BALANCE_PENDING").length,
    pricePending: rows.filter((r) => r.price_lock === "PENDING_CAPTURE_EVENT").length,
    overdue: rows.filter((r) => r.status === "PAYMENT_OVERDUE").length,
    refundPending: rows.filter((r) => r.status === "REFUND_PENDING").length,
    collected: studentPaidPaise / 100, // unchanged legacy figure (sum of amount_paid); shown as a check, not as Net
    grossCollected: grossPaise / 100,
    refundsCompleted: refundPaise / 100,
    refundsCompletedCount: refunds.length,
    netCollected: (grossPaise - refundPaise) / 100,
    outstanding: rows.filter((r) => ["SEAT_RESERVED_BALANCE_PENDING", "PAYMENT_OVERDUE"].includes(r.status) && r.balance != null)
      .reduce((sum, r) => sum + r.balance, 0) / 100,
    couponUsed: Number(coupons?.n || 0),
    exceptions: rows.filter((r) => r.flags.some((f) => ["SEAT_CONFLICT", "OVERPAID", "DUPLICATE_BOOKING", "PRICE_PENDING_TOO_LONG", "COUPON_EXPIRED_AT_CAPTURE"].includes(f))).length
      + (exceptions?.results || []).length
  };
  kpis.seatsLeft = Math.max(0, cohort.seats - kpis.seatsReserved - kpis.activeHolds);
  const money = {
    capturedPayments: captured.length, grossCollected: kpis.grossCollected,
    verifiedRefunds: refunds.length, refundsCompleted: kpis.refundsCompleted,
    netCollected: kpis.netCollected, refundPendingEnrolments: kpis.refundPending,
    studentAmountPaidTotal: kpis.collected,
    // Every captured payment adds to some student's amount_paid, and refunds never lower it,
    // so these two must match; a mismatch is shown in the admin panel as a reconciliation problem.
    grossMatchesStudentTotals: grossPaise === studentPaidPaise
  };
  return { ...base, tableMissing: false, kpis, money, rows, backfillExceptions: exceptions?.results || [] };
}
