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
