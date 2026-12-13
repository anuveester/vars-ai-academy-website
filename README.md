# VARS AI Academy — First Webinar Website

A responsive static site for the **VARS AI First App Building Live Practical Webinar**.

- **Brand:** VARS AI Academy
- **Tagline:** Learn AI. Build Anything.
- **Webinar:** First App Building Live Practical Webinar
- **Date/time:** Sunday, 20 December 2026 · 11:00 AM IST
- **Fee:** ₹399
- **Format:** Live online
- **Duration:** Approximately 2–2.5 hours
- **Device:** Laptop or desktop required
- **Practical project:** Smart Daily Planner

## Project outcomes planned
- Add, edit and delete tasks
- Mark tasks complete
- Pending and completed task views
- Save tasks in browser local storage
- Responsive interface
- PWA installability only if time permits and the feature is tested successfully

## Implementation
Plain HTML, CSS and JavaScript, plus Cloudflare Pages Functions for Razorpay order creation and server-side payment verification. No build command, package install or paid dependency is required.

## Razorpay configuration (Cloudflare Pages → Settings → Variables and Secrets)
- `RAZORPAY_KEY_ID` — Live Mode Key ID.
- `RAZORPAY_KEY_SECRET` — Razorpay Key Secret; add as an encrypted Secret, never commit it to GitHub or share it in chat.
- `REGISTRATION_SYNC_URL` — Google Apps Script Web App deployment URL ending in `/exec`; add as a text variable.
- `REGISTRATION_SYNC_SECRET` — Shared secret generated once by the Apps Script project; add as an encrypted Secret.
- The official Google Forms responder URL is connected in the Pages Functions source code; it does not need a Cloudflare variable.

The checkout remains disabled until the Razorpay keys and authenticated Google Apps Script sync endpoint are configured. Use Test Mode keys first and verify the full payment-to-sheet flow before switching to Live Mode. The checkout amount is server-locked to ₹399.

## Cloudflare Pages
- Production branch: `main`
- Framework preset: `None`
- Build command: blank
- Build output directory: `.` (repository root)

GitHub commits to `main` trigger automatic Cloudflare Pages deployments.

## Before promoting / submitting to a payment provider
1. The official public Google Form URL is already connected in the Pages Functions source code.
2. Add verified WhatsApp/email/contact details.
3. Finalize the legal operator name, address and policy wording.
4. Review the Terms, Privacy and Cancellation & Refund drafts.
5. Verify the webinar schedule, registration, payment and confirmation process.
6. Complete one real payment, verify capture in Razorpay, submit the registration form and test the refund process before ads.

## Photo credits
- Collaborative student group: Vitaly Gariev — [Unsplash photo](https://unsplash.com/photos/diverse-group-of-students-collaborating-around-a-laptop--X4Qx4_4iMU), Unsplash License.
- Instructor guiding learners: Poddar Group of Institutions — [Unsplash photo](https://unsplash.com/photos/teacher-guiding-students-on-computer-in-classroom-ereEoYDIl20), Unsplash License.
- Learner studying at home: Vitaly Gariev — [Unsplash photo](https://unsplash.com/photos/young-woman-working-on-a-laptop-at-home-WrevB3gLLBs), Unsplash License.

## Local preview
Open `index.html` in a browser.

## Cloudflare deployment trigger
This commit confirms the GitHub repository-access update for Cloudflare Pages. The production site should deploy from the latest `main` branch commit.
