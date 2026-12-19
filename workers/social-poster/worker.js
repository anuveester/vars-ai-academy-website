// VARS AI auto-poster: publishes approved rows from the D1 `social_posts` queue to the
// VARS AI Academy Facebook Page and Instagram account at the same time.
// Plan: docs/SOCIAL_POSTING_PLAN.md. Table: functions/migrations/0004_create_social_posts.sql.
//
// Single file with no imports so it can be pasted straight into the Cloudflare dashboard
// Worker editor. Bindings / settings the Worker needs:
//   DB               D1 binding -> vars-ai-notifications
//   META_TOKEN       secret, System User token (vars-auto-poster)
//   PAGE_ID          var, 1570876562773870
//   IG_USER_ID       var, 17841455205247034
//   SITE_BASE        var, https://academy.urbanlootventures.com
//   POSTING_ENABLED  var, "true" to publish; anything else = kill switch
//   GRAPH_VERSION    var, optional, defaults to DEFAULT_GRAPH_VERSION
//   RESEND_API_KEY, ALERT_EMAIL  optional, failure emails
// Cron triggers: "0 4 * * *" and "0 14 * * *" (09:30 / 19:30 IST).

const DEFAULT_GRAPH_VERSION = "v23.0";
const MAX_PER_RUN = 2;
const MAX_ATTEMPTS = 3;

function graphBase(env) {
  return "https://graph.facebook.com/" + (env.GRAPH_VERSION || DEFAULT_GRAPH_VERSION);
}

async function graph(env, fetchImpl, method, path, params) {
  const url = new URL(graphBase(env) + path);
  const init = { method };
  if (method === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  } else {
    init.headers = { "content-type": "application/x-www-form-urlencoded" };
    init.body = new URLSearchParams(params).toString();
  }
  const response = await fetchImpl(url.toString(), init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    const message = (data.error && data.error.message) || ("HTTP " + response.status);
    throw new Error(path.split("?")[0] + ": " + message);
  }
  return data;
}

async function getPageToken(env, fetchImpl) {
  const data = await graph(env, fetchImpl, "GET", "/" + env.PAGE_ID, {
    fields: "access_token",
    access_token: env.META_TOKEN
  });
  if (!data.access_token) throw new Error("Page token missing: is the Page assigned to the system user?");
  return data.access_token;
}

async function postToFacebook(env, fetchImpl, pageToken, imageUrl, caption) {
  const data = await graph(env, fetchImpl, "POST", "/" + env.PAGE_ID + "/photos", {
    url: imageUrl,
    message: caption,
    access_token: pageToken
  });
  return data.post_id || data.id;
}

async function postToInstagram(env, fetchImpl, imageUrl, caption, sleep) {
  const container = await graph(env, fetchImpl, "POST", "/" + env.IG_USER_ID + "/media", {
    image_url: imageUrl,
    caption,
    access_token: env.META_TOKEN
  });
  // Image containers are usually ready at once; give Instagram a few seconds if not.
  for (let i = 0; i < 5; i++) {
    const status = await graph(env, fetchImpl, "GET", "/" + container.id, {
      fields: "status_code",
      access_token: env.META_TOKEN
    });
    if (status.status_code === "FINISHED") break;
    if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
      throw new Error("Instagram container " + status.status_code);
    }
    await sleep(2000);
  }
  const published = await graph(env, fetchImpl, "POST", "/" + env.IG_USER_ID + "/media_publish", {
    creation_id: container.id,
    access_token: env.META_TOKEN
  });
  return published.id;
}

async function sendAlert(env, fetchImpl, subject, text) {
  if (!env.RESEND_API_KEY || !env.ALERT_EMAIL) return;
  try {
    await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({
        from: "VARS AI Academy <onboarding@resend.dev>",
        to: [env.ALERT_EMAIL],
        subject,
        text
      })
    });
  } catch {
    // An alert failure must never stop the queue.
  }
}

// Publishes up to MAX_PER_RUN due posts. A platform that already succeeded for a row is
// never posted again, so a retry after a 'partial' result can't create a duplicate.
export async function postDue(env, { fetchImpl = fetch, now = new Date(), sleep } = {}) {
  sleep = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  if (env.POSTING_ENABLED !== "true") return { skipped: "POSTING_ENABLED is not true" };
  if (!env.DB || !env.META_TOKEN || !env.PAGE_ID || !env.IG_USER_ID || !env.SITE_BASE) {
    return { skipped: "Worker is missing a binding, secret or var" };
  }

  const nowSql = now.toISOString().slice(0, 19).replace("T", " ");
  const { results } = await env.DB.prepare(
    "SELECT * FROM social_posts WHERE status IN ('approved','partial','failed') AND scheduled_at <= ? " +
    "AND attempt_count < ? ORDER BY scheduled_at LIMIT ?"
  ).bind(nowSql, MAX_ATTEMPTS, MAX_PER_RUN).all();

  const report = [];
  let pageToken = null;
  for (const row of results || []) {
    const imageUrl = env.SITE_BASE.replace(/\/$/, "") + "/social/" + encodeURIComponent(row.image_path);
    let fbId = row.fb_post_id;
    let igId = row.ig_media_id;
    const errors = [];

    if (!fbId) {
      try {
        pageToken = pageToken || await getPageToken(env, fetchImpl);
        fbId = await postToFacebook(env, fetchImpl, pageToken, imageUrl, row.caption_fb);
      } catch (err) {
        errors.push("FB: " + err.message);
      }
    }
    if (!igId) {
      try {
        igId = await postToInstagram(env, fetchImpl, imageUrl, row.caption_ig, sleep);
      } catch (err) {
        errors.push("IG: " + err.message);
      }
    }

    const status = fbId && igId ? "posted" : (fbId || igId ? "partial" : "failed");
    await env.DB.prepare(
      "UPDATE social_posts SET status=?, fb_post_id=?, ig_media_id=?, last_error=?, " +
      "attempt_count=attempt_count+1, posted_at=CASE WHEN ?='posted' THEN datetime('now') ELSE posted_at END " +
      "WHERE id=?"
    ).bind(status, fbId || null, igId || null, errors.join(" | ") || null, status, row.id).run();

    if (errors.length) {
      await sendAlert(env, fetchImpl, "VARS auto-post problem (post #" + row.id + ")",
        "Post #" + row.id + " scheduled " + row.scheduled_at + " UTC ended as '" + status + "'.\n\n" +
        errors.join("\n"));
    }
    report.push({ id: row.id, status, errors });
  }
  return { posted: report };
}

// Read-only health check: confirms the token can see the Page and the Instagram account.
// Never posts and never returns the token, only names and whether a page token came back.
export async function checkAccess(env, { fetchImpl = fetch } = {}) {
  const result = { posting_enabled: env.POSTING_ENABLED === "true", page: null, instagram: null, errors: [] };
  if (!env.META_TOKEN) return { ...result, errors: ["META_TOKEN is not set"] };
  try {
    const page = await graph(env, fetchImpl, "GET", "/" + env.PAGE_ID, {
      fields: "name,access_token",
      access_token: env.META_TOKEN
    });
    result.page = { name: page.name, page_token: Boolean(page.access_token) };
  } catch (err) {
    result.errors.push("Page: " + err.message);
  }
  try {
    const ig = await graph(env, fetchImpl, "GET", "/" + env.IG_USER_ID, {
      fields: "username",
      access_token: env.META_TOKEN
    });
    result.instagram = { username: ig.username };
  } catch (err) {
    result.errors.push("Instagram: " + err.message);
  }
  return result;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(postDue(env).then((r) => console.log(JSON.stringify(r))));
  },
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/check") {
      return new Response(JSON.stringify(await checkAccess(env), null, 2) + "\n", {
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
      });
    }
    return new Response("VARS AI auto-poster. Runs on a schedule; nothing to see here.\n", { status: 200 });
  }
};
