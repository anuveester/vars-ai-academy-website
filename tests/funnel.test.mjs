import test from "node:test";
import assert from "node:assert/strict";
import { countStep, funnelByDay, istDay } from "../functions/lib/funnel.js";
import { onRequestPost as track } from "../functions/api/track.js";
import { onRequestPost as requestOtp } from "../functions/api/admin/request-otp.js";

// In-memory stand-in for the funnel_counts table (upsert + range select only).
function fakeFunnelDb() {
  const counts = new Map(); // "day|step" -> count
  return {
    _counts: counts,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              const key = args[0] + "|" + args[1];
              counts.set(key, (counts.get(key) || 0) + 1);
              return { success: true };
            },
            async all() {
              const results = [...counts.entries()]
                .map(([key, count]) => { const [day, step] = key.split("|"); return { day, step, count }; })
                .filter((row) => row.day >= args[0])
                .sort((a, b) => b.day.localeCompare(a.day));
              return { results };
            }
          };
        }
      };
    }
  };
}

test("istDay rolls over at IST midnight, not UTC midnight", () => {
  assert.equal(istDay(Date.parse("2026-12-21T18:29:00Z")), "2026-12-21");
  assert.equal(istDay(Date.parse("2026-12-21T18:31:00Z")), "2026-12-22");
});

test("countStep only counts known steps", async () => {
  const db = fakeFunnelDb();
  const now = Date.parse("2026-12-22T05:00:00Z");
  assert.equal(await countStep(db, "page_view", now), true);
  assert.equal(await countStep(db, "page_view", now), true);
  assert.equal(await countStep(db, "drop table", now), false);
  assert.equal(db._counts.get("2026-12-22|page_view"), 2);
  assert.equal(db._counts.size, 1);
});

test("funnelByDay fills missing steps with 0, newest day first", async () => {
  const db = fakeFunnelDb();
  const day1 = Date.parse("2026-12-21T05:00:00Z");
  const day2 = Date.parse("2026-12-22T05:00:00Z");
  await countStep(db, "page_view", day1);
  await countStep(db, "page_view", day2);
  await countStep(db, "pay_click", day2);
  const days = await funnelByDay(db, 7, day2);
  assert.deepEqual(days, [
    { day: "2026-12-22", page_view: 1, popup_view: 0, popup_submit: 0, book_click: 0, form_start: 0, pay_tap: 0, pay_click: 1 },
    { day: "2026-12-21", page_view: 1, popup_view: 0, popup_submit: 0, book_click: 0, form_start: 0, pay_tap: 0, pay_click: 0 }
  ]);
});

test("/api/track always answers 204, even with a bad body or no database", async () => {
  const bad = await track({ request: new Request("https://x/api/track", { method: "POST", body: "not json" }), env: {} });
  assert.equal(bad.status, 204);
  const db = fakeFunnelDb();
  const ok = await track({
    request: new Request("https://x/api/track", { method: "POST", body: JSON.stringify({ step: "book_click" }) }),
    env: { NOTIFICATIONS_DB: db }
  });
  assert.equal(ok.status, 204);
  assert.equal([...db._counts.values()][0], 1);
});

test("admin login: a wrong email is told it is not authorized", async () => {
  const response = await requestOtp({
    request: new Request("https://x/api/admin/request-otp", { method: "POST", body: JSON.stringify({ email: "someone@else.com" }) }),
    env: { NOTIFICATIONS_DB: fakeFunnelDb(), ADMIN_EMAIL: "admin@example.com", RESEND_API_KEY: "k" }
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "You are not authorized to access this page." });
});
