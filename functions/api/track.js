import { countStep } from "../lib/funnel.js";

// POST { step } from the landing page. Always 204, so tracking can never break the page.
export async function onRequestPost({ request, env }) {
  try {
    const data = await request.json();
    if (env.NOTIFICATIONS_DB) await countStep(env.NOTIFICATIONS_DB, String(data.step || ""));
  } catch {
    // bad body, table missing or D1 error: ignore
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
