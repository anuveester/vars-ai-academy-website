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

// Accessible hero carousel: auto-advance, arrows, dots, keyboard focus and touch support.
const slides = Array.from(document.querySelectorAll('.hero-slide'));
const dots = Array.from(document.querySelectorAll('.carousel-dot'));
const previous = document.querySelector('.carousel-prev');
const next = document.querySelector('.carousel-next');
const carousel = document.querySelector('.hero-carousel');
let activeSlide = 0;
let carouselTimer;
let touchStartX = 0;

function showSlide(index) {
  if (!slides.length) return;
  activeSlide = (index + slides.length) % slides.length;
  slides.forEach((slide, i) => {
    const active = i === activeSlide;
    slide.classList.toggle('is-active', active);
    slide.setAttribute('aria-hidden', String(!active));
  });
  dots.forEach((dot, i) => {
    const active = i === activeSlide;
    dot.classList.toggle('is-active', active);
    if (active) dot.setAttribute('aria-current', 'true');
    else dot.removeAttribute('aria-current');
  });
}
function startCarousel() {
  clearInterval(carouselTimer);
  if (slides.length > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    carouselTimer = setInterval(() => showSlide(activeSlide + 1), 6500);
  }
}
if (slides.length) {
  showSlide(0);
  previous?.addEventListener('click', () => { showSlide(activeSlide - 1); startCarousel(); });
  next?.addEventListener('click', () => { showSlide(activeSlide + 1); startCarousel(); });
  dots.forEach((dot, i) => dot.addEventListener('click', () => { showSlide(i); startCarousel(); }));
  carousel?.addEventListener('mouseenter', () => clearInterval(carouselTimer));
  carousel?.addEventListener('mouseleave', startCarousel);
  carousel?.addEventListener('focusin', () => clearInterval(carouselTimer));
  carousel?.addEventListener('focusout', startCarousel);
  carousel?.addEventListener('touchstart', event => { touchStartX = event.changedTouches[0].screenX; }, {passive:true});
  carousel?.addEventListener('touchend', event => {
    const delta = event.changedTouches[0].screenX - touchStartX;
    if (Math.abs(delta) > 45) showSlide(activeSlide + (delta < 0 ? 1 : -1));
    startCarousel();
  }, {passive:true});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInterval(carouselTimer);
    else startCarousel();
  });
  startCarousel();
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
  funnelForm.addEventListener('submit', () => trackStep('pay_click'));
}

// The registration CTA currently scrolls to the registration area. The official Google
// Form URL will be connected once the verified public form link is supplied.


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
const OFFICIAL_REGISTRATION_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSffOTwbBHT5GzhiTG3Vd6bjRVmynpf0ixiIn-aLzAclNq31xw/viewform';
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
    paymentSuccessMessage.textContent = state.message ||
      'Your ₹99 payment has been verified. Continue to the registration form to complete your enrolment.';
  }

  const registrationUrl = state.registrationFormUrl || OFFICIAL_REGISTRATION_URL;
  if (postPaymentLink) {
    postPaymentLink.href = registrationUrl;
    postPaymentLink.hidden = !registrationUrl;
    postPaymentLink.target = '_self';
  }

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
    const formUrl = paymentConfig.registrationFormUrl || '';
    const validFormUrl = formUrl.startsWith('https://docs.google.com/forms/') || formUrl.startsWith('https://forms.gle/');
    if (paymentConfig.paymentReady && paymentConfig.keyId && validFormUrl) {
      payButton.disabled = false;
      payButton.hidden = false;
      payButton.removeAttribute('aria-hidden');
      payButton.textContent = 'Pay ₹99 Securely with Razorpay';
      paymentStatus.textContent = 'Details bharo aur ₹99 pay karo (UPI/card). Payment ke baad ek chhota Google Form bharna hai, phir confirmation email aa jayega.';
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

    let message;
    if (verified.registrationSync?.synced && verified.registrationSync?.matched) {
      message = 'Your payment is verified and your Registration Tracker has been updated to PAID.';
    } else if (verified.registrationSync?.synced) {
      message = 'Your payment is verified. Now complete the Google Form using the same email and WhatsApp number so your Registration Tracker can match it.';
    } else {
      message = 'Your Razorpay payment is verified. Google Sheet sync is still pending; complete the form using the same details and do not make another payment.';
    }

    const state = {
      status: 'verified',
      paymentId: verified.paymentId,
      orderId: verified.orderId || orderId || '',
      registrationFormUrl: verified.registrationFormUrl || OFFICIAL_REGISTRATION_URL,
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

    if (!paymentConfig || !paymentConfig.paymentReady || !paymentConfig.registrationFormUrl) {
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

    if (!customer.whatsappConsent) {
      paymentStatus.textContent = 'Please agree to receive webinar updates on WhatsApp to continue.';
      return;
    }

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
        notes: { webinar: 'VARS AI Webinar' },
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
      payButton.textContent = 'Pay ₹99 Securely with Razorpay';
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
