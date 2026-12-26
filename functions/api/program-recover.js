import { sha256Hex } from "../lib/admin-auth.js";
import { findLiveByEmail, emailKey, DEFAULT_ORIGIN } from "../lib/enrollment.js";
import { resumeLink } from "../lib/resume-token.js";
import { sendProgramEmail, recoveryEmail } from "../lib/program-email.js";

// POST { email } — "Lost your link?". Always the same answer (no way to learn whether an email is
// enrolled). If a paid enrolment exists, a fresh resume link goes ONLY to the email stored on it.
// Rate limit: 3 per email and 20 per IP per hour. Missing secret = fail closed (503).

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const GENERIC = "If an enrolment exists for this email, we have sent your private link to it. Please check your inbox (and spam folder).";
const HOUR = 3600 * 1000;

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Request origin not allowed." }, 403);
  if (!env.ENROLLMENT_LINK_SECRET || !env.NOTIFICATIONS_DB) return json({ error: "Enrolment links are not configured yet." }, 503);
  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const key = emailKey(data.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key) || key.length > 120) return json({ error: "Please enter a valid email." }, 400);

  const db = env.NOTIFICATIONS_DB;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const hourAgo = new Date(nowMs - HOUR).toISOString();
  const emailBucket = "email:" + (await sha256Hex(key));
  const ipBucket = "ip:" + (request.headers.get("CF-Connecting-IP") || "unknown");
  try {
    await db.prepare(`DELETE FROM program_recover_attempts WHERE at < ?`).bind(new Date(nowMs - 24 * HOUR).toISOString()).run();
    const counts = await db.prepare(
      `SELECT SUM(CASE WHEN key = ? THEN 1 ELSE 0 END) AS byEmail, SUM(CASE WHEN key = ? THEN 1 ELSE 0 END) AS byIp
         FROM program_recover_attempts WHERE at > ?`
    ).bind(emailBucket, ipBucket, hourAgo).first();
    if (Number(counts?.byEmail || 0) >= 3 || Number(counts?.byIp || 0) >= 20) {
      return json({ error: "Too many requests. Please try again in an hour, or contact us." }, 429);
    }
    await db.batch([
      db.prepare(`INSERT INTO program_recover_attempts (key, at) VALUES (?, ?)`).bind(emailBucket, now),
      db.prepare(`INSERT INTO program_recover_attempts (key, at) VALUES (?, ?)`).bind(ipBucket, now)
    ]);

    const e = await findLiveByEmail(db, key);
    if (e && e.amount_paid > 0) {
      const link = await resumeLink(env.ENROLLMENT_LINK_SECRET, new URL(request.url).origin || DEFAULT_ORIGIN, e.enrollment_id, e.token_version, nowMs);
      await sendProgramEmail(env, {
        ...recoveryEmail(e, link), dedupeKey: `recover:${e.enrollment_id}:${Math.floor(nowMs / 600000)}`,
        enrollmentId: e.enrollment_id, kind: "recover", to: e.email
      }, undefined, nowMs);
      await db.prepare(`INSERT INTO program_audit (enrollment_id, actor, action, detail, at) VALUES (?, 'student', 'recover_requested', '', ?)`)
        .bind(e.enrollment_id, now).run();
    }
  } catch {
    return json({ error: "Could not process the request right now. Please try again." }, 503);
  }
  return json({ ok: true, message: GENERIC });
}
