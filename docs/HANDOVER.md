# VARS AI Academy — WhatsApp Automation — Handover & Status

This file is the single source of truth for project status. Both Claude accounts (and any future session) read and update this file. The dashboard artifact is a *view* of this file — if they disagree, this file wins.

Last updated: 2026-12-17
Current focus: MSG91 account created (business name "vars"); WABA onboarding (Connect WhatsApp Business App / Coexistence path) started but blocked on Meta Business Verification for the Founder's Meta Business Portfolio (UrbanLoot Ventures) — status "In review" since 2026-12-16, Meta's own estimate is ~2 working days. Cloudflare D1/webhook setup and Zoom meeting creation are already live.
Decision pending: none for engineering right now — purely waiting on Meta's verification review. Founder will review the 5 template bodies in docs/PHASE4_WHATSAPP_TEMPLATES.md while waiting, and upgrade the Zoom plan (off Basic, to fix the 40-minute cap) closer to the actual webinar date rather than now, since the exact go-live date is still uncertain.
Next step: once Meta Business Verification clears, resume the WABA number-add flow for +91 6393539579 in MSG91 (WhatsApp > Number > Add Number > Connect WhatsApp Business App) — was blocked at the Facebook embedded-signup step with "Your business portfolio is locked, so it can't add phone numbers". This block is a Meta-level gate on the business portfolio itself, not MSG91-specific — no workaround exists via another BSP or direct Cloud API either. Once unblocked and the number is added: get MSG91_AUTH_KEY from the dashboard, configure the webhook custom header (MSG91_WEBHOOK_SECRET / MSG91_WEBHOOK_HEADER_NAME) in MSG91 Dashboard > WhatsApp > Webhook pointed at `/api/webhook-msg91`, submit the 5 templates for Meta approval (P4-2), and fill in all MSG91_* secrets in Cloudflare. Phase 6 (controlled live test) and Phase 7 (production) remain explicit-approval gates per the Founder's own brief — not started, and won't be without that approval.
Overall status: On track. No blockers from engineering side; Meta's Business Verification review (external, ~2 working days from 2026-12-16) is the critical path right now.

**Gmail connector note (2026-12-17, resolved):** Gmail tools were not visible earlier in this session but loaded successfully later (3 accounts available: default, Anuveester, Urbanloot Ventures). The MSG91 email was sent from the Urbanloot Ventures account.

## APPS SCRIPT RECOVERY AUDIT (2026-12-17) — RESOLVED

Founder reported the Spreadsheet's bound `Code.gs` (via Extensions → Apps Script) showed only an empty default `myFunction()`, and asked to recover the "old code" with Razorpay sync.

**Finding: nothing was lost.** The real system lives in a separate **standalone** Apps Script project named **"VARS AI Registration System"** (project ID `12snu84RmSiE9NIASZBCGA6KAwkYvCQU6WHvBfBIkaxzf6i0e_ZqX-yQe`), not bound to the Spreadsheet. It holds the full system: form setup (one-time, already run), `onVARSFormSubmit` trigger, `doPost` webhook (matches the `REGISTRATION_SYNC_URL`/`REGISTRATION_SYNC_SECRET` contract used by `functions/api/verify-payment.js`), idempotent payment-matching logic, and a WhatsApp assisted-send workflow (`wa.me` draft links in the sheet — a human still has to click Send).

Details and full reconstructed source: [`docs/APPS_SCRIPT_BACKUP_2026-12-17.md`](APPS_SCRIPT_BACKUP_2026-12-17.md).

Key points:
- Project history: only 2 versions existed before this audit, both from Dec 13, 2026, both by Anuj Pratap — no older/different code exists elsewhere.
- Diffed Version 1 (10:55 AM, was active) against the Current-version draft (12:32 PM): the only difference was the entire WhatsApp assisted-send workflow (`refreshVARSWhatsAppDraftForRow_` and helpers) being new in the draft — `doPost`, payment verification, and matching logic were byte-identical. Purely additive, no risk to the payment path.
- **Action taken (with Founder approval):** created **Version 2** (Dec 17, 10:24 AM) from the draft and updated the active deployment to point to it. Web app URL and Deployment ID stayed the same — no Cloudflare change needed.
- **Verified (with Founder approval):** Cloudflare Pages `REGISTRATION_SYNC_URL` was confirmed via screenshot to exactly match the Apps Script deployment URL (value redacted from this doc, see `docs/APPS_SCRIPT_BACKUP_2026-12-17.md` for why). `RAZORPAY_KEY_ID` is still `rzp_test_...` — system is in Test Mode, as expected at this stage.
- 1 trigger (form submit → `onVARSFormSubmit`), 0% error rate.
- Live Sheet data proves the payment-matching flow already works end-to-end: 2 Payment Records rows (1 matched, 1 waiting), 1 Registration Tracker row marked PAID with a real Razorpay transaction reference.
- No stale date issue: WhatsApp Templates sheet already shows the current 20 Dec 2026 date; the older "12 December" text was only historical seed code, already overwritten live by `updateVARSWebinarSchedule()`.
- No deletions, no data loss, no trigger changes. The only write action was the approved new deployment version.

## STATUS BOARD

Status values: done, progress, awaiting, decision, notstarted, backlog, deferred, blocked

### Phase 0 — Audit
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P0-1 | Repo clone & structure audit | Cloned github.com/anuveester/vars-ai-academy-website, verified branch/commits/structure | 2026-12-17 | done |
| P0-2 | Razorpay payment flow audit | Read create-order.js and verify-payment.js — verification logic is solid, no webhook exists | 2026-12-17 | done |
| P0-3 | Frontend flow audit | Read script.js and index.html registration/payment UI, confirmed WhatsApp number already collected | 2026-12-17 | done |
| P0-4 | Secrets leak scan | Grepped repo for API keys/secrets — none committed, only env.* references | 2026-12-17 | done |
| P0-5 | Hardcoded event date/time locations found | Date/time hardcoded in 7 places across 4 files, no central config | 2026-12-17 | done |
| P0-6 | Google Apps Script (Code.gs) source review | Found via standalone project "VARS AI Registration System"; full recovery audit done, backed up to APPS_SCRIPT_BACKUP_2026-12-17.md | 2026-12-17 | done |

### Phase 1 — MSG91 Readiness
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P1-1 | WABA ownership & portability clarification | Answered: Embedded Signup connects/creates the WABA in our own Meta Business Portfolio; we keep admin control; a credit line (if any) only ties billing to the signup partner, not asset ownership | 2026-12-17 | done |
| P1-2 | Jio Haptik credit line clarification | Answered: MSG91 uses a prepaid wallet model, not a credit line, for billing | 2026-12-17 | done |
| P1-3 | Minimum wallet recharge confirmation | Answered: ₹500 minimum (India) | 2026-12-17 | done |
| P1-4 | Webhook authentication method confirmation | Answered: a custom header (name + value we choose in MSG91 Dashboard > WhatsApp > Webhook) echoed back on every callback — not HMAC. functions/lib/msg91-adapter.js's verifyWebhook updated to match | 2026-12-17 | done |
| P1-5 | Meta Business Verification requirement check | Answered: "strongly recommended", not stated as mandatory; coexistence requires the number to already have 30+ days of active WhatsApp Business App conversation history | 2026-12-17 | done |
| P1-6 | Billing start date / free-month validity | Answered: ₹500/month platform fee, waived for the onboarding calendar month + the next month; charges start the 3rd month | 2026-12-17 | done |
| P1-7 | Number coexistence question | Answered: yes, +91 6393539579 can run Coexistence — app and API work simultaneously, no loss of chats/contacts/groups. **Open check for Founder:** confirm this number already has 30+ days of active Business App conversation history (P1-5's stated requirement) | 2026-12-17 | decision |

**P1-1..P1-7 email sent** 2026-12-17 to support@msg91.com from urbanlootventures@gmail.com; MSG91's automated support reply arrived the same day answering all 7 — full text in the session log below. Still open: Founder to confirm the 30-day activity requirement for the number, then proceed with MSG91 account signup.

### Phase 2 — System Design
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P2-1 | Cloudflare D1 schema design | Propose notification tracking table — needs Founder approval (new dependency, free tier) | 2026-12-17 | done |
| P2-2 | Razorpay server-side webhook design | Designed functions/api/webhook-razorpay.js — signature verification, idempotent vs client callback | 2026-12-17 | done |
| P2-3 | Idempotency/dedupe rule design | Design dedupe key (payment_id + notification_type) to prevent duplicate WhatsApp sends | 2026-12-17 | done |
| P2-4 | MSG91 provider adapter design | Designed sendTemplate/verifyWebhook/parseStatus interface in functions/lib/msg91-adapter.js | 2026-12-17 | done |
| P2-5 | Centralized event-config design | Designed functions/lib/event-config.js, single source for webinar date/time used by all files | 2026-12-17 | done |
| P2-6 | WhatsApp consent checkbox UX | Designed opt-in checkbox copy/placement on registration form + create-order.js validation | 2026-12-17 | done |

### Phase 3 — Local Implementation
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P3-1 | Build Razorpay webhook handler | functions/api/webhook-razorpay.js built AND live: RAZORPAY_WEBHOOK_SECRET set in Cloudflare, matching Test Mode webhook created in Razorpay (payment.captured + payment.failed -> /api/webhook-razorpay) | 2026-12-17 | done |
| P3-2 | Build MSG91 adapter + notification service | functions/lib/msg91-adapter.js + functions/lib/notifications.js built; sendTemplate fails closed until MSG91_AUTH_KEY exists (depends on P1-1..P1-6 vendor answers, blocked on MSG91 account creation) | 2026-12-17 | progress |
| P3-3 | Build D1 notification table + migration | Live: D1 database `vars-ai-notifications` created, migration run via D1 Console, bound to Pages project as NOTIFICATIONS_DB, verified via a production redeploy | 2026-12-17 | done |
| P3-4 | Centralize event config across files | functions/lib/event-config.js built and wired into create-order.js, config.js, index.html (3 of 5 spots via JS) and script.js; meta description + README left manual (no runtime/SEO benefit to JS-filling a <meta> tag) | 2026-12-17 | done |
| P3-5 | Add WhatsApp consent checkbox | index.html registration form + create-order.js validation + payment-sync.js audit trail — done, required checkbox, unchecked by default | 2026-12-17 | done |
| P3-6 | Build MSG91 delivery webhook handler | functions/api/webhook-msg91.js built; verifyWebhook auth scheme is a placeholder pending MSG91's answer to P1-4 | 2026-12-17 | progress |

### Phase 4 — Templates
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P4-1 | Draft 5 WhatsApp templates | Registration Received, Payment Successful, Reminder, Update, Payment Failed — drafted in docs/PHASE4_WHATSAPP_TEMPLATES.md, pending Founder wording review | 2026-12-17 | done |
| P4-2 | Submit templates for Meta approval | Founder submits via MSG91 dashboard (external, not engineering) | — | blocked |

### Phase 5 — Testing
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P5-1 | Automated test suite | 18 cases in tests/ (node --test, no install needed) covering Razorpay webhook, MSG91 adapter, consent validation, notification dedupe | 2026-12-17 | done |
| P5-2 | Full regression testing | git diff + a dedicated test confirm verify-payment.js's core logic and response shape are byte-identical to pre-Phase-3; all 18 tests pass | 2026-12-17 | done |

### Phase 6 — Controlled Live Test
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P6-1 | Configure MSG91 secrets in Cloudflare | Needs explicit Founder approval | — | decision |
| P6-2 | Onboard real VARS AI number | +91 63935 39579 — needs explicit Founder approval | — | decision |
| P6-3 | Send test message to own number | Needs explicit Founder approval | — | decision |
| P6-4 | End-to-end Razorpay test flow | Full payment→notification test in controlled mode | — | notstarted |

### Phase 7 — Production Release
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P7-1 | Final checklist & backup | Rollback plan, secrets, monitoring review | — | notstarted |
| P7-2 | Production deploy approval | Needs explicit Founder approval before going live | — | decision |

## SESSION LOG
| Date | Account | What happened |
|---|---|---|
| 2026-12-17 | .claude-account2 | Cloned repo, read all backend/frontend files, confirmed: no Razorpay webhook, no MSG91 code yet, WhatsApp number already collected at checkout, no WhatsApp consent checkbox, event date/time hardcoded in 7 places, no leaked secrets, Apps Script source not in repo. Saved working-style + engineering-methodology + project memory. |
| 2026-12-17 | .claude-account2 | Presented full Phase 1–7 roadmap to Founder. Awaiting 3 decisions: D1 approval, who runs MSG91 clarification, Apps Script source sharing. Created this HANDOVER.md as status source of truth. |
| 2026-12-17 | .claude-account2 | Built Control Center dashboard artifact reading from this file. Received Founder's Apps Script recovery request: Spreadsheet's bound Code.gs appeared empty. Investigated live via Chrome (Google Drive → Apps Script editor), found the real code in a separate standalone project "VARS AI Registration System", confirmed nothing was lost (only 2 versions, both Dec 13), found active deployment pinned to an older version than the editor's current draft, backed up full reconstructed source to APPS_SCRIPT_BACKUP_2026-12-17.md. Read-only — no code, deployments, or triggers changed. |
| 2026-12-17 | .claude-account2 | With Founder's explicit approval: diffed Version 1 vs current draft (only diff was the additive WhatsApp assisted-send workflow; doPost/payment logic untouched), created Apps Script Version 2, and updated the active deployment to it (same web app URL, no Cloudflare change needed). Separately verified via Founder-provided screenshot that Cloudflare `REGISTRATION_SYNC_URL` exactly matches the deployment URL; confirmed `RAZORPAY_KEY_ID` is still Test Mode. Updated dashboard artifact and this file to reflect resolution. |
| 2026-12-17 | .claude-account2 | Founder approved D1 as new dependency; designed P2-1 (notifications table schema) + P2-3 (dedupe_key rule per notification type) in docs/PHASE2_D1_NOTIFICATIONS_SCHEMA.md — design only, no D1 database created yet. For MSG91 outreach (P1-1..P1-6), Founder wanted Claude to email MSG91 directly via a Gmail connector; found 3 "claude.ai Gmail" entries connected at account level but no Gmail tools exposed to this CLI session — asked Founder to restart Claude Code; offered Claude-in-Chrome or draft-only as fallbacks. No email sent yet. |
| 2026-12-17 | .claude-account2 | Designed remaining Phase 2 items — P2-2 (Razorpay webhook: signature verification via new RAZORPAY_WEBHOOK_SECRET, shared sync logic, idempotent against the existing client-callback path), P2-4 (MSG91 adapter interface: sendTemplate/verifyWebhook/parseStatus), P2-5 (event-config: single source replacing the 8 hardcoded date/time copies across index.html/create-order.js/script.js), P2-6 (WhatsApp consent checkbox: copy, placement, required-field validation, audit trail into the Sheet sync) — in docs/PHASE2_REMAINING_DESIGN.md. Design only, consistent with code already read; no files changed. Phase 2 is now fully design-complete; next is Founder sign-off, then Phase 3 build. |
| 2026-12-17 | .claude-account2 | Committed docs/ (HANDOVER.md, both Phase 2 design docs, Apps Script backup) to git — redacted the live Apps Script webhook URL/deployment ID from the backup doc first since the repo is public on GitHub and the URL doesn't need to be there for the backup to be useful. Set local-only git identity (anuveester@gmail.com) since none was configured on this machine; did not touch global config. Commit not pushed. |
| 2026-12-17 | .claude-account2 | Founder asked to move straight to Phase 3 build today. Extracted functions/lib/payment-sync.js (Sheet sync, byte-identical logic to the original inline code in verify-payment.js) and functions/lib/event-config.js, then built: functions/api/webhook-razorpay.js (P3-1, signature-verified, idempotent with verify-payment.js via shared dedupe key), functions/lib/msg91-adapter.js + functions/lib/notifications.js (P3-2, fail-closed until MSG91 credentials exist), functions/migrations/0001_create_notifications.sql (P3-3, D1 database/binding itself is a dashboard action), event-config wired into create-order.js/config.js/index.html/script.js (P3-4), WhatsApp consent checkbox in index.html + create-order.js validation + styles.css (P3-5), functions/api/webhook-msg91.js (P3-6, verifyWebhook is a placeholder pending MSG91's P1-4 answer). verify-payment.js's existing behavior and response shape are unchanged — only extracted to the shared lib and given a non-blocking notification call wrapped in try/catch. All 9 touched/new JS files passed `node --check` as ES modules. Not yet deployed or tested against a live Cloudflare environment. |
| 2026-12-17 | .claude-account2 | Drafted all 5 Phase 4 WhatsApp templates (P4-1) in docs/PHASE4_WHATSAPP_TEMPLATES.md — Utility category, variable lists mapped to data already available in the codebase. Flagged 2 open decisions for Founder before Phase 5: how registration_received gets triggered (Apps Script has no path to MSG91 today) and what live-session platform the reminder template's join link should point to (none exists anywhere in the repo yet). Not submitted to Meta — blocked on MSG91/WABA onboarding (Phase 1). |
| 2026-12-17 | .claude-account2 | Founder decided both open items: registration_received triggers via website polling (not an Apps Script change) and the live session will be on Zoom. Wired `notifyRegistrationReceived()` into verify-payment.js and webhook-razorpay.js, gated on `registrationSync.matched` — accepted limitation: only catches form-before-payment, not form-after-payment (needs a new Apps Script -> Cloudflare call, deferred). Added `eventConfig.zoomJoinLink` placeholder (empty, Founder to fill in once the Zoom meeting exists) and `MSG91_TEMPLATE_REGISTRATION_RECEIVED` to README. All edited files re-passed `node --check`. |
| 2026-12-17 | .claude-account2 | Phase 5 (P5-1/P5-2): wrote 18 tests under tests/ using Node's built-in test runner (no new dependency) — a fake in-memory D1 (tests/helpers/fake-d1.mjs) to exercise the dedupe/UNIQUE-constraint logic without a real database, and global-fetch mocking for Razorpay/MSG91/Apps Script calls. Also did a line-by-line `git diff` of verify-payment.js/create-order.js against the pre-Phase-3 commit to confirm the core payment-verification logic is untouched (only extracted to shared libs + non-blocking notification calls added) — a dedicated test now locks in that the response shape the frontend relies on hasn't changed. All 18 tests pass. Engineering-side work for Phases 1-5 is now complete except items that need a live MSG91 account or Founder dashboard actions (listed in "Next step" above) — nothing further to build until those land. |
| 2026-12-17 | .claude-account2 | Via Chrome browser automation on Founder's logged-in sessions (each sensitive step confirmed with Founder first): (1) Cloudflare — created D1 database `vars-ai-notifications`, ran the notifications-table migration through the D1 Console, bound it to the vars-ai-academy Pages project as `NOTIFICATIONS_DB`, generated and saved `RAZORPAY_WEBHOOK_SECRET` as an encrypted secret, retried the production deployment so both take effect (confirmed live via `/api/config`). (2) Razorpay (Test Mode) — created a webhook at `/api/webhook-razorpay` subscribed to `payment.captured` and `payment.failed`, using the same secret. (3) Zoom — Founder's existing account, created the webinar meeting (Dec 20 2026, 11:00 AM India, ID 860 5292 6073), filled the join link into `eventConfig.zoomJoinLink`. Flagged and left open: Zoom account is Basic plan (40-min cap vs. the 2-2.5hr webinar) — needs a plan upgrade before go-live. MSG91 needs a brand-new account; account creation is outside what this session does. |
| 2026-12-17 | .claude-account2 | Founder confirmed +91 6393539579 currently has WhatsApp Business App active with real conversations — added P1-7 to track the coexistence question specifically for this number. Using Gmail (Urbanloot Ventures account, now loaded and working after a prior session couldn't see Gmail tools), sent an email to support@msg91.com covering all of P1-1..P1-7. Drafted first, shown to Founder, sent only after explicit "haan" confirmation. |
| 2026-12-17 | .claude-account2 | MSG91's automated support reply arrived within a minute, answering all 7 points (see P1-1..P1-7 rows above for the summary). Most useful: webhook auth is a custom header (not HMAC) — updated functions/lib/msg91-adapter.js's verifyWebhook to check a header (MSG91_WEBHOOK_SECRET's value, under MSG91_WEBHOOK_HEADER_NAME, default "X-Webhook-Secret") instead of the placeholder query-param scheme; updated its test and README's env var docs to match. Flagged one open item for Founder: coexistence needs 30+ days of existing WhatsApp Business App activity on the number — Founder should confirm that holds before relying on coexistence. All 19 tests pass. |
| 2026-12-17 | .claude-account2 | Founder confirmed the 30-day activity requirement is met. Signed up for MSG91 via Chrome automation (Founder did email/mobile OTP themselves) — account "vars" created on urbanlootventures@gmail.com. Started WABA onboarding: WhatsApp > Number > Add Number > "Connect WhatsApp Business App" (the Coexistence path) > accepted prerequisites > Founder logged into Facebook Login for Business himself (identity/OAuth step, left to Founder by design). Blocked at "Add your WhatsApp phone number": Meta returned "Your business portfolio is locked, so it can't add phone numbers to any of its WhatsApp accounts." Founder's Meta Business Portfolio (UrbanLoot Ventures) has Business Verification "In review" since 2026-12-16 (Meta's own estimate: ~2 working days) — this is a hard gate at the Meta business-portfolio level, not something any BSP or direct-Cloud-API path can route around. Founder will wait for verification to clear, review the 5 WhatsApp templates in the meantime, and deliberately deferred the Zoom plan upgrade to closer to the actual webinar date (go-live date still not fully certain). Nothing further to do here until Meta's review completes. |
