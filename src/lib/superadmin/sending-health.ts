/**
 * Sending health per organisation and the staff "pause sending" switch.
 *
 * Sent counts come from outbound_send_log. Bounces and complaints come from
 * Mailgun webhooks, kept in mail_events with the sending domain so they can
 * be tied to an organisation. Side tables, created lazily.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const BOUNCE_FLAG_RATE = 0.05;
export const COMPLAINT_FLAG_RATE = 0.001;

const ensured = new WeakSet<object>();
export function ensureSendingTables(db: DatabaseSync) {
  if (ensured.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS mail_events (
      id TEXT PRIMARY KEY,
      event TEXT NOT NULL,
      recipient TEXT NOT NULL,
      sender_domain TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mail_events_domain ON mail_events(sender_domain, created_at);
    CREATE TABLE IF NOT EXISTS org_sending_pauses (
      org_id TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      paused_by TEXT NOT NULL,
      paused_at TEXT NOT NULL
    );
  `);
  ensured.add(db);
}

/** Store a Mailgun bounce or complaint, with the domain that sent the mail. */
export function recordMailEvent(
  db: DatabaseSync,
  event: "bounced" | "complained",
  recipient: string,
  senderDomain: string,
  at = new Date()
) {
  ensureSendingTables(db);
  db.prepare("INSERT INTO mail_events (id, event, recipient, sender_domain, created_at) VALUES (?, ?, ?, ?, ?)").run(
    crypto.randomUUID(),
    event,
    recipient.toLowerCase(),
    senderDomain.toLowerCase(),
    at.toISOString()
  );
}

export interface SendingPause {
  reason: string;
  pausedBy: string;
  pausedAt: string;
}

export function getSendingPause(db: DatabaseSync, orgId: string): SendingPause | null {
  ensureSendingTables(db);
  const r = db.prepare("SELECT reason, paused_by, paused_at FROM org_sending_pauses WHERE org_id = ?").get(orgId) as
    | { reason: string; paused_by: string; paused_at: string }
    | undefined;
  return r ? { reason: r.reason, pausedBy: r.paused_by, pausedAt: r.paused_at } : null;
}

export function setSendingPause(db: DatabaseSync, orgId: string, pause: { reason: string; by: string } | null) {
  ensureSendingTables(db);
  if (!pause) {
    db.prepare("DELETE FROM org_sending_pauses WHERE org_id = ?").run(orgId);
    return;
  }
  db.prepare(
    `INSERT INTO org_sending_pauses (org_id, reason, paused_by, paused_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (org_id) DO UPDATE SET reason = EXCLUDED.reason, paused_by = EXCLUDED.paused_by, paused_at = EXCLUDED.paused_at`
  ).run(orgId, pause.reason, pause.by, new Date().toISOString());
}

export interface OrgSendingHealth {
  orgId: string;
  name: string;
  sent: number;
  bounced: number;
  complained: number;
  bounceRate: number;
  complaintRate: number;
  flagged: boolean;
  paused: SendingPause | null;
}

/** Last `days` days per organisation, worst first. */
export function getSendingHealth(db: DatabaseSync, days = 7, now = Date.now()): OrgSendingHealth[] {
  ensureSendingTables(db);
  const sinceDate = new Date(now - (days - 1) * 86400000).toISOString().slice(0, 10);
  const sinceIso = new Date(now - days * 86400000).toISOString();

  const sent = db
    .prepare(
      `SELECT u.org_id AS org_id, SUM(osl.count) AS n FROM outbound_send_log osl
       JOIN users u ON u.id = osl.user_id WHERE osl.sent_date >= ? GROUP BY u.org_id`
    )
    .all(sinceDate) as Array<{ org_id: string; n: number | string }>;
  const events = db
    .prepare(
      `SELECT d.org_id AS org_id, e.event AS event, COUNT(*) AS n FROM mail_events e
       JOIN domains d ON d.name = e.sender_domain WHERE e.created_at >= ? GROUP BY d.org_id, e.event`
    )
    .all(sinceIso) as Array<{ org_id: string; event: string; n: number | string }>;
  const pauses = db.prepare("SELECT org_id, reason, paused_by, paused_at FROM org_sending_pauses").all() as Array<{
    org_id: string;
    reason: string;
    paused_by: string;
    paused_at: string;
  }>;

  const ids = new Set<string>([...sent.map((s) => s.org_id), ...events.map((e) => e.org_id), ...pauses.map((p) => p.org_id)]);
  const names = new Map(
    (db.prepare("SELECT id, name FROM organisations").all() as Array<{ id: string; name: string }>).map((o) => [o.id, o.name])
  );
  const rows: OrgSendingHealth[] = [];
  for (const id of ids) {
    if (!id) continue;
    const s = Number(sent.find((x) => x.org_id === id)?.n || 0);
    const b = Number(events.find((x) => x.org_id === id && x.event === "bounced")?.n || 0);
    const c = Number(events.find((x) => x.org_id === id && x.event === "complained")?.n || 0);
    const p = pauses.find((x) => x.org_id === id);
    const bounceRate = s > 0 ? b / s : b > 0 ? 1 : 0;
    const complaintRate = s > 0 ? c / s : c > 0 ? 1 : 0;
    rows.push({
      orgId: id,
      name: names.get(id) || id,
      sent: s,
      bounced: b,
      complained: c,
      bounceRate,
      complaintRate,
      flagged: bounceRate > BOUNCE_FLAG_RATE || complaintRate > COMPLAINT_FLAG_RATE,
      paused: p ? { reason: p.reason, pausedBy: p.paused_by, pausedAt: p.paused_at } : null,
    });
  }
  return rows.sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.bounceRate - a.bounceRate || b.sent - a.sent);
}
