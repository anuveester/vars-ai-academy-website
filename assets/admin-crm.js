// Leads CRM panel for /admin (24 Dec 2026). Loaded by admin.html; uses window.varsAdmin.token().
// Message texts are the Founder-approved ones from docs/VARS_DUTY.md. The community invite link is
// private, so it is pasted once here and kept only in this browser (localStorage).
(function () {
  const $ = (sel) => document.querySelector(sel);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SITE = "varsaiacademy.com";
  const COMMUNITY_KEY = "varsai.admin.communityLink";
  let rows = [];
  let zoomLink = "";
  let filter = "todo";

  const community = () => { try { return localStorage.getItem(COMMUNITY_KEY) || ""; } catch { return ""; } };
  const firstName = (name) => {
    const n = String(name || "").trim().split(/\s+/)[0] || "";
    return /^[A-Za-zऀ-ॿ]{2,}$/.test(n) ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : "";
  };
  const hi = (r) => (firstName(r.name) ? `Hi ${firstName(r.name)} ji` : "Hi");
  const platformWord = (r) => (String(r.source).startsWith("fb") ? "Facebook" : String(r.source).startsWith("ig") ? "Instagram" : "website");
  const communityLine = (forPayer) => (community()
    ? `📢 Webinar ke updates${forPayer ? " aur Zoom link" : ""} ke liye yeh group join kar lo (sirf admin message karega): ${community()}`
    : "");

  const TEMPLATES = {
    L1: (r) => [
      `${hi(r)} 👋 Main Anuj, VARS AI Academy se. Aapne ${platformWord(r)} pe "AI se apna pehla app banao" webinar ka form bhara tha, thank you!`,
      "🗓 Sun 27 Dec, 11 AM (Zoom, live)",
      "💻 Laptop pe saath-saath apna app banayenge, bina coding ke",
      "💰 Sirf ₹9 · sirf 50 seats",
      r.laptop === "mobile" ? "Note: app banane ke liye laptop/desktop chahiye. Mobile se sirf dekh paoge, phir bhi aana ho toh swagat hai 🙂" : "",
      `👉 Seat yahan book karo (1 minute, UPI): ${SITE}`,
      communityLine(false),
      "Koi sawaal ho toh yahin pooch lijiye 🙂"
    ],
    "Missed call": () => [
      `Abhi aapko call kiya tha, baat nahi ho payi. Sunday 27 Dec, 11 AM wale live webinar mein saath mein apna pehla app banayenge, seat abhi bhi sirf ₹9 mein available hai 👉 ${SITE}. Koi sawaal ho toh yahin reply kar dijiye 🙂`
    ],
    // 26 Dec 19:00, free entry for every registered lead (Founder, 24 Dec).
    L3: (r) => [
      `${hi(r)} 🙏 Kal (Sun 27 Dec) 11 baje hamara LIVE webinar hai: AI se apna pehla app banao, bina coding ke 🚀`,
      `Aapke liye entry khuli hai, yeh raha Zoom link 👉 ${zoomLink || "[Zoom link]"}`,
      "10:50 tak join kar lena. Laptop ho toh saath mein bana bhi paoge 💻 Zaroor aana!",
      "Aa rahe ho toh 👍 reply kar do"
    ],
    P1: (r) => [
      `${hi(r)} 🎉 Aapki seat pakki ho gayi! Main Anuj, VARS AI Academy se.`,
      "🗓 Sun 27 Dec, 11 AM · Zoom pe live",
      "📩 Confirmation email aa gaya hoga (spam folder bhi dekh lena)",
      "🔗 Zoom link 26 Dec shaam ko yahin bhejunga, isliye yeh number save kar lo 🙂",
      "Ek sawaal 👉 AI se aap kaunsa app banana chahoge? Ek line mein reply karo, sabse achha idea Sunday ko LIVE banega! 🚀",
      communityLine(true)
    ],
    "P3 Prep": () => [
      "Sunday se pehle 2 minute ki taiyari ✅",
      "1) Laptop/desktop + charger",
      "2) Chrome browser",
      "Bas itna, baaki sab live saath karenge 🙌"
    ],
    "P5 Zoom": () => ["Kal 11 baje milte hain! 🚀", `Zoom: ${zoomLink || "[Zoom link]"}`, "10:50 tak join kar lena, laptop charge rakhna 🔋", "Aa rahe ho toh 👍 reply kar do"],
    "P6 Morning": () => [`Aaj 11 baje! ☕ Link: ${zoomLink || "[Zoom link]"}`],
    "P7 Starting": () => [`10 minute mein shuru 🔴 Abhi join karo 👉 ${zoomLink || "[Zoom link]"}`]
  };
  const LEAD_ACTIONS = ["L1", "Missed call", "L3"];
  const PAYER_ACTIONS = ["P1", "P3 Prep", "P5 Zoom", "P6 Morning", "P7 Starting"];
  const STATUS_LABELS = { new: "New", messaged: "Messaged", called: "Called", interested: "Interested", not_interested: "Not interested", free_seat: "Free seat" };

  const waLink = (phone, action, r) => "https://wa.me/91" + phone + "?text=" + encodeURIComponent(TEMPLATES[action](r).filter(Boolean).join("\n"));
  const ist = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

  async function api(method, body) {
    const res = await fetch("/api/admin/crm", {
      method,
      headers: { Authorization: "Bearer " + window.varsAdmin.token(), "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
    return res.json();
  }

  function visible() {
    const done = (r) => r.payment === "paid" || r.status === "not_interested" || r.status === "free_seat";
    if (filter === "todo") return rows.filter((r) => !done(r));
    if (filter === "fresh") return rows.filter((r) => !done(r) && !r.last_action);
    if (filter === "tried") return rows.filter((r) => r.payment === "tried");
    if (filter === "paid") return rows.filter((r) => r.payment === "paid" || r.status === "free_seat");
    return rows;
  }

  function render(totals) {
    if (totals) {
      const box = (label, value) => `<div style="padding:12px;border:1px solid #ffffff1f;border-radius:10px;background:#0b1224"><div style="font-size:11px;color:#9caaca">${label}</div><div style="font-size:22px;font-weight:700">${esc(value)}</div></div>`;
      $("#crm-kpis").innerHTML = box("Total leads", totals.leads) + box("Paid", totals.paid + " / 50") + box("Not paid", totals.notPaid) +
        box("Not messaged yet", totals.notMessaged) + box("Tried to pay", totals.tried) + box("Free seats", totals.freeSeats || 0) + box("Not interested", totals.notInterested) + box("Revenue", "₹" + totals.revenue);
    }
    const list = visible();
    const td = (html) => `<td style="padding:6px;border-top:1px solid #ffffff14;vertical-align:top">${html}</td>`;
    const badge = (r) => r.payment === "paid" ? '<b style="color:#65e6d1">PAID</b>' : r.payment === "tried" ? '<b style="color:#ffd47f">TRIED</b>' : '<span style="color:#9caaca">—</span>';
    const actions = (r) => {
      if (!r.phone) return "";
      const set = r.payment === "paid" ? PAYER_ACTIONS : r.status === "free_seat" ? PAYER_ACTIONS.filter((a) => a.startsWith("P5") || a.startsWith("P6") || a.startsWith("P7")) : LEAD_ACTIONS;
      return set.map((a) => `<a href="${esc(waLink(r.phone, a, r))}" target="_blank" rel="noopener" data-act="${esc(a)}" data-key="${esc(r.lead_key)}" style="display:inline-block;margin:2px;padding:4px 7px;border-radius:7px;background:#1f8f5a;color:#fff;font-size:11px;text-decoration:none">WA ${esc(a)}</a>`).join("") +
        `<a href="tel:+91${esc(r.phone)}" data-act="call" data-key="${esc(r.lead_key)}" style="display:inline-block;margin:2px;padding:4px 7px;border-radius:7px;background:#3a4a7a;color:#fff;font-size:11px;text-decoration:none">Call</a>`;
    };
    const statusSel = (r) => r.lead_key.startsWith("pay:") ? "" :
      `<select data-status="${esc(r.lead_key)}" style="background:#080f20;color:#fff;border:1px solid #8192b733;border-radius:6px;padding:3px">${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}"${r.status === k ? " selected" : ""}>${v}</option>`).join("")}</select>`;
    const noteBox = (r) => r.lead_key.startsWith("pay:") ? "" :
      `<input data-note="${esc(r.lead_key)}" value="${esc(r.note)}" placeholder="note…" style="width:140px;background:#080f20;color:#fff;border:1px solid #8192b733;border-radius:6px;padding:3px">`;
    $("#crm-table tbody").innerHTML = list.length ? list.map((r) => `<tr>${td(esc(ist(r.created_at)))}${td(esc(r.name) + "<br><small style=\"color:#9caaca\">" + esc(r.occupation) + "</small>")}${td("+91 " + esc(r.phone))}${td(esc(r.source))}${td(r.laptop === "yes" ? "Laptop" : r.laptop === "mobile" ? "Mobile" : "")}${td(badge(r) + (r.paidAt ? "<br><small>" + esc(ist(r.paidAt)) + "</small>" : ""))}${td(statusSel(r))}${td(esc(r.last_action) + (r.last_action_at ? "<br><small>" + esc(ist(r.last_action_at)) + "</small>" : ""))}${td(noteBox(r))}${td(actions(r))}</tr>`).join("")
      : `<tr>${td("Nothing in this view.")}</tr>`;
    $("#crm-count").textContent = list.length + " shown";
  }

  async function load() {
    $("#crm-status").textContent = "Loading…";
    try {
      const data = await api("GET");
      if (!data.ok) { $("#crm-status").textContent = data.error || "Could not load."; return; }
      rows = data.rows;
      render(data.totals);
      $("#crm-status").textContent = data.paymentsError || "Updated " + new Date().toLocaleTimeString("en-IN");
    } catch {
      $("#crm-status").textContent = "Could not reach the server.";
    }
  }

  async function save(leadKey, change) {
    const r = rows.find((x) => x.lead_key === leadKey);
    const res = await api("POST", { leadKey, ...change }).catch(() => ({ ok: false }));
    if (res.ok && r) {
      if (change.status) r.status = change.status;
      if (change.note !== undefined) r.note = change.note;
      if (change.action) { r.last_action = change.action; r.last_action_at = new Date().toISOString(); }
    }
    $("#crm-status").textContent = res.ok ? "Saved." : (res.error || "Could not save.");
  }

  window.varsCrm = {
    message: (action, r) => TEMPLATES[action](r).filter(Boolean).join("\n"),
    init(config) {
      zoomLink = config?.zoomJoinLink || "";
      $("#crm-panel").hidden = false;
      const input = $("#crm-community");
      input.value = community();
      input.addEventListener("change", () => { try { localStorage.setItem(COMMUNITY_KEY, input.value.trim()); } catch {} render(); });
      $("#crm-filter").addEventListener("change", (e) => { filter = e.target.value; render(); });
      $("#crm-refresh").addEventListener("click", load);
      $("#crm-table").addEventListener("click", (e) => {
        const a = e.target.closest("a[data-act]");
        if (!a || a.dataset.key.startsWith("pay:")) return;
        const act = a.dataset.act;
        const row = rows.find((x) => x.lead_key === a.dataset.key);
        const keep = row && (row.payment === "paid" || row.status === "free_seat");
        save(a.dataset.key, act === "call" ? { action: "call", status: keep ? undefined : "called" } : { action: act, status: act.startsWith("P") || keep ? undefined : "messaged" });
        setTimeout(render, 300);
      });
      $("#crm-table").addEventListener("change", (e) => {
        if (e.target.dataset.status) save(e.target.dataset.status, { status: e.target.value });
        if (e.target.dataset.note !== undefined) save(e.target.dataset.note, { note: e.target.value });
      });
      load();
    }
  };
})();
