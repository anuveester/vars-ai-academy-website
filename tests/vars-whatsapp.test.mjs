import test from "node:test";
import assert from "node:assert/strict";
import { createSqliteD1 } from "./helpers/sqlite-d1-lite.mjs";
import {
  AUTO_REPLY_TEXT, FOUNDER_NUMBER, HOLD_MS, VARS_PHONE_NUMBER_ID,
  cleanFirstName, cleanParam, flushForwards, handleWebhook, sendInviteOnce, verifySignature
} from "../functions/lib/vars-whatsapp.js";
import { onRequestGet, onRequestPost } from "../functions/api/wa-webhook.js";
import { onRequestPost as flushPost } from "../functions/api/wa-flush.js";

const T0 = Date.UTC(2026, 11, 26, 13, 0, 0);

function setup() {
  const db = createSqliteD1(["0011_create_whatsapp_inbox.sql"]);
  const sent = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url, body });
    return new Response(JSON.stringify({ messages: [{ id: "wamid." + sent.length }] }), { status: 200 });
  };
  const env = { NOTIFICATIONS_DB: db, WHATSAPP_TOKEN: "test-token" };
  return { db, sent, fetchImpl, env };
}

function inbound(from, id, text, { phoneNumberId = VARS_PHONE_NUMBER_ID, name = "Rahul" } = {}) {
  return { entry: [{ changes: [{ value: {
    metadata: { phone_number_id: phoneNumberId },
    contacts: [{ wa_id: from, profile: { name } }],
    messages: [{ from, id, type: "text", text: { body: text } }]
  } }] }] };
}

test("signature check accepts Meta's sha256 HMAC of the raw body and rejects anything else", async () => {
  const raw = '{"a":1}';
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("s3cret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const hex = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw))), (b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal(await verifySignature(raw, "sha256=" + hex, "s3cret"), true);
  assert.equal(await verifySignature(raw + " ", "sha256=" + hex, "s3cret"), false);
  assert.equal(await verifySignature(raw, "sha256=" + hex, ""), false);
  assert.equal(await verifySignature(raw, undefined, "s3cret"), false);
});

test("first names are cleaned from decorated lead-form names", () => {
  assert.equal(cleanFirstName("【ᴹʳ_ˢᵘʳᵃʲ  】"), "Suraj");
  assert.equal(cleanFirstName("𝒜𝓃𝒿𝒶𝓁𝒾  (=♡ᆺ♡=)"), "Anjali");
  assert.equal(cleanFirstName("Dr. Ravindra Singh"), "Ravindra");
  assert.equal(cleanFirstName("DAYASHANKAR KANOJYA"), "Dayashankar");
  assert.equal(cleanFirstName("♡♡"), "");
  assert.equal(cleanParam("a\nb\t c    d"), "a b c d");
});

test("a user reply is stored, gets one auto-reply, and is held while the Founder window is closed", async () => {
  const { db, sent, fetchImpl, env } = setup();
  const summary = await handleWebhook(inbound("919876501230", "m1", "Link kab aayega?"), env, T0, fetchImpl);
  assert.equal(summary.stored, 1);
  assert.equal(summary.autoReplied, 1);
  assert.equal(summary.flush.method, "held");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.to, "919876501230");
  assert.equal(sent[0].body.text.body, AUTO_REPLY_TEXT);

  // Same user again within 12 h: stored, but no second auto-reply. Re-delivery of m1 is ignored.
  await handleWebhook(inbound("919876501230", "m2", "Hello?"), env, T0 + 60_000, fetchImpl);
  await handleWebhook(inbound("919876501230", "m1", "Link kab aayega?"), env, T0 + 61_000, fetchImpl);
  assert.equal(sent.length, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM wa_inbound").first()).n, 2);
});

test("a message from the Founder opens the window and held replies go out free, one text each", async () => {
  const { db, sent, fetchImpl, env } = setup();
  await handleWebhook(inbound("919876501230", "m1", "Sir kal link?"), env, T0, fetchImpl);
  await handleWebhook(inbound(FOUNDER_NUMBER, "f1", "hi", { name: "Anuj" }), env, T0 + 5 * 60_000, fetchImpl);
  const forwards = sent.filter((s) => s.body.to === FOUNDER_NUMBER);
  assert.equal(forwards.length, 1);
  assert.equal(forwards[0].body.type, "text");
  assert.match(forwards[0].body.text.body, /Naam: Rahul/);
  assert.match(forwards[0].body.text.body, /Reply karein: https:\/\/wa\.me\/919876501230/);
  assert.match(forwards[0].body.text.body, /Sir kal link\?/);
  const row = await db.prepare("SELECT forward_method FROM wa_inbound WHERE wa_message_id='m1'").first();
  assert.equal(row.forward_method, "free");
  // The Founder never gets the auto-reply.
  assert.equal(sent.filter((s) => s.body.text?.body === AUTO_REPLY_TEXT && s.body.to === FOUNDER_NUMBER).length, 0);
});

test("after the 1-hour hold with no window, ONE paid alert carries every held reply", async () => {
  const { db, sent, fetchImpl, env } = setup();
  await handleWebhook(inbound("919876501230", "m1", "Link?"), env, T0, fetchImpl);
  await handleWebhook(inbound("919812300001", "m2", "Recording milegi?", { name: "Priya" }), env, T0 + 10 * 60_000, fetchImpl);
  assert.equal((await flushForwards(env, T0 + HOLD_MS - 1, fetchImpl)).method, "held");
  const result = await flushForwards(env, T0 + HOLD_MS, fetchImpl);
  assert.equal(result.method, "template");
  assert.equal(result.forwarded, 2);
  const alerts = sent.filter((s) => s.body.type === "template");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].body.to, FOUNDER_NUMBER);
  assert.equal(alerts[0].body.template.name, "vars_reply_alert");
  const params = alerts[0].body.template.components[0].parameters.map((p) => p.text);
  assert.deepEqual(params.slice(0, 2), ["Rahul + 1 aur", "https://wa.me/919876501230 , https://wa.me/919812300001"]);
  assert.equal(params[2], "Rahul: Link? | Priya: Recording milegi?");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM wa_inbound WHERE forwarded_at IS NULL").first()).n, 0);
  assert.equal((await flushForwards(env, T0 + 2 * HOLD_MS, fetchImpl)).forwarded, 0);
});

test("two flushes at the same moment forward each reply only once (webhook + status event race)", async () => {
  const { sent, env } = setup();
  const slowFetch = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    await new Promise((resolve) => setTimeout(resolve, 20));
    return new Response(JSON.stringify({ messages: [{ id: "wamid." + sent.length }] }), { status: 200 });
  };
  await handleWebhook(inbound(FOUNDER_NUMBER, "f1", "hi", { name: "Anuj" }), env, T0, slowFetch);
  await env.NOTIFICATIONS_DB.prepare(
    "INSERT INTO wa_inbound (wa_message_id, from_number, profile_name, body, received_at, auto_replied_at) VALUES ('m1','919876501230','Rahul','Link?',?,?)"
  ).bind(T0, T0).run();
  await Promise.all([flushForwards(env, T0 + 1000, slowFetch), flushForwards(env, T0 + 1000, slowFetch)]);
  assert.equal(sent.filter((s) => s.body.to === FOUNDER_NUMBER).length, 1);
});

test("a stale claim (crash mid-send) is picked up again after 10 minutes", async () => {
  const { db, sent, fetchImpl, env } = setup();
  await db.prepare(
    "INSERT INTO wa_inbound (wa_message_id, from_number, profile_name, body, received_at, forward_method) VALUES ('m1','919876501230','Rahul','Link?',?,?)"
  ).bind(T0, "claim:" + T0 + ":dead").run();
  await db.prepare("INSERT INTO wa_state (key, value) VALUES ('founder_last_at', ?)").bind(String(T0)).run();
  assert.equal((await flushForwards(env, T0 + 60_000, fetchImpl)).forwarded, 0);
  assert.equal((await flushForwards(env, T0 + 11 * 60_000, fetchImpl)).forwarded, 1);
  assert.equal(sent.length, 1);
});

test("a failed alert keeps the replies pending for the next flush", async () => {
  const { db, env } = setup();
  await handleWebhook(inbound("919876501230", "m1", "Link?"), env, T0, async () => new Response("{}"));
  const failing = async () => new Response(JSON.stringify({ error: { message: "Template not approved", code: 132001 } }), { status: 400 });
  const result = await flushForwards(env, T0 + HOLD_MS, failing);
  assert.equal(result.forwarded, 0);
  const row = await db.prepare("SELECT forwarded_at, last_error FROM wa_inbound").first();
  assert.equal(row.forwarded_at, null);
  assert.match(row.last_error, /not approved/);
});

test("events for another phone number (the POS) are ignored", async () => {
  const { db, sent, fetchImpl, env } = setup();
  await handleWebhook(inbound("919876501230", "x1", "bill?", { phoneNumberId: "1519670674564919" }), env, T0, fetchImpl);
  assert.equal(sent.length, 0);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM wa_inbound").first()).n, 0);
});

test("the invite goes once per number, with a cleaned first name or 'dost'", async () => {
  const { sent, fetchImpl, env } = setup();
  assert.equal((await sendInviteOnce("919876501230", "【ᴹʳ_ˢᵘʳᵃʲ】", env, T0, fetchImpl)).ok, true);
  assert.equal((await sendInviteOnce("919876501230", "Suraj", env, T0, fetchImpl)).skipped, true);
  await sendInviteOnce("919812300001", "♡♡", env, T0, fetchImpl);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].body.template.name, "vars_free_webinar_27dec");
  assert.equal(sent[0].body.template.components[0].parameters[0].text, "Suraj");
  assert.equal(sent[1].body.template.components[0].parameters[0].text, "dost");
});

test("webhook endpoint: verify handshake, refuses unsigned or unconfigured posts", async () => {
  const ok = await onRequestGet({ request: new Request("https://x/api/wa-webhook?hub.mode=subscribe&hub.verify_token=v&hub.challenge=123"), env: { WA_VERIFY_TOKEN: "v" } });
  assert.equal(await ok.text(), "123");
  const bad = await onRequestGet({ request: new Request("https://x/api/wa-webhook?hub.mode=subscribe&hub.verify_token=no&hub.challenge=1"), env: { WA_VERIFY_TOKEN: "v" } });
  assert.equal(bad.status, 403);
  const unconfigured = await onRequestPost({ request: new Request("https://x/api/wa-webhook", { method: "POST", body: "{}" }), env: {} });
  assert.equal(unconfigured.status, 503);
  const { db } = setup();
  const unsigned = await onRequestPost({ request: new Request("https://x/api/wa-webhook", { method: "POST", body: "{}" }), env: { META_APP_SECRET: "s", NOTIFICATIONS_DB: db } });
  assert.equal(unsigned.status, 401);
  const noCron = await flushPost({ request: new Request("https://x/api/wa-flush", { method: "POST" }), env: { WA_CRON_SECRET: "c", NOTIFICATIONS_DB: db } });
  assert.equal(noCron.status, 401);
});
