/**
 * Staff tools for delivery questions ("did my email arrive?"):
 * - Email log search: outgoing mail by sender or recipient address, with
 *   what happened to it. Only who, when and the outcome are shown, never the
 *   subject or the message itself.
 * - The do-not-send list across every sending domain, with the reason.
 */
import type { DatabaseSync } from "node:sqlite";
import { ensureSendingTables } from "./sending-health";
import { listSuppressions } from "../mail/suppression";

function likeArg(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function toIso(s: string): string {
  if (!s) return "";
  return s.includes("T") ? s : `${s.replace(" ", "T")}Z`;
}

function parseList(s: string | null): string[] {
  try {
    const v = JSON.parse(s || "[]");
    if (!Array.isArray(v)) return [];
    return v
      .map((x) => String(typeof x === "object" && x ? (x as { email?: string }).email || "" : x))
      .map((x) => (x.match(/<([^>]+)>/)?.[1] || x).trim().toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export interface MailLogRecipient {
  email: string;
  status: "sent" | "bounced" | "complained" | "blocked";
  /** Reason for a bounce or block. */
  detail: string;
}

export interface MailLogRow {
  at: string;
  from: string;
  orgName: string;
  recipients: MailLogRecipient[];
}

/**
 * Outgoing mail (Sent copies) from or to an address or domain in the last
 * `days` days, newest first. The search needs at least 3 characters.
 */
export function searchMailLog(db: DatabaseSync, query: string, days = 30, limit = 100, now = Date.now()): MailLogRow[] {
  const q = query.trim().toLowerCase();
  if (q.length < 3) return [];
  ensureSendingTables(db);
  const since = new Date(now - days * 86400000).toISOString().slice(0, 10);
  const like = likeArg(q);
  const rows = db
    .prepare(
      `SELECT m.created_at, m.from_email, m.to_emails, m.cc_emails, m.bcc_emails, o.name AS org_name
       FROM messages m JOIN users u ON u.id = m.user_id LEFT JOIN organisations o ON o.id = u.org_id
       WHERE m.folder = 'sent' AND m.created_at >= ?
         AND (lower(m.from_email) LIKE ? ESCAPE '\\' OR lower(m.to_emails) LIKE ? ESCAPE '\\'
              OR lower(m.cc_emails) LIKE ? ESCAPE '\\' OR lower(m.bcc_emails) LIKE ? ESCAPE '\\')
       ORDER BY m.created_at DESC LIMIT ?`
    )
    .all(since, like, like, like, like, limit) as Array<{
    created_at: string;
    from_email: string;
    to_emails: string;
    cc_emails: string;
    bcc_emails: string;
    org_name: string | null;
  }>;
  if (!rows.length) return [];

  const events = db
    .prepare(
      `SELECT event, sender_email, recipient, detail, created_at FROM mail_events WHERE created_at >= ? ORDER BY created_at ASC`
    )
    .all(new Date(now - (days + 1) * 86400000).toISOString()) as Array<{
    event: string;
    sender_email: string;
    recipient: string;
    detail: string | null;
    created_at: string;
  }>;

  const blockLists = new Map<string, ReturnType<typeof listSuppressions>>();
  const blockList = (domain: string) => {
    if (!blockLists.has(domain)) blockLists.set(domain, listSuppressions(db, [domain], 1000));
    return blockLists.get(domain)!;
  };

  return rows.map((r) => {
    const at = toIso(r.created_at);
    const from = (r.from_email || "").toLowerCase();
    const domain = from.split("@")[1] || "";
    const all = [...new Set([...parseList(r.to_emails), ...parseList(r.cc_emails), ...parseList(r.bcc_emails)])];
    const recipients = all.map((email): MailLogRecipient => {
      // The first bounce or complaint after this message, from this sender to this person.
      const ev = events.find(
        (e) => e.recipient === email && e.sender_email === from && e.created_at >= at && Date.parse(e.created_at) - Date.parse(at) < 3 * 86400000
      );
      if (ev) {
        return {
          email,
          status: ev.event === "complained" ? "complained" : "bounced",
          detail: ev.detail || "",
        };
      }
      const blocked = domain ? blockList(domain).find((s) => s.email === email && s.createdAt < at) : undefined;
      if (blocked) return { email, status: "blocked", detail: `On the do-not-send list since ${blocked.createdAt.slice(0, 10)}` };
      return { email, status: "sent", detail: "" };
    });
    return { at, from, orgName: r.org_name || "", recipients };
  });
}

export interface SuppressionRow {
  email: string;
  senderDomain: string;
  orgName: string;
  reason: "bounce" | "complaint";
  detail: string;
  createdAt: string;
}

/** Do-not-send entries on every sending domain, optionally filtered by address or domain. */
export function searchSuppressions(db: DatabaseSync, query = "", limit = 200): SuppressionRow[] {
  listSuppressions(db, ["-"], 1); // creates the table when missing
  const q = query.trim().toLowerCase();
  const where = q ? "WHERE s.email LIKE ? ESCAPE '\\' OR s.sender_domain LIKE ? ESCAPE '\\'" : "";
  const args: Array<string | number> = q ? [likeArg(q), likeArg(q)] : [];
  const rows = db
    .prepare(
      `SELECT s.email, s.sender_domain, s.reason, s.detail, s.created_at, o.name AS org_name
       FROM domain_suppressions s
       LEFT JOIN domains d ON d.name = s.sender_domain
       LEFT JOIN organisations o ON o.id = d.org_id
       ${where} ORDER BY s.created_at DESC LIMIT ?`
    )
    .all(...args, limit) as Array<{
    email: string;
    sender_domain: string;
    reason: string;
    detail: string;
    created_at: string;
    org_name: string | null;
  }>;
  return rows.map((r) => ({
    email: r.email,
    senderDomain: r.sender_domain,
    orgName: r.org_name || "",
    reason: r.reason === "complaint" ? "complaint" : "bounce",
    detail: r.detail || "",
    createdAt: r.created_at,
  }));
}
