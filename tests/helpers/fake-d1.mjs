// A minimal in-memory stand-in for a Cloudflare D1 binding, just enough to exercise
// functions/lib/notifications.js's dedupe logic (UNIQUE constraint on dedupe_key) without
// needing a real D1 database or wrangler.
export function createFakeD1() {
  const rows = new Map(); // dedupe_key -> row

  function prepare(sql) {
    return {
      bind(...args) {
        return {
          async run() {
            if (sql.startsWith("INSERT")) {
              const [dedupeKey, type, to, name, paymentId, orderId, templateName] = args;
              if (rows.has(dedupeKey)) {
                const err = new Error("UNIQUE constraint failed: notifications.dedupe_key");
                throw err;
              }
              rows.set(dedupeKey, {
                dedupe_key: dedupeKey, notification_type: type, recipient_whatsapp: to,
                recipient_name: name, payment_id: paymentId, order_id: orderId,
                template_name: templateName, status: "pending", attempt_count: 0
              });
              return { success: true };
            }
            if (sql.startsWith("UPDATE") && sql.includes("WHERE dedupe_key=?")) {
              const dedupeKey = args[args.length - 1];
              const row = rows.get(dedupeKey);
              if (row) {
                if (sql.includes("status='sent'")) {
                  row.status = "sent";
                  row.provider_message_id = args[0];
                } else if (sql.includes("status='failed'")) {
                  row.status = "failed";
                  row.last_error = args[0];
                }
                row.attempt_count += 1;
              }
              return { success: true };
            }
            if (sql.startsWith("UPDATE") && sql.includes("WHERE provider_message_id=?")) {
              const [status, providerMessageId] = args;
              for (const row of rows.values()) {
                if (row.provider_message_id === providerMessageId) row.status = status;
              }
              return { success: true };
            }
            return { success: true };
          }
        };
      }
    };
  }

  return { prepare, _rows: rows };
}
