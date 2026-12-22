# VARS AI Registration System — Apps Script Backup (Recovery Audit)

**Captured:** 2026-12-17, via visual inspection of the live Apps Script editor in Chrome (account: anuj.mech08@gmail.com). No API/download access was available, so this was transcribed screen-by-screen from the editor. Treat this as a reliable reconstruction, not a byte-perfect export — verify against the live project before using it to redeploy or restore anything.

**Source project:** "VARS AI Registration System" — a **standalone** Apps Script project (NOT bound to the Spreadsheet). This is why checking the Spreadsheet's own Extensions → Apps Script showed an empty default `Code.gs` — that is a different, unused script. The real logic lives in this separate project.

- Script project ID: `12snu84RmSiE9NIASZBCGA6KAwkYvCQU6WHvBfBIkaxzf6i0e_ZqX-yQe`
- Bound to data via `PropertiesService` script properties `VARS_SPREADSHEET_ID` and `VARS_FORM_ID` (not container-bound)
- Spreadsheet: `VARS AI Academy - Webinar Student Database` — `docs.google.com/spreadsheets/d/14-20-p_ymkLjCzAYYa1MSFlCjOUu-2k4BJjC5yOinsE`
- Form: `docs.google.com/forms/d/e/1FAIpQLSffOTwbBHT5GzhiTG3Vd6bjRVmynpf0ixiIn-aLzAclNq31xw/viewform` — exact match to the URL hardcoded in the website's `functions/api/config.js` and `create-order.js`. Confirms the GitHub repo and this Apps Script project are the same live system.

## Project History (no code is lost)
Save points as of this file's original capture (Dec 13, 2026, both by Anuj Pratap):
- Version 1 — Dec 13, 2026, 10:55 AM
- Current version (unversioned draft) — Dec 13, 2026, 12:32 PM

**Since then (not reflected in the reconstructed source below — see docs/HANDOVER.md session log for details):**
- **Version 2** (Dec 17, 2026, 10:24 AM) — promoted the Dec 13 draft live; purely additive (the WhatsApp assisted-send workflow), `doPost`/payment logic byte-identical to Version 1.
- **Version 3** (Dec 17, 2026, 7:18 PM) — added `sendPaymentConfirmationEmail_(tracker, rowNumber)`, called once from `applyPaymentToTrackerRow_` right after `refreshVARSWhatsAppDraftForRow_`. Sends an email (via `MailApp.sendEmail`) to the registrant with payment confirmation, webinar date/time/mode, and a WhatsApp group invite link (`VARS_CONFIG.whatsappGroupLink`, added to the config object). Wrapped in try/catch — never blocks the payment-matching flow.
- **Versions 4-5** (Dec 17, 2026, 7:34 PM / 7:37 PM) — temporary test-only deployments (added and removed a `doGet` + throwaway test function to verify the email feature via a real web request, since the Editor's Run-function picker wasn't listing new functions). Superseded by Version 6; no lasting code changes from these.
- **Version 6** (Dec 17, 2026, 7:44 PM) — clean version, test code removed, content identical to Version 3's actual feature code. **The confirmation email is now verified working end-to-end**, not just code-reviewed: testing surfaced a real gap (the project had never been authorized for the `script.send_mail` OAuth scope, so `MailApp.sendEmail` was silently failing — this would have affected real registrants too, not just the test), which Founder fixed by approving the permission via Google's standard "Authorization required" consent flow. A follow-up test email was received in the Founder's inbox with correct content (payment confirmation, webinar info, clickable WhatsApp group link).

## Deployment
- 1 active deployment, named **"VARS AI Payment Sync"**
- Now pinned to **Version 6** (see above). Same Web app URL / Deployment ID as before — no Cloudflare config change was needed.
- Web app URL: `[REDACTED — matches the REGISTRATION_SYNC_URL Cloudflare Pages secret; see Cloudflare dashboard, not this doc]`
  — this should match the `REGISTRATION_SYNC_URL` Cloudflare Pages variable. Worth confirming they're identical.
- Deployment ID: `[REDACTED — same value as the web app URL above]` (truncated in UI anyway)

## Triggers
- 1 trigger: **From spreadsheet → On form submit → `onVARSFormSubmit`**, error rate 0%, last ran Dec 13, 2026 11:52:30 AM.

## Live data already proves the system works end-to-end
- Registration Tracker has 3 test rows; one (`VARS-20261213-0003`) is `PAID` with a real Razorpay `Payment Method`/`Transaction Reference`.
- Payment Records has 2 captured payments: one `WAITING_FOR_REGISTRATION` (unmatched), one `MATCHED` to the registration above. This confirms the idempotent matching logic in `recordCapturedPayment_` / `matchPendingPaymentToRegistration_` actually works, not just in theory.
- WhatsApp Templates sheet (B2:B4) already shows the **current** event date (Sunday, 20 December 2026, 11:00 AM IST) — the "12 December 2026, 7:00 PM" text visible in the code is only the one-time setup seed from `setupVARSRegistrationSystem()`; `updateVARSWebinarSchedule()` was run afterward and overwrote it correctly. No actual date inconsistency live.

## Reconstructed source (Code.gs — single file)

```javascript
/**
 * VARS AI Academy — Webinar Registration System
 * Existing setup is already complete. NEVER rerun setupVARSRegistrationSystem().
 * Payment sync is accepted only from the authenticated Cloudflare Pages Function webhook.
 */
const VARS_CONFIG = {
  title: "VARS AI – First App Building Live Practical Webinar",
  date: "Sunday, 20 December 2026",
  time: "11:00 AM IST",
  fee: "₹399",
  questions: {
    name: "Student Full Name",
    phone: "WhatsApp Mobile Number",
    email: "Email Address",
    city: "City / Town",
    laptop: "Do you have access to a Laptop/Desktop?",
    experience: "Your current coding experience",
    consent: "Registration Declaration"
  }
};

/**
 * ONE-TIME SETUP — already run. Throws if run again (VARS_SETUP_DONE guard).
 * Creates the Spreadsheet, the Form (with the 7 student questions above),
 * the Registration Tracker / Payment Records / WhatsApp Templates / START HERE
 * sheets, links the Form to the Spreadsheet, and installs the onVARSFormSubmit
 * trigger. Preserved here for reference only — do not re-run.
 */
function setupVARSRegistrationSystem() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("VARS_SETUP_DONE") === "YES") {
    throw new Error("Setup already completed. Check the saved Form and Sheet URLs.");
  }

  // Create spreadsheet
  const ss = SpreadsheetApp.create("VARS AI Academy - Webinar Student Database");

  // Create registration form
  const form = FormApp.create(VARS_CONFIG.title);

  form.setDescription(
    "Welcome to VARS AI Academy!\n\n" +
    "Webinar: First App Building Live Practical Webinar\n" +
    "Date: " + VARS_CONFIG.date + "\n" +
    "Time: " + VARS_CONFIG.time + "\n" +
    "Mode: Online\n\n" +
    "Fee: " + VARS_CONFIG.fee + "\n\n" +
    "Device requirement: Laptop/Desktop required.\n\n" +
    "This is a practical beginner-friendly session. " +
    "Please pay through the official VARS AI website before submitting this registration form."
  );

  form.setConfirmationMessage(
    "Thank you for registering with VARS AI Academy! " +
    "Your details have been received. If your Razorpay payment was successful, " +
    "we will match it with your registration and send confirmation separately."
  );

  form.setCollectEmail(false);
  form.setLimitOneResponsePerUser(false);
  form.setShowLinkToRespondAgain(false);

  // Student questions
  form.addTextItem()
    .setTitle(VARS_CONFIG.questions.name)
    .setRequired(true);

  form.addTextItem()
    .setTitle(VARS_CONFIG.questions.phone)
    .setHelpText("Enter your 10-digit WhatsApp mobile number.")
    .setRequired(true);

  form.addTextItem()
    .setTitle(VARS_CONFIG.questions.email)
    .setRequired(true);

  form.addTextItem()
    .setTitle(VARS_CONFIG.questions.city)
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle(VARS_CONFIG.questions.laptop)
    .setChoiceValues([
      "Yes, I have a Laptop/Desktop",
      "No, I do not have a Laptop/Desktop"
    ])
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle(VARS_CONFIG.questions.experience)
    .setChoiceValues([
      "Complete Beginner",
      "Basic Computer Knowledge",
      "Some Coding Experience",
      "Experienced"
    ])
    .setRequired(true);

  form.addCheckboxItem()
    .setTitle(VARS_CONFIG.questions.consent)
    .setChoiceValues([
      "I confirm that my details are correct and understand that registration is confirmed only after payment verification."
    ])
    .setRequired(true);

  // Link Form responses to spreadsheet
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());

  // Create management sheets
  const tracker = ss.insertSheet("Registration Tracker");
  tracker.appendRow([
    "Registration ID",
    "Registration Timestamp",
    "Student Name",
    "WhatsApp Number",
    "Email",
    "City",
    "Laptop Availability",
    "Coding Experience",
    "Payment Amount",
    "Payment Method",
    "Transaction Reference",
    "Payment Status",
    "Confirmation Status",
    "Attendance",
    "Course Follow-up",
    "WhatsApp Message Draft"
  ]);
  tracker.setFrozenRows(1);
  tracker.getRange(1, 1, 1, 16).setFontWeight("bold");
  tracker.autoResizeColumns(1, 16);

  const templates = ss.insertSheet("WhatsApp Templates");
  templates.appendRow(["Template", "Message"]);
  templates.appendRow([
    "Registration Received",
    "Thank you for registering with VARS AI Academy! " +
    "Your registration details have been received. " +
    "Payment instructions will be shared separately. " +
    "Your seat is confirmed only after payment verification."
  ]);
  templates.appendRow([
    "Payment Verified",
    "Your payment has been verified. Your VARS AI webinar registration is confirmed! " +
    "Webinar: First App Building Live Practical Webinar. " +
    "Date: 12 December 2026, 7:00 PM IST. " +    // one-time seed text; overwritten by updateVARSWebinarSchedule() later
    "Online joining details will be shared separately."
  ]);
  templates.appendRow([
    "Reminder",
    "Reminder from VARS AI Academy: Your First App Building Live Practical Webinar " +
    "is scheduled for 12 December 2026 at 7:00 PM IST. " +   // same: seed text, superseded live
    "Please keep your Laptop/Desktop ready."
  ]);
  templates.setFrozenRows(1);
  templates.getRange(1, 1, 1, 2).setFontWeight("bold");
  templates.setColumnWidth(1, 180);
  templates.setColumnWidth(2, 650);
  templates.getRange("B2:B4").setWrap(true);

  // Setup information sheet
  const info = ss.insertSheet("START HERE", 0);
  info.appendRow(["VARS AI Academy - Registration System", "Value"]);
  info.appendRow(["Form URL", form.getPublishedUrl()]);
  info.appendRow(["Form Edit URL", form.getEditUrl()]);
  info.appendRow(["Student Database", ss.getUrl()]);
  info.appendRow(["Webinar Date", VARS_CONFIG.date]);
  info.appendRow(["Webinar Time", VARS_CONFIG.time]);
  info.appendRow(["Webinar Fee", VARS_CONFIG.fee]);
  info.appendRow(["Payment Status", "Manual verification required"]);
  info.appendRow(["Important", "Do not mark a student PAID without verifying actual bank/gateway credit."]);
  info.setFrozenRows(1);
  info.getRange(1, 1, 1, 2).setFontWeight("bold");
  info.setColumnWidth(1, 200);
  info.setColumnWidth(2, 650);
  info.getRange("B2:B9").setWrap(true);

  // Install spreadsheet form-submit trigger
  ScriptApp.newTrigger("onVARSFormSubmit")
    .forSpreadsheet(ss)
    .onFormSubmit()
    .create();

  // Save IDs
  props.setProperty("VARS_SETUP_DONE", "YES");
  props.setProperty("VARS_SPREADSHEET_ID", ss.getId());
  props.setProperty("VARS_FORM_ID", form.getId());

  Logger.log("FORM URL: " + form.getPublishedUrl());
  Logger.log("EDIT URL: " + form.getEditUrl());
  Logger.log("SHEET URL: " + ss.getUrl());

  return {
    formUrl: form.getPublishedUrl(),
    editUrl: form.getEditUrl(),
    sheetUrl: ss.getUrl()
  };
}

/**
 * Fires on every Google Form submission. Appends a new PENDING row to
 * Registration Tracker, then checks Payment Records for a previously
 * captured-but-unmatched Razorpay payment with the same email + WhatsApp
 * number (payment can legitimately arrive before or after the form).
 */
function onVARSFormSubmit(e) {
  const props = PropertiesService.getScriptProperties();
  const spreadsheetId = props.getProperty("VARS_SPREADSHEET_ID");

  if (!spreadsheetId || !e || !e.namedValues) {
    throw new Error("Registration event or spreadsheet not found.");
  }

  const ss = SpreadsheetApp.openById(spreadsheetId);
  const tracker = ss.getSheetByName("Registration Tracker");
  if (!tracker) throw new Error("Registration Tracker sheet not found.");

  const data = e.namedValues;
  const get = title => (data[title] && data[title][0]) ? String(data[title][0]).trim() : "";

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const count = Math.max(1, tracker.getLastRow());
    const serial = String(count).padStart(4, "0");
    const registrationId = "VARS-" + Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyyMMdd") + "-" + serial;

    const name = get(VARS_CONFIG.questions.name);
    const phone = get(VARS_CONFIG.questions.phone);
    const email = get(VARS_CONFIG.questions.email);
    const city = get(VARS_CONFIG.questions.city);
    const laptop = get(VARS_CONFIG.questions.laptop);
    const experience = get(VARS_CONFIG.questions.experience);

    const message =
      "Hello " + name + ", thank you for registering with VARS AI Academy! " +
      "Your registration ID is " + registrationId + ". " +
      "Webinar: " + VARS_CONFIG.date + ", " + VARS_CONFIG.time + ". " +
      "Your payment will be checked against your registration details. " +
      "Please keep your Laptop/Desktop ready.";

    tracker.appendRow([
      registrationId, new Date(), name, phone, email, city, laptop, experience,
      399, "", "", "PENDING", "NOT SENT", "NOT MARKED", "NOT CONTACTED", message
    ]);

    // A payment may reach this script before or after the Form submit event.
    // Match a previously captured, unmatched Razorpay payment if one exists.
    const newRow = tracker.getLastRow();
    matchPendingPaymentToRegistration_(ss, tracker, newRow, registrationId, email, phone);

  } finally {
    lock.releaseLock();
  }
}

/**
 * Admin utility — re-run whenever the webinar date/time/fee changes in
 * VARS_CONFIG. Rewrites the Form description/confirmation, the WhatsApp
 * Templates sheet, and the START HERE info sheet so every surface shows
 * the current schedule.
 */
function updateVARSWebinarSchedule() {
  const props = PropertiesService.getScriptProperties();
  const formId = props.getProperty("VARS_FORM_ID");
  const spreadsheetId = props.getProperty("VARS_SPREADSHEET_ID");

  if (!formId || !spreadsheetId) {
    throw new Error("Saved Form ID or Spreadsheet ID not found. Setup may not be complete.");
  }

  const form = FormApp.openById(formId);
  const ss = SpreadsheetApp.openById(spreadsheetId);

  const description =
    "Welcome to VARS AI Academy!\n\n" +
    "Webinar: First App Building Live Practical Webinar\n" +
    "Date: " + VARS_CONFIG.date + "\n" +
    "Time: " + VARS_CONFIG.time + "\n" +
    "Mode: Online\n" +
    "Fee: " + VARS_CONFIG.fee + "\n\n" +
    "Device requirement: Laptop/Desktop required.\n\n" +
    "Please complete this form after paying through the official VARS AI website. " +
    "Your seat is confirmed after the payment is verified and your registration details are received.";
  form.setDescription(description);
  form.setConfirmationMessage(
    "Thank you for completing your VARS AI Academy registration! " +
    "Your details have been received. If your Razorpay payment was successful, " +
    "we will match it with these details and send your confirmation and joining instructions separately."
  );

  const templates = ss.getSheetByName("WhatsApp Templates");
  if (!templates) throw new Error("WhatsApp Templates sheet not found.");

  templates.getRange("B2").setValue(
    "Thank you for completing your VARS AI Academy registration. We have received your details and are checking the payment against your registration. " +
    "Webinar: " + VARS_CONFIG.date + " at " + VARS_CONFIG.time + "."
  );
  templates.getRange("B3").setValue(
    "Your payment has been verified and your VARS AI webinar registration is confirmed! " +
    "Webinar: First App Building Live Practical Webinar. Date: " + VARS_CONFIG.date + ", " + VARS_CONFIG.time + ". " +
    "Online joining details will be shared separately."
  );
  templates.getRange("B4").setValue(
    "Reminder from VARS AI Academy: Your First App Building Live Practical Webinar is scheduled for " +
    VARS_CONFIG.date + " at " + VARS_CONFIG.time + ". Please keep your Laptop/Desktop ready."
  );

  const info = ss.getSheetByName("START HERE");
  if (!info) throw new Error("START HERE sheet not found.");
  info.getRange("B5").setValue(VARS_CONFIG.date);
  info.getRange("B6").setValue(VARS_CONFIG.time);
  info.getRange("B7").setValue(VARS_CONFIG.fee);
  info.getRange("B8").setValue("Razorpay captured-payment sync; test end-to-end before accepting live registrations.");
  info.getRange("B9").setValue("A registration is marked PAID only after a valid captured-payment webhook matches the student's email and WhatsApp number.");

  ensureVARSPaymentRecordsSheet_(ss);
}

/**
 * Run once, then copy the one-time value from the Execution log into a
 * Cloudflare encrypted Secret named REGISTRATION_SYNC_SECRET.
 * Do not share or publish this value.
 */
function generateVARSWebhookSecretOnce() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("VARS_PAYMENT_SYNC_SECRET")) {
    throw new Error("Webhook secret already exists. Do not generate a replacement unless you also update Cloudflare.");
  }
  const secret = Array.from({ length: 4 }, () => Utilities.getUuid().replace(/-/g, "")).join("");
  props.setProperty("VARS_PAYMENT_SYNC_SECRET", secret);
  Logger.log("COPY THIS ONCE TO CLOUDFLARE REGISTRATION_SYNC_SECRET: " + secret);
  return "Webhook secret generated. Copy it from the Execution log into Cloudflare; do not share it.";
}

/** Public Google Apps Script Web App endpoint; the shared secret authenticates requests. */
function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    const expectedSecret = PropertiesService.getScriptProperties().getProperty("VARS_PAYMENT_SYNC_SECRET") || "";
    if (!expectedSecret || !constantTimeStringEqual_(String(body.secret || ""), expectedSecret)) {
      return jsonOutput_({ ok: false, error: "Unauthorized" });
    }
    if (body.action !== "record_payment") {
      return jsonOutput_({ ok: false, error: "Unsupported action" });
    }

    const payment = body.payment || {};
    const paymentId = String(payment.paymentId || "").trim();
    const orderId = String(payment.orderId || "").trim();
    const name = String(payment.name || "").trim();
    const email = String(payment.email || "").trim().toLowerCase();
    const phone = normalizePhone_(payment.whatsapp || "");
    const amount = Number(payment.amount || 0);
    const currency = String(payment.currency || "").toUpperCase();
    const status = String(payment.status || "").toLowerCase();

    if (!/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^order_[A-Za-z0-9]+$/.test(orderId) ||
        !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 10 ||
        amount !== 39900 || currency !== "INR" || status !== "captured") {
      return jsonOutput_({ ok: false, error: "Invalid or non-captured payment payload" });
    }

    const result = recordCapturedPayment_({ paymentId, orderId, name, email, phone, amount, currency });
    return jsonOutput_({
      ok: true,
      matched: result.matched,
      registrationId: result.registrationId || "",
      message: result.matched ? "Payment matched to registration" : "Payment safely stored; awaiting matching registration"
    });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/**
 * Appends/dedupes the captured payment into Payment Records (keyed on
 * paymentId — idempotent against duplicate webhook/client-callback
 * delivery), then tries to match it to an unpaid Registration Tracker row.
 */
function recordCapturedPayment_(payment) {
  const props = PropertiesService.getScriptProperties();
  const spreadsheetId = props.getProperty("VARS_SPREADSHEET_ID");
  if (!spreadsheetId) throw new Error("VARS_SPREADSHEET_ID is not configured. Existing setup must be preserved.");

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.openById(spreadsheetId);
    const ledger = ensureVARSPaymentRecordsSheet_(ss);
    const tracker = ss.getSheetByName("Registration Tracker");
    if (!tracker) throw new Error("Registration Tracker sheet not found.");

    let ledgerRow = 0;
    if (ledger.getLastRow() >= 2) {
      const ids = ledger.getRange(2, 2, ledger.getLastRow() - 1, 1).getValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === payment.paymentId) { ledgerRow = i + 2; break; }
      }
    }

    if (!ledgerRow) {
      ledger.appendRow([new Date(), payment.paymentId, payment.orderId, payment.amount, payment.currency,
        payment.name, payment.email, payment.phone, "CAPTURED", "", "WAITING_FOR_REGISTRATION"]);
      ledgerRow = ledger.getLastRow();
    }

    // Idempotent: if this payment was already matched, do not apply it twice.
    const existingRegistrationId = String(ledger.getRange(ledgerRow, 10).getValue() || "");
    if (existingRegistrationId) {
      return { matched: true, registrationId: existingRegistrationId };
    }

    const match = findUnpaidRegistrationRow_(tracker, payment.email, payment.phone);
    if (!match) return { matched: false, registrationId: "" };

    applyPaymentToTrackerRow_(tracker, match.row, payment);
    ledger.getRange(ledgerRow, 10, 1, 2).setValues([[match.registrationId, "MATCHED"]]);
    return { matched: true, registrationId: match.registrationId };
  } finally {
    lock.releaseLock();
  }
}

/** Called from onVARSFormSubmit — same matching logic, run the other direction. */
function matchPendingPaymentToRegistration_(ss, tracker, trackerRow, registrationId, email, phone) {
  const ledger = ensureVARSPaymentRecordsSheet_(ss);
  if (ledger.getLastRow() < 2) return false;
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const normalizedPhone = normalizePhone_(phone);
  const records = ledger.getRange(2, 1, ledger.getLastRow() - 1, 11).getValues();

  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i];
    const alreadyMatched = String(record[9] || "");
    const recordEmail = String(record[6] || "").trim().toLowerCase();
    const recordPhone = normalizePhone_(record[7]);
    const recordStatus = String(record[8] || "").toUpperCase();
    if (!alreadyMatched && recordStatus === "CAPTURED" && recordEmail === normalizedEmail && recordPhone === normalizedPhone) {
      const payment = { paymentId: String(record[1]), orderId: String(record[2]), amount: Number(record[3]), currency: String(record[4]), name: String(record[5]), email: recordEmail, phone: recordPhone };
      applyPaymentToTrackerRow_(tracker, trackerRow, payment);
      ledger.getRange(i + 2, 10, 1, 2).setValues([[registrationId, "MATCHED"]]);
      return true;
    }
  }
  return false;
}

/** Finds the most recent unpaid Registration Tracker row matching email+phone. */
function findUnpaidRegistrationRow_(tracker, email, phone) {
  if (tracker.getLastRow() < 2) return null;
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const normalizedPhone = normalizePhone_(phone);
  const rows = tracker.getRange(2, 1, tracker.getLastRow() - 1, 16).getValues();

  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const rowEmail = String(row[4] || "").trim().toLowerCase();
    const rowPhone = normalizePhone_(row[3]);
    const paymentStatus = String(row[11] || "").toUpperCase();
    const transactionRef = String(row[10] || "").trim();
    if (rowEmail === normalizedEmail && rowPhone === normalizedPhone && paymentStatus !== "PAID" && !transactionRef) {
      return { row: i + 2, registrationId: String(row[0] || "") };
    }
  }
  return null;
}

/** Writes PAID status + payment details into a Registration Tracker row, then refreshes its WhatsApp draft link. */
function applyPaymentToTrackerRow_(tracker, rowNumber, payment) {
  tracker.getRange(rowNumber, 9, 1, 4).setValues([[
    Number(payment.amount) / 100, "Razorpay", payment.paymentId, "PAID"
  ]]);
  refreshVARSWhatsAppDraftForRow_(tracker, rowNumber);
}

/** Creates the Payment Records sheet (11 columns) if it doesn't already exist. */
function ensureVARSPaymentRecordsSheet_(ss) {
  let sheet = ss.getSheetByName("Payment Records");
  if (!sheet) {
    sheet = ss.insertSheet("Payment Records");
    sheet.appendRow(["Received At", "Payment ID", "Order ID", "Amount (Paise)", "Currency", "Student Name", "Email", "WhatsApp Number", "Payment Status", "Registration ID", "Match Status"]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, 11).setFontWeight("bold");
    sheet.autoResizeColumns(1, 11);
  }
  return sheet;
}

function normalizePhone_(value) {
  return String(value || "").replace(/\D/g, "");
}

function constantTimeStringEqual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function jsonOutput_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

// ----------------- WhatsApp confirmation workflow -----------------
// Free assisted-send workflow: creates a clickable WhatsApp link in the Sheet.
// A human must review and press Send in WhatsApp. Only then mark Confirmation Status as SENT.

/** Admin utility — scans all PAID-but-unsent rows and (re)builds their WhatsApp draft link. */
function refreshVARSWhatsAppDrafts() {
  const ss = getVARSRegistrationSpreadsheet_();
  const tracker = ss.getSheetByName("Registration Tracker");
  if (!tracker) throw new Error("Registration Tracker sheet not found.");
  ensureVARSWhatsAppColumns_(tracker);

  let refreshed = 0;
  for (let row = 2; row <= tracker.getLastRow(); row++) {
    const values = tracker.getRange(row, 1, 1, 18).getValues()[0];
    const paymentStatus = String(values[11] || "").trim().toUpperCase();
    const confirmationStatus = String(values[12] || "").trim().toUpperCase();
    if (paymentStatus === "PAID" && confirmationStatus !== "SENT") {
      refreshVARSWhatsAppDraftForRow_(tracker, row);
      refreshed++;
    }
  }
  SpreadsheetApp.flush();
  Logger.log(refreshed + " WhatsApp confirmation draft(s) refreshed. Open the WhatsApp Action link in column Q for a PAID student.");
  return refreshed + " WhatsApp draft(s) refreshed.";
}

/** Builds the wa.me confirmation link + message text for a single row. */
function refreshVARSWhatsAppDraftForRow_(tracker, rowNumber) {
  ensureVARSWhatsAppColumns_(tracker);
  const values = tracker.getRange(rowNumber, 1, 1, 18).getValues()[0];
  const registrationId = String(values[0] || "").trim();
  const name = String(values[2] || "Student").trim();
  const rawPhone = values[3];
  const amount = Number(values[8] || 399);
  const paymentMethod = String(values[9] || "Razorpay").trim();
  const paymentStatus = String(values[11] || "").trim().toUpperCase();
  const confirmationStatus = String(values[12] || "").trim().toUpperCase();

  if (paymentStatus !== "PAID") {
    throw new Error("Cannot create a payment confirmation for a registration that is not PAID.");
  }
  if (confirmationStatus === "SENT") {
    return String(values[15] || "");
  }

  const message =
    "Hello " + name + ",\n\n" +
    "Your payment of ₹" + amount + " has been successfully verified by " + paymentMethod + ". Your VARS AI Academy webinar registration is confirmed.\n\n" +
    "Registration ID: " + registrationId + "\n" +
    "Webinar: VARS AI – First App Building Live Practical Webinar\n" +
    "Date: " + VARS_CONFIG.date + "\n" +
    "Time: " + VARS_CONFIG.time + "\n" +
    "Mode: Live Online\n\n" +
    "Please keep your Laptop/Desktop and a reliable internet connection ready. The webinar joining link and instructions will be shared separately before the session.\n\n" +
    "Thank you,\nVARS AI Academy\nLearn AI. Build Anything.";

  tracker.getRange(rowNumber, 16).setValue(message);
  const internationalPhone = toWhatsAppInternationalNumber_(rawPhone);
  if (internationalPhone) {
    const url = "https://wa.me/" + internationalPhone + "?text=" + encodeURIComponent(message);
    tracker.getRange(rowNumber, 17).setFormula('=HYPERLINK("' + url + '","Open WhatsApp")');
  } else {
    tracker.getRange(rowNumber, 17).setValue("Check WhatsApp number in column D");
  }
  return message;
}

/** Adds "WhatsApp Action" (col Q/17) and "Confirmation Sent At" (col R/18) headers if missing. */
function ensureVARSWhatsAppColumns_(tracker) {
  if (!String(tracker.getRange(1, 17).getValue() || "").trim()) {
    tracker.getRange(1, 17).setValue("WhatsApp Action").setFontWeight("bold");
    tracker.setColumnWidth(17, 150);
  }
  if (!String(tracker.getRange(1, 18).getValue() || "").trim()) {
    tracker.getRange(1, 18).setValue("Confirmation Sent At").setFontWeight("bold");
    tracker.setColumnWidth(18, 170);
  }
}

function getVARSRegistrationSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty("VARS_SPREADSHEET_ID");
  if (!spreadsheetId) throw new Error("VARS_SPREADSHEET_ID is not configured.");
  return SpreadsheetApp.openById(spreadsheetId);
}

function toWhatsAppInternationalNumber_(value) {
  let digits = normalizePhone_(value);
  if (digits.length === 10) digits = "91" + digits;
  else if (digits.length === 11 && digits.startsWith("0")) digits = "91" + digits.slice(1);
  if (!/^\d{11,15}$/.test(digits)) return "";
  return digits;
}
```

**Changelog 2026-12-21 — Version 9:** `normalizePhone_` now returns the last 10 digits when a number has more than 10 digits (`const digits = String(value || "").replace(/\D/g, ""); return digits.length > 10 ? digits.slice(-10) : digits;`), so 91/+91/0-prefixed numbers from the site match 10-digit Google Form numbers. Earlier in the day (Version 8): amount check 9900, fee ₹99, tracker 99.
