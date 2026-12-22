import test from "node:test";
import assert from "node:assert/strict";
import { WEBINAR_FEE_PAISE, isWebinarAmount } from "../functions/lib/fee.js";

test("webinar fee is ₹9 and legacy ₹99 links are still accepted", () => {
  assert.equal(WEBINAR_FEE_PAISE, 900);
  assert.equal(isWebinarAmount(900), true);
  assert.equal(isWebinarAmount(9900), true);
  assert.equal(isWebinarAmount(100), false);
  assert.equal(isWebinarAmount(299900), false);
});
