import { sha256Hex, generateOtpCode } from "../../lib/admin-auth.js";
import { isAdminEmail } from "../../lib/admins.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

const COOLDOWN_MS = 60 * 1000; // one request per minute per email
const OTP_TTL_MS = 10 * 60 * 1000; // code valid for 10 minutes

async function sendOtpEmail(email, code, env) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: "Bearer " + env.RESEND_API_KEY,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      from: "VARS AI Academy <onboarding@resend.dev>",
      to: [email],
      subject: "Your VARS AI Academy admin login code",
      html: "<p>Your admin login code is:</p><p style=\"font-size:28px;font-weight:700;letter-spacing:4px\">" +
        code + "</p><p>It expires in 10 minutes. If you did not request this, ignore this email.</p>"
    })
  });
  return response.ok;
}

export async function onRequestPost({ request, env }) {
  if (!env.NOTIFICATIONS_DB || !env.ADMIN_EMAIL || !env.RESEND_API_KEY) {
    return json({ error: "Admin login is not configured yet." }, 503);
  }

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const email = String(data.email || "").trim().toLowerCase();
  const isAdmin = await isAdminEmail(env, email);

  // The Founder chose (2026-12-22) to tell a wrong email plainly, accepting that this reveals
  // whether an address is the admin one; the OTP, cooldown and attempt limit still guard login.
  const genericResponse = { sent: true };

  if (!isAdmin) return json({ error: "You are not authorized to access this page." }, 403);

  const db = env.NOTIFICATIONS_DB;
  const existing = await db.prepare(`SELECT last_sent_at FROM admin_otp WHERE email = ?`).bind(email).first();
  if (existing && Date.now() - existing.last_sent_at < COOLDOWN_MS) {
    return json(genericResponse); // still within cooldown — don't send another
  }

  const code = generateOtpCode();
  const codeHash = await sha256Hex(code);
  const now = Date.now();

  await db.prepare(
    `INSERT INTO admin_otp (email, code_hash, expires_at, attempts, last_sent_at) VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at,
       attempts = 0, last_sent_at = excluded.last_sent_at`
  ).bind(email, codeHash, now + OTP_TTL_MS, now).run();

  const emailSent = await sendOtpEmail(email, code, env).catch(() => false);
  if (!emailSent) return json({ error: "Could not send the code. Please try again." }, 502);

  return json(genericResponse);
}
