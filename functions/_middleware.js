const OLD_HOST = 'vars-ai-academy.pages.dev';
const NEW_ORIGIN = 'https://academy.urbanlootventures.com';

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === OLD_HOST) {
    return Response.redirect(NEW_ORIGIN + url.pathname + url.search, 301);
  }
  return context.next();
}
