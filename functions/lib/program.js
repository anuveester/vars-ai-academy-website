// VARS AI Builder Program (pricing: docs/SALES_SCRIPTS.md). Single source for the price,
// the webinar-credit code and the schedule shown on program.html and charged by Razorpay.
// The credit code is only ever checked here on the server — it is never sent to the browser.

// COHORT is the single source of truth for the January 2027 batch: amounts, coupon, seats, hold,
// first session and the balance deadline (design: docs/PROGRAM_ENROLLMENT_DESIGN.md §1).
export const COHORT = {
  programId: "builder",
  cohortId: "2027-01",
  product: "VARS AI Builder Program",
  regularAmount: 299900,       // paise, ₹2,999
  bookingAmount: 49900,        // paise, ₹499 seat booking (part of the fee, not extra)
  coupon: { code: "WEBINAR01499", discount: 49900, validUntilISO: "2026-12-29T11:00:00+05:30" },
  seats: 20,
  holdMinutes: 15,
  firstSessionISO: "2027-01-06T20:00:00+05:30",
  balanceDueHoursBefore: 24,   // => 5 January 2027, 8:00 PM IST
  bookingEnabled: true,        // kill-switch: false = full payment only
  startLabel: "Week of Monday, 4 January 2027",
  scheduleLabel: "Wednesday & Saturday, 8:00 PM IST · 8 live sessions (6 – 30 January 2027)"
};

export const balanceDueAt = (cohort = COHORT) =>
  new Date(Date.parse(cohort.firstSessionISO) - cohort.balanceDueHoursBefore * 3600 * 1000);

// Legacy shape used by the existing full-payment code, derived from COHORT (no second copy of values).
export const PROGRAM = {
  product: COHORT.product,
  fullAmount: COHORT.regularAmount,
  creditAmount: COHORT.regularAmount - COHORT.coupon.discount, // ₹2,500 webinar attendee price
  creditCode: COHORT.coupon.code,          // announced live in the 27 Dec webinar only
  creditDeadlineISO: COHORT.coupon.validUntilISO,
  startLabel: COHORT.startLabel,
  scheduleLabel: COHORT.scheduleLabel,
  seats: COHORT.seats
};

// quote — the amount to charge for an optional code at a given moment. Unknown or expired
// codes are reported back so the page can say why the price stayed at ₹2,999.
export function quote(code, now = new Date()) {
  const entered = String(code || "").trim().toUpperCase();
  if (!entered) return { amount: PROGRAM.fullAmount, creditApplied: false };
  if (entered !== PROGRAM.creditCode) {
    return { amount: PROGRAM.fullAmount, creditApplied: false, codeError: "This code is not valid." };
  }
  if (now.getTime() > Date.parse(PROGRAM.creditDeadlineISO)) {
    return { amount: PROGRAM.fullAmount, creditApplied: false, codeError: "This code expired on 29 December, 11:00 AM IST." };
  }
  return { amount: PROGRAM.creditAmount, creditApplied: true };
}

// isProgramOrder — the amount/product guard both verify and webhook use (works on an order or a payment).
export function isProgramOrder(order) {
  return order?.notes?.product === PROGRAM.product && order.currency === "INR" &&
    (order.amount === PROGRAM.fullAmount || order.amount === PROGRAM.creditAmount);
}

// isProgramProductOrder — any Builder Program order (booking, full or balance, new or legacy):
// the product note is set by the server when it creates the Razorpay order; amounts are checked
// per payment type in lib/enrollment.js.
export function isProgramProductOrder(order) {
  return order?.notes?.product === PROGRAM.product && order.currency === "INR" && Number(order.amount) > 0;
}

// recordEnrollment — idempotent (payment_id is UNIQUE): the client callback and the
// Razorpay webhook may both call this for the same payment; only the first inserts and
// only the first emails the Founder. Returns true when this call created the row.
export async function recordEnrollment(payment, order, env, fetchImpl = (...args) => fetch(...args)) {
  const db = env.NOTIFICATIONS_DB;
  if (!db) return false;
  const notes = order.notes || {};
  let inserted = false;
  try {
    const result = await db.prepare(
      `INSERT OR IGNORE INTO program_enrollments
         (payment_id, order_id, amount, credit_applied, customer_name, customer_email, customer_whatsapp)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(payment.id, order.id, payment.amount, notes.credit_applied === "true" ? 1 : 0,
      notes.customer_name || "", notes.customer_email || "", notes.customer_whatsapp || "").run();
    inserted = Boolean(result?.meta?.changes);
  } catch {
    return false; // table missing or D1 error; the payment itself is still verified
  }

  if (inserted && env.RESEND_API_KEY && env.ADMIN_EMAIL) {
    await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({
        from: "VARS AI Academy <onboarding@resend.dev>",
        to: [env.ADMIN_EMAIL],
        subject: "New Builder Program enrolment: " + (notes.customer_name || "unknown"),
        text: [
          "A Builder Program payment was verified.",
          "",
          "Name: " + (notes.customer_name || ""),
          "Email: " + (notes.customer_email || ""),
          "WhatsApp: " + (notes.customer_whatsapp || ""),
          "Amount: ₹" + (payment.amount / 100) + (notes.credit_applied === "true" ? " (webinar code applied)" : ""),
          "Payment ID: " + payment.id,
          "",
          "Next: add them to the program WhatsApp group and share the session link."
        ].join("\n")
      })
    }).catch(() => {});
  }
  return inserted;
}

// programReport — what the admin Builder Program panel shows: every enrolment (newest first),
// seats left and revenue. tableMissing = migration 0005 was never run in this D1 database.
export async function programReport(db) {
  const base = { seats: PROGRAM.seats, scheduleLabel: PROGRAM.scheduleLabel, creditDeadlineISO: PROGRAM.creditDeadlineISO };
  if (!db) return { ...base, tableMissing: true, rows: [], enrolled: 0, seatsLeft: PROGRAM.seats, revenue: 0, withCode: 0 };
  let rows;
  try {
    const result = await db.prepare(
      `SELECT payment_id, amount, credit_applied, customer_name, customer_email, customer_whatsapp, created_at
         FROM program_enrollments ORDER BY created_at DESC`
    ).all();
    rows = result?.results || [];
  } catch {
    return { ...base, tableMissing: true, rows: [], enrolled: 0, seatsLeft: PROGRAM.seats, revenue: 0, withCode: 0 };
  }
  const revenue = rows.reduce((sum, r) => sum + Number(r.amount || 0), 0) / 100;
  return {
    ...base,
    tableMissing: false,
    rows,
    enrolled: rows.length,
    seatsLeft: Math.max(0, PROGRAM.seats - rows.length),
    revenue,
    withCode: rows.filter((r) => Number(r.credit_applied) === 1).length
  };
}
