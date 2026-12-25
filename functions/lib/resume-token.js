// Signed resume link for a Builder Program enrolment (design §7). The link carries no personal data:
//   /program#e=<enrollment_id>&t=v<version>.<expiry unix seconds>.<signature>
// signature = first 32 hex of HMAC-SHA256(ENROLLMENT_LINK_SECRET, "resume|<id>|<version>|<expiry>").
// Expiry: 30 days from issue. Revocation: bump program_students.token_version (old links stop working).
// Missing secret = fail closed (no token is ever issued or accepted).
import { hmacSha256Hex, safeEqual } from "./admin-auth.js";

export const RESUME_TTL_SECONDS = 30 * 24 * 3600;
const ID_RE = /^enr_[A-Za-z0-9]{20}$/;
const TOKEN_RE = /^v([0-9]{1,6})\.([0-9]{9,11})\.([a-f0-9]{32})$/;

async function signature(secret, enrollmentId, version, expiry) {
  return (await hmacSha256Hex(secret, `resume|${enrollmentId}|${version}|${expiry}`)).slice(0, 32);
}

export async function issueResumeToken(secret, enrollmentId, version, nowMs = Date.now()) {
  if (!secret || !ID_RE.test(enrollmentId)) return "";
  const expiry = Math.floor(nowMs / 1000) + RESUME_TTL_SECONDS;
  return `v${version}.${expiry}.${await signature(secret, enrollmentId, version, expiry)}`;
}

export async function resumeLink(secret, origin, enrollmentId, version, nowMs = Date.now()) {
  const token = await issueResumeToken(secret, enrollmentId, version, nowMs);
  // Fragment (#), not query (?): browsers never send the fragment to any server, so the token stays out of
  // request logs, CDN logs and Referer headers. The page reads it from location.hash and POSTs it.
  return token ? `${origin}/program#e=${encodeURIComponent(enrollmentId)}&t=${encodeURIComponent(token)}` : "";
}

// verifyResumeToken — true only for a well-formed, unexpired token signed with the current secret for
// this enrolment's current token_version. Constant-time signature comparison.
export async function verifyResumeToken(secret, enrollmentId, token, currentVersion, nowMs = Date.now()) {
  if (!secret || !ID_RE.test(String(enrollmentId || ""))) return false;
  const match = TOKEN_RE.exec(String(token || ""));
  if (!match) return false;
  const [, version, expiry, given] = match;
  const expected = await signature(secret, enrollmentId, version, expiry);
  const signatureOk = safeEqual(given, expected);
  return signatureOk && Number(version) === Number(currentVersion) && Number(expiry) * 1000 > nowMs;
}

export const isEnrollmentId = (value) => ID_RE.test(String(value || ""));
