// varsaiacademy.com/group → the webinar's WhatsApp Community invite.
// Meta refuses chat.whatsapp.com links in template buttons, so WhatsApp invites point here instead.
// 302 (not cached) so the target can change for the next batch without stale redirects.
export const COMMUNITY_INVITE_URL = 'https://chat.whatsapp.com/GZGjo6lCGcn0nmikRGanZ9';

export function onRequest() {
  return new Response(null, {
    status: 302,
    headers: { location: COMMUNITY_INVITE_URL, 'cache-control': 'no-store' },
  });
}
