# Phase 2 — Remaining Design Items (P2-2, P2-4, P2-5, P2-6)

Status: proposed, pending Founder sign-off before Phase 3 builds any of this.
Covers roadmap items P2-2 (Razorpay webhook), P2-4 (MSG91 adapter), P2-5 (event-config),
P2-6 (consent checkbox UX). P2-1/P2-3 (D1 schema + dedupe) are covered separately in
[`PHASE2_D1_NOTIFICATIONS_SCHEMA.md`](PHASE2_D1_NOTIFICATIONS_SCHEMA.md).

None of this changes any existing file yet — same rule as the D1 design: design first,
build only after Founder approval, and the payment path is never weakened to make
WhatsApp work.

## P2-2 — Razorpay server-side webhook design

**Problem today:** `functions/api/verify-payment.js` only runs when the browser calls it
after Razorpay Checkout closes. If the tab is closed, the network drops, or the user's
device crashes between a successful capture and that client call, the payment is captured
by Razorpay but never recorded in the Google Sheet and would never trigger a WhatsApp
notification in Phase 3. A server-to-server webhook is the safety net for that gap — it is
**additive**, not a replacement for the existing client-callback path.

**New endpoint (Phase 3 build target):** `functions/api/webhook-razorpay.js`

1. Read the raw request body (needed before JSON-parsing, for signature verification).
2. Verify `X-Razorpay-Signature` header: `HMAC-SHA256(raw_body, RAZORPAY_WEBHOOK_SECRET)`,
   compared with the same `safeEqual` constant-time helper already used in
   `verify-payment.js`. **New env var required:** `RAZORPAY_WEBHOOK_SECRET` — this is a
   separate secret from `RAZORPAY_KEY_SECRET`, generated when the webhook is configured in
   the Razorpay dashboard. Signature failure → `400`, log and stop; never trust an
   unsigned payload.
3. Parse the body. Only act on `event === "payment.captured"` and `event === "payment.failed"`;
   acknowledge (`200`) and no-op on every other event type so Razorpay doesn't retry
   forever on events we don't care about yet.
4. For `payment.captured`: extract `payload.payment.entity` (`id`, `order_id`, `amount`,
   `currency`, `notes`). Run the **same** order/amount/currency validation and the same
   Google Sheet sync call that `verify-payment.js` already does — this logic should move
   into a shared `functions/lib/payment-sync.js` in Phase 3 so the webhook and the client
   callback can never drift apart or double-implement the same checks.
5. **Idempotency against the client-callback path:** both this webhook and
   `verify-payment.js` can fire for the same `payment_id` (webhook is often faster than the
   browser's call). The Google Apps Script sync is already idempotent by payment reference
   (confirmed in the Apps Script audit — matching logic keys off the Razorpay transaction
   reference), so a duplicate sync call is harmless there. Once Phase 3's D1 notifications
   table exists, the webhook and the client callback must use the **identical** dedupe_key
   format from `PHASE2_D1_NOTIFICATIONS_SCHEMA.md` (`pay:<payment_id>:success` /
   `pay:<payment_id>:failed`) so whichever path runs first wins and the second is a no-op.
6. Always return `200` to Razorpay once the signature check passes, even if the downstream
   Sheet sync fails — a sync failure must not cause Razorpay to keep retrying the webhook
   indefinitely. Sync failures are logged the same way `verify-payment.js` already logs
   them (`registrationSync.synced === false`).

**What this does NOT change:** `verify-payment.js` keeps working exactly as it does today
for the normal (browser stays open) case — this webhook only covers the case where that
call never happens.

**Open question before Phase 3 builds this:** Founder needs to add the webhook URL
(`https://<site>/api/webhook-razorpay`) and generate `RAZORPAY_WEBHOOK_SECRET` in the
Razorpay dashboard (Settings → Webhooks) — this is a dashboard action, not engineering.

## P2-4 — MSG91 provider adapter design

**Goal:** keep every MSG91-specific detail (auth header format, template payload shape,
webhook signature scheme) behind one small interface, so if the vendor or API changes
later, only one file changes and nothing that calls it needs to know.

**New file (Phase 3 build target):** `functions/lib/msg91-adapter.js`

```js
// sendTemplate — fire one WhatsApp template message.
// Returns { ok: true, providerMessageId } or { ok: false, error }.
// Never throws — callers (notification service) always get a result object.
async function sendTemplate({ to, templateName, params, env }) { ... }

// verifyWebhook — validate an inbound MSG91 delivery-status webhook request.
// Returns true/false. Exact scheme (HMAC header vs shared-secret query param vs IP
// allowlist) is one of the pending MSG91 vendor clarifications (P1-4) — this function
// is the only place that logic lives once the answer comes back.
function verifyWebhook(request, env) { ... }

// parseStatus — normalize an MSG91 delivery webhook payload to this project's
// notifications.status enum: 'sent' | 'delivered' | 'read' | 'failed'.
// MSG91's own status strings are mapped here, not leaked into the rest of the codebase.
function parseStatus(payload) { ... }

module.exports = { sendTemplate, verifyWebhook, parseStatus };
```

**Why this shape:**
- `sendTemplate` is the only function the notification service (P3-2) calls to send —
  it never touches MSG91's raw REST API directly, so the dedupe/retry logic in
  `PHASE2_D1_NOTIFICATIONS_SCHEMA.md` stays provider-agnostic.
- `verifyWebhook` and `parseStatus` are the only two functions `functions/api/webhook-msg91.js`
  (P3-6) will call — the delivery webhook handler itself stays MSG91-agnostic too.
- All three are pure functions with no side effects beyond the one `fetch` in
  `sendTemplate`, so they're trivial to unit-test (Phase 5) without a real MSG91 account —
  mock the `fetch` and feed in the 5 approved template responses.

**Open question before Phase 3 builds this:** P1-4 (MSG91's webhook auth method) is still
awaiting vendor reply — `verifyWebhook`'s exact scheme can't be finalized until that comes
back, but the interface shape above doesn't change either way.

## P2-5 — Centralized event-config design

**Problem today:** the webinar date/time (`Sunday, 20 December 2026`, `11:00 AM IST`) is
hardcoded in 8 places across 4 files (`index.html` ×5, `create-order.js` ×2, `script.js` ×1)
— confirmed by grep during the Phase 0 audit. Every date change (this has already happened
once, per the Apps Script seed-vs-live note in the recovery audit) means hunting down every
occurrence by hand, and a missed spot silently shows the wrong date to a paying customer.

**New file (Phase 3 build target):** `functions/lib/event-config.js`

```js
module.exports = {
  dateISO: "2026-12-20T11:00:00+05:30",
  dateLabel: "Sunday, 20 December 2026",
  timeLabel: "11:00 AM IST",
  mode: "Live Online"
};
```

**Where it plugs in:**
- `functions/api/create-order.js` imports it instead of the two hardcoded `webinar_date`/
  `webinar_time` strings in the Razorpay order `notes`.
- `functions/api/config.js` (already the one existing endpoint the frontend fetches
  config from) adds `eventDate`, `eventTime`, `eventMode` to its JSON response, reading
  from the same file — this is the one server→browser bridge, so the frontend never
  hardcodes the date either.
- `index.html`'s 5 occurrences (meta description, 2 event-item spans, FAQ answer,
  registration-details line) switch from static text to elements with stable `id`s (e.g.
  `id="event-date-1"`) that `script.js` fills in once `config.js`'s response arrives —
  the same pattern `script.js` already uses to populate `payer-*` fields and payment
  status text, so this is consistent with existing frontend code, not a new pattern.
- `script.js`'s one occurrence (Razorpay Checkout `description` field) reads from the
  same fetched config object instead of the literal string.
- `README.md` and the `docs/*.md` files stay manual — they're documentation, not runtime
  code, and already noted as historical/snapshot in nature.

**What this does NOT change:** the *values* stay the same (still 20 Dec 2026, 11:00 AM
IST) — this is purely moving 8 hardcoded copies to 1 source. No behavior changes for a
Founder updating the date next time: edit `event-config.js` once, done.

## P2-6 — WhatsApp consent checkbox UX

**Why it's needed:** Meta's WhatsApp Business Platform policy requires explicit opt-in
before sending template messages to a number — collecting the WhatsApp number at checkout
(which already happens, confirmed in Phase 0 audit) is not itself consent to message it.
Without a recorded opt-in, MSG91/Meta can reject templates or suspend the number.

**Where:** `index.html`, inside `#razorpay-registration-form`, directly after the existing
WhatsApp number field (line 165) and before the submit button (line 166):

```html
<label class="consent-checkbox" for="whatsapp-consent">
  <input id="whatsapp-consent" name="whatsappConsent" type="checkbox" required>
  I agree to receive webinar updates (registration confirmation, payment receipt,
  reminders) on this WhatsApp number from VARS AI.
</label>
```

**Design notes:**
- `required` on the checkbox itself blocks the native HTML5 form submit if unchecked —
  consistent with how `name`/`email`/`whatsapp` are already marked `required` on the same
  form, no new validation pattern introduced.
- Unchecked by default — this must be an active opt-in, not a pre-ticked box (pre-ticked
  consent is explicitly disallowed under WhatsApp Business Platform policy and under
  India's DPDP Act consent requirements).
- Placed directly under the WhatsApp field it refers to, not buried near the payment
  button, so the consent is clearly tied to that specific number.
- `functions/api/create-order.js` validation (line 29) gains one more check:
  `data.whatsappConsent === true`, returning the same `400` "Please enter a valid name,
  email and WhatsApp number" error style if missing — refusing to create a Razorpay order
  at all without consent, same posture as the existing form-URL/sync-URL guard at the top
  of that file.
- The consent flag is passed through to the Google Sheet sync call in
  `verify-payment.js`'s `registrationSync` payload (alongside `name`/`email`/`whatsapp`)
  so there's an auditable record of when/that consent was given for each payment — not
  just assumed from the fact that a WhatsApp number exists in the row.

**What this does NOT change:** customers who don't check the box can still pay and attend
— consent only gates whether WhatsApp *messages* are sent later (Phase 3+), never whether
payment or registration can proceed. This keeps the payment path exactly as forgiving as
it is today.

## Status

All four items above are design-complete and consistent with the existing code read
during this session (`verify-payment.js`, `create-order.js`, `config.js`, `index.html`,
`script.js`). Nothing here has been built. Phase 3 can start building P3-1 through P3-6
once Founder reviews this doc and `PHASE2_D1_NOTIFICATIONS_SCHEMA.md` together and signs
off on Phase 2 as a whole.
