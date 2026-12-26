# Builder Program booking: production rollout runbook (planned 28 Dec 2026)

**Prepared:** 26 Dec 2026 morning, after the Founder chose "prep only, no deploy". **Nothing here has been executed in production.** Every production step needs a separate, explicit Founder go (Phase 5 is not approved yet).
**Branch:** `feature/program-booking` @ `fe5047f` (local only, not pushed). **Production:** `main` @ `57555ff` (deployment `53928411`).
**Builds on:** `PROGRAM_PREPRODUCTION_PACK.md` (checklist and risk report). This file adds today's state, the exact commands and the migration dry-run result. Where the two differ, this file is newer.

**Who does what:** **F** = Founder (dashboards, secrets, approvals, real money). **C** = Claude (code, commands, reading, reports).

## A. State on 26 Dec (verified this morning, read-only)

| Item | State |
|---|---|
| Automated tests on the branch | **117/117 pass** (`node --test` in `repo/`) |
| Webinar files (`create-order.js`, `verify-payment.js`, `script.js`, `index.html`) | **Unchanged** vs `main` (`git diff main..HEAD --stat` on them is empty) |
| Razorpay Live webhook | Repaired 26 Dec night (S1–S5, S8). **S6 still open:** no real signed delivery with 200 seen yet. **Go-live gate** |
| Staging `vars-ai-staging` | Isolation proven (T6); T8 P1–P12 pass incl. the browser-close test; KPI boxes (fe5047f) live there |
| Production D1 `vars-ai-notifications` schema | 9 tables + 4 indexes; **none** of the 8 new table names exist |
| Legacy ledger `program_enrollments` (prod) | **0 rows, ₹0** (baseline, 26 Dec morning) |
| Production `ENROLLMENT_LINK_SECRET` | Not set (by design; added on go-live day) |
| `COHORT.bookingEnabled` on the branch (`functions/lib/program.js:18`) | **`true`**: must be switched to `false` for the first production deploy (step D5) |
| How production deploys | Cloudflare Pages is Git-connected: a push to GitHub `main` builds production automatically (deployment list shows Branch `main`, Source = commit) |
| Branch push risk | Pushing `feature/program-booking` to GitHub would create a **Preview** deployment on the Preview bindings, which are not proven isolated (pack R2). **Never push the branch itself;** merge locally, push `main` only |

### Migration dry-run (26 Dec, C, no production write)

The production schema was read with one read-only `SELECT … FROM sqlite_master` (no rows from any table) and rebuilt in a local in-memory SQLite (`node:sqlite`). Then:

| # | Check | Result |
|---|---|---|
| 1 | Name collision for the 8 new tables | 0 ✅ |
| 2 | Apply `0010_program_enrollment_lifecycle.sql` | OK, 8/8 tables created ✅ |
| 3 | Existing 13 objects (tables + indexes) | Byte-identical SQL after 0010, so no ALTER on old tables ✅ |
| 4 | Index `program_students_live_email` | Present ✅ |
| 5 | Re-run 0010 (idempotent) | OK, object count unchanged ✅ |
| 6 | `0010_down.sql` | Returns exactly to the original 13 objects ✅ |

Script: session scratchpad `dryrun.mjs` (not in the repo). To repeat on go-live day, C re-reads the schema the same way, right before D4.

## B. Gates (all must be ✅ before D1)

| Gate | Owner | State |
|---|---|---|
| G1 Founder approves Phase 5 (this runbook + the diff) | F | ⏳ |
| G2 S6: at least one real Live webhook delivery = 200 (any ₹9 payment) | C reads the log | ⏳ |
| G3 Webinar 27 Dec done; no WhatsApp/P-message work running in the same window | F | ⏳ |
| G4 Window: 28 Dec, low traffic (morning before 10:00 or after 22:00 IST); the coupon closes 29 Dec 23:59, so do not slip past 29 Dec morning | F | ⏳ |

## C. Steps on 28 Dec (each production step waits for the Founder's go)

| # | Who | Action (what changes) | Expected | If wrong |
|---|---|---|---|---|
| D0 | C | Re-check: `git -C repo status --short` (only HANDOVER/VARS_DUTY), `git log -1 origin/main` = `57555ff`, tests 117/117, webinar-file diff empty, webhook log 200 present | All as in §A | Stop and report |
| D1 | C | **Legacy reconciliation (27 Dec sales):** Razorpay Live → Payments → Captured 26–28 Dec with notes `product = VARS AI Builder Program`: count + sum. D1: `SELECT COUNT(*), SUM(amount) FROM program_enrollments;` | Both match | List each missing payment; F decides (pack §9) |
| D2 | F (local) | Generate `ENROLLMENT_LINK_SECRET`: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" \| Set-Clipboard`. **Must differ from staging.** Never pasted in chat | Value on the clipboard | Run again |
| D3 | F (Cloudflare) | vars-ai-academy → Settings → Variables and Secrets → **Production** → Add `ENROLLMENT_LINK_SECRET` (Secret) → Save. No effect until the next deploy | Shows "Value encrypted" | Re-add |
| D4 | C (F go) | Re-read the prod schema (dry-run check 1 again), then `npx wrangler d1 execute vars-ai-notifications --remote --file functions/migrations/0010_program_enrollment_lifecycle.sql`. Additive only | Post-check: 8 new tables; `program_enrollments` count/sum unchanged from D1; the index from check 4 is present | Tables empty → `0010_down.sql` (same command, `--file …0010_down.sql`); old site is unaffected either way |
| D5 | C | On the branch: set `bookingEnabled: false`, run tests, commit "Builder Program: ship with booking off" | 117/117 | Fix, re-test |
| D6 | C (F go on the push) | `git checkout main` → `git merge --no-ff feature/program-booking` → tests → `git push origin main` | Cloudflare builds the new production deployment from the merge commit (~1–2 min) | Pages → Deployments → `53928411` → Rollback (~1 min) |
| D7 | C | Smoke test: `/`, `/program`, `/admin` 200; the ₹9 button opens Razorpay at ₹9 (no payment); `/api/config` serves `rzp_live_`; program quote ₹2,999 / ₹2,500 with WEBINAR499; **full payment button only** (booking off); admin Builder Program tab loads with the KPI boxes; `GET /api/program-status` gives no data | All pass | Rollback (D6) |
| D8 | C (F go on import) | Admin → Legacy full payments → **Dry run** → F reviews exceptions → **Import** → dry run again | `balanced = true`; re-run shows `imported 0` | F decides each exception (pack §10) |
| D9 | C | Seat check: admin "Seats reserved" = `SELECT COUNT(*) FROM program_students WHERE seat_state='RESERVED';` | Match, and < 20 | ≥ 20: do not enable booking; F decides capacity |
| D10 | C (F go) | Set `bookingEnabled: true` on `main`, test, commit, push | New deployment; `/program` shows "Reserve seat ₹499" | Kill-switch: set it back to `false`, push (~5 min) |
| D11 | F pays, C checks | Controlled live test on the Founder's own details: ₹499 booking (E1–E4 of pack §12) → refund (pack §13). Balance path optional (₹2,001 more, also refunded) | Seat Reserved, price lock via webhook, booking email in inbox (dkim/spf pass), admin trail, refund → REFUNDED | Kill-switch or rollback; refund in Razorpay |
| D12 | C | Regression: the next real ₹9 payment lands in the Tracker with webhook 200. HANDOVER row. Only then update `SALES_SCRIPTS.md` / admin "Copy WhatsApp message" with the ₹499 booking line; refund.html "Last updated" = real publish date | Done | — |

## D. Rollback (unchanged from pack §15)

- **Code:** Cloudflare Pages → Deployments → `53928411` (57555ff) → Rollback, ~1 min. Export the admin enrolment list first if any booking exists (the old admin cannot read the new tables). New tables stay; no data is lost.
- **Booking only:** `bookingEnabled=false` + push, ~5 min.
- **Emails:** remove `RESEND_API_KEY` in Production + redeploy; payments are unaffected.
- **Migration:** only if every new table is empty, `0010_down.sql`.

## E. Money in the controlled test

₹499 (booking) refunded in full; optional +₹2,001 (balance) also refunded. The Razorpay balance must be ≥ the refund amount (the ₹99 refund on 26 Dec failed for this reason), so do D11 after some real captures, or the Founder adds funds first.
