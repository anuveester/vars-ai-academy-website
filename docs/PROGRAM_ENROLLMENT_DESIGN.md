# Builder Program enrolment upgrade: Phase 1 technical design (v2)

Status: **v2 APPROVED (25 Dec ~22:00). Phase 2 in progress on branch `feature/program-booking` (local only, not pushed, not deployed).**

History:
- v1 (25 Dec ~21:10): design after Founder decisions D1–D6.
- v2 (25 Dec ~21:40): Founder review.
  - Overall design approved.
  - Coupon lock moved to the verified `payment.captured` **webhook event time**.
  - `program.html` copy approved (feature branch only, not before 27 Dec).
  - Refund §5 approved with clarifications.
  - Added: student email + recovery, server-authoritative hold + SEAT_CONFLICT resolution, backfill with exception report, isolated program 5xx.

## 0. Scope and guardrails

**In scope:** ₹499 seat booking, full payment, balance payment, enrolment lifecycle, 20 seats with a 15-minute server hold, WEBINAR499 price lock, signed resume link, student emails, admin view, program page states, legacy backfill, tests, Refund §5 text (Founder sees the final text before it is published, even on the branch).

**Out of scope:** Mentorship checkout (no config, no price), waitlist, automatic refunds, automatic WhatsApp.

**Untouched:**
- the ₹9 webinar flow: `create-order.js`, `verify-payment.js`, `script.js`
- the webinar branch of `webhook-razorpay.js`, including its error handling

**Unchanged prices and offers:**
- ₹2,999 regular
- ₹2,500 with WEBINAR499 until 29 Dec 2026 23:59:59 IST
- batch 6–30 Jan, Wed + Sat 8 PM IST, 20 seats
- first-session guarantee

**No deletion:** no existing table or row is dropped, altered or deleted. Migrations only add.

**Timing (D5):**
- 26 Dec: feature branch + tests.
- 27 Dec: production unchanged (current full-payment checkout). The pitch does not promise ₹499.
- 28 Dec: deploy review, only with explicit approval.

## 1. Cohort configuration: single source of truth (`functions/lib/program.js`)

```js
export const COHORT = {
  programId: "builder", cohortId: "2027-01",
  product: "VARS AI Builder Program",           // Razorpay order note (unchanged value)
  regularAmount: 299900, bookingAmount: 49900,   // paise
  coupon: { code: "WEBINAR499", discount: 49900, validUntilISO: "2026-12-29T23:59:59+05:30" },
  seats: 20, holdMinutes: 15,
  firstSessionISO: "2027-01-06T20:00:00+05:30",
  balanceDueHoursBefore: 24,                     // => 2027-01-05T20:00:00+05:30
  bookingEnabled: true,                          // kill-switch: false = full payment only
  scheduleLabel: "...", startLabel: "..."        // existing labels, unchanged
};
export const balanceDueAt = (c = COHORT) =>
  new Date(Date.parse(c.firstSessionISO) - c.balanceDueHoursBefore * 3600e3);
```

All time comparisons use absolute instants. The IST offset is part of the ISO string, so "29 Dec 23:59:59 IST" is `2026-12-29T18:29:59Z`. The page, the APIs, admin, the emails and the tests all read these values. The existing `PROGRAM` export stays as an alias while the code moves over.

## 2. Database: additive migration `0010_program_enrollment_lifecycle.sql`

New tables only. The existing `program_enrollments` table (legacy ledger of full payments) is kept as it is and is read by the backfill (§8).

### 2.1 `program_students` (one row per enrolment)

| column | notes |
|---|---|
| enrollment_id TEXT PK | `enr_` + 20 random chars (no PII, safe in URLs) |
| program_id, cohort_id | from COHORT |
| student_name, email, email_key, whatsapp | email_key = lower(trim(email)) |
| regular_amount | 299900 |
| coupon_requested | code typed by the student |
| final_amount INTEGER NULL | NULL until the price is **locked** (§4) |
| discount_amount | 0 or 49900, set together with final_amount |
| price_lock | `NONE` / `PENDING_CAPTURE_EVENT` / `LOCKED` |
| amount_paid | sum of applied captured payments |
| status | §3 |
| seat_state | `HOLD` / `RESERVED` / `RELEASED` |
| hold_expires_at | ISO UTC, server-set |
| balance_due_at | from `balanceDueAt()` |
| flags | comma list: `SEAT_CONFLICT`, `OVERPAID`, `PRICE_PENDING_TOO_LONG`, `BACKFILLED` |
| support_note | admin text |
| created_at, updated_at | |

The balance is never stored. It is `final_amount − amount_paid`, and only when `price_lock='LOCKED'`.

A unique index on `(cohort_id, email_key)` covers live statuses (`PENDING_PAYMENT`, `PENDING_VERIFICATION`, `SEAT_RESERVED_BALANCE_PENDING`, `ENROLLED_PAID`, `PAYMENT_OVERDUE`, `REFUND_PENDING`). This means one live enrolment per student per cohort.

### 2.2 `program_orders`

Columns: `order_id` PK, `enrollment_id`, `payment_type` (`PROGRAM_BOOKING` / `PROGRAM_FULL` / `PROGRAM_BALANCE`), `amount`, `coupon_applied` (0/1, valid at order time), `created_at`. This is server-side truth that verify and webhook compare against.

### 2.3 `program_payments`

| column | notes |
|---|---|
| razorpay_payment_id | **UNIQUE** |
| razorpay_order_id, enrollment_id, payment_type, amount, currency | |
| capture_event_at TEXT NULL | top-level `created_at` of the **verified `payment.captured` webhook event** (§4); NULL until the webhook arrives |
| applied | 0/1, added to amount_paid |
| verified_via | `callback` / `webhook` / `backfill` |
| verified_at | |

A partial unique index on `(enrollment_id) WHERE payment_type='PROGRAM_BOOKING'` allows only one booking per enrolment.

### 2.4 Other tables

- **`coupon_usage`:** `UNIQUE (coupon_code, email_key)`. A row is written only at lock time.
- **`program_audit`:** every state change and every admin action, with the actor.
- **`program_email_log`:** `dedupe_key` UNIQUE, enrollment_id, kind, status, provider_message_id, attempts, error, timestamps (§7).
- **`program_backfill_exceptions`:** legacy row id, payment_id, reason, detail, resolved_at (§8).

## 3. Enrolment lifecycle

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT: order created (server HOLD 15 min)
  PENDING_PAYMENT --> PENDING_PAYMENT: hold expired, nothing captured (seat not counted; same row reused on retry)
  PENDING_PAYMENT --> SEAT_RESERVED_BALANCE_PENDING: ₹499 captured
  PENDING_PAYMENT --> PENDING_VERIFICATION: full fee with coupon captured, waiting for capture event
  PENDING_PAYMENT --> ENROLLED_PAID: full fee captured, price locked
  PENDING_VERIFICATION --> ENROLLED_PAID: webhook capture event <= coupon deadline
  PENDING_VERIFICATION --> SEAT_RESERVED_BALANCE_PENDING: capture event after deadline (final ₹2,999, ₹499 due, admin flag)
  SEAT_RESERVED_BALANCE_PENDING --> ENROLLED_PAID: balance captured (paid == final)
  SEAT_RESERVED_BALANCE_PENDING --> PAYMENT_OVERDUE: now > 5 Jan 20:00 IST, balance > 0 (seat RELEASED)
  SEAT_RESERVED_BALANCE_PENDING --> REFUND_PENDING: admin records cancellation (before deadline: ₹499 refundable)
  PAYMENT_OVERDUE --> REFUND_PENDING: admin, student chose refund
  PAYMENT_OVERDUE --> CANCELLED: admin, transfer to next batch / closed
  ENROLLED_PAID --> REFUND_PENDING: admin, first-session guarantee
  REFUND_PENDING --> REFUNDED: admin enters Razorpay refund id, server verifies it via the Razorpay API
```

**Rules:**
- Only payments with Razorpay `status == "captured"` are recorded. Failed, authorized or pending payments are never treated as paid.
- A booking with a pending price lock still reserves the seat. The balance cannot be paid until the price is `LOCKED`, and the page says "Fee confirmation in progress".
- **Overdue sweep, no cron:** every read through admin, program-status or program-order first runs:
  `UPDATE … SET status='PAYMENT_OVERDUE', seat_state='RELEASED' WHERE status='SEAT_RESERVED_BALANCE_PENDING' AND balance_due_at < now`.
  Nothing is cancelled, forfeited or refunded automatically.
- **Refunds:** the admin marks the request, and the money is refunded by hand in the Razorpay dashboard. `REFUNDED` is set **only** after the server fetches the typed Razorpay refund id (`GET /v1/refunds/{id}`) and confirms the payment id, the amount and a processed status.

## 4. Pricing, coupon lock and balance (corrected rule)

All amounts are computed on the server. The browser sends `{type, name, email, whatsapp, code}`, or `{type:"balance", enrollmentId, token}`.

**Order creation:**
```
couponValidNow = code == COHORT.coupon.code && now <= coupon.validUntil   // expired code => ₹2,999, existing message
booking -> 49900 (needs bookingEnabled)
full    -> couponValidNow ? 250000 : 299900   (refused if the enrolment already has a payment -> use balance)
balance -> token check; status SEAT_RESERVED_BALANCE_PENDING; price_lock LOCKED; now <= balance_due_at;
           amount = final_amount - amount_paid (> 0); one open balance order at a time
```

**Price lock (Founder correction D2):**
- **No coupon on the order:** `final = 299900` is locked on the first captured payment, from callback or webhook.
- **Coupon on the order:** the price is decided **only** by the verified webhook:
  1. The webhook signature is valid.
  2. `event == "payment.captured"`.
  3. The Payment API independently confirms order, amount, `INR` and `captured`, matched against `program_orders`.
  4. `T = event.created_at` (top-level envelope, Unix seconds).
  5. `lock = T <= Date.parse("2026-12-29T23:59:59+05:30") / 1000`. This is the same instant as 29 Dec 23:59:59 in Asia/Kolkata, and it is also logged in IST for admin.
  6. `final = lock ? 250000 : 299900`. It is written once (`WHERE final_amount IS NULL`), `price_lock='LOCKED'`, and a `coupon_usage` row is added if locked.
- The client callback **never** uses `payment.created_at` for this decision. It applies the money and seat, and sets `price_lock='PENDING_CAPTURE_EVENT'` (status `PENDING_VERIFICATION` for full payments, `SEAT_RESERVED_BALANCE_PENDING` for bookings).
- Razorpay normally delivers the webhook within seconds. If the lock is still pending after 30 minutes, the enrolment gets `PRICE_PENDING_TOO_LONG` in admin. Usual causes are the webhook being disabled or failing. The admin checks Razorpay → Webhooks; there is no manual price override.
- **Pre-production check:** the Razorpay webhook must be active and subscribed to `payment.captured` (Phase 4 checklist).

| Case | Final | Booking | Balance after booking | Full payment |
|---|---:|---:|---:|---:|
| No or invalid code, or capture event after deadline | ₹2,999 | ₹499 | ₹2,500 | ₹2,999 |
| WEBINAR499, capture event ≤ 29 Dec 23:59:59 IST | ₹2,500 | ₹499 | ₹2,001 | ₹2,500 |

**Edge cases:**
- **Coupon full payment (₹2,500) whose capture event is after the deadline:** final is ₹2,999, paid is ₹2,500, the enrolment goes to `SEAT_RESERVED_BALANCE_PENDING` with ₹499 due, and admin gets a flag. The money is kept and nothing is lost.
- **Overpayment:** only one open balance order is allowed. If two still capture, the second is recorded, the enrolment is flagged `OVERPAID`, and admin refunds by hand.

## 5. 20 seats, 15-minute hold, SEAT_CONFLICT (Founder correction B)

The **server hold is authoritative.** The Razorpay Checkout `timeout: 900` only closes the modal and is never trusted for capacity. Browser timers are display only.

Taking or renewing a hold is one atomic statement. D1/SQLite runs one writer at a time, so two simultaneous checkouts cannot both pass:
```sql
INSERT INTO program_students (..., status, seat_state, hold_expires_at)
SELECT ..., 'PENDING_PAYMENT', 'HOLD', :now_plus_15m
WHERE (SELECT COUNT(*) FROM program_students
        WHERE cohort_id = :cohort
          AND (seat_state = 'RESERVED' OR (seat_state = 'HOLD' AND hold_expires_at > :now))) < 20;
-- changes == 0 -> 409 "All 20 seats are taken"; no Razorpay order is created
```

**How the hold works:**
- **Retry by the same student:** an `UPDATE` of the same row. Renewing your own hold never needs a free seat.
- **Order creation:** the hold is always taken before the Razorpay order.
- **Expiry:** a hold expires by time alone and stops counting, so no clean-up job is needed.
- **Capture inside the hold:** `seat_state='RESERVED'`.
- **Duplicate payments** from one student map to one row, which is one seat.

**Capture after the hold expired:** the payment is always recorded and applied. Then:
- If `RESERVED` is under 20, the seat becomes `RESERVED` (normal).
- If 20 are already reserved, the seat stays not reserved and the row gets **`SEAT_CONFLICT`** in admin. The student page shows "Payment received. We will contact you about your seat within 24 hours."
- **No automatic refund, and no extra seat is promised.**

**Admin resolution of SEAT_CONFLICT:**
- **Allow an extra seat:** a deliberate audited action that sets `RESERVED` and logs that capacity went above 20.
- **Refund:** mark `REFUND_PENDING`, refund in the Razorpay dashboard, then enter the refund id, which is verified.
- **Move to next batch:** `CANCELLED` with a note.

Each choice writes `program_audit`.

## 6. Callback and webhook: one idempotent function, isolated failure handling (correction D)

Both `program-verify.js` and `webhook-razorpay.js` call `applyCapturedPayment(order, payment, {via, captureEventAt})`.

**Checks:**
1. Signature: the callback uses the `order_id|payment_id` HMAC; the webhook uses the body HMAC.
2. Fetch the order and payment from the Razorpay API.
3. `order.notes.product == COHORT.product`, the `program_orders` row matches (enrolment, type, amount), `payment.order_id == order.id`, `payment.amount == order.amount`, `currency == "INR"`, `payment.status == "captured"`.

**One D1 `batch()` (transaction):**
```sql
INSERT OR IGNORE INTO program_payments (razorpay_payment_id, ..., applied, capture_event_at) VALUES (?, ..., 0, :evt);
UPDATE program_payments SET capture_event_at = COALESCE(capture_event_at, :evt) WHERE razorpay_payment_id = :p;
UPDATE program_students SET amount_paid = amount_paid + :amount, seat_state = <reserve-if-capacity>, status = <recompute>, ...
 WHERE enrollment_id = :e AND EXISTS (SELECT 1 FROM program_payments WHERE razorpay_payment_id = :p AND applied = 0);
UPDATE program_payments SET applied = 1 WHERE razorpay_payment_id = :p AND applied = 0;
-- then, only when the price lock can be decided (§4): one more conditional UPDATE ... WHERE final_amount IS NULL
```

**Idempotency:**
- The first arrival applies the money.
- Any later arrival (webhook after callback, Razorpay retries, double clicks) adds nothing. It can only fill in `capture_event_at` and decide a pending price lock.
- The Founder email and student email are sent only when this call applied the payment or locked the price, and they are deduplicated (§7).

**Failure isolation:**
- The webhook routes by type first:
  - amounts 900/9900 go to the **webinar branch, unchanged byte for byte** (same statuses and error handling as today)
  - any other captured payment whose order notes say `COHORT.product` goes to the **program branch**
- **Program branch, D1 failure:** if D1 is unavailable or the batch throws, the webhook returns **HTTP 500**, Razorpay retries, and nothing is half-written because the batch is a transaction.
- **Program callback, D1 failure:** returns 503 "Payment received, confirmation will follow". The webhook then completes the record.
- **Email failure:** never changes the payment response.

**Other cases:**
- **Browser closed after paying:** the webhook records it, and the student gets the confirmation email with the resume link (§7).
- **Legacy orders** (old page, no enrolment id in the notes) are recorded through the backfill path (§8).

## 7. Student email, resume link and recovery (correction A)

**Resend check (25 Dec):**
- `RESEND_API_KEY` is configured.
- The sending domain **varsaiacademy.com is verified** in Resend (HANDOVER 24 Dec 11:39; admin OTP already sends from `login@varsaiacademy.com` to non-owner addresses).
- So student email **is available**. Sender: `VARS AI Academy <enroll@varsaiacademy.com>`, with the same fallback pattern as `request-otp.js`.
- Resend free-tier limits are far above our volume.

**Resume link:**
- Format: `https://varsaiacademy.com/program?e=<enrollment_id>&t=<token>`, where `token = first 32 hex of HMAC-SHA256(ENROLLMENT_LINK_SECRET, "resume:" + enrollment_id)`.
- No name, email, phone or amount appears in the URL.
- `GET /api/program-status` returns only first name, fee, paid, balance, due date, status and schedule. A bad token returns 404.

**Emails** (each has a dedupe key in `program_email_log`, so a retry never sends twice):

| Event | Dedupe key | Content |
|---|---|---|
| Booking captured | `booking:<payment_id>` | "Your seat is reserved", fee breakdown (or "fee confirmation in progress" if the lock is pending), balance, due date (5 Jan 2027, 8:00 PM IST), resume link |
| Price locked after pending | `lock:<enrollment_id>` | updated fee and balance, resume link |
| Full / balance captured → ENROLLED_PAID | `enrolled:<enrollment_id>` | "Your enrolment is confirmed", schedule, joining note |
| Recovery request | `recover:<enrollment_id>:<10-min bucket>` | fresh resume link |

No balance reminders in this phase. Automated reminders need Founder approval of the channel.

**Recovery when the browser or link is lost:**
1. **"Lost your link?"** on `/program`: the student types their email, and `POST /api/program-recover` answers the same generic message every time: "If an enrolment exists for this email, we have sent the link." This means there is no enumeration.
2. If an enrolment exists, the link goes **only to the email stored on the enrolment**. There is a rate limit: 3 requests per email per hour, and 20 per IP per hour, counted in D1.
3. **If email delivery fails** (Resend down or bounce): the student contacts us, the admin checks that the WhatsApp number matches the enrolment, and uses "Copy resume link" to send it on WhatsApp by hand. This is logged in the audit.
4. The link is also shown on the success screen with a copy button, and saved in localStorage as a convenience only.

**Missing secret:** status, recover and balance return 503 (fail closed). Booking and full payment still work, and the email then says "Your payment is received. We will send your link shortly." Admin can re-send it once the secret is set.

**Secret setup** (Pre-Production, done by the Founder; the value never goes into chat, code, Git or logs):
1. In PowerShell, run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" | Set-Clipboard`. The value goes to the clipboard and is not shown.
2. Cloudflare → Workers & Pages → varsaiacademy project → Settings → **Variables and Secrets** → Add.
3. Fill in: type **Secret**, name `ENROLLMENT_LINK_SECRET`, paste the value, environment **Production** (Preview gets its own value), then Save.
4. It takes effect on the next deploy, which still needs separate approval.

## 8. Legacy backfill and reconciliation (correction C)

Full payments taken through the current flow (for example during the 27 Dec pitch) live in `program_enrollments`, one row per payment. They are imported once **before** booking is enabled on 28 Dec. This is done by an admin-only endpoint `POST /api/admin/program-backfill` that is safe to re-run (a SQL-only backfill cannot write the exception report).

For each legacy row:
1. **Already imported?** If `program_payments.razorpay_payment_id` exists, skip it and count it as "already imported". Same payment id means no new enrolment, payment or seat.
2. **Validate:**
   - `amount ∈ {299900, 250000}`, otherwise the exception is `AMOUNT_UNKNOWN`.
   - Email present and valid, otherwise `NO_EMAIL`.
3. **Match by email_key in the cohort:**
   - **No live enrolment:** create `ENROLLED_PAID` / `RESERVED` with `final = amount`, `price_lock = LOCKED` (the old flow already checked the coupon at payment time), the `program_payments` row, and the `BACKFILLED` flag. If `credit_applied` is set, also write `coupon_usage`.
   - **Live enrolment exists:** do not merge automatically. The exception is `DUPLICATE_EMAIL`, for example the same person paid twice in the old flow.
4. **Seat count:** if creating the enrolment would take reserved seats above 20, still create it (the money was taken) and add `SEAT_CONFLICT`.

**Output:**
- The run writes `program_backfill_exceptions` and returns counts: `{scanned, imported, alreadyImported, exceptions:{AMOUNT_UNKNOWN, NO_EMAIL, DUPLICATE_EMAIL, SEAT_CONFLICT}}`.
- **Nothing is skipped silently.**
- Admin shows a "Backfill exceptions" table with a resolve note.

**Reconciliation before enabling booking (28 Dec checklist):**
- Captured program payments in the Razorpay dashboard (filter by product note) must equal the rows in `program_enrollments`, which must equal the imported plus exceptions count.
- Any mismatch is reported to the Founder before `bookingEnabled` goes live.

## 9. Admin panel (extends `#program-panel`)

**KPIs:**
- Seats used / 20
- Fully paid
- Seats reserved (balance pending)
- Price pending
- Overdue
- Collected ₹
- Outstanding ₹
- Coupon used
- Exceptions (SEAT_CONFLICT / OVERPAID / PRICE_PENDING_TOO_LONG / backfill)

**Table:** search by name / email / phone / enrolment id, and a status filter.

**Detail panel:** contact, fee breakdown, payments (Razorpay payment and order ids, capture event time in IST), emails sent, and the audit trail.

**Actions:**
- copy resume link
- copy WhatsApp reminder
- re-send confirmation email (deduplicated)
- support note
- mark cancellation / refund requested
- mark refunded (Razorpay refund id is verified first)
- resolve SEAT_CONFLICT (extra seat / refund / transfer, audited)

**Never available:** manual mark-paid, price override, bulk actions, delete.

## 10. Program page (`program.html`)

1. **Form and quote:** name, email, WhatsApp, optional code, Apply. The server returns the fee and the seats left.
2. **Two buttons:**
   - "Reserve my seat – ₹499", with "part of the fee · balance ₹2,001 by 5 Jan, 8 PM"
   - "Pay full amount – ₹2,500"

   When all 20 seats are taken, both are disabled.
3. **After booking:** "Your Seat is Reserved", with total, paid, balance, due date, **Pay Remaining Balance** and the resume link. If the lock is pending: "Fee confirmation in progress (usually under a minute)", which auto-refreshes.
4. **After full payment or balance:** "Your Enrollment is Confirmed", with schedule and joining info.
5. **Resume URL** opens state 3 or 4. **Overdue:** contact us for refund or transfer. **SEAT_CONFLICT:** payment received, we will contact you.
6. **"Lost your link?"** opens the recovery form (§7).

**Approved copy (feature branch only, not live before 27 Dec):** "One-time payment." becomes "Pay in full, or reserve your seat with ₹499 (part of the fee, not extra)."

## 11. Refund Policy §5: final proposed wording (Founder sees it again before branch publish)

> **5. VARS AI Builder Program**
> **Fee.** ₹2,999, or ₹2,500 with the webinar attendee code. The attendee price applies when your seat booking or full payment is completed by 29 December 2026, 11:59 PM IST.
> **Ways to pay.** Pay the full fee, or reserve your seat with ₹499. The ₹499 is part of the program fee, not an extra charge. The remaining balance must be paid by **5 January 2027, 8:00 PM IST** (24 hours before the first session).
> **Cancelling a seat booking.** If you cancel before 5 January 2027, 8:00 PM IST, your ₹499 is refunded in full.
> **Unpaid balance.** If the balance is not paid by 5 January 2027, 8:00 PM IST, your seat is released and offered to others. We will contact you and you can choose a refund of the amount you paid or a transfer to the next batch. The booking amount is never forfeited automatically.
> **First-session guarantee.** Attend the first live session. If you feel the program is not for you, ask for a refund through the official contact channel **before the second session starts**, and you will get a **full refund of everything you have paid** for the program. After the second session has started, the program fee is non-refundable.
> **How refunds are made.** Every refund is approved by the Academy and processed manually to your original payment method, normally within 5–7 working days of approval. We share the Razorpay refund reference with you once it is processed.
> **Changes by the Academy.** If the Academy cancels or reschedules the program, you may choose a seat in the new batch or a full refund.

"Last updated" becomes the publish date.

Internal rule, not in the text: `REFUNDED` is marked only after the Razorpay refund id is verified (§3).

## 12. Files to change in Phase 2 (none changed yet)

| File | Change |
|---|---|
| `functions/migrations/0010_program_enrollment_lifecycle.sql` | new tables and indexes only |
| `functions/migrations/0010_down.sql` | drops only the new tables; manual, only if they are empty |
| `functions/lib/program.js` | COHORT, quote, hold, applyCapturedPayment, price lock, overdue sweep, report, tokens |
| `functions/lib/program-email.js` (new) | Resend sends + `program_email_log` dedupe |
| `functions/api/program-order.js` | types, hold, `program_orders` |
| `functions/api/program-verify.js` | shared apply function, pending lock, 503 on D1 failure |
| `functions/api/program-status.js` (new) | token resume lookup |
| `functions/api/program-recover.js` (new) | email recovery, generic answer, rate limit |
| `functions/api/webhook-razorpay.js` | program branch routed by order notes; capture-event time; 500 on program D1 failure; **webinar branch unchanged** |
| `functions/api/admin/program.js`, `functions/api/admin/program-action.js` (new), `functions/api/admin/program-backfill.js` (new), `admin.html` | §8, §9 |
| `program.html` | §10 |
| `refund.html` | §11, after the Founder sees the final text |
| `tests/program*.test.mjs`, `tests/helpers` (D1 fake with batch) | §13 |

## 13. Tests (Phase 3)

**Brief cases 1–25:**
- regular / coupon × full / booking / balance
- invalid / expired / reused coupon
- duplicate callback, duplicate webhook, callback + webhook
- browser closed (webhook only)
- pending / authorized payment (not recorded), failed payment
- D1 down: program webhook returns 500, the retry succeeds, and the webinar path behaves as before
- booking paid, balance pending; balance completed
- balance larger than outstanding; full after booking
- duplicate booking
- amount and currency mismatch
- unauthorized lookup (bad token 404, missing secret 503)
- refund transitions (refund id verified)
- ₹9 webinar regression (existing suites unchanged and passing)

**Added for v2:**
- Coupon lock with capture event at 23:59:59 IST vs 00:00:00 IST.
- Callback-only arrival leaves the price pending (`payment.created_at` is ignored), and the later webhook locks it.
- `PRICE_PENDING_TOO_LONG` flag.
- 21 concurrent holds; hold expiry frees a seat.
- Late capture with 20 reserved gives `SEAT_CONFLICT`, with no refund and no extra seat.
- Admin conflict resolution is audited.
- Backfill: import, re-run idempotent, same payment id not duplicated, and exceptions `AMOUNT_UNKNOWN` / `NO_EMAIL` / `DUPLICATE_EMAIL` / `SEAT_CONFLICT` reported.
- Email dedupe; email failure does not fail payment.
- Recovery gives a generic answer and a rate limit.
- Overdue sweep at 5 Jan 20:00:01 IST.

The full suite (77 existing tests plus the new ones) must pass, and real output is reported.

## 14. Migration safety and rollback

**Migration safety:**
- `0010` contains only `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`. There is no `ALTER`, `DROP`, `DELETE` or `UPDATE` of existing tables.
- It is safe to run twice, and safe while the old code is live (the old code ignores the new tables).

**Go-live order (28 Dec, only with explicit approval):**
1. Founder adds `ENROLLMENT_LINK_SECRET`.
2. Confirm the Razorpay webhook is active for `payment.captured`.
3. Apply `0010` in the D1 console.
4. Deploy with `bookingEnabled=false`.
5. Run the backfill and reconcile (§8), then report to the Founder.
6. Founder OK, then set `bookingEnabled=true` and redeploy.
7. Controlled live test on the Founder's own details: ₹499 booking + balance, confirmation emails, resume link, admin view, then a manual refund in Razorpay and the refund id check.
8. Check the ₹9 checkout.

**Rollback:**
- Cloudflare Pages → Deployments → previous deployment → Rollback, about a minute, with no data change.
- The new tables and their rows stay in place.
- If any booking was taken, export the admin list first, because the old admin cannot show the new tables.
- Kill-switch: `bookingEnabled=false` (full payment only, through the new path).
- `0010_down.sql` is only for empty tables, run by hand.

**Preview testing:** a branch deploy uses the Preview environment bindings. Payment tests run on Preview only if it has its own D1 and Razorpay **test** keys. Otherwise, live testing happens only at step 7.

## 15. Final-approval conditions (25 Dec ~22:00) and implementation notes

1. **Legacy full payments are protected.** The backfill and the automatic legacy path import ₹2,999 / ₹2,500 full payments made through the old checkout as `ENROLLED_PAID`, with `final_amount` set to the verified amount paid. The coupon deadline is never re-applied to them, and no balance is created.
2. **Email idempotency.** Every booking, price-lock, enrolled, recovery and Founder email has a durable unique `dedupe_key` in `program_email_log`, with status, attempts, provider id and last error. A send happens only after an atomic claim (`pending/failed → sending`, attempts < 3), so a row that is already sent is never sent again.
3. **Secure resume link.** The token is `v<version>.<expiry>.<HMAC-32hex>`. It expires after 30 days, is revoked by bumping `program_students.token_version` (admin action "Revoke links"), and is compared in constant time (`safeEqual`). Lost-link recovery emails a fresh link only to the stored email.
4. **Backfill security.** `POST /api/admin/program-backfill` is admin-authenticated. `mode:"dry-run"` writes nothing. `mode:"import"` requires `confirm:"IMPORT"`. Every import, every exception and the run summary are written to `program_audit`, and exceptions also go to `program_backfill_exceptions`.

**Change made during implementation:** the partial unique index "one booking per enrolment" was removed from 0010. `INSERT OR IGNORE` would have silently dropped a second *captured* booking (two tabs both paid). One booking per enrolment is now enforced at order creation: an enrolment that already has a payment cannot get a new booking order. A second captured booking is recorded and flagged `DUPLICATE_BOOKING` for admin, so captured money is never ignored.

## 16. Hardening after the Phase 2 review (25 Dec ~23:30)

1. **Stuck email recovery.**
   - `program_email_log` has `claimed_at` (a 2-minute lease), `provider_requested_at` and `payload`.
   - **Crash before the provider call** (lease expired, no `provider_requested_at`): the row returns to `pending` and is retried. Nothing is lost.
   - **Crash after the provider call, or no response:** the row is `unknown`. It is never resent automatically, and admin sees "Review: retry".
   - **HTTP error from Resend:** the row is `failed` and is retried by the outbox sweep, up to 3 attempts.
   - Every attempt or outcome is written to `program_audit` (`email_attempt`, `email_requeued`, `email_unknown`, `email_retry_approved`).
   - Provider calls carry the `Idempotency-Key` header with the dedupe key.
   - The sweep `processEmailOutbox` runs on every admin load.
2. **No email enumeration.**
   - An enrolled email starting a checkout gets the same generic "could not start a new checkout…" answer, which never confirms or denies an enrolment.
   - The genuine student is emailed a fresh link at the stored address, under the "Lost your link?" limits (3 per email per hour, 10-minute dedupe).
   - Checkout starts are limited to 30 per IP per hour.
3. **Resume token never reaches a server log.**
   - Links use the URL **fragment** (`/program#e=…&t=…`), which browsers never send to servers or put in Referer.
   - The page POSTs the token to `/api/program-status` (now POST-only) and removes it from the address bar before any third-party script runs.
   - The new code has no `console.*` calls. The audit records only token versions, never tokens.
4. **Admin.**
   - The price-pending label and filter now work for bookings too.
   - Failed and unknown emails have a Retry or Review button.
   - The backfill report includes a **reconciliation** block: legacy payments and amount, already in the new model, would import, exceptions, and a `balanced` flag.
5. **Student page.** Opening a second resume link in the same tab now reloads the right enrolment (`hashchange`).
6. **Preview test plan:** `docs/PROGRAM_PREVIEW_TEST_PLAN.md`. It is gated on isolated Preview D1 and Razorpay test keys.
