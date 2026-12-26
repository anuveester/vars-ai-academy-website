// Builder Program emails through Resend from the verified varsaiacademy.com domain (design §7).
// Reliability (Founder, 25 Dec): one program_email_log row per dedupe_key, and a send happens only after
// an atomic claim with a 2-minute lease:
//   pending/failed --claim--> sending --(provider_requested_at written)--> provider call
//     2xx           → sent      (never sent again)
//     HTTP error    → failed    (provider answered "no": retryable, up to 3 attempts)
//     no response   → unknown   (the request may have reached Resend: NOT resent automatically; admin reviews)
//   expired lease, provider_requested_at NULL     → back to pending (crash before the call: safe retry)
//   expired lease, provider_requested_at NOT NULL → unknown (crash after the call: outcome unknown)
// Every attempt and outcome is written to program_audit. The Resend Idempotency-Key header carries the
// dedupe key, so an admin-approved retry of an "unknown" email can also be deduplicated by Resend.
// An email failure never throws to the caller (payments must not depend on email).

const SENDER = "VARS AI Academy <enroll@varsaiacademy.com>";
export const MAX_ATTEMPTS = 3;
export const LEASE_MS = 2 * 60 * 1000;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const rupees = (paise) => "₹" + (Number(paise || 0) / 100).toLocaleString("en-IN");
const IST = { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" };
export const istLabel = (iso) => new Date(iso).toLocaleString("en-IN", IST) + " IST";
const iso = (ms) => new Date(ms).toISOString();
const auditEmail = (db, key, action, detail, now) =>
  db.prepare(`INSERT INTO program_audit (enrollment_id, actor, action, detail, at)
              SELECT enrollment_id, 'system:email', ?, ?, ? FROM program_email_log WHERE dedupe_key = ?`)
    .bind(action, `${key} ${detail}`.slice(0, 500), now, key);

// recoverStuckEmails — expired leases: never-requested → pending (safe); requested → unknown (review).
export async function recoverStuckEmails(db, nowMs = Date.now(), dedupeKey = null) {
  const now = iso(nowMs), cutoff = iso(nowMs - LEASE_MS);
  const only = dedupeKey ? " AND dedupe_key = ?" : "";
  const args = dedupeKey ? [cutoff, dedupeKey] : [cutoff];
  await db.batch([
    db.prepare(`INSERT INTO program_audit (enrollment_id, actor, action, detail, at)
                SELECT enrollment_id, 'system:email', 'email_requeued', dedupe_key || ' lease expired before provider call', ?
                  FROM program_email_log WHERE status = 'sending' AND claimed_at < ? AND provider_requested_at IS NULL${only}`).bind(now, ...args),
    db.prepare(`UPDATE program_email_log SET status = 'pending', claimed_at = NULL, last_error = 'lease expired before provider call', updated_at = ?
                 WHERE status = 'sending' AND claimed_at < ? AND provider_requested_at IS NULL${only}`).bind(now, ...args),
    db.prepare(`INSERT INTO program_audit (enrollment_id, actor, action, detail, at)
                SELECT enrollment_id, 'system:email', 'email_unknown', dedupe_key || ' lease expired after provider call: outcome unknown', ?
                  FROM program_email_log WHERE status = 'sending' AND claimed_at < ? AND provider_requested_at IS NOT NULL${only}`).bind(now, ...args),
    db.prepare(`UPDATE program_email_log SET status = 'unknown', last_error = 'lease expired after provider call: outcome unknown', updated_at = ?
                 WHERE status = 'sending' AND claimed_at < ? AND provider_requested_at IS NOT NULL${only}`).bind(now, ...args)
  ]);
}

// sendProgramEmail({dedupeKey, enrollmentId, kind, to, subject, html})
//   → "sent" | "skipped" | "failed" | "unknown" | "unavailable"
// opts.hooks (tests only) can throw to simulate a crash after the claim or after the provider call.
export async function sendProgramEmail(env, message, fetchImpl = (...args) => fetch(...args), nowMs = Date.now(), { hooks = {} } = {}) {
  const db = env.NOTIFICATIONS_DB;
  if (!db || !env.RESEND_API_KEY || !message?.to) return "unavailable";
  const key = message.dedupeKey;
  const now = iso(nowMs);
  try {
    await db.prepare(
      `INSERT OR IGNORE INTO program_email_log (dedupe_key, enrollment_id, kind, recipient, status, attempts, payload, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pending', 0, ?, ?, ?)`
    ).bind(key, message.enrollmentId || null, message.kind, message.to, JSON.stringify({ subject: message.subject, html: message.html }), now, now).run();
    await recoverStuckEmails(db, nowMs, key);
    const claim = await db.prepare(
      `UPDATE program_email_log SET status = 'sending', attempts = attempts + 1, claimed_at = ?, provider_requested_at = NULL, updated_at = ?
        WHERE dedupe_key = ? AND status IN ('pending','failed') AND attempts < ?`
    ).bind(now, now, key, MAX_ATTEMPTS).run();
    if (!claim?.meta?.changes) return "skipped";
  } catch {
    return "failed";
  }
  if (hooks.afterClaim) await hooks.afterClaim();
  let stored;
  try {
    await db.prepare(`UPDATE program_email_log SET provider_requested_at = ? WHERE dedupe_key = ? AND status = 'sending'`).bind(now, key).run();
    stored = await db.prepare(`SELECT recipient, payload, provider_key FROM program_email_log WHERE dedupe_key = ?`).bind(key).first();
  } catch {
    return "failed"; // lease expires → back to pending (provider never called)
  }
  // Resend idempotency (Founder-verified 25 Dec): the same Idempotency-Key must carry the SAME payload, and
  // keys are kept 24 hours. Every attempt therefore sends the payload stored on the first attempt, never a
  // rebuilt one, with the row's current provider key.
  const payload = JSON.parse(stored?.payload || "{}");
  const providerKey = (stored?.provider_key || key).slice(0, 256);

  let status, providerId = null, detail;
  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json", "Idempotency-Key": providerKey },
      body: JSON.stringify({ from: SENDER, to: [stored?.recipient || message.to], subject: payload.subject ?? message.subject, html: payload.html ?? message.html })
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok) { status = "sent"; providerId = data.id || null; detail = "sent " + (providerId || ""); }
    else { status = "failed"; detail = "HTTP " + response.status + " " + String(data.message || "").slice(0, 200); }
  } catch (err) {
    status = "unknown";
    detail = "no response: " + String(err?.message || err).slice(0, 200);
  }
  if (hooks.afterProvider) await hooks.afterProvider();
  try {
    await db.batch([
      db.prepare(`UPDATE program_email_log SET status = ?, provider_message_id = COALESCE(?, provider_message_id), last_error = ?, claimed_at = NULL, updated_at = ?
                   WHERE dedupe_key = ?`).bind(status, providerId, status === "sent" ? null : detail, iso(nowMs), key),
      auditEmail(db, key, "email_attempt", detail, iso(nowMs))
    ]);
  } catch { /* row stays 'sending'; when its lease expires, recovery marks it 'unknown' (the provider was called) */ }
  return status;
}

// Resend keeps an Idempotency-Key for 24 hours. The window is counted conservatively from the row's
// created_at (the key cannot have been used before that) with a 1-hour safety margin.
export const IDEMPOTENCY_WINDOW_MS = 23 * 3600 * 1000;

// retryEmailByAdmin — explicit admin decision for a failed/unknown email: one more attempt with the stored
// payload. "failed" (the provider said no) and "unknown" within the window reuse the same key, so Resend
// deduplicates. "unknown" past the window cannot be deduplicated: it needs confirmChecked (the admin checked
// Resend → Emails for this recipient and it was not delivered) and then goes out under a new, audited key.
export async function retryEmailByAdmin(env, dedupeKey, actor, fetchImpl = (...args) => fetch(...args), nowMs = Date.now(), { confirmChecked = false } = {}) {
  const db = env.NOTIFICATIONS_DB;
  const row = await db.prepare(`SELECT * FROM program_email_log WHERE dedupe_key = ?`).bind(dedupeKey).first();
  if (!row) return { ok: false, status: 404, error: "Email not found." };
  if (!["failed", "unknown"].includes(row.status)) return { ok: false, status: 409, error: "Only a failed or unknown email can be retried." };
  const pastWindow = nowMs - Date.parse(row.created_at) > IDEMPOTENCY_WINDOW_MS;
  if (row.status === "unknown" && pastWindow && !confirmChecked) {
    return { ok: false, status: 409, needsReview: true, error: "More than 24 hours have passed, so Resend can no longer deduplicate this email. Check Resend → Emails for this recipient first; retry only if it was not delivered." };
  }
  const payload = JSON.parse(row.payload || "{}");
  const newKey = row.status === "unknown" && pastWindow ? `${dedupeKey}:after24h:${nowMs}` : null;
  await db.batch([
    db.prepare(`UPDATE program_email_log SET status = 'pending', attempts = ?, provider_key = COALESCE(?, provider_key), updated_at = ? WHERE dedupe_key = ?`)
      .bind(MAX_ATTEMPTS - 1, newKey, iso(nowMs), dedupeKey),
    db.prepare(`INSERT INTO program_audit (enrollment_id, actor, action, detail, at) VALUES (?, ?, ?, ?, ?)`)
      .bind(row.enrollment_id, actor, newKey ? "email_retry_after_window_confirmed" : "email_retry_approved",
        `${dedupeKey} was ${row.status}${newKey ? "; admin confirmed Resend shows it was not delivered; new key " + newKey : ""}`, iso(nowMs))
  ]);
  const status = await sendProgramEmail(env, { dedupeKey, enrollmentId: row.enrollment_id, kind: row.kind, to: row.recipient, subject: payload.subject, html: payload.html }, fetchImpl, nowMs);
  return { ok: true, emailStatus: status };
}

// processEmailOutbox — recovery sweep (run on admin reads): requeue expired leases, then retry a few
// pending/failed emails whose content is stored. Never touches 'unknown' (admin decides).
export async function processEmailOutbox(env, nowMs = Date.now(), limit = 5, fetchImpl = (...args) => fetch(...args)) {
  const db = env.NOTIFICATIONS_DB;
  if (!db || !env.RESEND_API_KEY) return 0;
  await recoverStuckEmails(db, nowMs);
  const due = (await db.prepare(
    `SELECT * FROM program_email_log WHERE status IN ('pending','failed') AND attempts < ? AND payload IS NOT NULL AND updated_at < ?
      ORDER BY updated_at LIMIT ?`
  ).bind(MAX_ATTEMPTS, iso(nowMs - 60 * 1000), limit).all())?.results || [];
  for (const row of due) {
    const payload = JSON.parse(row.payload || "{}");
    await sendProgramEmail(env, { dedupeKey: row.dedupe_key, enrollmentId: row.enrollment_id, kind: row.kind, to: row.recipient, subject: payload.subject, html: payload.html }, fetchImpl, nowMs);
  }
  return due.length;
}

const wrap = (body) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#151a33;max-width:560px">${body}
<p style="color:#5b6478;font-size:13px">VARS AI Academy · Questions: urbanlootventures@gmail.com or +91 6393539579</p></div>`;
const button = (href, label) => href
  ? `<p><a href="${esc(href)}" style="display:inline-block;background:#5b34e0;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:700">${esc(label)}</a></p><p style="font-size:12px;color:#5b6478">Keep this email: the button is your private link to your enrolment (valid 30 days; you can get a fresh one any time from the program page → "Lost your link?").</p>`
  : `<p>Your private enrolment link will follow shortly.</p>`;

export function bookingEmail(e, link, cohort) {
  const priceKnown = e.final_amount != null;
  const fee = priceKnown
    ? `<p>Total program fee: <b>${rupees(e.final_amount)}</b><br>Paid now: <b>${rupees(e.amount_paid)}</b><br>Balance: <b>${rupees(e.final_amount - e.amount_paid)}</b>, due by <b>${esc(istLabel(e.balance_due_at))}</b></p>`
    : `<p>Paid now: <b>${rupees(e.amount_paid)}</b>. Your final fee (webinar price) is being confirmed; we will email you the balance in a few minutes.</p>`;
  return {
    subject: "Your seat is reserved: VARS AI Builder Program",
    html: wrap(`<p>Hi ${esc(e.student_name)},</p><p><b>Your seat is reserved</b> in the VARS AI Builder Program (${esc(cohort.scheduleLabel)}).</p>${fee}${button(link, "Pay remaining balance")}`)
  };
}

export function priceLockedEmail(e, link) {
  return {
    subject: "Your Builder Program fee is confirmed",
    html: wrap(`<p>Hi ${esc(e.student_name)},</p><p>Your program fee is confirmed at <b>${rupees(e.final_amount)}</b>. Paid: <b>${rupees(e.amount_paid)}</b>. Balance: <b>${rupees(Math.max(0, e.final_amount - e.amount_paid))}</b>, due by <b>${esc(istLabel(e.balance_due_at))}</b>.</p>${button(link, "View my enrolment")}`)
  };
}

export function enrolledEmail(e, link, cohort) {
  return {
    subject: "Your enrolment is confirmed: VARS AI Builder Program",
    html: wrap(`<p>Hi ${esc(e.student_name)},</p><p><b>Your enrolment is confirmed.</b> Total paid: <b>${rupees(e.amount_paid)}</b>.</p><p>Schedule: ${esc(cohort.scheduleLabel)}. The Zoom link and the program WhatsApp group invite reach you before the first session.</p>${button(link, "View my enrolment")}`)
  };
}

export function recoveryEmail(e, link) {
  return {
    subject: "Your VARS AI Builder Program link",
    html: wrap(`<p>Hi ${esc(e.student_name)},</p><p>Here is a fresh private link to your Builder Program enrolment. If you did not ask for it, you can ignore this email.</p>${button(link, "Open my enrolment")}`)
  };
}

export function founderEmail(e, payment) {
  return {
    subject: `Builder Program ${payment.payment_type.replace("PROGRAM_", "").toLowerCase()}: ${e.student_name} (${rupees(payment.amount)})`,
    html: wrap(`<p>${esc(payment.payment_type)} captured.</p><p>Name: ${esc(e.student_name)}<br>Email: ${esc(e.email)}<br>WhatsApp: ${esc(e.whatsapp)}<br>Amount: ${rupees(payment.amount)}<br>Status: ${esc(e.status)}<br>Payment ID: ${esc(payment.razorpay_payment_id)}<br>Enrolment: ${esc(e.enrollment_id)}</p>`)
  };
}
