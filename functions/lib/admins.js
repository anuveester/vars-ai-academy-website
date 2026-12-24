// Several admin emails (Founder, 24 Dec 2026). The owner is ADMIN_EMAIL (env, cannot be removed);
// extra admins live in D1 admin_users and are added/removed from /admin.
import { verifySession } from "./admin-auth.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalizeEmail = (value) => String(value || "").trim().toLowerCase();

export async function listExtraAdmins(db) {
  if (!db) return [];
  try {
    const { results } = await db.prepare(`SELECT email, added_by, added_at FROM admin_users ORDER BY added_at`).all();
    return results || [];
  } catch {
    return []; // table not created yet
  }
}

export async function isAdminEmail(env, email) {
  const e = normalizeEmail(email);
  if (!e) return false;
  if (env.ADMIN_EMAIL && e === normalizeEmail(env.ADMIN_EMAIL)) return true;
  return (await listExtraAdmins(env.NOTIFICATIONS_DB)).some((a) => a.email === e);
}

// The signed-in email if the token is valid, unexpired and belongs to a current admin.
export async function adminFromToken(token, env) {
  if (!env.ADMIN_SESSION_SECRET || typeof token !== "string" || !token.includes(".")) return null;
  let email;
  try { email = normalizeEmail(JSON.parse(atob(token.split(".")[0])).email); } catch { return null; }
  if (!(await verifySession(token, env.ADMIN_SESSION_SECRET, email))) return null;
  return (await isAdminEmail(env, email)) ? email : null;
}

export async function adminFromRequest(request, env) {
  const header = request.headers.get("Authorization") || "";
  return adminFromToken(header.startsWith("Bearer ") ? header.slice(7) : "", env);
}

export async function addAdmin(db, email, addedBy, now = Date.now()) {
  const e = normalizeEmail(email);
  if (!EMAIL_RE.test(e) || e.length > 120) return { ok: false, error: "Sahi email likhiye." };
  await db.prepare(`INSERT INTO admin_users (email, added_by, added_at) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING`)
    .bind(e, normalizeEmail(addedBy), new Date(now).toISOString()).run();
  return { ok: true };
}

export async function removeAdmin(db, email) {
  await db.prepare(`DELETE FROM admin_users WHERE email = ?`).bind(normalizeEmail(email)).run();
  return { ok: true };
}
