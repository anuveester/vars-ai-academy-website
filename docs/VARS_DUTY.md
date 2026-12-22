# VARS AI: Claude's standing duty (job role)

This is the single source of truth for the recurring "VARS duty". Any Claude session, on any
account, starts it with **`/vars-duty`** (or by saying "VARS duty chalu karo"). The skill
reads this file and schedules a check every 5 minutes.

Talk to the Founder in **Hinglish**. Keep the update rule from `../CLAUDE.md`: after any
finished step, append a HANDOVER row straight away, without asking.

## 0. Prerequisites (check once at start; if one is missing, tell the Founder in one line)

- Laptop on and Chrome open, with the Claude extension connected (same claude.ai account as this session).
- **WhatsApp Web** linked to the business number **9560141243** (WhatsApp Business) in the Claude tab group.
- A `docs.google.com` tab signed in as anuj.mech08 (needed for the Sheet reads).
- Razorpay dashboard signed in (needed for payment links, payments and refunds).

## 1. Data sources

| What | Where |
|---|---|
| Leads (old ₹99 form) | Sheet `1qJER8S1HogQkVYf9bOjetcp2WbZkJINwoaQqcQmGMh4`, tab **Sheet1** (gid 0) |
| Leads (new ₹9 form) | same Sheet, tab **Sheet2** (gid 2033440498) |
| Paid seats | Sheet `14-20-p_ymkLjCzAYYa1MSFlCjOUu-2k4BJjC5yOinsE`, tab **Registration Tracker** (PAID rows) |
| Payments | Razorpay dashboard → Transactions → Payments |
| Who got what (PII) | `../private/lead-followup-log.csv` (leads) and `../private/payer-whatsapp-log.csv` (paid students). **Never put these in the repo.** |

Read the Sheets through a gviz CSV `fetch()` run from inside a docs.google.com tab. Never put
phone numbers in URLs.

**Ignore these rows:**
- Test rows VARS-20261221-0005, VARS-20261221-0006 and VARS-20261222-0007.
- Anything from the Founder's own numbers or emails (9560141243, anuj.mech08@gmail.com, anuveester@gmail.com).

**Do not message:**
- Lead l:1165727782948123. The Founder handles this lead personally.
- Anyone who said stop, wrong number or not interested.

## 2. Every 5-minute check

1. Read Sheet1, Sheet2 and the Tracker.
2. **New lead, not yet paid** (re-read the Tracker right before sending, because people often pay on the website within minutes): create a personal ₹9 Razorpay Payment Link, then send **L1**. Link settings:
   - ₹9, description "VARS AI Webinar seat - Sun 27 Dec, 11 AM (Live on Zoom)".
   - Lead email and phone filled in.
   - Notify Email/SMS **OFF**; expiry 27/12/2026 23:59.
   - Notes: `product=VARS AI Webinar`, `customer_name`, `customer_email`, `customer_whatsapp`.
3. **New PAID row** (a real payer):
   - Mark paid=yes in the lead log if they were a lead.
   - Add them to the payer log.
   - Send **P1** right away. Never send L-messages to a payer.
4. **Timed steps:** send any step whose time has come and that this person hasn't had yet (see §3/§4). Send only between 09:00 and 21:30 IST.
5. **Replies on WhatsApp:**
   - Answer simple factual questions (time, fee, laptop, refund policy) from the website.
   - Pass everything else to the Founder.
   - On "stop" or "not interested": mark do-not-message and don't argue.
6. Use the WhatsApp send method that has been verified to work:
   - New chat → type the number → open the chat.
   - Type the message with Shift+Enter for line breaks → Send.
   - Confirm **exactly one** bubble went out.
7. Stay silent if nothing happened. Otherwise send the Founder 1–2 lines in Hinglish, and add a HANDOVER row for anything important.

## 3. Lead sequence (form filled, not paid): **APPROVED**

- **L1** (on arrival) is Message 1 v2. Since 22 Dec the price line is ₹9:
  > Hi [Naam] ji 👋 Main Anuj, VARS AI Academy se. Aapne Facebook pe "AI se apna pehla app banao" webinar ka form bhara tha, thank you!
  > 🗓 Sun 27 Dec, 11 AM (Zoom, live)
  > 💻 Laptop pe saath-saath apna app banayenge, bina coding ke
  > 💰 Sirf ₹9
  > Poori details: academy.urbanlootventures.com
  > Seat pakki karni ho toh seedha yahan pay kar sakte hain (Razorpay, UPI) 👉 [link]
  > Koi sawaal ho toh yahin pooch lijiye 🙂
- **Mobile-only leads** (form answer "nahi, sirf mobile hai"): send L1 with this extra line before "Poori details" (Founder approved, option B, 22 Dec): "Note: app banane ke liye laptop/desktop chahiye. Mobile se sirf dekh paoge, phir bhi aana ho toh swagat hai 🙂"
- Say "Instagram" or "Facebook" in L1, whichever the lead's `platform` column shows (ig / fb).
- **L2** goes the next day, **only once the Founder's screen recording exists**:
  > [Naam] ji, yeh dekho, yeh billing app maine AI se banaya hai, bina coding background ke 👇 *(video)*
  > Sunday ko webinar mein step by step dikhaunga ki aap bhi aisa kaise bana sakte ho. Sirf 50 seats hain 👉 academy.urbanlootventures.com
- **L3** goes on 26 Dec at 19:00, unpaid leads only:
  > Hi [Naam] ji, kal 11 baje webinar hai 🚀 Agar aana hai toh aaj raat tak sirf ₹9 mein seat book kar lo 👉 [their link]
  > Nahi aa paoge toh koi baat nahi, bas reply kar dena 🙏

## 4. Paid-student sequence ("curiosity funnel"): **APPROVED by the Founder (22 Dec "ok")**

Goal: keep the excitement up until Sunday, get every payer to show up live, and collect app
ideas for the live build.

| Step | When | Message |
|---|---|---|
| P1 Welcome | Right after payment | Hi [Naam] ji 🎉 Aapki seat pakki ho gayi! Main Anuj, VARS AI Academy se. / 🗓 Sun 27 Dec, 11 AM · Zoom pe live / 📩 Confirmation email aa gaya hoga (spam folder bhi dekh lena) / 🔗 Zoom link 26 Dec shaam ko yahin bhejunga, isliye yeh number save kar lo 🙂 / Ek sawaal 👉 AI se aap kaunsa app banana chahoge? Ek line mein reply karo, sabse achha idea Sunday ko LIVE banega! 🚀 |
| P2 Teaser | 23 Dec 19:00 | [Naam] ji, Sunday ki ek jhalak 👀 *(Founder's screen recording; text-only version if there's no video: "Sunday ko 2 ghante mein ek poora chalta hua app banayenge, billing/expense jaisa, aapke laptop pe, bina ek line code likhe.")* / Aapka app idea abhi tak nahi aaya, reply karo, shayad wahi live bane 😉 |
| P3 Prep | 24 Dec 19:00 | Sunday se pehle 2 minute ki taiyari ✅ / 1) Laptop/desktop + charger / 2) Chrome browser / 3) claude.ai pe free account bana ke login rakho (Google se sign up, 1 minute) [proposed — confirm with Founder] / Bas itna, baaki sab live saath karenge 🙌 |
| P4 Social proof | 25 Dec 19:00 (only if ≥3 payers) | [Naam] ji, Sunday ke liye [N] log aa rahe hain 🔥 Ideas bhi aa rahe hain, jaise "[an idea from another payer, no name]". Inme se ek live banega, aapka bhi ho sakta hai! |
| P5 Zoom link | 26 Dec 19:00 | Kal 11 baje milte hain! 🚀 / Zoom: [link] / ID: [id] · Passcode: [code] / 10:50 tak join kar lena, laptop charge rakhna 🔋 |
| P6 Morning | 27 Dec 09:00 | Aaj 11 baje! ☕ Link: [link] |
| P7 Starting | 27 Dec 10:50 | 10 minute mein shuru 🔴 Abhi join karo 👉 [link] |
| P8 Thanks | 27 Dec, after the webinar | Aane ke liye shukriya 🙏 Aaj ke app ka code + certificate: [link] (live attendees ke liye). Ek line mein batao, kaisa laga? |

**Zoom meeting is scheduled** (Founder's Zoom account, 27 Dec 11:00 AM IST). The link and passcode are only in `../private/webinar-zoom.txt` and in the Apps Script constant VARS_ZOOM. Never put them in the repo. Founder still needs Pro before 11:00 on 27 Dec.

**Community LIVE (22 Dec 23:05):** "VARS AI Webinar – 27 Dec". Only the Announcements group (General removed); only admins add members/groups; 9560141243 is community admin, so Claude posts from WhatsApp Web. The invite link is in `../private/webinar-zoom.txt` (not in the repo). **P1 now ends with:** "📢 Webinar ke updates aur Zoom link ke liye yeh group join kar lo (sirf admin message karega): [community link]". WhatsApp Web's "Schedule a message" in community info can pre-schedule P6/P7.

**Community background (22 Dec ~23:00):** WhatsApp FAQ says Business accounts can't *create* communities. The Founder decided to create one on his **personal WhatsApp**, add 9560141243 as community admin, and share the invite link. Once the link exists: send the approved catch-up message to earlier payers and FREE seats (09:00 or later), add the join link to P1 for new payers, and post P5–P7 in the announcements group **in addition to** the email + personal-WA plan below.

**Zoom-link delivery plan (baseline, works without a Community):** "Create community" isn't available on this WhatsApp Business number, on phone or web. Don't use a normal group either, because members would see each other's numbers.
- **26 Dec 19:00 (P5):** run Apps Script `sendVARSZoomLinkToAllPaid()`, which emails every real PAID row once (test rows skipped; safe to re-run). Also send P5 personally on WhatsApp to every payer and FREE seat (Zoom link + ID + passcode from `../private/webinar-zoom.txt`).
- **27 Dec 09:00 (P6):** personal WhatsApp reminder to every payer and FREE seat. Start at 09:00 sharp; about 1 min each.
- **27 Dec 10:45 (P7):** run `sendVARSStartingSoonEmailToAllPaid()` (one email each, REMIND_SENT_<id>). Send a personal WhatsApp too only if there are fewer than ~15 people.
- `sendVARSZoomLinkTest()` emails only anuj.mech08 (tested OK 22 Dec). In the Apps Script editor, **never run `setupVARSRegistrationSystem`**. Always check the function dropdown before pressing Run.
- The approved Community catch-up message is no longer needed.

P5–P7 need the Zoom meeting link. Founder will buy Zoom Pro on the night of Sat 26 Dec; Claude asked them to SCHEDULE the meeting earlier on the same Zoom account (the link stays the same after the upgrade) so P5 can go at 19:00 on 26 Dec. Pro must be active before 11:00 on 27 Dec.
P8 and the Builder Program pitch are approved separately after the webinar.

**Free seats** (Founder decides case by case; never offer them publicly): they are listed in the payer log with id FREE-n. Send them only P5–P7 (Zoom link + reminders). They don't count toward the 50 paid seats.

## 5. Payments housekeeping

- Refunded so far: pay_UEmUegZvoHOa6k and pay_UF1pCUNJcmyw0V.
- Still to refund: **pay_UF35VdcpFMR8rg** (₹99 link test). Do it once the Razorpay balance is at least ₹99.
- Seat cap is **50 real payers**. The code does not enforce it, so count the Tracker. At 50, tell the Founder and turn the ads off.
