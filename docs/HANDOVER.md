# VARS AI Academy — WhatsApp Automation — Handover & Status

This file is the single source of truth for project status. Both Claude accounts (and any future session) read and update this file. The dashboard artifact is a *view* of this file — if they disagree, this file wins.

Last updated: 2026-12-17
Current focus: All of Phase 2 is now design-complete. P2-1/P2-3 (notification schema + dedupe rule) in docs/PHASE2_D1_NOTIFICATIONS_SCHEMA.md; P2-2/P2-4/P2-5/P2-6 (Razorpay webhook, MSG91 adapter interface, event-config, consent checkbox UX) in docs/PHASE2_REMAINING_DESIGN.md. MSG91 vendor contact still handed to Founder (Gmail connector not yet usable from this session — see below).
Decision pending: Founder to review both Phase 2 design docs and sign off on Phase 2 as a whole before Phase 3 build starts. Also: Founder to restart this session/CLI so the account's Gmail connector tools load, then decide who actually emails MSG91 (Founder vs Claude-drafted).
Next step: Founder sign-off on Phase 2 design (both docs), then Phase 3 build starts (P3-1 through P3-6, in the order listed in the status board).
Overall status: On track. No blockers from engineering side; MSG91 vendor clarification still awaiting outreach.

**Gmail connector note (2026-12-17):** `claude mcp list` shows 3 "claude.ai Gmail" entries connected at account level, but no Gmail tools were exposed to this CLI session (ToolSearch found none). Likely a web/app-session-only connector not wired into this Code session. Founder asked to restart Claude Code to see if tools load after restart; fallback options offered: Claude-in-Chrome automation on Founder's logged-in Gmail tab, or Claude drafts the MSG91 email text for Founder to send manually.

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
| P1-1 | WABA ownership & portability clarification | Confirm WABA is in our own Meta Business Portfolio and portability if Credit Line applies | 2026-12-17 | awaiting |
| P1-2 | Jio Haptik credit line clarification | Confirm whether onboarding uses a credit line and its lock-in effect | 2026-12-17 | awaiting |
| P1-3 | Minimum wallet recharge confirmation | Get exact minimum prepaid recharge amount from MSG91 | 2026-12-17 | awaiting |
| P1-4 | Webhook authentication method confirmation | Get MSG91's webhook signature/auth verification method | 2026-12-17 | awaiting |
| P1-5 | Meta Business Verification requirement check | Confirm if Meta Business Verification is mandatory before coexistence | 2026-12-17 | awaiting |
| P1-6 | Billing start date / free-month validity | Confirm exact validity window of the 2 free platform-fee months | 2026-12-17 | awaiting |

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
| P3-1 | Build Razorpay webhook handler | functions/api/webhook-razorpay.js | — | notstarted |
| P3-2 | Build MSG91 adapter + notification service | functions/lib/notifications.js | — | notstarted |
| P3-3 | Build D1 notification table + migration | schema + migration script | — | notstarted |
| P3-4 | Centralize event config across files | functions/lib/event-config.js referenced everywhere | — | notstarted |
| P3-5 | Add WhatsApp consent checkbox | index.html registration form | — | notstarted |
| P3-6 | Build MSG91 delivery webhook handler | functions/api/webhook-msg91.js | — | notstarted |

### Phase 4 — Templates
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P4-1 | Draft 5 WhatsApp templates | Registration Received, Payment Successful, Reminder, Update, Payment Failed | — | notstarted |
| P4-2 | Submit templates for Meta approval | Founder submits via MSG91 dashboard (external, not engineering) | — | blocked |

### Phase 5 — Testing
| ID | Title | Description | Date | Status |
|---|---|---|---|---|
| P5-1 | Automated test suite (20 cases) | Duplicate payments, API timeouts, failed webhooks, etc. | — | notstarted |
| P5-2 | Full regression testing | Re-verify existing payment flow untouched | — | notstarted |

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
