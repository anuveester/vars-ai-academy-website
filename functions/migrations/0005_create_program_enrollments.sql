-- Builder Program enrolments (functions/lib/program.js). One row per verified Razorpay payment;
-- payment_id is UNIQUE so the client callback and the webhook can both record without duplicates.
-- Run once in the D1 console of vars-ai-notifications.
CREATE TABLE IF NOT EXISTS program_enrollments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id        TEXT NOT NULL UNIQUE,
  order_id          TEXT NOT NULL,
  amount            INTEGER NOT NULL,
  credit_applied    INTEGER NOT NULL DEFAULT 0,
  customer_name     TEXT,
  customer_email    TEXT,
  customer_whatsapp TEXT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
