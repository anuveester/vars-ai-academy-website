# Builder Program enrolment upgrade: Phase 4 Pre-Production Pack

**Prepared:** 25 Dec 2026 ~22:45 IST, for Founder review. **Nothing in this pack has been executed in production.**
**Branch:** `feature/program-booking` (local only, not pushed). **Production:** still `main` @ `57555ff`.

**Legend:**
- `[ ]` not done
- `[x]` done and verified
- **Owner** says who does it:
  - **F** = Founder (dashboards, secrets, approvals, real money)
  - **C** = Claude (code, tests, reading, reports)

---

## 0. Go/No-Go summary

| Gate | State | Blocking? |
|---|---|---|
| 115/115 automated tests on the branch | ✅ | — |
| Local visual check (admin + student screens) | ✅ | — |
| **Razorpay Live webhook working** | ❌ **DISABLED: every delivery since 22 Dec returns 400 (signature mismatch)** | **YES**. Coupon price lock and the browser-closed recovery depend on it (see R1) |
| Preview isolation proven | ⏳ not checked (dashboard) | Only for Preview testing (otherwise skip, §4) |
| ENROLLMENT_LINK_SECRET in Production | ⏳ not set (by design) | YES, for resume, balance and recovery |
| Migration 0010 preflight in production D1 | ⏳ | YES |
| Legacy reconciliation (27 Dec payments) | ⏳ after the webinar | YES, before booking is enabled |
| Founder explicit go-live approval | ⏳ | YES |

---

## 1. Feature branch and commit verification (C)

```powershell
git -C repo branch --show-current          # expect: feature/program-booking
git -C repo log --oneline main..HEAD       # expect: the hardening commit(s) on top of 85a971d
git -C repo status --short                 # expect only: docs/HANDOVER.md, docs/VARS_DUTY.md (uncommitted, never pushed)
git -C repo log --oneline -1 main          # expect: 57555ff (production)
```

**Checks:**
- [ ] No secret in the diff: `git -C repo diff main..HEAD | Select-String -Pattern "rzp_live|whsec_|re_[A-Za-z0-9]{10}|ENROLLMENT_LINK_SECRET="` returns nothing except the variable *name*.
- [ ] No PII in the diff (test fixtures use example.com only).

## 2. Git diff review (C prepares, F approves)

Files and their purpose are listed in `PROGRAM_ENROLLMENT_DESIGN.md` §12/§16.

**Review focus:**
- [ ] `functions/api/webhook-razorpay.js`: the program branch is entered only for non-webinar amounts. The webinar branch (900/9900) is byte-for-byte unchanged.
- [ ] `functions/api/create-order.js`, `verify-payment.js`, `script.js`, `index.html` are **unchanged** (`git diff main..HEAD --stat` must not list them).
- [ ] `program.html` copy: the only public text changes are the two approved lines plus the new states.
- [ ] `refund.html` §5 v3 (approved). **Set "Last updated" to the real publish date when it goes live** (currently 28 December 2026).

## 3. D1 migration preflight (F runs read-only queries in the production D1 console, C reviews the output)

1. **Name collision check** (expect 0 rows):
   ```sql
   SELECT name FROM sqlite_master WHERE name IN ('program_students','program_orders','program_payments','coupon_usage',
     'program_audit','program_email_log','program_recover_attempts','program_backfill_exceptions');
   ```
2. **Legacy ledger snapshot** (record the numbers):
   ```sql
   SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS paise FROM program_enrollments;
   ```
3. **Apply 0010** (only on go-live day, after Founder approval): paste `functions/migrations/0010_program_enrollment_lifecycle.sql` into the console. It is additive, `IF NOT EXISTS` and safe to re-run.
4. **Post-check:** step 1 returns 8 rows; the step 2 numbers are unchanged; `PRAGMA index_list('program_students');` shows `program_students_live_email`.
5. **Rollback of the migration** (only if the tables are empty): `0010_down.sql`. A code rollback does not need it.

## 4. Preview environment isolation proof (F + C, read-only)

A Cloudflare Pages branch push creates a Preview deployment that uses the **Preview** environment's bindings and variables.

**Proof needed** (Cloudflare → Workers & Pages → project → Settings → Bindings and Variables & Secrets, *Preview* tab):
- [ ] Preview `NOTIFICATIONS_DB` is **absent** or a **different** database from the production `vars-ai-notifications`.
- [ ] Preview `RAZORPAY_KEY_ID` is absent or starts with `rzp_test_`.
- [ ] Preview `RESEND_API_KEY` is absent, or the Founder accepts emails going only to his test addresses.

**If any item is not provable, Preview testing is SKIPPED.** Safe alternatives, in order:
- **A. Separate staging project (recommended if Preview is shared).** A new Pages project `vars-ai-staging` with its own D1 (`vars-ai-staging-db`), Razorpay **Test Mode** keys and its own webhook to `https://vars-ai-staging.pages.dev/api/webhook-razorpay`. It is deployed by direct upload (`wrangler pages deploy`, no Git push), so production bindings are physically separate. It costs nothing on the free tier. Creating it needs Founder approval because it creates resources.
- **B. Local harness only** (already done: real code, real SQLite, fake Razorpay and Resend), then the controlled production test in §12 on the Founder's own details with the smallest amounts (₹499 booking, then a refund).

## 5. Razorpay Test Mode key verification (F)

Only for Preview or staging:
- [ ] The key ID starts with `rzp_test_`.
- [ ] A test order and test payment show in the Razorpay dashboard with the **Test Mode** toggle on, and never in Live.

## 6. Preview-specific secret verification (F)

- [ ] Preview/staging `ENROLLMENT_LINK_SECRET` ≠ Production. Generate each separately with the clipboard command (design §7) and never reuse.
- [ ] Preview/staging `RAZORPAY_WEBHOOK_SECRET` equals the secret of the **Test Mode** webhook that points to the preview/staging URL.

## 7. Razorpay `payment.captured` webhook verification (F; C reads logs)

**Finding (25 Dec 22:40, read-only):**
- The Live webhook `https://vars-ai-academy.pages.dev/api/webhook-razorpay` has status **Disabled**.
- In the last 7 days every delivery after 22 Dec 15:35 returned **400**. Our handler answers 400 only for "Invalid webhook signature", so the secret saved in Razorpay's Live webhook ≠ Cloudflare `RAZORPAY_WEBHOOK_SECRET`.
- The "200" entries on 18–22 Dec were redirect hops that never reached our code (HANDOVER 22 Dec).
- The P3-1 note says the secret was matched for the **Test Mode** webhook only.
- **Impact today:** the production webinar safety net is off, so a ₹9 payment whose browser callback is lost is not synced (same failure as the 24 Dec 01:46 payment).

**Fix** (F; a production change, so it needs explicit approval):
1. Generate one new random value locally (clipboard command).
2. Razorpay → Developers → Webhooks → this webhook → Edit → paste it into **Secret**, events `payment.captured` + `payment.failed`, **Enable**, Save.
3. Cloudflare → Pages project → Settings → Variables & Secrets → Production → `RAZORPAY_WEBHOOK_SECRET` → replace with the same value. Redeploy (or wait for the next deploy; Pages picks up the new secret only on a deployment).
4. Verify: Razorpay "Replay events" or the next real payment shows **200** in the webhook log. C checks the log read-only.

**Go-live gate:** at least one `payment.captured` with **200** after the fix, before booking is enabled.

## 8. Resend sender/domain delivery test plan (F approves, C runs on go-live day)

- [ ] The domain `varsaiacademy.com` is Verified in Resend (DKIM/SPF/DMARC, done 24 Dec).
- [ ] The sender `enroll@varsaiacademy.com` is on the verified domain, so no extra setup is needed.
- [ ] Test: during the §12 controlled test, the booking, price-lock (if coupon) and enrolled emails reach the Founder's Gmail **inbox** (not spam). Check the headers for `dkim=pass` and `spf=pass`.
- [ ] Idempotency: Resend keeps a key for 24 hours and needs the same payload (Founder-verified). The code always resends the stored payload with the same key. An "unknown" email past 24 hours needs a Resend → Emails check plus explicit admin confirmation, then goes out under a new audited key.
- [ ] Rollback: if mail lands in spam, payments are unaffected; the admin uses "Copy resume link" and WhatsApp.

## 9. Existing 27 December legacy full-payment reconciliation (C + F)

Webinar day (27 Dec) runs on the **current** checkout; full payments land in `program_enrollments`.

On go-live day, before booking is enabled:
1. **Razorpay:** Live → Payments → filter Captured, 26–28 Dec, then the order notes `product = VARS AI Builder Program`. Record the count and the sum.
2. **D1:** `SELECT COUNT(*), SUM(amount) FROM program_enrollments;`
3. Both must match. Any Razorpay payment missing from D1 (callback lost while the webhook was disabled) is a **legacy gap**: list it and the Founder decides (insert it as a legacy row by hand, with values only from the Razorpay payment page).

## 10. Backfill dry-run (C, admin panel)

- Admin → Builder Program → "Legacy full payments → backfill" → **Dry run**. Nothing is written.
- **Expected:** `scanned` = D1 legacy count, `imported` + exceptions = scanned, `reconciliation.balanced = true`.
- **Exceptions:**
  - `DUPLICATE_EMAIL`: the same person paid twice; refund one manually.
  - `AMOUNT_UNKNOWN`
  - `NO_EMAIL`
  - `SEAT_CONFLICT`: more than 20 seats.

  Each needs a Founder decision. Import runs only after the Founder's OK; then a re-run must show `imported 0, alreadyImported = previous imported`.

## 11. Seat count and capacity reconciliation (C)

After the import:
- Admin KPI "Seats reserved" = legacy imported (non-conflict) + new bookings/full.
- `SELECT COUNT(*) FROM program_students WHERE seat_state='RESERVED';` matches the KPI.
- If reserved ≥ 20 before booking opens, **do not enable booking** (Founder decides on capacity first).

## 12. ₹499 booking and ₹2,001 balance end-to-end test plan (controlled production test, F pays)

Precondition: §7 webhook fixed, §3 migration applied, secret set, code deployed with `bookingEnabled=false`, backfill done. Then set `bookingEnabled=true`, deploy, and on the Founder's own details:

| Step | Action | Expected |
|---|---|---|
| E1 | Quote with WEBINAR499 (before 29 Dec 23:59 IST) | ₹2,500; booking ₹499; balance ₹2,001 |
| E2 | Reserve seat ₹499 (UPI) | "Seat Reserved", then price lock within about a minute (webhook) |
| E3 | Check the email | Booking email (and price-lock email) in inbox, resume link `/program#e=…` |
| E4 | Open the resume link in another browser | The same state; the token disappears from the address bar |
| E5 | Pay the balance | ₹2,001 checkout, then "Enrollment Confirmed", enrolled email |
| E6 | Admin | Paid ₹2,500, final ₹2,500, coupon used +1, audit trail, 2 payments |
| E7 | Duplicate safety | Press browser back/refresh after paying: no second payment and no state change |
| E8 | Refund test | §13 on this enrolment |

**Total real money:** ₹2,500, fully refunded in §13. A cheaper alternative is ₹499 booking + refund only, skipping the balance; the balance path is then covered by automated tests only.

## 13. Refund test plan (F does the refund in Razorpay; C verifies)

1. Admin → enrolment → **Mark refund requested**: the status becomes REFUND_PENDING and the seat is released.
2. Razorpay Live → the payment → **Refund** (full).
3. Copy the `rfnd_…` id → Admin → **Mark refunded**: the server fetches the refund and checks the payment id and `processed`, then REFUNDED.
4. Negative check: a wrong `rfnd_` id or a not-yet-processed refund is refused.
5. The refund email or WhatsApp to the student (Founder's own number in the test) is manual.

## 14. ₹9 webinar checkout regression (C before deploy, F after)

- [ ] Automated: the existing suites pass (create-order, verify-payment, webhook-razorpay, payment-sync, sync-payment).
- [ ] `git diff main..HEAD -- functions/api/create-order.js functions/api/verify-payment.js script.js index.html` is empty.
- [ ] After deploy: open https://varsaiacademy.com; the ₹9 button opens Razorpay with ₹9 (no payment needed). The admin "Students report" still loads.
- [ ] After the §7 webhook fix: the next real ₹9 payment shows 200 in the webhook log and lands in the Tracker.

## 15. Rollback and kill-switch procedure (F executes, C guides)

| Situation | Action | Time |
|---|---|---|
| Any serious bug after deploy | Cloudflare → Pages → Deployments → previous production deployment (`57555ff`) → **Rollback** | ~1 min |
| Booking misbehaves but full payment is fine | Set `COHORT.bookingEnabled=false` in `functions/lib/program.js`, commit, deploy (page shows full payment only) | ~5 min |
| Emails misbehave | Remove/rename `RESEND_API_KEY` in Production → redeploy (emails become "unavailable"; payments unaffected) | ~5 min |
| Resume links leaked/abused | Admin "Revoke links" per enrolment, or rotate `ENROLLMENT_LINK_SECRET` (all links die; admin re-sends) | minutes |

**Notes:**
- **Before rolling back after bookings exist:** export the admin list (the old admin cannot read the new tables). New tables and rows stay in place, so no data is lost.
- The migration is **not** rolled back unless the tables are empty (`0010_down.sql`, manual).

## 16. Production deployment checklist (28 Dec, only with explicit Founder approval)

1. [ ] F: approve this pack (and the diff).
2. [ ] F: fix the Razorpay webhook (§7) and confirm one 200.
3. [ ] F: add Production `ENROLLMENT_LINK_SECRET` (clipboard command; never in chat).
4. [ ] F+C: §3 preflight, then apply 0010, then post-check.
5. [ ] C: set `bookingEnabled=false`, merge `feature/program-booking` → `main` (F approves the push), deploy.
6. [ ] C: smoke test. /program loads, the quote works, full payment button only, admin loads with KPIs, /api/program-status answers 404 to junk.
7. [ ] C: §9 reconciliation, then §10 dry run, then F approves, then import, then the re-run shows 0.
8. [ ] C: §11 seat check.
9. [ ] F: approve enabling booking. C: `bookingEnabled=true`, deploy.
10. [ ] F+C: §12 controlled test, then §13 refund test.
11. [ ] C: §14 regression.
12. [ ] C: HANDOVER row; `SALES_SCRIPTS.md` / admin "Copy WhatsApp message" mention ₹499 booking only after step 10 passes.
13. [ ] F: update the `refund.html` "Last updated" date if it is not 28 Dec.

---

## Risk report

| # | Risk | Likelihood | Impact | Mitigation / status |
|---|---|---|---|---|
| R1 | **Live webhook disabled (signature mismatch)** | Present now | High: coupon bookings stay "price pending"; browser-closed payments are not recorded by the server | §7 fix is a **go-live blocker**. Also affects today's ₹9 webinar safety net: fix it as soon as the Founder approves, independent of this feature |
| R2 | Preview shares production bindings | Unknown | High (real data or money in tests) | §4: prove isolation or skip Preview (staging project or local harness) |
| R3 | Code never run on real D1 / Razorpay | Certain until §12 | Medium | Migration preflight, controlled test with refund, kill-switch, 1-min rollback |
| R4 | Resend emails land in spam | Low–Medium | Low (payments unaffected) | §8 inbox test; admin copies the resume link to WhatsApp |
| R5 | Legacy gap: 27 Dec payments whose callback was lost while the webhook is disabled | Medium (because of R1) | Medium (student paid but is not in D1) | §9 Razorpay vs D1 reconciliation before import; fixing R1 before 27 Dec removes most of it |
| R6 | Capacity: legacy imports + bookings > 20 | Low | Medium | SEAT_CONFLICT flags, §11 check before enabling booking; no auto refunds |
| R7 | Coupon edge at 29 Dec 23:59:59 | Low | Low | Decided by the webhook event time (tested at both sides of the boundary); admin sees COUPON_EXPIRED_AT_CAPTURE |
| R8 | Student sees an old resume link | Low | Low | 30-day expiry, Revoke links, "Lost your link?" recovery |
| R9 | Enumeration through checkout behaviour | Low | Low | Generic answer, no confirm/deny, rate limits (residual: a checkout that does not start is itself a signal) |
| R10 | Kill-switch needs a deploy | Certain | Low | ~5 min; rollback is ~1 min |
