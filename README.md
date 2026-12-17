# VARS AI Academy — First Webinar Website

A responsive static site for the **VARS AI First App Building Live Practical Webinar**.

- **Brand:** VARS AI Academy
- **Tagline:** Learn AI. Build Anything.
- **Webinar:** First App Building Live Practical Webinar
- **Date/time:** Sunday, 20 December 2026 · 11:00 AM IST
- **Fee:** ₹399
- **Format:** Live online
- **Duration:** Approximately 2–2.5 hours
- **Device:** Laptop or desktop required
- **Practical project:** Smart Daily Planner

## Project outcomes planned
- Add, edit and delete tasks
- Mark tasks complete
- Pending and completed task views
- Save tasks in browser local storage
- Responsive interface
- PWA installability only if time permits and the feature is tested successfully

## Implementation
Plain HTML, CSS and JavaScript, plus Cloudflare Pages Functions for Razorpay order creation and server-side payment verification. No build command, package install or paid dependency is required.

## Razorpay configuration (Cloudflare Pages → Settings → Variables and Secrets)
- `RAZORPAY_KEY_ID` — Live Mode Key ID.
- `RAZORPAY_KEY_SECRET` — Razorpay Key Secret; add as an encrypted Secret, never commit it to GitHub or share it in chat.
- `REGISTRATION_SYNC_URL` — Google Apps Script Web App deployment URL ending in `/exec`; add as a text variable.
- `REGISTRATION_SYNC_SECRET` — Shared secret generated once by the Apps Script project; add as an encrypted Secret.
- The official Google Forms responder URL is connected in the Pages Functions source code; it does not need a Cloudflare variable.

The checkout remains disabled until the Razorpay keys and authenticated Google Apps Script sync endpoint are configured. Use Test Mode keys first and verify the full payment-to-sheet flow before switching to Live Mode. The checkout amount is server-locked to ₹399.

## WhatsApp notification configuration (Phase 3 — not live yet)
All variables below are optional: every piece of code that uses them fails closed (no-op,
never an error shown to the payer) when they're missing, so the payment path works exactly
the same with or without them. See `docs/HANDOVER.md` and `docs/PHASE2_REMAINING_DESIGN.md`
for the full design.
- `RAZORPAY_WEBHOOK_SECRET` — from Razorpay Dashboard → Settings → Webhooks, after adding
  `https://<site>/api/webhook-razorpay` as a webhook URL subscribed to `payment.captured`
  and `payment.failed`. Add as an encrypted Secret.
- `MSG91_AUTH_KEY` — MSG91 account auth key, once onboarding (P1-1..P1-7) is complete. Add
  as an encrypted Secret.
- `MSG91_WHATSAPP_NUMBER` — the onboarded WABA-integrated number MSG91 sends from
  (+91 6393539579, via WhatsApp Coexistence — confirmed by MSG91 support 2026-12-17).
- `MSG91_WEBHOOK_SECRET` — a secret value you generate yourself, then set as a custom
  header's value in MSG91 Dashboard → WhatsApp → Webhook (MSG91 echoes that header back on
  every delivery callback — confirmed by MSG91 support 2026-12-17, not HMAC-signed). Add as
  an encrypted Secret.
- `MSG91_WEBHOOK_HEADER_NAME` — the header name you chose in that same MSG91 dashboard
  screen (defaults to `X-Webhook-Secret` if unset).
- `MSG91_TEMPLATE_PAYMENT_SUCCESS` / `MSG91_TEMPLATE_PAYMENT_FAILED` /
  `MSG91_TEMPLATE_REGISTRATION_RECEIVED` — Meta-approved template names once Phase 4
  templates are submitted and approved.
- A Cloudflare D1 database bound as `NOTIFICATIONS_DB` — create in Cloudflare dashboard →
  D1, bind it to this Pages project, then run the migration in
  `functions/migrations/0001_create_notifications.sql`.

## Cloudflare Pages
- Production branch: `main`
- Framework preset: `None`
- Build command: blank
- Build output directory: `.` (repository root)

GitHub commits to `main` trigger automatic Cloudflare Pages deployments.

## Before promoting / submitting to a payment provider
1. The official public Google Form URL is already connected in the Pages Functions source code.
2. Add verified WhatsApp/email/contact details.
3. Finalize the legal operator name, address and policy wording.
4. Review the Terms, Privacy and Cancellation & Refund drafts.
5. Verify the webinar schedule, registration, payment and confirmation process.
6. Complete one real payment, verify capture in Razorpay, submit the registration form and test the refund process before ads.

## Photo credits
- Collaborative student group: Vitaly Gariev — [Unsplash photo](https://unsplash.com/photos/diverse-group-of-students-collaborating-around-a-laptop--X4Qx4_4iMU), Unsplash License.
- Instructor guiding learners: Poddar Group of Institutions — [Unsplash photo](https://unsplash.com/photos/teacher-guiding-students-on-computer-in-classroom-ereEoYDIl20), Unsplash License.
- Learner studying at home: Vitaly Gariev — [Unsplash photo](https://unsplash.com/photos/young-woman-working-on-a-laptop-at-home-WrevB3gLLBs), Unsplash License.

## Local preview
Open `index.html` in a browser.

## Running tests
`node --test` (Node 18+, no install needed — uses Node's built-in test runner and the
built-in `fetch`/`crypto.subtle`/`Request`/`Response` globals the Pages Functions already
rely on). Covers Razorpay payment verification (confirms unchanged core behavior),
the Razorpay webhook, the MSG91 adapter, consent validation, and the notification
dedupe logic. See `tests/`.

## Cloudflare deployment trigger
This commit confirms the GitHub repository-access update for Cloudflare Pages. The production site should deploy from the latest `main` branch commit.
