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

// The email link is intentionally disabled until the official contact address is added.
const emailLink = document.querySelector('#email-link');
if (emailLink && emailLink.getAttribute('href').includes('CONTACT_EMAIL_PLACEHOLDER')) {
  emailLink.addEventListener('click', event => {
    event.preventDefault();
    alert('Official VARS AI Academy email address will be added before launch.');
  });
}