// Founder, 27 Dec: on webinar day the homepage shows a "LIVE today, entry free" banner from
// 10:00 to 14:00 IST. It only points to the WhatsApp Community (/group): the Zoom link itself
// is shared in the Community, never on the website.
export const LIVE_BANNER_FROM = Date.parse("2026-12-27T10:00:00+05:30");
export const LIVE_BANNER_UNTIL = Date.parse("2026-12-27T14:00:00+05:30");

export function liveBannerOn(now = Date.now()) {
  return now >= LIVE_BANNER_FROM && now < LIVE_BANNER_UNTIL;
}
