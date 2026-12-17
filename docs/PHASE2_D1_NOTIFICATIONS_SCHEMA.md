# Phase 2 — D1 Notification Tracking Schema (Design)

Status: proposed, pending Founder sign-off before Phase 3 creates the actual D1 database.
Covers roadmap items P2-1 (D1 schema) and P2-3 (idempotency/dedupe rule).

## Why a new table at all

The Google Sheet (via Apps Script) is the source of truth for registrations and payments —
this table does **not** duplicate that. It only tracks WhatsApp notification *attempts*, so we
can answer "did this payment already get its payment-successful message?" without re-sending.
Cloudflare D1 is used because the webhook/notification code already runs in Cloudflare
Pages Functions, so no new network hop or vendor is introduced.

## Table: `notifications`

```sql
CREATE TABLE notifications (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key         TEXT NOT NULL UNIQUE,
  notification_type  TEXT NOT NULL CHECK (notification_type IN (
                        'registration_received',
                        'payment_successful',
                        'reminder',
                        'update',
                        'payment_failed'
                      )),
  recipient_whatsapp TEXT NOT NULL,
  recipient_name     TEXT,
  payment_id         TEXT,
  order_id           TEXT,
  template_name      TEXT,
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                        'pending', 'sent', 'delivered', 'read', 'failed'
                      )),
  provider_message_id TEXT,
  attempt_count      INTEGER NOT NULL DEFAULT 0,
  last_error         TEXT,
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_notifications_payment_id ON notifications(payment_id);
CREATE INDEX idx_notifications_status     ON notifications(status);
```

## Dedupe key rule (P2-3)

`dedupe_key` is built before any send attempt and is the single thing that prevents a
duplicate WhatsApp message (e.g. Razorpay webhook retry, client calling verify-payment
twice, a cron re-running a reminder job):

| notification_type        | dedupe_key format                          |
|---------------------------|---------------------------------------------|
| registration_received     | `reg:<order_id>`                             |
| payment_successful        | `pay:<payment_id>:success`                   |
| payment_failed            | `pay:<payment_id>:failed`                    |
| reminder                  | `reminder:<order_id>:<event_date ISO>`       |
| update                    | `update:<order_id>:<update_id>`              |

Flow for every send:
1. Compute `dedupe_key`.
2. `INSERT INTO notifications (...) VALUES (...)` with `status='pending'`.
   If the insert fails on the `UNIQUE` constraint, a notification for this exact event
   already exists — stop, do not call MSG91, return the existing row's status.
3. Call MSG91. On success, `UPDATE ... SET status='sent', provider_message_id=?, attempt_count=attempt_count+1`.
   On failure, `UPDATE ... SET status='failed', last_error=?, attempt_count=attempt_count+1`
   (a failed row can be retried later — retry re-uses the same row, never a new INSERT,
   since the dedupe_key is unique).
4. MSG91's delivery webhook later updates `status` to `delivered`/`read` by matching
   `provider_message_id`.

This guarantees **at most one WhatsApp send per (payment or registration event) per type**,
which was the actual goal of P2-3 — the `update` type is the only one allowed to fire more
than once per order, by design (each update has its own `update_id`).

## What this does NOT change

No existing file (`verify-payment.js`, `create-order.js`, the Apps Script webhook) is modified
by this design. The notification service (Phase 3, P3-2/P3-3) will be called *in addition to*
the existing Google Sheet sync, never instead of it — a notification failure must never affect
payment verification's response to the browser.

## Open question before Phase 3 builds this

None from engineering side. Ready to create the actual D1 database and run this migration
once Founder gives go-ahead to start Phase 3.
