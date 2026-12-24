const OLD_HOST = 'vars-ai-academy.pages.dev';
// Main domain since 24 Dec 2026. academy.urbanlootventures.com keeps serving the site as-is
// (no redirect) because Razorpay's website approval is on that domain until the new one is approved.
const NEW_ORIGIN = 'https://varsaiacademy.com';
const WWW_HOST = 'www.varsaiacademy.com';

// The repo root is the Pages build output, so internal files (handover notes, tests, Worker
// source) would otherwise be publicly downloadable. Anything under these paths gets a 404.
const PRIVATE_PREFIXES = ['/docs', '/tests', '/workers', '/functions', '/readme.md', '/.git'];

export function isPrivatePath(pathname) {
  let path;
  try { path = decodeURIComponent(pathname).toLowerCase(); } catch { return true; }
  path = path.replace(/\/{2,}/g, '/');
  return PRIVATE_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/') || path.startsWith(prefix + '.'));
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  // Razorpay's webhook is registered on the old host and does not follow redirects, so a
  // redirect here silently dropped every webhook since the 18 Dec domain move. Serve it in place.
  if (url.hostname === OLD_HOST && url.pathname !== '/api/webhook-razorpay') {
    return Response.redirect(NEW_ORIGIN + url.pathname + url.search, 301);
  }
  if (url.hostname === WWW_HOST) {
    return Response.redirect(NEW_ORIGIN + url.pathname + url.search, 301);
  }
  if (isPrivatePath(url.pathname)) {
    return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  }
  return context.next();
}
