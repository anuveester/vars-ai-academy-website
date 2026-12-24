import { sha256Hex, safeEqual, signSession } from "../../lib/admin-auth.js";
import { isAdminEmail } from "../../lib/admins.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

const MAX_ATTEMPTS = 5;

export async function onRequestPost({ request, env }) {
  if (!env.NOTIFICATIONS_DB || !env.ADMIN_EMAIL || !env.ADMIN_SESSION_SECRET) {
    return json({ error: "Admin login is not configured yet." }, 503);
  }

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const email = String(data.email || "").trim().toLowerCase();
  const code = String(data.code || "").trim();

  if (!(await isAdminEmail(env, email)) || !/^[0-9]{6}$/.test(code)) {
    return json({ error: "Incorrect code." }, 400);
  }

  const db = env.NOTIFICATIONS_DB;
  const row = await db.prepare(
    `SELECT code_hash, expires_at, attempts FROM admin_otp WHERE email = ?`
  ).bind(email).first();

  if (!row) return json({ error: "Please request a new code." }, 400);
  if (row.attempts >= MAX_ATTEMPTS) return json({ error: "Too many attempts. Please request a new code." }, 429);
  if (Date.now() > row.expires_at) return json({ error: "That code has expired. Please request a new one." }, 400);

  const givenHash = await sha256Hex(code);
  if (!safeEqual(givenHash, row.code_hash)) {
    await db.prepare(`UPDATE admin_otp SET attempts = attempts + 1 WHERE email = ?`).bind(email).run();
    return json({ error: "Incorrect code." }, 400);
  }

  // Code used — delete it so it can't be replayed.
  await db.prepare(`DELETE FROM admin_otp WHERE email = ?`).bind(email).run();

  const token = await signSession(email, env.ADMIN_SESSION_SECRET);
  return json({ token });
}
