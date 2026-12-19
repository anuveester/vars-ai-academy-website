# VARS AI — Facebook + Instagram Posting Plan (2 posts/day)

Written 2026-12-19. The 12-18 decision (in `.claude-account2`'s chat) was only a one-line note in `HANDOVER.md`; this file is the full plan. Instagram was added by the Founder on 2026-12-19.

## Goal

- **2 posts every day** on the VARS AI Academy Facebook Page **and** Instagram.
- Claude designs the brief, drafts captions and publishes; the Founder doesn't post by hand.
- Founder decision (12-18): **Option A, fully automated** via Meta Graph API + Cloudflare cron. Images: the Founder makes a month's batch in ChatGPT in one sitting.

## How "FB post goes to Instagram automatically" works

We don't rely on Meta's own "share to Instagram" toggle. Its auto-share works reliably only the other way (Instagram → Facebook) and isn't controllable from the API. Instead **the same cron job publishes each post to both** at the same moment:

1. Facebook: `POST /{page-id}/photos` with `url` (image) + `message` (caption).
2. Instagram: `POST /{ig-user-id}/media` with `image_url` + `caption` → then `POST /{ig-user-id}/media_publish` with the returned `creation_id`.

The result for the Founder is the same: one queued post appears on both. If one side fails, the other still goes out and the failure is emailed.

**Instagram requirements (Founder checks once):**
- The Instagram account must be **Professional (Business or Creator)**, not personal.
- It must be **linked to the VARS AI Facebook Page** (Page settings → Linked accounts → Instagram).
- Images must be **JPEG**, at a public URL, aspect ratio between 4:5 and 1.91:1. We use **1080×1350 (4:5)** for everything.
- Links in Instagram captions aren't clickable, so IG captions say **"link in bio"** and the bio link is `academy.urbanlootventures.com`.

## Architecture (Claude builds)

| Part | Choice |
|---|---|
| Scheduler | Separate **Cloudflare Worker** with Cron Triggers (Pages has no cron), same account, free tier. Runs **09:30 and 19:30 IST** = `0 4 * * *` and `0 14 * * *` UTC |
| Queue | Table `social_posts` in the existing D1 database: `id, scheduled_at, slot, caption_fb, caption_ig, image_path, status (draft/approved/posted/failed), fb_post_id, ig_media_id, error, posted_at` |
| Images | JPEGs committed under `social/` in this repo, so they're served publicly at `academy.urbanlootventures.com/social/<file>.jpg` |
| Auth | **System User token** from Meta Business Settings (doesn't expire, not tied to a personal login). Permissions: `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, `instagram_content_publish`, `business_management`. Stored as a Worker secret, never in the repo |
| App | Meta app in **Development mode**, Founder as admin — enough to post on our own Page/IG without App Review |
| Safety | Only rows with `status = approved` are ever posted. Kill switch env var `POSTING_ENABLED`. On any failure: mark `failed`, email `urbanlootventures@gmail.com` via Resend (already used for admin OTP) |

## Approval rule

Publishing is public, so the Founder approves **once per batch**, not per post: Claude drafts the week/month (caption + which image), the Founder says OK, and only then are those rows set to `approved`. After that, posting runs with no daily involvement. Anything not approved never goes out.

## Setup steps

| # | Step | Who | Status |
|---|---|---|---|
| 1 | Meta "Confirm Account" on the UrbanLoot Ventures FB account | Founder | **done** — no longer shown on 2026-12-19; app creation only asked for a password re-entry (Founder did it) |
| 2 | Instagram → Professional account, linked to the FB Page | Founder (Claude can guide in Chrome) | **done** — checked 2026-12-19: @varsaiacademy (IG ID 17841455205247034) is owned by the "VARS AI Academy" business portfolio (ID 2152249052057901) and connected to the VARS AI Academy FB Page (ID 1570876562773870); bio link is academy.urbanlootventures.com. Note: Business Suite opens on the UrbanLoot Ventures portfolio by default — switch to VARS AI Academy first |
| 3 | Create Meta app, add Founder as admin, create System User, assign Page + IG assets, generate token | Claude in Chrome, Founder does any OTP/login | **done except token** (2026-12-19): app **VARS AI Auto Poster** (ID 1624875226062408, Development mode, business VARS AI Academy) with use cases Pages API + Instagram API; permissions added: pages_manage_posts, pages_read_engagement, pages_show_list, business_management, instagram_basic, instagram_content_publish. System user **vars-auto-poster** (ID 61597411156679, Employee) with Page (Content, Insights), IG (Content, Insights) and the app (Develop app). **Token still to generate — Founder does it and pastes it straight into Cloudflare as secret `META_TOKEN`; Claude never sees it** |
| 4 | Build Worker + D1 table + `social/` folder, test with one real post at a time | Claude | **built** (2026-12-19): Worker `vars-social-poster` (code = `workers/social-poster/worker.js`, pasted via dashboard), D1 binding `DB` → vars-ai-notifications, table `social_posts` created (migration 0004), vars PAGE_ID / IG_USER_ID / SITE_BASE / ALERT_EMAIL set, `POSTING_ENABLED=false` (kill switch on), cron `0 4,14 * * *`. Open: `META_TOKEN` secret, optional `RESEND_API_KEY` secret for failure emails, `social/` images, one approved test post, then `POSTING_ENABLED=true` |
| 5 | Founder generates the month's images in ChatGPT from Claude's prompt list | Founder | monthly |

## Bridge until the API is ready (from 20 Dec)

Step 1 is out of our hands, and posts need to start now. Until the cron runs, **Claude schedules the approved posts in Meta Business Suite → Planner via Chrome**, with **both Facebook and Instagram selected** in the same post. That's Meta's own scheduler: no app, no token, no review. Once the Worker is live, the remaining days move to the queue.

The old images in `marketing-assets/` show **₹399 and 20 Dec**, so they **must not be reused**. Relaunch-week images come from the Founder (ChatGPT, prompts from Claude) or from real screenshots (POS / expense apps with demo data).

## Content pillars

| Pillar | Share | Examples |
|---|---|---|
| Proof / story | 30% | Founder story, POS app, expense app, "automated 95% of my job" (no company data on screen) |
| Teach (value) | 30% | Small tips, "build X in 10 minutes", myth vs fact, free tools |
| Webinar promo | 25% | Date, what you'll build, why ₹499, live idea-build tease, countdown |
| Community / social proof | 15% | Questions to audience, polls; later: student apps from Demo Day (real only) |

Two slots a day: **09:30 = value/proof**, **19:30 = promo/engagement** (evening gets more reach in India).

## Relaunch week calendar (20–27 Dec)

| Date | 09:30 | 19:30 |
|---|---|---|
| Sun 20 | Brand intro: "VARS AI Academy — learn to build real apps with AI, no coding background needed" | Myth vs fact: "You need to know coding to build an app" |
| Mon 21 | Founder story: mechanical engineer (NIT Warangal) → builds apps with AI | Before/after: a work task that took hours, now minutes (described, no company data) |
| Tue 22 | Founder intro video (reel) — if shot; else story part 2 | Announce: live webinar Sun 27 Dec, 11 AM, ₹499 — what you'll build (Smart Daily Planner) |
| Wed 23 | Proof: showroom POS app (demo data screenshot) | Why ₹499 and not free (serious learners, live build, small group) |
| Thu 24 | Proof: home-expense app | Purple Cow tease: "Bring your app idea — I'll build one live in the webinar" |
| Fri 25 | Value: 3 free tools you need to start | FAQ: "No laptop experience / no coding — can I join?" |
| Sat 26 | "Tomorrow 11 AM" reminder | Last call — registration link |
| Sun 27 | "Today 11 AM — starts in a few hours" | Thank-you + what we built (real screenshot) |

After 27 Dec: same pillars, monthly batch of 60, promo posts point to the next webinar date.

## Caption + image rules

- Hinglish-friendly English, short. First line is the hook.
- FB caption ends with the link `academy.urbanlootventures.com`; IG caption says "link in bio".
- 3–5 hashtags, IG only (e.g. #AIforBeginners #NoCode #BuildWithAI #VARSAI).
- Prices/dates must match the live site (`/api/config`). Don't bake the date into images that might be reused; put it in the caption.
- Honesty: no fake testimonials, no fake seat counts, no "IITian", no invented results. Student content only with permission.
- Image spec for ChatGPT: 1080×1350, JPEG, VARS AI blue palette + logo, big readable text (≤ 8 words), no price/date unless the post is single-use.
