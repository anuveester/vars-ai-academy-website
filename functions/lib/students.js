// Students report for /admin (Founder, 24 Dec 2026): every webinar payment attempt straight from
// Razorpay (the source of truth), grouped per person: paid, refunded, or tried-but-not-paid.
import { isWebinarAmount } from "./fee.js";
import { isWebinarProduct } from "./payment-sync.js";

// Founder's own test numbers/payments never count as students.
const OWN_NUMBERS = ["9560141243"];
const SEAT_CAP = 50;

const last10 = (value) => String(value || "").replace(/\D/g, "").slice(-10);

async function rzp(path, env) {
  const response = await fetch("https://api.razorpay.com/v1/" + path, {
    headers: { authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET) }
  });
  if (!response.ok) throw new Error("Razorpay " + response.status);
  return response.json();
}

export async function listWebinarPayments(env, sinceUnix) {
  const items = [];
  for (let skip = 0; skip < 1000; skip += 100) {
    const page = await rzp(`payments?from=${sinceUnix}&count=100&skip=${skip}`, env);
    items.push(...(page.items || []));
    if ((page.items || []).length < 100) break;
  }
  return items.filter((p) => p.currency === "INR" && isWebinarAmount(p.amount));
}

export async function buildStudentsReport(env, now = Date.now(), days = 21) {
  const payments = await listWebinarPayments(env, Math.floor(now / 1000) - days * 86400);
  const orderCache = new Map();
  const rows = [];
  for (const p of payments) {
    let order = null;
    if (p.order_id) {
      if (!orderCache.has(p.order_id)) {
        orderCache.set(p.order_id, await rzp("orders/" + encodeURIComponent(p.order_id), env).catch(() => null));
      }
      order = orderCache.get(p.order_id);
    }
    if (!isWebinarProduct(p.notes, order?.notes)) continue;
    const phone = last10(order?.notes?.customer_whatsapp || p.notes?.customer_whatsapp || p.contact);
    if (OWN_NUMBERS.includes(phone)) continue;
    const refunded = p.status === "refunded" || p.refund_status === "full";
    rows.push({
      at: new Date(p.created_at * 1000).toISOString(),
      name: order?.notes?.customer_name || p.notes?.customer_name || "",
      phone,
      email: order?.notes?.customer_email || p.notes?.customer_email || p.email || "",
      amount: p.amount / 100,
      paymentId: p.id,
      status: refunded ? "refunded" : p.status,
      reason: p.error_description || ""
    });
  }
  rows.sort((a, b) => a.at.localeCompare(b.at));

  const paid = rows.filter((r) => r.status === "captured");
  const paidPhones = new Set(paid.map((r) => r.phone));
  const refunded = rows.filter((r) => r.status === "refunded");
  // One line per person who tried but never paid (latest attempt wins).
  const triedMap = new Map();
  for (const r of rows) {
    if (r.status === "captured" || r.status === "refunded" || paidPhones.has(r.phone)) continue;
    triedMap.set(r.phone || r.paymentId, r);
  }
  const tried = [...triedMap.values()];

  return {
    totals: {
      paid: paid.length,
      revenue: paid.reduce((sum, r) => sum + r.amount, 0),
      seatsLeft: Math.max(0, SEAT_CAP - paid.length),
      triedNotPaid: tried.length,
      refunded: refunded.length
    },
    paid,
    tried,
    refunded
  };
}
