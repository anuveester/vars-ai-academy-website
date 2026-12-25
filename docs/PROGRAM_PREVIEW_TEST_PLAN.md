# Builder Program enrolment: Preview / controlled test plan (draft for Phase 3 + 4)

**Status:** prepared 25 Dec 2026. **Nothing here may run until the Founder approves it separately.**

## Gate (all must be true before any Preview payment test)

1. **Isolated Preview D1.** In Cloudflare → Pages project → Settings → Bindings, the **Preview** environment must have its own `NOTIFICATIONS_DB`. It must not be the production `vars-ai-notifications`.
2. **Razorpay test keys only.** The Preview environment's `RAZORPAY_KEY_ID` must start with `rzp_test_`, with the matching test secret and test webhook secret.
3. **Preview Resend.** Either no `RESEND_API_KEY` in Preview (emails are logged as unavailable), or emails go only to the Founder's own test addresses.
4. **Preview link secret.** Preview has its own `ENROLLMENT_LINK_SECRET`, different from production.
5. **Founder approves pushing the branch.** A push creates the preview deployment.

If any item cannot be confirmed, skip Preview. The only live test is then the controlled production test in the go-live checklist, on the Founder's own details.

## Scenarios (Preview with Razorpay test mode)

| # | Scenario | Steps | Expected |
|---|---|---|---|
| P1 | Regular booking + balance | Book ₹499 with no code, pay with a test UPI/card, open the resume link, pay ₹2,500 | Seat Reserved, then Confirmed; admin shows paid ₹2,999 |
| P2 | Coupon booking | Book with WEBINAR499 before 29 Dec 23:59 IST | "Fee confirmation in progress" until the test webhook arrives, then fee ₹2,500 and balance ₹2,001 |
| P3 | Coupon full payment | Pay ₹2,500 with the code | Pending verification, then Confirmed after the webhook |
| P4 | Browser closed | Pay, then close the tab before the success screen | The webhook records it; the email has the resume link; the resume link shows the state |
| P5 | Lost link | "Lost your link?" with an enrolled and an unknown email | Same message both times; the email reaches only the stored address |
| P6 | Existing email checkout | Start a new checkout with an enrolled email | The generic "could not start" message; a recovery email is sent |
| P7 | 20-seat cap | Seed 19 paid enrolments in the Preview D1 (SQL in the appendix). Open 2 checkouts in 2 browsers at once | One gets the hold, the other sees "All 20 seats are taken" |
| P8 | Hold expiry | With 19 paid, start a checkout and wait 16 minutes without paying, then start from another browser | The second checkout succeeds (the expired hold no longer counts) |
| P9 | SEAT_CONFLICT | With 19 paid: browser A starts a checkout and waits 16 minutes; browser B takes the 20th seat and pays; then A pays | A's payment is recorded and flagged SEAT_CONFLICT; the student sees "we will contact you"; no refund. Admin resolves it with "allow extra seat" and the action is audited |
| P10 | Refund | Admin marks refund requested; refund in the Razorpay test dashboard; enter the `rfnd_` id | REFUNDED only after the id is verified |
| P11 | Backfill | Insert 2 legacy rows into the Preview `program_enrollments`; run Dry run, then Import, then Import again | The counts and reconciliation balance; the second import imports 0 |
| P12 | Webinar regression | Pay ₹9 through the normal webinar checkout in test mode | Registration, Sheet sync and webhook all behave exactly as before; no program rows |

## Appendix: seeding 19 paid enrolments (Preview D1 only)

The Founder runs this in the **Preview** D1 console, never in production. It creates 19 RESERVED test rows; delete them afterwards with `DELETE FROM program_students WHERE email LIKE 'seed%@example.com';`.

```sql
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 19)
INSERT INTO program_students (enrollment_id, program_id, cohort_id, student_name, email, email_key, whatsapp, regular_amount,
  final_amount, price_lock, amount_paid, status, seat_state, balance_due_at, created_at, updated_at)
SELECT printf('enr_seed%012d', i), 'builder', '2027-01', 'Seed ' || i, 'seed' || i || '@example.com', 'seed' || i || '@example.com',
  '9000000000', 299900, 299900, 'LOCKED', 299900, 'ENROLLED_PAID', 'RESERVED', '2027-01-05T14:30:00.000Z',
  strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM n;
```
