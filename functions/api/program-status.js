import { getEnrollment, publicView, sweepOverdue } from "../lib/enrollment.js";
import { verifyResumeToken, isEnrollmentId } from "../lib/resume-token.js";

// POST { e: <enrollment_id>, t: <token> } — the student's own enrolment through the signed resume link.
// POST (not GET with a query string) so the token never appears in request/CDN logs; the page reads it
// from the URL fragment. Returns only first name, fee, paid, balance, due date and status (no email or
// phone). A wrong, expired or revoked token gets the same 404 as an unknown id. Missing secret = 503.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Request origin not allowed." }, 403);
  if (!env.ENROLLMENT_LINK_SECRET || !env.NOTIFICATIONS_DB) return json({ error: "Enrolment links are not configured yet." }, 503);
  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const enrollmentId = String(data?.e || "");
  const token = String(data?.t || "");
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
