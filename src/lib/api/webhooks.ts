import crypto from "node:crypto";
import { getDb } from "../db";
import { fetchPublic, isSafePublicUrl } from "../ssrf";

export async function dispatchWebhookEvent(
  userId: string,
  eventType: string,
  payload: Record<string, unknown>
): Promise<{ delivered: number }> {
  const db = getDb();
  const endpoints = db
    .prepare(
      "SELECT id, url, secret, events_json FROM webhook_endpoints WHERE user_id = ? AND enabled = 1"
    )
    .all(userId) as Array<{
    id: string;
    url: string;
    secret: string;
    events_json: string;
  }>;

  if (endpoints.length === 0) return { delivered: 0 };

  const bodyStr = JSON.stringify({
    event: eventType,
    timestamp: new Date().toISOString(),
    data: payload,
  });

  let delivered = 0;

  for (const ep of endpoints) {
    let events: string[] = [];
    try {
      events = JSON.parse(ep.events_json || "[]");
    } catch {
      events = [];
    }
    if (events.length > 0 && !events.includes(eventType) && !events.includes("*")) {
      continue;
    }

    if (!(await isSafePublicUrl(ep.url))) {
      db.prepare(
        `INSERT INTO webhook_deliveries (id, webhook_id, event_type, payload_json, status_code, response_body)
         VALUES (?, ?, ?, ?, 0, 'Blocked by SSRF guard')`
      ).run(crypto.randomUUID(), ep.id, eventType, bodyStr);
      continue;
    }

    const sig = crypto
      .createHmac("sha256", ep.secret)
      .update(bodyStr)
      .digest("hex");

    let statusCode = 0;
    let respText = "";
    try {
      const res = await fetchPublic(ep.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Zinq-Event": eventType,
          "X-Zinq-Signature": `sha256=${sig}`,
        },
        body: bodyStr,
        signal: AbortSignal.timeout(5000),
      });
      statusCode = res.status;
      respText = (await res.text().catch(() => "")).slice(0, 500);
      if (res.ok) delivered++;
    } catch (err) {
      respText = err instanceof Error ? err.message : "Network error";
    }

    const now = new Date().toISOString();
    db.prepare(
      "UPDATE webhook_endpoints SET last_status = ?, last_triggered_at = ? WHERE id = ?"
    ).run(statusCode, now, ep.id);

    db.prepare(
      `INSERT INTO webhook_deliveries (id, webhook_id, event_type, payload_json, status_code, response_body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      ep.id,
      eventType,
      bodyStr,
      statusCode,
      respText,
      now
    );
  }

  return { delivered };
}
