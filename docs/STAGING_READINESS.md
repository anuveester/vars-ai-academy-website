# vars-ai-staging: isolated staging readiness (Option A, Founder-approved 25 Dec)

**Status: PLAN.** Nothing has been created yet. Every creation step below runs only after the Founder's go, and a staging deploy happens only after the isolation checks pass.

## Facts checked (25 Dec, read-only)

- `wrangler` 4.177.0 is installed locally and logged in with an OAuth token on the Founder's Cloudflare account (account read scope confirmed). The token's write scopes are unknown; `wrangler pages project create` / `d1 create` will tell us.
- **Cost:** Workers/Pages free plan. Pages allows many projects per account and 500 builds/month (direct upload does not use builds). D1 free tier is 5 GB storage and 5 M row reads/day, far above staging use. No paid dependency.

## Isolation design (what makes it impossible to touch production)

| Resource | Production | Staging |
|---|---|---|
| Pages project | `vars-ai-academy` | **new** `vars-ai-staging` (separate project and URL `vars-ai-staging.pages.dev`) |
| D1 | `vars-ai-notifications` | **new** `vars-ai-staging-db` (only binding in staging) |
| Razorpay | Live keys | **Test Mode keys only** (`rzp_test_…`), test webhook → staging URL |
| Webhook secret | production value | **separate** staging value |
| `ENROLLMENT_LINK_SECRET` | not set yet | **separate** staging value |
| Resend | production key | **not set** (emails show "unavailable"), or a key whose recipients the Founder controls. Default: not set |
| `REGISTRATION_SYNC_URL` / Sheets | Apps Script → production Tracker | **not set** (webinar sync disabled in staging) |
| `ADMIN_EMAIL` / admin login | Founder | Founder's own email (OTP needs Resend, so admin login in staging uses a session the Founder generates, or Resend with Founder-only recipients) |
| Deploy | Git (main) | `wrangler pages deploy` direct upload from the local branch folder. **No GitHub push** |

## Steps (each with a Founder go)

| # | Who | Action | Isolation check |
|---|---|---|---|
| T1 | C | `wrangler d1 create vars-ai-staging-db` | New database id ≠ the production id (compare in the dashboard) |
| T2 | C | Apply migrations 0001–0010 to **vars-ai-staging-db** (`wrangler d1 execute vars-ai-staging-db --remote --file …`) | Run `wrangler d1 execute vars-ai-staging-db --remote --command "SELECT COUNT(*) FROM program_enrollments"`: expect 0 |
| T3 | C | `wrangler pages project create vars-ai-staging --production-branch staging` | New project; production project untouched |
| T4 | F | Razorpay → **Test Mode ON** → API Keys → generate test key pair; Webhooks (Test Mode) → add `https://vars-ai-staging.pages.dev/api/webhook-razorpay`, events captured + failed, new secret | Key starts with `rzp_test_` |
| T5 | F | Cloudflare → vars-ai-staging → Settings → Bindings: D1 `NOTIFICATIONS_DB` = **vars-ai-staging-db**; Variables & Secrets: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `ENROLLMENT_LINK_SECRET`, `ADMIN_SESSION_SECRET` (all new staging values) | C verifies by reading the binding names and `wrangler pages project list`. Values are never shown |
| T6 | C | **Isolation proof** before deploying: (1) the staging binding names the staging D1 id; (2) staging has no `REGISTRATION_SYNC_URL` and no production keys; (3) `GET https://vars-ai-staging.pages.dev/api/config` shows a `rzp_test_` key id | All three pass → OK to deploy. Any fail → stop, stay on the local harness, report |
| T7 | C | `wrangler pages deploy . --project-name vars-ai-staging --branch staging` from the local feature branch | Staging URL serves the branch; production unchanged |
| T8 | F + C | Run `PROGRAM_PREVIEW_TEST_PLAN.md` P1–P12 with **test** payments (Razorpay test UPI/cards) | Results reported. No real money |
| T9 | C | Teardown when finished, on Founder request: delete the project and D1 | — |
