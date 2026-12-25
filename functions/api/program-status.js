import { getEnrollment, publicView, sweepOverdue } from "../lib/enrollment.js";
import { verifyResumeToken, isEnrollmentId } from "../lib/resume-token.js";

// GET ?e=<enrollment_id>&t=<token> — the student's own enrolment through the signed resume link.
// Returns only first name, fee, paid, balance, due date and status (no email/phone). A wrong, expired or
// revoked token gets the same 404 as an unknown id. Missing secret = fail closed (503).

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  if (!env.ENROLLMENT_LINK_SECRET || !env.NOTIFICATIONS_DB) return json({ error: "Enrolment links are not configured yet." }, 503);
  const url = new URL(request.url);
  const enrollmentId = url.searchParams.get("e") || "";
  const token = url.searchParams.get("t") || "";
  const notFound = () => json({ error: "This link is not valid or has expired. Use \"Lost your link?\" on the program page." }, 404);
  if (!isEnrollmentId(enrollmentId)) return notFound();
  const nowMs = Date.now();
  try {
    await sweepOverdue(env.NOTIFICATIONS_DB, nowMs);
    const e = await getEnrollment(env.NOTIFICATIONS_DB, enrollmentId);
    if (!e || !(await verifyResumeToken(env.ENROLLMENT_LINK_SECRET, enrollmentId, token, e.token_version, nowMs))) return notFound();
    return json({ ok: true, enrollment: publicView(e) });
  } catch {
    return json({ error: "Could not load your enrolment. Please try again." }, 503);
  }
}
