// Admin-only operations on Builder Program enrolments: legacy backfill (dry-run first, explicit import),
// support notes, refund marking (Razorpay refund id verified), SEAT_CONFLICT resolution, resume links.
// Every change writes program_audit. There is deliberately no "mark paid" and no price override.
import { COHORT, PROGRAM, balanceDueAt } from "./program.js";
import { TYPES, LIVE_STATUSES, getEnrollment, findLiveByEmail, emailKey, hasFlag, DEFAULT_ORIGIN } from "./enrollment.js";
import { resumeLink } from "./resume-token.js";
import { sendProgramEmail, enrolledEmail, bookingEmail, retryEmailByAdmin } from "./program-email.js";

const iso = (ms) => new Date(ms).toISOString();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const audit = (db, enrollmentId, actor, action, detail, now) =>
  db.prepare(`INSERT INTO program_audit (enrollment_id, actor, action, detail, at) VALUES (?, ?, ?, ?, ?)`)
    .bind(enrollmentId, actor, action, String(detail || "").slice(0, 500), now);

// importLegacyRow — one row of the legacy program_enrollments ledger (full payment through the old page).
// The verified amount is preserved as the final fee (₹2,999 or ₹2,500): the coupon deadline is NOT re-applied
// and no balance is created (Founder condition 1). Same payment id = never imported twice.
// → { result: "imported" | "already" | "exception", reason?, seatConflict? }
export async function importLegacyRow(db, row, { dryRun = true, actor = "admin", nowMs = Date.now(), takenSeats = null, cohort = COHORT } = {}) {
  const now = iso(nowMs);
  const already = await db.prepare(`SELECT 1 AS x FROM program_payments WHERE razorpay_payment_id = ?`).bind(row.payment_id).first();
  if (already) return { result: "already" };

  const amount = Number(row.amount);
  let reason = null;
  if (amount !== PROGRAM.fullAmount && amount !== PROGRAM.creditAmount) reason = "AMOUNT_UNKNOWN";
  else if (!EMAIL_RE.test(emailKey(row.customer_email))) reason = "NO_EMAIL";
  else if (await findLiveByEmail(db, emailKey(row.customer_email), cohort)) reason = "DUPLICATE_EMAIL";
  if (reason) {
    if (!dryRun) {
      const detail = `${row.customer_name || ""} ${amount} order ${row.order_id || ""}`.trim();
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO program_backfill_exceptions (legacy_id, payment_id, reason, detail, created_at) VALUES (?, ?, ?, ?, ?)`)
          .bind(row.id ?? null, row.payment_id, reason, detail, now),
        audit(db, null, actor, "backfill_exception", `${reason} ${row.payment_id}`, now)
      ]);
    }
    return { result: "exception", reason };
  }

  let reserved = takenSeats;
  if (reserved == null) {
    const r = await db.prepare(`SELECT COUNT(*) AS n FROM program_students WHERE cohort_id = ? AND seat_state = 'RESERVED'`).bind(cohort.cohortId).first();
    reserved = Number(r?.n || 0);
  }
  const seatConflict = reserved >= cohort.seats;
  if (dryRun) return { result: "imported", seatConflict };

  const { newEnrollmentId } = await import("./enrollment.js");
  const id = newEnrollmentId();
  const flags = "," + "BACKFILLED," + (seatConflict ? "SEAT_CONFLICT," : "");
  const statements = [
    db.prepare(`INSERT INTO program_students (enrollment_id, program_id, cohort_id, student_name, email, email_key, whatsapp, regular_amount,
                  coupon_requested, final_amount, discount_amount, price_lock, amount_paid, status, seat_state, hold_expires_at, balance_due_at,
                  flags, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'LOCKED', ?, 'ENROLLED_PAID', ?, NULL, ?, ?, ?, ?)`)
      .bind(id, cohort.programId, cohort.cohortId, row.customer_name || "", emailKey(row.customer_email), emailKey(row.customer_email),
        row.customer_whatsapp || "", PROGRAM.fullAmount, row.credit_applied ? cohort.coupon.code : "", amount, PROGRAM.fullAmount - amount,
        amount, seatConflict ? "RELEASED" : "RESERVED", iso(balanceDueAt(cohort).getTime()), flags, now, now),
    db.prepare(`INSERT INTO program_payments (razorpay_payment_id, razorpay_order_id, enrollment_id, payment_type, amount, currency,
                  capture_event_at, applied, verified_via, verified_at) VALUES (?, ?, ?, ?, ?, 'INR', NULL, 1, 'backfill', ?)`)
      .bind(row.payment_id, row.order_id || "", id, TYPES.FULL, amount, now),
    audit(db, id, actor, "backfill_import", `legacy ${row.payment_id} ${amount}${seatConflict ? " SEAT_CONFLICT" : ""}`, now)
  ];
  if (amount === PROGRAM.creditAmount) {
    statements.push(db.prepare(`INSERT OR IGNORE INTO coupon_usage (coupon_code, enrollment_id, email_key, discount_amount, used_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(cohort.coupon.code, id, emailKey(row.customer_email), cohort.coupon.discount, now));
  }
  if (seatConflict) {
    statements.push(db.prepare(`INSERT OR IGNORE INTO program_backfill_exceptions (legacy_id, payment_id, reason, detail, created_at) VALUES (?, ?, 'SEAT_CONFLICT', ?, ?)`)
      .bind(row.id ?? null, row.payment_id, `imported as ${id}; seats were already full`, now));
  }
  await db.batch(statements);
  return { result: "imported", seatConflict, enrollmentId: id };
}

// runBackfill — admin endpoint logic. dryRun (default) writes nothing and reports what would happen;
// import requires dryRun:false (the endpoint also requires confirm:"IMPORT"). Re-runnable.
export async function runBackfill(env, { dryRun = true, actor = "admin", nowMs = Date.now() } = {}) {
  const db = env.NOTIFICATIONS_DB;
  let legacy;
  try {
    legacy = (await db.prepare(`SELECT * FROM program_enrollments ORDER BY created_at, id`).all())?.results || [];
  } catch {
    return { ok: false, error: "Legacy table program_enrollments not found (migration 0005)." };
  }
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM program_students WHERE cohort_id = ? AND seat_state = 'RESERVED'`).bind(COHORT.cohortId).first();
  let taken = Number(r?.n || 0);
  const counts = { scanned: legacy.length, imported: 0, alreadyImported: 0, exceptions: { AMOUNT_UNKNOWN: 0, NO_EMAIL: 0, DUPLICATE_EMAIL: 0, SEAT_CONFLICT: 0 } };
  const items = [];
  const seenEmails = new Set();
  for (const row of legacy) {
    let outcome;
    if (dryRun && seenEmails.has(emailKey(row.customer_email)) && EMAIL_RE.test(emailKey(row.customer_email))) {
      outcome = { result: "exception", reason: "DUPLICATE_EMAIL" }; // two legacy rows, same email (dry-run simulation)
    } else {
      outcome = await importLegacyRow(db, row, { dryRun, actor, nowMs, takenSeats: taken });
    }
    if (outcome.result === "already") counts.alreadyImported++;
    if (outcome.result === "exception") counts.exceptions[outcome.reason]++;
    if (outcome.result === "imported") {
      counts.imported++;
      seenEmails.add(emailKey(row.customer_email));
      if (outcome.seatConflict) counts.exceptions.SEAT_CONFLICT++; else taken++;
    }
    items.push({ paymentId: row.payment_id, name: row.customer_name || "", amount: Number(row.amount) / 100, ...outcome });
  }
  if (!dryRun) {
    await audit(db, null, actor, "backfill_run", JSON.stringify(counts), iso(nowMs)).run();
  }
  // Reconciliation: legacy ledger vs what the new model holds. The Founder compares legacyPayments and
  // legacyAmount with Razorpay Dashboard → Payments (captured, product note "VARS AI Builder Program").
  const legacyTotals = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM program_enrollments`).first();
  const legacyInNew = await db.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM program_payments WHERE razorpay_payment_id IN (SELECT payment_id FROM program_enrollments)`
  ).first();
  const newTotals = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM program_payments WHERE payment_type <> ?`).bind(TYPES.REFUND).first();
  const openExceptions = await db.prepare(`SELECT COUNT(*) AS n FROM program_backfill_exceptions WHERE resolved_at IS NULL`).first();
  const reconciliation = {
    legacyPayments: Number(legacyTotals?.n || 0),
    legacyAmount: Number(legacyTotals?.total || 0) / 100,
    legacyAlreadyInNewModel: Number(legacyInNew?.n || 0),
    legacyAmountInNewModel: Number(legacyInNew?.total || 0) / 100,
    wouldImportNow: dryRun ? counts.imported : 0,
    exceptionsThisRun: Object.values(counts.exceptions).reduce((a, b) => a + b, 0),
    openExceptions: Number(openExceptions?.n || 0),
    newModelCapturedPayments: Number(newTotals?.n || 0),
    newModelCapturedAmount: Number(newTotals?.total || 0) / 100,
    balanced: Number(legacyTotals?.n || 0) === Number(legacyInNew?.n || 0) + (dryRun ? counts.imported : 0) + counts.exceptions.AMOUNT_UNKNOWN + counts.exceptions.NO_EMAIL + counts.exceptions.DUPLICATE_EMAIL
  };
  return { ok: true, dryRun, counts, reconciliation, items };
}

async function fetchRefund(env, refundId, fetchImpl) {
  const res = await fetchImpl("https://api.razorpay.com/v1/refunds/" + encodeURIComponent(refundId), {
    headers: { authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET) }
  });
  return res.ok ? res.json() : null;
}

// adminAction — POST /api/admin/program-action. Returns { ok, ... } or { ok:false, error, status }.
export async function adminAction(env, actor, body, { nowMs = Date.now(), fetchImpl = (...a) => fetch(...a), origin = DEFAULT_ORIGIN } = {}) {
  const db = env.NOTIFICATIONS_DB;
  const now = iso(nowMs);
  const e = await getEnrollment(db, String(body?.enrollmentId || ""));
  if (!e) return { ok: false, status: 404, error: "Enrolment not found." };
  const id = e.enrollment_id;
  const action = String(body?.action || "");

  if (action === "note") {
    const note = String(body.note || "").trim().slice(0, 1000);
    await db.batch([
      db.prepare(`UPDATE program_students SET support_note = ?, updated_at = ? WHERE enrollment_id = ?`).bind(note, now, id),
      audit(db, id, actor, "note", note, now)
    ]);
    return { ok: true };
  }

  if (action === "resume_link") {
    if (!env.ENROLLMENT_LINK_SECRET) return { ok: false, status: 503, error: "ENROLLMENT_LINK_SECRET is not configured." };
    await audit(db, id, actor, "resume_link_copied", "", now).run();
    return { ok: true, link: await resumeLink(env.ENROLLMENT_LINK_SECRET, origin, id, e.token_version, nowMs) };
  }

  if (action === "revoke_links") {
    await db.batch([
      db.prepare(`UPDATE program_students SET token_version = token_version + 1, updated_at = ? WHERE enrollment_id = ?`).bind(now, id),
      audit(db, id, actor, "resume_links_revoked", `version ${e.token_version} -> ${e.token_version + 1}`, now)
    ]);
    return { ok: true };
  }

  if (action === "resend_email") {
    if (!env.ENROLLMENT_LINK_SECRET) return { ok: false, status: 503, error: "ENROLLMENT_LINK_SECRET is not configured." };
    const link = await resumeLink(env.ENROLLMENT_LINK_SECRET, origin, id, e.token_version, nowMs);
    const m = e.status === "ENROLLED_PAID" ? enrolledEmail(e, link, COHORT) : bookingEmail(e, link, COHORT);
    // Deliberate re-send: its own dedupe key per 10 minutes, so a double click still sends once.
    const status = await sendProgramEmail(env, { ...m, dedupeKey: `resend:${id}:${Math.floor(nowMs / 600000)}`, enrollmentId: id, kind: "resend", to: e.email }, fetchImpl, nowMs);
    await audit(db, id, actor, "email_resent", status, now).run();
    return { ok: true, emailStatus: status };
  }

  if (action === "email_retry") {
    const key = String(body.dedupeKey || "");
    const owned = await db.prepare(`SELECT 1 AS x FROM program_email_log WHERE dedupe_key = ? AND enrollment_id = ?`).bind(key, id).first();
    if (!owned) return { ok: false, status: 404, error: "Email not found for this enrolment." };
    return retryEmailByAdmin(env, key, actor, fetchImpl, nowMs, { confirmChecked: body.confirmChecked === true });
  }

  if (action === "refund_requested") {
    if (!["PENDING_VERIFICATION", "SEAT_RESERVED_BALANCE_PENDING", "PAYMENT_OVERDUE", "ENROLLED_PAID"].includes(e.status) || e.amount_paid <= 0) {
      return { ok: false, status: 409, error: "Refund can be requested only for an enrolment with a captured payment." };
    }
    await db.batch([
      db.prepare(`UPDATE program_students SET status = 'REFUND_PENDING', seat_state = 'RELEASED', updated_at = ? WHERE enrollment_id = ?`).bind(now, id),
      audit(db, id, actor, "refund_requested", String(body.reason || "").slice(0, 300), now)
    ]);
    return { ok: true };
  }

  if (action === "refunded") {
    const refundId = String(body.refundId || "").trim();
    if (!/^rfnd_[A-Za-z0-9]+$/.test(refundId)) return { ok: false, status: 400, error: "Enter the Razorpay refund id (rfnd_…)." };
    const paid = (await db.prepare(`SELECT razorpay_payment_id FROM program_payments WHERE enrollment_id = ? AND payment_type <> ?`).bind(id, TYPES.REFUND).all())?.results || [];
    let refund;
    try { refund = await fetchRefund(env, refundId, fetchImpl); } catch { refund = null; }
    if (!refund || refund.id !== refundId || !paid.some((p) => p.razorpay_payment_id === refund.payment_id) || refund.status !== "processed") {
      return { ok: false, status: 409, error: "Razorpay does not show this refund as processed for this student's payment." };
    }
    const closes = e.status === "REFUND_PENDING";
    const statements = [
      db.prepare(`INSERT OR IGNORE INTO program_payments (razorpay_payment_id, razorpay_order_id, enrollment_id, payment_type, amount, currency,
                    capture_event_at, applied, verified_via, verified_at) VALUES (?, ?, ?, ?, ?, 'INR', NULL, 1, 'admin_refund', ?)`)
        .bind(refundId, refund.payment_id, id, TYPES.REFUND, Number(refund.amount || 0), now),
      audit(db, id, actor, "refund_verified", `${refundId} ${refund.amount} for ${refund.payment_id}`, now)
    ];
    if (closes) statements.push(db.prepare(`UPDATE program_students SET status = 'REFUNDED', updated_at = ? WHERE enrollment_id = ?`).bind(now, id));
    else if (hasFlag(e, "OVERPAID")) statements.push(db.prepare(`UPDATE program_students SET flags = REPLACE(flags, ',OVERPAID,', ','), updated_at = ? WHERE enrollment_id = ?`).bind(now, id));
    await db.batch(statements);
    return { ok: true, status: closes ? "REFUNDED" : e.status };
  }

  if (action === "resolve_conflict") {
    if (!hasFlag(e, "SEAT_CONFLICT")) return { ok: false, status: 409, error: "This enrolment has no seat conflict." };
    const resolution = String(body.resolution || "");
    const clear = `flags = REPLACE(flags, ',SEAT_CONFLICT,', ',')`;
    let sql, detail;
    if (resolution === "extra_seat") { sql = `UPDATE program_students SET seat_state = 'RESERVED', ${clear}, updated_at = ? WHERE enrollment_id = ?`; detail = "extra seat allowed: capacity above " + COHORT.seats; }
    else if (resolution === "refund") { sql = `UPDATE program_students SET status = 'REFUND_PENDING', seat_state = 'RELEASED', ${clear}, updated_at = ? WHERE enrollment_id = ?`; detail = "refund chosen"; }
    else if (resolution === "transfer") { sql = `UPDATE program_students SET status = 'CANCELLED', seat_state = 'RELEASED', ${clear}, updated_at = ? WHERE enrollment_id = ?`; detail = "moved to next batch"; }
    else return { ok: false, status: 400, error: "Choose extra_seat, refund or transfer." };
    await db.batch([db.prepare(sql).bind(now, id), audit(db, id, actor, "seat_conflict_resolved", detail + (body.note ? " — " + String(body.note).slice(0, 200) : ""), now)]);
    return { ok: true };
  }

  if (action === "transfer") {
    if (e.status !== "PAYMENT_OVERDUE") return { ok: false, status: 409, error: "Transfer is for overdue enrolments." };
    await db.batch([
      db.prepare(`UPDATE program_students SET status = 'CANCELLED', seat_state = 'RELEASED', updated_at = ? WHERE enrollment_id = ?`).bind(now, id),
      audit(db, id, actor, "transferred_next_batch", String(body.note || "").slice(0, 300), now)
    ]);
    return { ok: true };
  }

  return { ok: false, status: 400, error: "Unknown action." };
}

export { LIVE_STATUSES };
