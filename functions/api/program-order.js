import { COHORT, PROGRAM, quote } from "../lib/program.js";
import { TYPES, normalizeStudent, holdSeat, recordOrder, seatsLeft, sweepOverdue, getEnrollment, openBalanceOrder } from "../lib/enrollment.js";
import { verifyResumeToken, isEnrollmentId, resumeLink } from "../lib/resume-token.js";
import { sha256Hex } from "../lib/admin-auth.js";
import { sendProgramEmail, recoveryEmail } from "../lib/program-email.js";

// One generic answer when a checkout cannot start for these details (never says whether the email is enrolled).
export const GENERIC_NOT_STARTED = "We could not start a new checkout with these details. If you have enrolled before, " +
  "your private link is in your email; you can also use \"Lost your link?\" below. Otherwise please contact us.";

async function quietRecovery(env, db, enrollment, nowMs, origin) {
  if (!env.ENROLLMENT_LINK_SECRET || !(enrollment.amount_paid > 0)) return;
  const emailBucket = "email:" + (await sha256Hex(enrollment.email_key));
  const recent = await db.prepare(`SELECT COUNT(*) AS n FROM program_recover_attempts WHERE key = ? AND at > ?`)
    .bind(emailBucket, new Date(nowMs - 3600 * 1000).toISOString()).first();
  if (Number(recent?.n || 0) >= 3) return;
  await db.prepare(`INSERT INTO program_recover_attempts (key, at) VALUES (?, ?)`).bind(emailBucket, new Date(nowMs).toISOString()).run();
  const link = await resumeLink(env.ENROLLMENT_LINK_SECRET, origin, enrollment.enrollment_id, enrollment.token_version, nowMs);
  await sendProgramEmail(env, {
    ...recoveryEmail(enrollment, link), dedupeKey: `recover:${enrollment.enrollment_id}:${Math.floor(nowMs / 600000)}`,
    enrollmentId: enrollment.enrollment_id, kind: "recover", to: enrollment.email
  }, undefined, nowMs);
}

// POST — creates a Razorpay order for the Builder Program (design: docs/PROGRAM_ENROLLMENT_DESIGN.md).
//   { quoteOnly: true, code? }                          → price preview + seats left (no order)
//   { type: "booking" | "full", name, email, whatsapp, code? } → 15-min server seat hold, then the order
//   { type: "balance", enrollmentId, token }            → order for the server-computed outstanding balance
// Missing type = "full" (the pre-upgrade page). The browser never decides an amount.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function createRazorpayOrder(env, amount, notes) {
  const receipt = "varsprog_" + crypto.randomUUID().replace(/-/g, "").slice(0, 22);
  let response;
  try {
    response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET),
        "content-type": "application/json"
      },
      body: JSON.stringify({ amount, currency: "INR", receipt, notes: { product: PROGRAM.product, program_start: PROGRAM.startLabel, ...notes } })
    });
  } catch {
    return { error: json({ error: "Razorpay could not be reached. Please try again." }, 502) };
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) return { error: json({ error: "Unable to create a payment order. Please retry or contact VARS AI." }, 502) };
  return { order: result };
}

async function balanceOrder(data, env, db, nowMs) {
  if (!env.ENROLLMENT_LINK_SECRET) return json({ error: "Balance payment link is not configured yet. Please contact VARS AI." }, 503);
  const enrollmentId = String(data.enrollmentId || "");
  if (!isEnrollmentId(enrollmentId)) return json({ error: "This link is not valid. Use \"Lost your link?\" on the program page." }, 404);
  await sweepOverdue(db, nowMs);
  const e = await getEnrollment(db, enrollmentId);
  if (!e || !(await verifyResumeToken(env.ENROLLMENT_LINK_SECRET, enrollmentId, data.token, e.token_version, nowMs))) {
    return json({ error: "This link is not valid or has expired. Use \"Lost your link?\" on the program page." }, 404);
  }
  if (e.status === "PAYMENT_OVERDUE") return json({ error: "The balance deadline has passed. Please contact us for a refund or a next-batch transfer." }, 409);
  if (e.status === "ENROLLED_PAID") return json({ error: "Your fee is fully paid. Nothing more is due." }, 409);
  if (e.status !== "SEAT_RESERVED_BALANCE_PENDING") return json({ error: "No balance can be paid for this enrolment right now. Please contact us." }, 409);
  if (e.price_lock !== "LOCKED" || e.final_amount == null) return json({ error: "Your fee confirmation is still in progress. Please try again in a few minutes." }, 409);
  if (nowMs > Date.parse(e.balance_due_at)) return json({ error: "The balance deadline has passed. Please contact us." }, 409);
  const due = e.final_amount - e.amount_paid;
  if (due <= 0) return json({ error: "Nothing is due." }, 409);

  const open = await openBalanceOrder(db, enrollmentId, due, nowMs);
  if (open) return json({ orderId: open.order_id, amount: due, currency: "INR", keyId: env.RAZORPAY_KEY_ID, enrollmentId, type: "balance" });
  const created = await createRazorpayOrder(env, due, {
    enrollment_id: enrollmentId, payment_type: TYPES.BALANCE, coupon_applied: "0",
    customer_name: e.student_name, customer_email: e.email, customer_whatsapp: e.whatsapp
  });
  if (created.error) return created.error;
  await recordOrder(db, { orderId: created.order.id, enrollmentId, paymentType: TYPES.BALANCE, amount: due, couponApplied: false }, nowMs).catch(() => {});
  return json({ orderId: created.order.id, amount: created.order.amount, currency: created.order.currency, keyId: env.RAZORPAY_KEY_ID, enrollmentId, type: "balance" });
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Request origin not allowed." }, 403);
  }

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const db = env.NOTIFICATIONS_DB;
  const nowMs = Date.now();

  const price = quote(data.code);
  if (data.quoteOnly) {
    let left = null;
    try { if (db) left = await seatsLeft(db, nowMs); } catch { left = null; }
    return json({
      amount: price.amount, creditApplied: price.creditApplied, codeError: price.codeError || "",
      bookingEnabled: COHORT.bookingEnabled, bookingAmount: COHORT.bookingAmount,
      balanceAfterBooking: price.amount - COHORT.bookingAmount, seatsLeft: left
    });
  }

  const type = data.type || "full";
  if (!["booking", "full", "balance"].includes(type)) return json({ error: "Invalid payment option." }, 400);
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json({ error: "Online payment is not configured yet. Please try again later." }, 503);
  }
  if (type === "balance") {
    if (!db) return json({ error: "Enrolment system is not configured yet." }, 503);
    try { return await balanceOrder(data, env, db, nowMs); } catch { return json({ error: "Could not prepare the balance payment. Please try again." }, 503); }
  }

  const student = normalizeStudent(data);
  if (!student) return json({ error: "Please enter a valid name, email and WhatsApp number." }, 400);
  if (data.code && price.codeError) {
    return json({ error: price.codeError + " Remove the code to pay the full fee." }, 400);
  }
  if (type === "booking" && !COHORT.bookingEnabled) return json({ error: "Seat booking is not open. Please pay the full fee." }, 400);
  if (!db) return json({ error: "Enrolment system is not configured yet. Please try again later." }, 503);

  // Rate limit checkout starts per IP (also slows email probing): 30 per hour.
  const ipKey = "order-ip:" + (request.headers.get("CF-Connecting-IP") || "unknown");
  try {
    const recent = await db.prepare(`SELECT COUNT(*) AS n FROM program_recover_attempts WHERE key = ? AND at > ?`)
      .bind(ipKey, new Date(nowMs - 3600 * 1000).toISOString()).first();
    if (Number(recent?.n || 0) >= 30) return json({ error: "Too many attempts. Please try again in an hour, or contact us." }, 429);
    await db.prepare(`INSERT INTO program_recover_attempts (key, at) VALUES (?, ?)`).bind(ipKey, new Date(nowMs).toISOString()).run();
  } catch {
    return json({ error: "Could not reserve a seat right now. Please try again." }, 503);
  }

  let held;
  try {
    held = await holdSeat(db, student, String(data.code || "").trim().toUpperCase().slice(0, 20), nowMs);
  } catch {
    return json({ error: "Could not reserve a seat right now. Please try again." }, 503);
  }
  if (held.error === "full") return json({ error: `All ${COHORT.seats} seats are taken.`, seatsFull: true }, 409);
  if (held.error === "exists") {
    // Never confirm or deny an existing enrolment (Founder, 25 Dec). The genuine student gets a fresh link at the
    // email stored on the enrolment, under the same limits as "Lost your link?" (3 per email per hour).
    await quietRecovery(env, db, held.enrollment, nowMs, new URL(request.url).origin).catch(() => {});
    return json({ error: GENERIC_NOT_STARTED, notStarted: true }, 409);
  }

  const enrollmentId = held.enrollment.enrollment_id;
  const amount = type === "booking" ? COHORT.bookingAmount : price.amount;
  const paymentType = type === "booking" ? TYPES.BOOKING : TYPES.FULL;
  const created = await createRazorpayOrder(env, amount, {
    enrollment_id: enrollmentId, payment_type: paymentType, coupon_applied: price.creditApplied ? "1" : "0",
    customer_name: student.name, customer_email: student.email, customer_whatsapp: student.whatsapp,
    credit_applied: String(price.creditApplied)
  });
  if (created.error) return created.error;
  await recordOrder(db, { orderId: created.order.id, enrollmentId, paymentType, amount, couponApplied: price.creditApplied }, nowMs).catch(() => {});
  return json({
    orderId: created.order.id, amount: created.order.amount, currency: created.order.currency, keyId: env.RAZORPAY_KEY_ID,
    enrollmentId, type, holdExpiresAt: held.enrollment.hold_expires_at
  });
}
