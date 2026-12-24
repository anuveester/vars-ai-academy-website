import test from "node:test";
import assert from "node:assert/strict";
import { signSession } from "../functions/lib/admin-auth.js";
import { adminFromToken, isAdminEmail } from "../functions/lib/admins.js";
import { onRequestGet as getAdmins, onRequestPost as postAdmins } from "../functions/api/admin/admins.js";

function fakeAdminDb(initial = []) {
  const rows = new Map(initial.map((e) => [e, { email: e, added_by: "", added_at: "2026-12-24T00:00:00Z" }]));
  return {
    _rows: rows,
    prepare(sql) {
      return {
        all: async () => ({ results: [...rows.values()] }),
        bind: (...args) => ({
          run: async () => {
            if (sql.startsWith("INSERT")) { if (!rows.has(args[0])) rows.set(args[0], { email: args[0], added_by: args[1], added_at: args[2] }); }
            if (sql.startsWith("DELETE")) rows.delete(args[0]);
            return {};
          }
        })
      };
    }
  };
}

const baseEnv = (db) => ({ ADMIN_EMAIL: "Owner@x.com", ADMIN_SESSION_SECRET: "sec", NOTIFICATIONS_DB: db });
const req = (token, method = "GET", body) => new Request("https://x/api/admin/admins", {
  method, headers: { Authorization: "Bearer " + token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined
});

test("owner and extra admins are admins; others are not", async () => {
  const env = baseEnv(fakeAdminDb(["second@x.com"]));
  assert.equal(await isAdminEmail(env, "owner@x.com"), true);
  assert.equal(await isAdminEmail(env, "SECOND@x.com"), true);
  assert.equal(await isAdminEmail(env, "stranger@x.com"), false);
});

test("a session stops working once that admin is removed", async () => {
  const db = fakeAdminDb(["second@x.com"]);
  const env = baseEnv(db);
  const token = await signSession("second@x.com", "sec");
  assert.equal(await adminFromToken(token, env), "second@x.com");
  db._rows.delete("second@x.com");
  assert.equal(await adminFromToken(token, env), null);
});

test("admins endpoint: add, refuse owner removal and self removal, remove", async () => {
  const db = fakeAdminDb();
  const env = baseEnv(db);
  const owner = await signSession("owner@x.com", "sec");
  assert.equal((await getAdmins({ request: req("bad"), env })).status, 401);
  assert.equal((await postAdmins({ request: req(owner, "POST", { email: "New@x.com" }), env })).status, 200);
  assert.ok(db._rows.has("new@x.com"));
  assert.equal((await postAdmins({ request: req(owner, "POST", { email: "not-an-email" }), env })).status, 400);
  assert.equal((await postAdmins({ request: req(owner, "POST", { email: "owner@x.com", remove: true }), env })).status, 400);
  const second = await signSession("new@x.com", "sec");
  assert.equal((await postAdmins({ request: req(second, "POST", { email: "new@x.com", remove: true }), env })).status, 400);
  assert.equal((await postAdmins({ request: req(owner, "POST", { email: "new@x.com", remove: true }), env })).status, 200);
  assert.ok(!db._rows.has("new@x.com"));
});

import { onRequestPost as refresh } from "../functions/api/admin/refresh.js";

test("refresh issues a new token for a valid admin session only", async () => {
  const env = baseEnv(fakeAdminDb(["second@x.com"]));
  const token = await signSession("second@x.com", "sec");
  const ok = await refresh({ request: req(token, "POST"), env });
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.email, "second@x.com");
  assert.ok(await adminFromToken(data.token, env));
  assert.equal((await refresh({ request: req("nope", "POST"), env })).status, 401);
});
