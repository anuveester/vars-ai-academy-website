# Live Razorpay webhook repair: runbook for 26 Dec 2026 (before the webinar)

**Scope:** production `main` maintenance only (Razorpay Live webhook + Cloudflare `RAZORPAY_WEBHOOK_SECRET`). **No code change.** The `feature/program-booking` branch is not pushed or deployed. Signature verification is never disabled.

## A. Read-only verification (done 25 Dec 22:35–22:45 IST)

| Check | Result |
|---|---|
| Razorpay mode | **Live** (Test Mode toggle off) |
| Webhook URL | `https://vars-ai-academy.pages.dev/api/webhook-razorpay` (old host, served in place by `_middleware.js`, no redirect) |
| Status | **Disabled** (auto-disabled by Razorpay after repeated failures) |
| Active events | `payment.captured`, `payment.failed` (exactly the two needed) |
| Alert email | empty (suggest adding the Founder's email in step S4) |
| Delivery log, last 7 days | every delivery after 22 Dec 15:35 = **400**. The 18–22 Dec "200"s were redirect hops before fix a39c7e3 and never reached our code |
| Exact 400 reason | Razorpay does not store response bodies ("null"). Probe with a bad signature: `{"error":"Invalid webhook signature."}` HTTP 400, which proves (1) Cloudflare `RAZORPAY_WEBHOOK_SECRET` **is set** (otherwise the handler answers 200 "not configured") and (2) Razorpay's well-formed events can only hit 400 through the signature check, so **Razorpay Live secret ≠ Cloudflare secret** |
| Code on `main` (57555ff) | raw body (`await request.text()`) → HMAC-SHA256 hex with `RAZORPAY_WEBHOOK_SECRET`, compared to `X-Razorpay-Signature` with constant-time `safeEqual`, **before** JSON parsing. Correct per Razorpay docs |
| Idempotency on `main` | webinar `payment.captured`: the Sheet sync matches by payment id (Apps Script) and the notification dedupe key is `pay:<id>:success`, so re-deliveries are safe |

## B. Old (failed) events: plan

- Razorpay signs each delivery with the webhook secret. We know **neither** the secret now stored in Razorpay **nor** a matching value, so the failed historical events cannot be verified, before or after rotation. **We will not weaken verification to accept them.**
- **Recovery comes from reconciliation, not retries:**
  - Razorpay Live → Payments (captured) is compared with the Registration Tracker by payment id.
  - Done 25 Dec 22:23: 13 captured since 22 Dec, **12 in the Tracker, 1 missing** (`pay_UGCP4oSc1mNDcf`, 25 Dec 13:05).
- **Gap fix:** the existing production endpoint `POST /api/sync-payment {paymentId}`. It re-fetches the payment from Razorpay, acts only if it is a captured webinar payment, is idempotent by payment id, writes the Tracker row and sends the confirmation email. It needs Founder approval (step S7).
- After rotation, Razorpay "Replay" of an old event may or may not be signed with the new secret. If it arrives and verifies, our handler is idempotent and that is a bonus. We still treat reconciliation as the source of truth.

## C. Steps on 26 Dec. Each step lists what changes and what we expect. Founder approves each production step.

| # | Who | Action (what changes) | Expected result | If wrong |
|---|---|---|---|---|
| S0 | C | Re-check that nothing changed overnight: webhook still Disabled, probe still 400 | Same as section A | Stop and report |
| S1 | F (local) | PowerShell: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" \| Set-Clipboard`. Changes nothing outside the clipboard | 64-hex secret on the clipboard, never shown or pasted in chat | Run it again |
| S2 | F (Cloudflare) | Workers & Pages → **vars-ai-academy** → Settings → Variables and Secrets → **Production** → `RAZORPAY_WEBHOOK_SECRET` → Edit → paste → Save. Changes the production secret value (encrypted) | Saved. **No effect on the live site yet** (Pages applies variables on the next deployment) | Re-paste |
| S3 | F (or C guides) | Deployments → current Production deployment (**57555ff**) → ⋯ → **Retry deployment**. Rebuilds the **same commit** with the new secret | New production deployment of 57555ff is Active (~1–2 min). Site unchanged: home and /program 200, ₹9 checkout opens | Rollback to the previous deployment (same code; the old secret value is gone, but the webhook is disabled anyway, so nothing gets worse) |
| S4 | F (Razorpay Live) | Webhooks → Edit → **Secret**: paste the same clipboard value; Alert email: Founder email (optional); events stay `payment.captured` + `payment.failed` → **Update Webhook**. Changes Razorpay's signing secret | Saved | Re-paste |
| S5 | F (Razorpay) | **Enable** the webhook (status toggle/action on the list). Turns deliveries back on | Status **Active** | Disable again (back to today's state) |
| S6 | C | Wait for the next real event (any ₹9 payment captured or failed). Read the webhook log (read-only) | Delivery **200** with a `handled`/`ignored` body; for a captured webinar payment the Tracker row appears automatically | If 400: secrets differ, redo S1–S4 with one fresh value. If 5xx: disable the webhook, read the Cloudflare logs |
| S7 | F approves, then C | `POST /api/sync-payment {"paymentId":"pay_UGCP4oSc1mNDcf"}`. Writes the missing Tracker row and sends that student's confirmation email | `{ok:true, synced:true, matched:true}`; Tracker shows the row; the student gets the confirmation/Zoom email | The student already has P1 on WhatsApp; continue the manual P5–P7 |
| S8 | C | Reconciliation report: Razorpay Live captured (22–26 Dec) vs Tracker, with any remaining gaps listed | All captured payments present | List gaps for a Founder decision |

**Rollback summary:**
- Disabling the webhook in Razorpay returns everything to today's state. The site and the ₹9 checkout never depend on the webhook; the browser callback keeps working.
- Rotating the secret cannot break pages or checkout. It only affects the webhook route.
