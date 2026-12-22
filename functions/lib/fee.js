// Webinar fee in paise. Founder cut it ₹99 → ₹9 on 2026-12-22 to remove the trust barrier for
// cold traffic. ₹99 stays accepted so payment links already sent at the old price still record.
export const WEBINAR_FEE_PAISE = 900;
export const ACCEPTED_WEBINAR_AMOUNTS = [900, 9900];
export const isWebinarAmount = (amount) => ACCEPTED_WEBINAR_AMOUNTS.includes(Number(amount));
