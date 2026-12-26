// vars-wa-flush: every 10 minutes, asks the site to forward held WhatsApp replies (8318352008 → the
// Founder's 9560141243) once their 1-hour hold is over. All logic lives in functions/lib/vars-whatsapp.js;
// this Worker only provides the clock. Secret: WA_CRON_SECRET (same value as the Pages secret).
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(fetch("https://varsaiacademy.com/api/wa-flush", {
      method: "POST",
      headers: { "x-cron-secret": env.WA_CRON_SECRET }
    }));
  }
};
