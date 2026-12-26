-- MANUAL ROLLBACK for 0010 only. Run by hand, and ONLY after confirming every table below is empty
-- (SELECT COUNT(*) FROM <table>). Never touches program_enrollments or any other existing table.
-- A code rollback (Cloudflare Pages → previous deployment) does NOT need this file.
DROP TABLE IF EXISTS program_backfill_exceptions;
DROP TABLE IF EXISTS program_recover_attempts;
DROP TABLE IF EXISTS program_email_log;
DROP TABLE IF EXISTS program_audit;
DROP TABLE IF EXISTS coupon_usage;
DROP TABLE IF EXISTS program_payments;
DROP TABLE IF EXISTS program_orders;
DROP TABLE IF EXISTS program_students;
