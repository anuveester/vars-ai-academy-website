import test from "node:test";
import assert from "node:assert/strict";
import { sendWebinarReminders } from "../functions/lib/notifications.js";

// D1 stand-in for the reminder path: a recipients SELECT, the event_config read, and the
// notifications INSERT/UPDATE with the UNIQUE dedupe_key rule.
function fakeDb(paidOrders) {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      const stmt = {
        async first() {
          return {
            date_iso: "2026-12-27T11:00:00+05:30", date_label: "Sunday, 27 December 2026",
            time_label: "11:00 AM IST", mode: "Live Online", zoom_join_link: "https://zoom.us/j/1"
          };
        },
        async all() { return { results: paidOrders }; },
        bind(...args) {
          return {
            async run() {
              if (sql.trim().startsWith("INSERT")) {
                if (rows.has(args[0])) throw new Error("UNIQUE constraint failed");
                rows.set(args[0], { status: "pending" });
              } else if (sql.includes("status='sent'")) {
                rows.get(args[1]).status = "sent";
              } else if (sql.includes("status='failed'")) {
                rows.get(args[1]).status = "failed";
              }
              return { success: true };
            }
          };
        }
      };
      return stmt;
    }
  };
}

const paid = [
  { order_id: "order_1", recipient_whatsapp: "9876543210", recipient_name: "Rahul Kumar" },
  { order_id: "order_2", recipient_whatsapp: "9123456789", recipient_name: "" }
];

test("sendWebinarReminders sends the reminder template with all 5 variables to every paid order", async () => {
  const db = fakeDb(paid);
  const bodies = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response(JSON.stringify({ messages: [{ id: "w" }] })); };
  try {
    const env = { NOTIFICATIONS_DB: db, WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "p" };
    const summary = await sendWebinarReminders(env, "day_before");
    assert.deepEqual(summary, { total: 2, sent: 2, duplicate: 0, failed: 0, skipped: 0 });
    assert.equal(bodies[0].template.name, "reminder");
    assert.deepEqual(bodies[0].template.components[0].parameters.map((p) => p.text),
      ["Rahul", "Sunday, 27 December 2026", "11:00 AM IST", "tomorrow", "https://zoom.us/j/1"]);
    assert.equal(bodies[1].template.components[0].parameters[0].text, "there");
    assert.ok(db.rows.has("reminder:order_1:2026-12-27T11:00:00+05:30:day_before"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pressing the same reminder twice never double-sends, but the other stage still goes out", async () => {
  const db = fakeDb(paid);
  let sends = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { sends += 1; return new Response(JSON.stringify({ messages: [{ id: "w" }] })); };
  try {
    const env = { NOTIFICATIONS_DB: db, WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "p" };
    await sendWebinarReminders(env, "day_before");
    const again = await sendWebinarReminders(env, "day_before");
    assert.equal(again.duplicate, 2);
    assert.equal(sends, 2);
    const sameDay = await sendWebinarReminders(env, "same_day");
    assert.equal(sameDay.sent, 2);
    assert.equal(sends, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an unknown stage is rejected before anything is sent", async () => {
  await assert.rejects(() => sendWebinarReminders({ NOTIFICATIONS_DB: fakeDb(paid) }, "weekly"), /Unknown reminder stage/);
});
