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

// The registration CTA currently scrolls to the registration area. The official Google
// Form URL will be connected once the verified public form link is supplied.


// Razorpay Standard Checkout. Orders and payment verification are handled server-side.
const paymentForm = document.querySelector('#razorpay-registration-form');
const payButton = document.querySelector('#razorpay-pay-button');
const paymentStatus = document.querySelector('#payment-status');
const paymentSuccess = document.querySelector('#payment-success');
const verifiedPaymentId = document.querySelector('#verified-payment-id');
const postPaymentLink = document.querySelector('#post-payment-registration-link');

let paymentConfig = null;

async function loadPaymentConfig() {
  if (!paymentForm || !payButton || !paymentStatus) return;
  try {
    const response = await fetch('/api/config', { headers: { Accept: 'application/json' } });
    paymentConfig = await response.json();
    const formUrl = paymentConfig.registrationFormUrl || '';
    const validFormUrl = formUrl.startsWith('https://docs.google.com/forms/') || formUrl.startsWith('https://forms.gle/');
    if (paymentConfig.paymentReady && paymentConfig.keyId && validFormUrl) {
      payButton.disabled = false;
      payButton.textContent = 'Pay ₹399 Securely with Razorpay';
      paymentStatus.textContent = 'Complete your details, pay securely, then submit the official Google Form to finish enrolment.';
    } else {
      payButton.disabled = true;
      payButton.textContent = 'Payment setup in progress';
      paymentStatus.textContent = 'Online payment will open after Razorpay credentials and the official registration form are connected. Please do not pay to any unofficial account.';
    }
  } catch {
    payButton.disabled = true;
    paymentStatus.textContent = 'Payment setup is temporarily unavailable. Please try again later.';
  }
}

if (paymentForm) {
  loadPaymentConfig();
  paymentForm.addEventListener('submit', async event => {
    event.preventDefault();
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
      email: String(formData.get('email') || '').trim(),
      whatsapp: String(formData.get('whatsapp') || '').trim()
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

      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'VARS AI Academy',
        description: 'First App Building Live Practical Webinar – 20 Dec 2026',
        order_id: order.orderId,
        prefill: { name: customer.name, email: customer.email, contact: customer.whatsapp },
        notes: { webinar: 'VARS AI Webinar' },
        theme: { color: '#8b63f6' },
        handler: async response => {
          paymentStatus.textContent = 'Payment received by Checkout. Verifying it securely with Razorpay…';
          try {
            const verifyResponse = await fetch('/api/verify-payment', {
              method: 'POST',
              headers: { 'content-type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify(response)
            });
            const verified = await verifyResponse.json();
            if (!verifyResponse.ok || !verified.verified) {
              throw new Error(verified.error || 'Payment verification is pending. Please contact support before retrying.');
            }
            verifiedPaymentId.textContent = verified.paymentId;
            postPaymentLink.href = verified.registrationFormUrl;
            postPaymentLink.hidden = !verified.registrationFormUrl;
            paymentSuccess.hidden = false;
            if (verified.registrationSync?.synced && verified.registrationSync?.matched) {
              paymentStatus.textContent = 'Payment verified. Your Registration Tracker has also been updated to PAID.';
            } else if (verified.registrationSync?.synced) {
              paymentStatus.textContent = 'Payment verified and safely recorded. Complete the Google Form using the same email and WhatsApp number; the Tracker will match it automatically.';
            } else {
              paymentStatus.textContent = 'Payment is verified by Razorpay, but Google Sheet sync is pending. Complete the Form using the same details. Do not pay again; contact VARS AI if your Tracker is not updated.';
            }
            payButton.textContent = 'Payment verified';
          } catch (error) {
            paymentStatus.textContent = error.message || 'We could not verify the payment automatically. Do not pay again until the status is checked in Razorpay.';
            // A payment may have been captured even if verification could not complete.
            // Keep checkout locked to prevent an accidental duplicate payment.
            payButton.disabled = true;
            payButton.textContent = 'Payment check required';
          }
        },
        modal: {
          ondismiss: () => {
            if (!paymentSuccess.hidden) return;
            paymentStatus.textContent = 'Checkout closed. No payment confirmation was received. You can try again.';
            payButton.disabled = false;
            payButton.textContent = 'Pay ₹399 Securely with Razorpay';
          }
        }
      });
      checkout.on('payment.failed', response => {
        paymentStatus.textContent = response?.error?.description || 'Payment did not complete. Check Razorpay before retrying.';
        payButton.disabled = false;
        payButton.textContent = 'Try payment again';
      });
      checkout.open();
      payButton.textContent = 'Razorpay Checkout opened';
    } catch (error) {
      paymentStatus.textContent = error.message || 'Could not start checkout. Please try again.';
      payButton.disabled = false;
      payButton.textContent = 'Pay ₹399 Securely with Razorpay';
    }
  });
}
