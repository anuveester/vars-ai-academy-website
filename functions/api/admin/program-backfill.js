import { adminFromRequest } from "../../lib/admins.js";
import { runBackfill } from "../../lib/enrollment-admin.js";

// POST { mode: "dry-run" } → report only (no writes).
// POST { mode: "import", confirm: "IMPORT" } → imports legacy full payments as ENROLLED_PAID (verified
// amount preserved), records every exception and import in the audit log. Re-runnable: the same payment
// id is never imported twice. Admin-authenticated.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  const actor = await adminFromRequest(request, env);
  if (!actor) return json({ error: "Unauthorised." }, 401);
  if (!env.NOTIFICATIONS_DB) return json({ error: "Database is not configured." }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const mode = body?.mode || "dry-run";
  if (mode !== "dry-run" && mode !== "import") return json({ error: "mode must be dry-run or import." }, 400);
  if (mode === "import" && body.confirm !== "IMPORT") return json({ error: "Run a dry-run first, then confirm the import." }, 400);
  try {
    const result = await runBackfill(env, { dryRun: mode === "dry-run", actor });
    return json(result, result.ok ? 200 : 409);
  } catch {
    return json({ error: "Backfill failed; already-imported rows stay imported and the run can be repeated." }, 503);
  }
}
