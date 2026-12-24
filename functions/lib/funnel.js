// Anonymous funnel counters: page_view -> book_click -> form_start -> pay_tap -> pay_click.
// popup_view / popup_submit = the website lead popup was shown / submitted (2026-12-24).
// pay_tap = Pay pressed (even if the browser then stops an incomplete form); pay_click = form submitted.
// Each browser tab session counts once per step (script.js keeps that in sessionStorage),
// so the numbers read as "how many visitors reached this step".

export const FUNNEL_STEPS = ["page_view", "popup_view", "popup_submit", "book_click", "form_start", "pay_tap", "pay_click"];

export function istDay(now = Date.now()) {
  return new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export async function countStep(db, step, now = Date.now()) {
  if (!FUNNEL_STEPS.includes(step)) return false;
  await db.prepare(
    `INSERT INTO funnel_counts (day, step, count) VALUES (?, ?, 1)
     ON CONFLICT(day, step) DO UPDATE SET count = count + 1`
  ).bind(istDay(now), step).run();
  return true;
}

export async function funnelByDay(db, days = 7, now = Date.now()) {
  const since = istDay(now - (days - 1) * 86400000);
  const { results } = await db.prepare(
    `SELECT day, step, count FROM funnel_counts WHERE day >= ? ORDER BY day DESC`
  ).bind(since).all();
  const byDay = new Map();
  for (const row of results || []) {
    if (!byDay.has(row.day)) byDay.set(row.day, Object.fromEntries(FUNNEL_STEPS.map((s) => [s, 0])));
    if (FUNNEL_STEPS.includes(row.step)) byDay.get(row.day)[row.step] = Number(row.count) || 0;
  }
  return [...byDay.entries()].map(([day, counts]) => ({ day, ...counts }));
}
