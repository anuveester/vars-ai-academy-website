// Builder Program emails through Resend from the verified varsaiacademy.com domain (design §7).
// Durable idempotency: one program_email_log row per dedupe_key. A send is attempted only after
// atomically claiming the row (status pending/failed → sending, attempts < 3); a row already 'sent'
// is never sent again, so retries, double callbacks and webhooks cannot duplicate an email.
// An email failure never throws to the caller (payments must not depend on email).

const SENDER = "VARS AI Academy <enroll@varsaiacademy.com>";
const MAX_ATTEMPTS = 3;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const rupees = (paise) => "₹" + (Number(paise || 0) / 100).toLocaleString("en-IN");
const IST = { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" };
export const istLabel = (iso) => new Date(iso).toLocaleString("en-IN", IST) + " IST";

// sendProgramEmail({dedupeKey, enrollmentId, kind, to, subject, html}) → "sent" | "skipped" | "failed" | "unavailable"
export async function sendProgramEmail(env, message, fetchImpl = (...args) => fetch(...args), nowMs = Date.now()) {
  const db = env.NOTIFICATIONS_DB;
  if (!db || !env.RESEND_API_KEY || !message?.to) return "unavailable";
  const now = new Date(nowMs).toISOString();
  try {
    await db.prepare(
      `INSERT OR IGNORE INTO program_email_log (dedupe_key, enrollment_id, kind, recipient, status, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)`
    ).bind(message.dedupeKey, message.enrollmentId || null, message.kind, message.to, now, now).run();
    const claim = await db.prepare(
      `UPDATE program_email_log SET status = 'sending', attempts = attempts + 1, updated_at = ?
        WHERE dedupe_key = ? AND status IN ('pending','failed') AND attempts < ?`
    ).bind(now, message.dedupeKey, MAX_ATTEMPTS).run();
    if (!claim?.meta?.changes) return "skipped";
  } catch {
    return "failed";
  }

  let status = "failed", providerId = null, error = "";
  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ from: SENDER, to: [message.to], subject: message.subject, html: message.html })
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok) { status = "sent"; providerId = data.id || null; } else { error = String(data.message || response.status).slice(0, 300); }
  } catch (err) {
    error = String(err?.message || err).slice(0, 300);
  }
  try {
    await db.prepare(
      `UPDATE program_email_log SET status = ?, provider_message_id = COALESCE(?, provider_message_id), last_error = ?, updated_at = ?
        WHERE dedupe_key = ?`
    ).bind(status, providerId, error || null, new Date(nowMs).toISOString(), message.dedupeKey).run();
  } catch { /* the send already happened or failed; the row stays 'sending' and is visible to admin */ }
  return status;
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
