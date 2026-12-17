# Phase 4 — WhatsApp Template Drafts (P4-1)

Status: drafted, ready for Founder review — not yet submitted to Meta (P4-2, blocked on
MSG91/WABA onboarding, Phase 1). These are the 5 templates referenced by
`functions/lib/notifications.js`'s `notification_type` enum (see
`docs/PHASE2_D1_NOTIFICATIONS_SCHEMA.md`).

## Why these are drafted as "Utility" category

Meta classifies WhatsApp templates into Marketing, Utility and Authentication. All 5 below
are **Utility** — they're transactional/confirmation messages tied to an action the
customer already took (paid, registered) or an operational update about an event they're
already enrolled in, not promotional content. Utility templates have simpler approval,
lower per-message cost, and can be sent within existing customer-service/business-initiated
conversation rules without the stricter marketing opt-in review. (Still requires the
checkbox opt-in from P2-6 regardless of category — that's a WhatsApp Business Platform
requirement independent of category.)

## Naming convention

Lowercase + underscores, matching the `notification_type` column in the `notifications`
table and the `MSG91_TEMPLATE_*` env vars already referenced in `functions/lib/notifications.js`
(`MSG91_TEMPLATE_PAYMENT_SUCCESS`, `MSG91_TEMPLATE_PAYMENT_FAILED`) and `README.md`.

---

## 1. `payment_successful`

**Category:** Utility · **Language:** English

**Body:**
```
Hi {{1}}, your ₹{{2}} payment for the VARS AI First App Building Live Practical Webinar
is confirmed. ✅

Payment reference: {{3}}
Webinar: {{4}}, {{5}}

One last step: complete the official registration form using the same name, email and
WhatsApp number so your seat is confirmed: {{6}}
```

**Variables:** `{{1}}` name · `{{2}}` amount (399) · `{{3}}` Razorpay payment ID ·
`{{4}}` event date label · `{{5}}` event time label · `{{6}}` registration form URL

**Trigger (already wired):** `notifyPaymentCaptured()` in `functions/lib/notifications.js`,
called from both `verify-payment.js` (client callback) and `webhook-razorpay.js` (server
webhook) — deduped so it only ever fires once per `payment_id`.

---

## 2. `payment_failed`

**Category:** Utility · **Language:** English

**Body:**
```
Hi {{1}}, we noticed your recent payment attempt for the VARS AI webinar did not go
through.

If an amount was debited from your account, it will be auto-refunded by your bank/Razorpay
within 5-7 working days — please do not pay again.

Need help? Reply to this message or contact VARS AI support.
```

**Variables:** `{{1}}` name

**Trigger (already wired):** `notifyPaymentFailed()` in `functions/lib/notifications.js`,
called from `webhook-razorpay.js` on the Razorpay `payment.failed` event.

---

## 3. `registration_received`

**Category:** Utility · **Language:** English

**Body:**
```
Hi {{1}}, we've received your registration for the VARS AI First App Building Live
Practical Webinar on {{2}} at {{3}}.

Your seat is fully confirmed once both your payment and this registration form are
matched in our system — you'll get a separate payment confirmation message for that.
```

**Variables:** `{{1}}` name · `{{2}}` event date label · `{{3}}` event time label

**Trigger (decided 2026-12-17, wired):** option (a) — `notifyRegistrationReceived()` in
`functions/lib/notifications.js`, called from both `verify-payment.js` and
`webhook-razorpay.js` right after `syncPaymentToRegistrationSheet()`, gated on
`registrationSync.matched === true`.

**Known limitation (accepted):** this only catches the form-*before*-payment case — where
the Apps Script match already exists at the moment the website checks. It does **not**
catch form-*after*-payment (the more common flow, per the site's own copy: "pay first,
then fill the form"), because that later match happens inside Apps Script's
`onVARSFormSubmit` trigger, which has no path to call this site back. Closing that gap
needs a new Apps Script → Cloudflare call and was explicitly deferred rather than built
today, since it means changing the live Apps Script project.

---

## 4. `reminder`

**Category:** Utility · **Language:** English

**Body:**
```
Hi {{1}}, reminder: the VARS AI First App Building Live Practical Webinar is on {{2}} at
{{3}} ({{4}}).

Join link: {{5}}

Please join 10 minutes early with your laptop/desktop ready.
```

**Variables:** `{{1}}` name · `{{2}}` event date label · `{{3}}` event time label ·
`{{4}}` "tomorrow" / "in 1 hour" (reminder-interval label) · `{{5}}` live session join link

**Platform decided (2026-12-17): Zoom.** Meeting created (ID 860 5292 6073, Dec 20 2026
11:00 AM India); `eventConfig.zoomJoinLink` is the single source for `{{5}}`. Nothing reads
this field yet (reminder trigger isn't built — see below).

**Open risk, not yet resolved:** the Zoom account is on the Basic plan, which caps this
meeting at 40 minutes. The webinar itself runs 2-2.5 hours. Founder needs to upgrade to
Zoom Workplace Pro (or an equivalent plan) before go-live, or the live session will be cut
off mid-way through.

**Trigger:** not built yet — needs a scheduled job (Cloudflare Cron Trigger or similar) to
fire 24h and 1h before `eventConfig.dateISO`; out of scope for Phase 3, would be a new
Phase 3b/5 item if the Founder wants automated reminders rather than a manual send.

---

## 5. `update`

**Category:** Utility · **Language:** English

**Body:**
```
Hi {{1}}, an update about your upcoming VARS AI webinar:

{{2}}

Questions? Reply to this message.
```

**Variables:** `{{1}}` name · `{{2}}` free-text update content (set per-send, e.g. a venue
or link change)

**Trigger:** manual/ad-hoc — by design the only template allowed to send more than once
per order (each send gets its own `update_id`, per the dedupe rule in
`docs/PHASE2_D1_NOTIFICATIONS_SCHEMA.md`). No automatic trigger; Founder or an admin tool
(not yet built) would fire this when needed.

---

## What Founder needs to do with these

1. Review the 5 bodies above for tone/wording — easy to edit before submission, much harder
   (re-review cycle) to edit after Meta approves them.
2. Once MSG91/WABA onboarding (Phase 1) is complete, submit these through the MSG91
   dashboard for Meta template approval (P4-2 — this is a dashboard action, not engineering).
3. Decide the `registration_received` trigger wiring (option a/b above) and the `reminder`
   join-link platform before Phase 5 testing exercises these two.
4. Once approved, the exact Meta-assigned template names go into `MSG91_TEMPLATE_PAYMENT_SUCCESS`
   / `MSG91_TEMPLATE_PAYMENT_FAILED` (and new vars for the other three) in Cloudflare.
