import { test } from "node:test";
import assert from "node:assert/strict";
import { postDue } from "../workers/social-poster/worker.js";

// Tiny D1 stand-in: returns the given rows for the SELECT and records UPDATE binds.
function fakeDb(rows) {
  const updates = [];
  return {
    updates,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async all() { return { results: sql.startsWith("SELECT") ? rows : [] }; },
            async run() { if (sql.startsWith("UPDATE")) updates.push(args); return { success: true }; }
          };
        }
      };
    }
  };
}

const baseEnv = {
  POSTING_ENABLED: "true",
  META_TOKEN: "sys-token",
  PAGE_ID: "111",
  IG_USER_ID: "222",
  SITE_BASE: "https://academy.example.com/"
};

const row = { id: 7, scheduled_at: "2026-12-20 04:00:00", caption_fb: "fb text", caption_ig: "ig text",
  image_path: "day1 am.jpg", fb_post_id: null, ig_media_id: null };

// Fake Graph API. `fail` names a path fragment that should return an error.
function fakeGraph({ fail } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : {};
    calls.push({ method: init.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body });
    const respond = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
    if (fail && u.pathname.includes(fail)) return respond({ error: { message: "boom" } }, 400);
    if (u.pathname.endsWith("/111")) return respond({ access_token: "page-token" });
    if (u.pathname.endsWith("/111/photos")) return respond({ id: "photo1", post_id: "111_post1" });
    if (u.pathname.endsWith("/222/media")) return respond({ id: "container1" });
    if (u.pathname.endsWith("/container1")) return respond({ status_code: "FINISHED" });
    if (u.pathname.endsWith("/222/media_publish")) return respond({ id: "igmedia1" });
    return respond({});
  };
  return { calls, fetchImpl };
}

test("kill switch: nothing is read or posted unless POSTING_ENABLED is 'true'", async () => {
  const db = fakeDb([row]);
  const { calls, fetchImpl } = fakeGraph();
  const result = await postDue({ ...baseEnv, POSTING_ENABLED: "false", DB: db }, { fetchImpl });
  assert.ok(result.skipped);
  assert.equal(calls.length, 0);
  assert.equal(db.updates.length, 0);
});

test("posts the same image + captions to Facebook and Instagram and marks the row posted", async () => {
  const db = fakeDb([row]);
  const { calls, fetchImpl } = fakeGraph();
  const result = await postDue({ ...baseEnv, DB: db }, { fetchImpl, sleep: async () => {} });

  assert.deepEqual(result.posted, [{ id: 7, status: "posted", errors: [] }]);
  const photo = calls.find((c) => c.path.endsWith("/111/photos"));
  assert.equal(photo.body.url, "https://academy.example.com/social/day1%20am.jpg");
  assert.equal(photo.body.message, "fb text");
  assert.equal(photo.body.access_token, "page-token");
  const media = calls.find((c) => c.path.endsWith("/222/media"));
  assert.equal(media.body.image_url, "https://academy.example.com/social/day1%20am.jpg");
  assert.equal(media.body.caption, "ig text");
  assert.equal(calls.find((c) => c.path.endsWith("/media_publish")).body.creation_id, "container1");

  const [status, fbId, igId, error] = db.updates[0];
  assert.deepEqual([status, fbId, igId, error], ["posted", "111_post1", "igmedia1", null]);
});

test("Instagram failure leaves the row 'partial' with the Facebook id kept", async () => {
  const db = fakeDb([row]);
  const { fetchImpl } = fakeGraph({ fail: "/222/media" });
  await postDue({ ...baseEnv, DB: db }, { fetchImpl, sleep: async () => {} });
  const [status, fbId, igId, error] = db.updates[0];
  assert.equal(status, "partial");
  assert.equal(fbId, "111_post1");
  assert.equal(igId, null);
  assert.match(error, /^IG: /);
});

test("retry of a partial row does not post to Facebook again", async () => {
  const db = fakeDb([{ ...row, fb_post_id: "111_post1" }]);
  const { calls, fetchImpl } = fakeGraph();
  await postDue({ ...baseEnv, DB: db }, { fetchImpl, sleep: async () => {} });
  assert.equal(calls.some((c) => c.path.endsWith("/photos")), false);
  assert.equal(db.updates[0][0], "posted");
});

test("checkAccess reports Page name and IG username but never the token", async () => {
  const { checkAccess } = await import("../workers/social-poster/worker.js");
  const fetchImpl = async (url) => {
    const u = new URL(url);
    const data = u.pathname.endsWith("/111") ? { name: "VARS AI Academy", access_token: "page-token" } : { username: "varsaiacademy" };
    return { ok: true, status: 200, json: async () => data };
  };
  const result = await checkAccess(baseEnv, { fetchImpl });
  assert.deepEqual(result.page, { name: "VARS AI Academy", page_token: true });
  assert.deepEqual(result.instagram, { username: "varsaiacademy" });
  assert.equal(JSON.stringify(result).includes("page-token"), false);
  assert.equal(JSON.stringify(result).includes("sys-token"), false);
});
