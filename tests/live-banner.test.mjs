import test from "node:test";
import assert from "node:assert/strict";
import { LIVE_BANNER_FROM, LIVE_BANNER_UNTIL, liveBannerOn } from "../functions/lib/live-banner.js";
import { onRequestGet } from "../functions/api/config.js";

test("live banner: only 10:00–14:00 IST on 27 Dec", () => {
  assert.equal(liveBannerOn(Date.parse("2026-12-27T09:59:59+05:30")), false);
  assert.equal(liveBannerOn(LIVE_BANNER_FROM), true);
  assert.equal(liveBannerOn(Date.parse("2026-12-27T11:30:00+05:30")), true);
  assert.equal(liveBannerOn(LIVE_BANNER_UNTIL), false);
});

test("/api/config never exposes the Zoom link publicly", async () => {
  const body = await (await onRequestGet({ env: {} })).json();
  assert.equal(typeof body.liveBanner, "boolean");
  assert.ok(!JSON.stringify(body).includes("zoom.us"));
});
