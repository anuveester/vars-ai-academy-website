import { getEventConfig } from "../lib/event-config.js";
import { WEBINAR_FEE_PAISE } from "../lib/fee.js";
import { liveBannerOn } from "../lib/live-banner.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function onRequestGet({ env }) {
  const eventConfig = await getEventConfig(env);
  const keyId = env.RAZORPAY_KEY_ID || "";
  const formUrl = "https://docs.google.com/forms/d/e/1FAIpQLSffOTwbBHT5GzhiTG3Vd6bjRVmynpf0ixiIn-aLzAclNq31xw/viewform";
  const validFormUrl = formUrl.startsWith("https://docs.google.com/forms/") || formUrl.startsWith("https://forms.gle/");
  const syncUrl = env.REGISTRATION_SYNC_URL || "";
  const validSyncUrl = syncUrl.startsWith("https://script.google.com/macros/s/") && syncUrl.endsWith("/exec");
  const syncReady = Boolean(validSyncUrl && env.REGISTRATION_SYNC_SECRET);
  return json({
    paymentReady: Boolean(keyId && env.RAZORPAY_KEY_SECRET && validFormUrl && syncReady),
    registrationSyncReady: syncReady,
    keyId,
    amount: WEBINAR_FEE_PAISE,
    currency: "INR",
    productName: "VARS AI – First App Building Live Practical Webinar",
    registrationFormUrl: validFormUrl ? formUrl : "",
    eventDateISO: eventConfig.dateISO,
    eventDateLabel: eventConfig.dateLabel,
    eventTimeLabel: eventConfig.timeLabel,
    eventMode: eventConfig.mode,
    liveBanner: liveBannerOn()
  });
}
