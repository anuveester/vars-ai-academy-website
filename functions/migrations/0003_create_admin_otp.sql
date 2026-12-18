-- One row per admin email that has ever requested a login code. request-otp.js and
-- verify-otp.js both UPSERT/read this by email; there is only ever one admin address
-- in practice (env.ADMIN_EMAIL), but keying by email keeps the logic simple either way.
CREATE TABLE IF NOT EXISTS admin_otp (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at INTEGER NOT NULL
);
