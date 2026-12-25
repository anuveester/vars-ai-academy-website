-- Builder Program enrolment lifecycle: ₹499 seat booking, full payment, balance payment
-- (design: docs/PROGRAM_ENROLLMENT_DESIGN.md). ADDITIVE ONLY: new tables and indexes, no ALTER/DROP/
-- DELETE of anything that exists. The legacy table program_enrollments (0005) is left exactly as is
-- and is read by the admin backfill. Safe to run twice. Run once in the D1 console of vars-ai-notifications.

-- One row per student per cohort. Balance is never stored: final_amount - amount_paid.
CREATE TABLE IF NOT EXISTS program_students (
  enrollment_id     TEXT PRIMARY KEY,
  program_id        TEXT NOT NULL,
  cohort_id         TEXT NOT NULL,
  student_name      TEXT NOT NULL,
  email             TEXT NOT NULL,
  email_key         TEXT NOT NULL,
  whatsapp          TEXT NOT NULL,
  regular_amount    INTEGER NOT NULL,
  coupon_requested  TEXT NOT NULL DEFAULT '',
  final_amount      INTEGER,
  discount_amount   INTEGER NOT NULL DEFAULT 0,
  price_lock        TEXT NOT NULL DEFAULT 'NONE',
  amount_paid       INTEGER NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
  seat_state        TEXT NOT NULL DEFAULT 'HOLD',
  hold_expires_at   TEXT,
  balance_due_at    TEXT NOT NULL,
  token_version     INTEGER NOT NULL DEFAULT 1,
  flags             TEXT NOT NULL DEFAULT ',',
  support_note      TEXT NOT NULL DEFAULT '',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
-- One live enrolment per student per cohort (no duplicate rows, no duplicate seats).
CREATE UNIQUE INDEX IF NOT EXISTS program_students_live_email
  ON program_students (cohort_id, email_key)
  WHERE status IN ('PENDING_PAYMENT','PENDING_VERIFICATION','SEAT_RESERVED_BALANCE_PENDING','ENROLLED_PAID','PAYMENT_OVERDUE','REFUND_PENDING');
CREATE INDEX IF NOT EXISTS program_students_seats ON program_students (cohort_id, seat_state, hold_expires_at);

-- Every Razorpay order the server creates for an enrolment.
CREATE TABLE IF NOT EXISTS program_orders (
  order_id        TEXT PRIMARY KEY,
  enrollment_id   TEXT NOT NULL,
  payment_type    TEXT NOT NULL,
  amount          INTEGER NOT NULL,
  coupon_applied  INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_orders_enrollment ON program_orders (enrollment_id, payment_type, created_at);

-- Every captured payment (and admin-verified refund). razorpay_payment_id UNIQUE = never recorded twice.
CREATE TABLE IF NOT EXISTS program_payments (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  razorpay_payment_id  TEXT NOT NULL UNIQUE,
  razorpay_order_id    TEXT NOT NULL,
  enrollment_id        TEXT NOT NULL,
  payment_type         TEXT NOT NULL,
  amount               INTEGER NOT NULL,
  currency             TEXT NOT NULL DEFAULT 'INR',
  capture_event_at     TEXT,
  applied              INTEGER NOT NULL DEFAULT 0,
  verified_via         TEXT NOT NULL,
  verified_at          TEXT NOT NULL
);
-- One booking per enrolment is enforced when orders are created (an enrolment with a payment cannot get a
-- new booking order). A second captured booking (two tabs paid) is still RECORDED, never ignored, and
-- flagged DUPLICATE_BOOKING for admin; a unique index here would silently drop captured money.
CREATE INDEX IF NOT EXISTS program_payments_enrollment ON program_payments (enrollment_id);

CREATE TABLE IF NOT EXISTS coupon_usage (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  coupon_code      TEXT NOT NULL,
  enrollment_id    TEXT NOT NULL,
  email_key        TEXT NOT NULL,
  discount_amount  INTEGER NOT NULL,
  used_at          TEXT NOT NULL,
  UNIQUE (coupon_code, email_key)
);

CREATE TABLE IF NOT EXISTS program_audit (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  enrollment_id  TEXT,
  actor          TEXT NOT NULL,
  action         TEXT NOT NULL,
  detail         TEXT NOT NULL DEFAULT '',
  at             TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_audit_enrollment ON program_audit (enrollment_id, at);

-- Durable email dedupe: one row per logical email; a retry never sends twice.
-- status: pending → sending (claimed, lease) → sent | failed (provider said no; retryable)
--         | unknown (request may have reached the provider; needs admin review, never auto-resent).
-- claimed_at = lease start; provider_requested_at = written immediately before the provider call, so a
-- crash before it is safe to retry and a crash after it is "unknown".
CREATE TABLE IF NOT EXISTS program_email_log (
  dedupe_key             TEXT PRIMARY KEY,
  enrollment_id          TEXT,
  kind                   TEXT NOT NULL,
  recipient              TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'pending',
  provider_message_id    TEXT,
  attempts               INTEGER NOT NULL DEFAULT 0,
  last_error             TEXT,
  claimed_at             TEXT,
  provider_requested_at  TEXT,
  payload                TEXT,
  provider_key           TEXT,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL
);

-- Rate limits for "Lost your link?" and checkout starts (key = hashed email or IP, with a prefix).
CREATE TABLE IF NOT EXISTS program_recover_attempts (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  key  TEXT NOT NULL,
  at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_recover_attempts_key ON program_recover_attempts (key, at);

-- Legacy backfill exceptions (never skipped silently).
CREATE TABLE IF NOT EXISTS program_backfill_exceptions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  legacy_id     INTEGER,
  payment_id    TEXT NOT NULL,
  reason        TEXT NOT NULL,
  detail        TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  resolved_at   TEXT,
  UNIQUE (payment_id, reason)
);
