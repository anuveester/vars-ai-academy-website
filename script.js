const menuButton = document.querySelector('.menu-toggle');
const nav = document.querySelector('.main-nav');
if (menuButton && nav) {
  menuButton.addEventListener('click', () => {
    const isOpen = nav.classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(isOpen));
    menuButton.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
    menuButton.textContent = isOpen ? '×' : '☰';
  });
  nav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    nav.classList.remove('open');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.textContent = '☰';
  }));
}

const year = document.querySelector('#year');
if (year) year.textContent = new Date().getFullYear();

// Countdown to the real webinar start (data-event-iso; /api/config's eventDateISO overrides it,
// so a date changed in /admin moves the timer too).
const offerBanner = document.querySelector('#offer-banner');
let offerTarget = offerBanner ? Date.parse(offerBanner.dataset.eventIso || '') : NaN;

function tickCountdown() {
  if (!offerBanner || Number.isNaN(offerTarget)) return;
  const left = Math.max(0, offerTarget - Date.now());
  const parts = {
    d: Math.floor(left / 86400000),
    h: Math.floor(left / 3600000) % 24,
    m: Math.floor(left / 60000) % 60,
    s: Math.floor(left / 1000) % 60
  };
  Object.entries(parts).forEach(([unit, value]) => {
    const el = offerBanner.querySelector(`[data-unit="${unit}"]`);
    if (el) el.textContent = String(value).padStart(2, '0');
  });
  if (left === 0) {
    const label = document.querySelector('#offer-timer-label');
    if (label) label.textContent = 'WEBINAR SHURU HO CHUKA HAI';
  }
}

if (offerBanner) {
  tickCountdown();
  setInterval(tickCountdown, 1000);
}

// Anonymous funnel counts (shown in /admin): each step is sent once per tab session, no personal data.
function trackStep(step) {
  const key = 'varsai.funnel.' + step;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    // storage blocked: still count, may repeat
  }
  const body = JSON.stringify({ step });
  try {
    if (navigator.sendBeacon && navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }))) return;
  } catch {
    // fall through to fetch
  }
  fetch('/api/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

const funnelForm = document.querySelector('#razorpay-registration-form');
if (funnelForm) {
  trackStep('page_view');
  document.querySelectorAll('a[href="#registration"]').forEach(link =>
    link.addEventListener('click', () => trackStep('book_click')));
  funnelForm.addEventListener('focusin', () => trackStep('form_start'));
  funnelForm.querySelector('button[type="submit"]')?.addEventListener('click', () => trackStep('pay_tap'));
  funnelForm.addEventListener('submit', () => trackStep('pay_click'));
}

// Razorpay Standard Checkout with a one-payment-per-tab-session guard.
const paymentForm = document.querySelector('#razorpay-registration-form');
const payButton = document.querySelector('#razorpay-pay-button');
const paymentStatus = document.querySelector('#payment-status');
const paymentSuccess = document.querySelector('#payment-success');
const verifiedPaymentId = document.querySelector('#verified-payment-id');
const paymentSuccessMessage = document.querySelector('#payment-success-message');
const postPaymentLink = document.querySelector('#post-payment-registration-link');
const zoomLinkRow = document.querySelector('#payment-success-zoom');
const zoomLinkAnchor = document.querySelector('#payment-success-zoom-link');

const PAYMENT_SESSION_KEY = 'varsai.webinar.payment.session.v1';
const SEAT_CONFIRMED_MESSAGE =
  '✅ Aapki seat confirm ho gayi! Confirmation email aapke inbox mein aa raha hai (spam folder bhi dekh lena). ' +
  'Zoom link aur Community link neeche hain. Webinar ki recording Community group mein milegi.';
let paymentConfig = null;

function readPaymentSession() {
  try {
    const raw = sessionStorage.getItem(PAYMENT_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writePaymentSession(value) {
  try {
    sessionStorage.setItem(PAYMENT_SESSION_KEY, JSON.stringify(value));
  } catch {
    // The in-memory UI lock still applies if browser storage is unavailable.
  }
}

function hidePaymentAction() {
  if (payButton) {
    payButton.disabled = true;
    payButton.hidden = true;
    payButton.setAttribute('aria-hidden', 'true');
  }
}

function showVerifiedRegistration(state) {
  if (!paymentForm || !paymentSuccess) return;
  paymentForm.hidden = true;
  hidePaymentAction();
  paymentSuccess.hidden = false;

  if (verifiedPaymentId) verifiedPaymentId.textContent = state.paymentId || 'Verified';
  if (paymentSuccessMessage) {
    paymentSuccessMessage.textContent = state.message || SEAT_CONFIRMED_MESSAGE;
  }

  // No second form any more (Founder, 2026-12-22): payment alone confirms the seat.
  if (postPaymentLink) postPaymentLink.hidden = true;

  if (zoomLinkRow && zoomLinkAnchor) {
    if (state.zoomJoinLink) {
      zoomLinkAnchor.href = state.zoomJoinLink;
      zoomLinkRow.hidden = false;
    } else {
      zoomLinkRow.hidden = true;
    }
  }
}

function showPendingPaymentLock(state) {
  if (!paymentForm || !paymentStatus) return;
  paymentStatus.textContent =
    'A payment attempt for this browser session is already in progress or awaiting verification. Do not pay again. ' +
    'Please contact VARS AI with this order reference: ' + (state.orderId || 'available in your Razorpay receipt') + '.';
  hidePaymentAction();
  paymentForm.querySelectorAll('input').forEach(input => { input.disabled = true; });
}

function applyEventConfigToPage(config) {
  const configTarget = Date.parse(config.eventDateISO || '');
  if (!Number.isNaN(configTarget)) {
    offerTarget = configTarget;
    tickCountdown();
  }
  const dateSpans = ['#event-date-ribbon', '#event-date-faq', '#event-date-registration', '#event-date-legal'];
  const timeSpans = ['#event-time-ribbon', '#event-time-faq', '#event-time-registration', '#event-time-legal'];
  if (config.eventDateLabel) {
    dateSpans.forEach(selector => {
      const el = document.querySelector(selector);
      if (el) el.textContent = config.eventDateLabel;
    });
  }
  if (config.eventTimeLabel) {
    timeSpans.forEach(selector => {
      const el = document.querySelector(selector);
      if (el) el.textContent = config.eventTimeLabel;
    });
  }
  // Webinar day 10:00–14:00 IST only (/api/config decides); it links to the Community, not Zoom.
  const liveBanner = document.querySelector('#live-zoom-banner');
  if (liveBanner && config.liveBanner) liveBanner.hidden = false;
}

// Runs on every page that includes this script (not just the registration page) so the
// webinar date/time set in /admin shows up on terms.html, privacy.html and refund.html too.
async function loadEventDisplay() {
  try {
    const response = await fetch('/api/config', { headers: { Accept: 'application/json' } });
    applyEventConfigToPage(await response.json());
  } catch {
    // Non-fatal — the static fallback text already in the HTML is left as-is.
  }
}
loadEventDisplay();

async function loadPaymentConfig() {
  if (!paymentForm || !payButton || !paymentStatus) return;

  const savedSession = readPaymentSession();
  if (savedSession?.status === 'verified') {
    showVerifiedRegistration(savedSession);
    return;
  }
  if (savedSession?.status === 'pending') {
    showPendingPaymentLock(savedSession);
    return;
  }

  try {
    const response = await fetch('/api/config', { headers: { Accept: 'application/json' } });
    paymentConfig = await response.json();
    applyEventConfigToPage(paymentConfig);
    if (paymentConfig.paymentReady && paymentConfig.keyId) {
      payButton.disabled = false;
      payButton.hidden = false;
      payButton.removeAttribute('aria-hidden');
      payButton.textContent = 'Pay ₹9 Securely with Razorpay';
      paymentStatus.textContent = 'Details bharo aur ₹9 pay karo (UPI/card). Payment hote hi seat confirm, aur confirmation email aa jayega.';
    } else {
      payButton.disabled = true;
      payButton.textContent = 'Payment setup in progress';
      paymentStatus.textContent = 'Online payment is not configured yet. Please do not pay to any unofficial account.';
    }
  } catch {
    payButton.disabled = true;
    paymentStatus.textContent = 'Payment setup is temporarily unavailable. Please try again later.';
  }
}

async function verifyAndCompletePayment(razorpayResponse, customer, orderId) {
  writePaymentSession({
    status: 'pending',
    customer,
    orderId: orderId || razorpayResponse.razorpay_order_id || '',
    createdAt: new Date().toISOString()
  });
  hidePaymentAction();
  paymentStatus.textContent = 'Payment received. Verifying securely with Razorpay. Do not refresh or pay again.';

  try {
    const verifyResponse = await fetch('/api/verify-payment', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(razorpayResponse)
    });
    const verified = await verifyResponse.json();
    if (!verifyResponse.ok || !verified.verified) {
      throw new Error(verified.error || 'Payment verification is pending. Do not pay again; contact VARS AI.');
    }

    const message = verified.registrationSync?.synced
      ? SEAT_CONFIRMED_MESSAGE
      : '✅ Payment verify ho gaya, aapki seat pakki hai. Confirmation email thodi der mein aayega; dobara pay mat karna.';

    const state = {
      status: 'verified',
      paymentId: verified.paymentId,
      orderId: verified.orderId || orderId || '',
      message,
      registrationSync: verified.registrationSync || {},
      zoomJoinLink: verified.zoomJoinLink || '',
      verifiedAt: new Date().toISOString()
    };
    writePaymentSession(state);
    showVerifiedRegistration(state);
  } catch (error) {
    const state = {
      status: 'pending',
      customer,
      orderId: orderId || razorpayResponse.razorpay_order_id || '',
      createdAt: new Date().toISOString()
    };
    writePaymentSession(state);
    paymentStatus.textContent =
      (error.message || 'We could not complete the verification check.') +
      ' Do not pay again. Contact VARS AI with order reference ' + state.orderId + '.';
    hidePaymentAction();
    paymentForm.querySelectorAll('input').forEach(input => { input.disabled = true; });
  }
}

if (paymentForm) {
  loadPaymentConfig();

  paymentForm.addEventListener('submit', async event => {
    event.preventDefault();

    const existingSession = readPaymentSession();
    if (existingSession?.status === 'verified') {
      showVerifiedRegistration(existingSession);
      return;
    }
    if (existingSession?.status === 'pending') {
      showPendingPaymentLock(existingSession);
      return;
    }

    if (!paymentConfig || !paymentConfig.paymentReady) {
      paymentStatus.textContent = 'Payment is not configured yet. Please do not send money to any unofficial account.';
      return;
    }
    if (typeof window.Razorpay !== 'function') {
      paymentStatus.textContent = 'Razorpay Checkout could not be loaded. Check your internet connection and try again.';
      return;
    }

    const formData = new FormData(paymentForm);
    const customer = {
      name: String(formData.get('name') || '').trim(),
      email: String(formData.get('email') || '').trim().toLowerCase(),
      whatsapp: String(formData.get('whatsapp') || '').trim(),
      whatsappConsent: formData.get('whatsappConsent') === 'on'
    };

    payButton.disabled = true;
    payButton.textContent = 'Creating secure order…';
    paymentStatus.textContent = 'Connecting securely to Razorpay. Do not refresh this page.';
    paymentSuccess.hidden = true;

    try {
      const orderResponse = await fetch('/api/create-order', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(customer)
      });
      const order = await orderResponse.json();
      if (!orderResponse.ok || !order.orderId || !order.keyId) {
        throw new Error(order.error || 'Unable to create a payment order.');
      }

      let definitivePaymentFailure = false;
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'VARS AI Academy',
        description: 'First App Building Live Practical Webinar – ' + (paymentConfig?.eventDateLabel || '27 Dec 2026'),
        order_id: order.orderId,
        prefill: { name: customer.name, email: customer.email, contact: customer.whatsapp },
        notes: { webinar: 'VARS AI Webinar', product: 'VARS AI Webinar' },
        theme: { color: '#8b63f6' },
        handler: response => verifyAndCompletePayment(response, customer, order.orderId),
        modal: {
          ondismiss: () => {
            if (definitivePaymentFailure) return;
            const current = readPaymentSession();
            if (current?.status === 'verified') {
              showVerifiedRegistration(current);
              return;
            }
            // A bank success screen can return late; never re-enable Pay on dismiss.
            writePaymentSession({
              status: 'pending',
              customer,
              orderId: order.orderId,
              createdAt: new Date().toISOString()
            });
            paymentStatus.textContent =
              'Checkout was closed before we received a final status. Do not pay again until this order is checked. ' +
              'Order reference: ' + order.orderId + '. Contact VARS AI for help.';
            hidePaymentAction();
            paymentForm.querySelectorAll('input').forEach(input => { input.disabled = true; });
          }
        }
      });

      checkout.on('payment.failed', response => {
        // A definitive failure allows a retry. Clear only this tab's pending order state.
        definitivePaymentFailure = true;
        try { sessionStorage.removeItem(PAYMENT_SESSION_KEY); } catch {}
        paymentForm.querySelectorAll('input').forEach(input => { input.disabled = false; });
        payButton.hidden = false;
        payButton.removeAttribute('aria-hidden');
        payButton.disabled = false;
        payButton.textContent = 'Try payment again';
        paymentStatus.textContent = response?.error?.description || 'Payment failed. You may retry.';
      });

      checkout.open();
      writePaymentSession({
        status: 'pending',
        customer,
        orderId: order.orderId,
        createdAt: new Date().toISOString()
      });
      payButton.textContent = 'Razorpay Checkout opened';
    } catch (error) {
      try { sessionStorage.removeItem(PAYMENT_SESSION_KEY); } catch {}
      payButton.hidden = false;
      payButton.removeAttribute('aria-hidden');
      payButton.disabled = false;
      payButton.textContent = 'Pay ₹9 Securely with Razorpay';
      paymentStatus.textContent = error.message || 'Could not start checkout. Please try again.';
    }
  });
}

// Restore the one-payment lock when a browser returns to this tab or uses Back/Forward.
window.addEventListener('pageshow', () => {
  const state = readPaymentSession();
  if (state?.status === 'verified') showVerifiedRegistration(state);
  else if (state?.status === 'pending') showPendingPaymentLock(state);
});

// Lead popup (Founder, 2026-12-24): opens once per tab session after a few seconds or some
// scrolling; always closable. Leads go to /api/lead (D1), never anywhere public.
const leadPopup = document.querySelector('#lead-popup');
if (leadPopup) {
  const POPUP_KEY = 'varsai.popup.seen';
  const leadForm = leadPopup.querySelector('#lead-popup-form');
  const leadStatus = leadPopup.querySelector('#lead-popup-status');
  const skipButton = leadPopup.querySelector('.lead-popup-skip');
  let lastFocus = null;
  let popupTimer;

  const popupSeen = () => { try { return sessionStorage.getItem(POPUP_KEY) === '1'; } catch { return false; } };
  const markPopupSeen = () => { try { sessionStorage.setItem(POPUP_KEY, '1'); } catch {} };
  const paymentStarted = () => {
    const state = readPaymentSession();
    return Boolean(state) || Boolean(paymentForm && paymentForm.contains(document.activeElement));
  };

  function openPopup() {
    window.removeEventListener('scroll', onScroll);
    clearTimeout(popupTimer);
    if (popupSeen() || paymentStarted()) return;
    markPopupSeen();
    lastFocus = document.activeElement;
    leadPopup.hidden = false;
    document.body.style.overflow = 'hidden';
    trackStep('popup_view');
    setTimeout(() => leadPopup.querySelector('#lead-name')?.focus(), 50);
  }

  function closePopup() {
    leadPopup.hidden = true;
    document.body.style.overflow = '';
    lastFocus?.focus?.();
  }

  function onScroll() {
    const depth = window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (depth > 0.3) openPopup();
  }

  if (!popupSeen()) {
    popupTimer = setTimeout(openPopup, 7000);
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  leadPopup.querySelector('.lead-popup-close').addEventListener('click', closePopup);
  skipButton.addEventListener('click', closePopup);
  leadPopup.addEventListener('click', event => { if (event.target === leadPopup) closePopup(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !leadPopup.hidden) closePopup(); });

  leadForm.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(leadForm);
    const params = new URLSearchParams(location.search);
    const lead = {
      name: String(data.get('name') || '').trim(),
      whatsapp: String(data.get('whatsapp') || '').trim(),
      laptop: String(data.get('laptop') || ''),
      website: String(data.get('website') || ''),
      source: params.get('utm_source') || (params.get('fbclid') ? 'fb' : 'direct')
    };
    const digits = lead.whatsapp.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
    if (lead.name.length < 2) { leadStatus.textContent = 'Apna naam likhiye.'; return; }
    if (!/^[6-9]\d{9}$/.test(digits)) { leadStatus.textContent = 'Sahi 10-digit WhatsApp number likhiye.'; return; }
    if (!lead.laptop) { leadStatus.textContent = 'Laptop wala option chuniye.'; return; }

    const submit = leadForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    leadStatus.textContent = 'Ek second…';
    try {
      const response = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(lead)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw new Error(result.error || 'Abhi save nahi ho paya, neeche se seedha seat book kar lijiye.');
      trackStep('popup_submit');
      trackStep('book_click');
      // Straight to payment: name + number carried over, only email is left to type.
      const payName = document.querySelector('#payer-name');
      const payWhatsapp = document.querySelector('#payer-whatsapp');
      const payEmail = document.querySelector('#payer-email');
      if (payName && !payName.value) payName.value = lead.name;
      if (payWhatsapp && !payWhatsapp.value) payWhatsapp.value = digits;
      closePopup();
      document.querySelector('#registration')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => payEmail?.focus({ preventScroll: true }), 600);
    } catch (error) {
      submit.disabled = false;
      leadStatus.textContent = error.message;
    }
  });
}
