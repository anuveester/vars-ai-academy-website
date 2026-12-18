// Shared crypto helpers for the email-OTP admin login (request-otp.js, verify-otp.js,
// and the Bearer-token check in api/admin/event-config.js). No sessions are stored
// server-side — the "session" is a signed, time-limited token the client holds.

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return bytesToHex(digest);
}

export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return bytesToHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

export function generateOtpCode() {
  const bytes = crypto.getRandomValues(new Uint32Array(1))[0];
  return String(100000 + (bytes % 900000)); // 6 digits, 100000-999999
}

const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

// signSession — issued once the OTP is verified. The client sends this back as
// `Authorization: Bearer <token>` on every /api/admin/* call afterwards.
export async function signSession(email, secret) {
  const payload = JSON.stringify({ email: email.toLowerCase(), exp: Date.now() + SESSION_TTL_MS });
  const encoded = btoa(payload);
  const signature = await hmacSha256Hex(secret, encoded);
  return encoded + "." + signature;
}

// verifySession — returns true only if the signature matches, the token hasn't expired,
// and the email inside it is the one admin address this site recognises.
export async function verifySession(token, secret, expectedEmail) {
  if (typeof token !== "string" || !token.includes(".")) return false;
  const [encoded, signature] = token.split(".");
  const expectedSignature = await hmacSha256Hex(secret, encoded);
  if (!safeEqual(signature, expectedSignature)) return false;

  let payload;
  try { payload = JSON.parse(atob(encoded)); } catch { return false; }
  if (!payload.exp || Date.now() > payload.exp) return false;
  return payload.email === expectedEmail.toLowerCase();
}
