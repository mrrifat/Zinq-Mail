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
  const has = (table: string, col: string) =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some((c) => c.name === col);
  // Who sent the bounced mail: free and Personal accounts share one domain,
  // so they are judged per address, not per domain.
  if (!has("mail_events", "sender_email")) {
    db.exec("ALTER TABLE mail_events ADD COLUMN sender_email TEXT NOT NULL DEFAULT ''");
  }
  // What caused a pause (manual, bounces, complaints, burst, spam) and the
  // owner's request for a review.
  for (const col of ["kind", "appeal_message", "appeal_at", "appeal_by"]) {
    if (!has("org_sending_pauses", col)) {
      db.exec(`ALTER TABLE org_sending_pauses ADD COLUMN ${col} TEXT NOT NULL DEFAULT '${col === "kind" ? "manual" : ""}'`);
    }
  }
  ensured.add(db);
}

/** Store a Mailgun bounce or complaint, with the domain that sent the mail. */
export function recordMailEvent(
  db: DatabaseSync,
  event: "bounced" | "complained",
  recipient: string,
  senderDomain: string,
  at = new Date(),
  senderEmail = ""
) {
  ensureSendingTables(db);
  db.prepare(
    "INSERT INTO mail_events (id, event, recipient, sender_domain, sender_email, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(
    crypto.randomUUID(),
    event,
    recipient.toLowerCase(),
    senderDomain.toLowerCase(),
    senderEmail.toLowerCase(),
    at.toISOString()
  );
}

export type PauseKind = "manual" | "bounces" | "complaints" | "burst" | "spam";

export interface SendingPause {
  reason: string;
  /** Staff email, or "automatic". */
  pausedBy: string;
  pausedAt: string;
  kind: PauseKind;
  appeal: { message: string; at: string; by: string } | null;
}

interface PauseRow {
  reason: string;
  paused_by: string;
  paused_at: string;
  kind?: string;
  appeal_message?: string;
  appeal_at?: string;
  appeal_by?: string;
}

const KINDS: PauseKind[] = ["manual", "bounces", "complaints", "burst", "spam"];
function toPause(r: PauseRow): SendingPause {
  return {
    reason: r.reason,
    pausedBy: r.paused_by,
    pausedAt: r.paused_at,
    kind: KINDS.includes(r.kind as PauseKind) ? (r.kind as PauseKind) : "manual",
    appeal: r.appeal_at ? { message: r.appeal_message || "", at: r.appeal_at, by: r.appeal_by || "" } : null,
  };
}

/**
 * A pause is kept per organisation, or per person for Zinq Free and Personal
 * accounts (they all share one organisation, so it can never be paused whole).
 */
export type PauseScope = { type: "org"; id: string } | { type: "user"; id: string };

const userTableReady = new WeakSet<object>();
function ensureUserPauses(db: DatabaseSync) {
  ensureSendingTables(db);
  if (userTableReady.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_sending_pauses (
      user_id TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'manual',
      paused_by TEXT NOT NULL,
      paused_at TEXT NOT NULL,
      appeal_message TEXT NOT NULL DEFAULT '',
      appeal_at TEXT NOT NULL DEFAULT '',
      appeal_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS sending_resumes (
      scope TEXT PRIMARY KEY,
      resumed_at TEXT NOT NULL
    );
  `);
  userTableReady.add(db);
}

function pauseTable(scope: PauseScope): { table: string; key: string } {
  return scope.type === "org" ? { table: "org_sending_pauses", key: "org_id" } : { table: "user_sending_pauses", key: "user_id" };
}

export function scopeKey(scope: PauseScope): string {
  return `${scope.type}:${scope.id}`;
}

export function getPause(db: DatabaseSync, scope: PauseScope): SendingPause | null {
  ensureUserPauses(db);
  const { table, key } = pauseTable(scope);
  const r = db
    .prepare(`SELECT reason, paused_by, paused_at, kind, appeal_message, appeal_at, appeal_by FROM ${table} WHERE ${key} = ?`)
    .get(scope.id) as PauseRow | undefined;
  return r ? toPause(r) : null;
}

export function setPause(
  db: DatabaseSync,
  scope: PauseScope,
  pause: { reason: string; by: string; kind?: PauseKind } | null,
  now = new Date()
) {
  ensureUserPauses(db);
  const { table, key } = pauseTable(scope);
  if (!pause) {
    db.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(scope.id);
    // Judge sending afresh from now on, so old bounces don't pause it again.
    db.prepare(
      `INSERT INTO sending_resumes (scope, resumed_at) VALUES (?, ?)
       ON CONFLICT (scope) DO UPDATE SET resumed_at = EXCLUDED.resumed_at`
    ).run(scopeKey(scope), now.toISOString());
    return;
  }
  db.prepare(
    `INSERT INTO ${table} (${key}, reason, kind, paused_by, paused_at, appeal_message, appeal_at, appeal_by)
     VALUES (?, ?, ?, ?, ?, '', '', '')
     ON CONFLICT (${key}) DO UPDATE SET reason = EXCLUDED.reason, kind = EXCLUDED.kind, paused_by = EXCLUDED.paused_by,
       paused_at = EXCLUDED.paused_at, appeal_message = '', appeal_at = '', appeal_by = ''`
  ).run(scope.id, pause.reason, pause.kind || "manual", pause.by, now.toISOString());
}

export function recordAppeal(db: DatabaseSync, scope: PauseScope, message: string, by: string, now = new Date()) {
  ensureUserPauses(db);
  const { table, key } = pauseTable(scope);
  db.prepare(`UPDATE ${table} SET appeal_message = ?, appeal_at = ?, appeal_by = ? WHERE ${key} = ?`).run(
    message,
    now.toISOString(),
    by,
    scope.id
  );
}

/** When staff last switched sending back on, if ever. */
export function lastResumedAt(db: DatabaseSync, scope: PauseScope): string | null {
  ensureUserPauses(db);
  const r = db.prepare("SELECT resumed_at FROM sending_resumes WHERE scope = ?").get(scopeKey(scope)) as
    | { resumed_at: string }
    | undefined;
  return r?.resumed_at || null;
}

export function getSendingPause(db: DatabaseSync, orgId: string): SendingPause | null {
  return getPause(db, { type: "org", id: orgId });
}

export function setSendingPause(db: DatabaseSync, orgId: string, pause: { reason: string; by: string; kind?: PauseKind } | null) {
  setPause(db, { type: "org", id: orgId }, pause);
}

export interface PausedPerson {
  userId: string;
  email: string;
  paused: SendingPause;
}

/** Zinq Free / Personal accounts whose sending is paused. */
export function getPausedPeople(db: DatabaseSync): PausedPerson[] {
  ensureUserPauses(db);
  const rows = db
    .prepare(
      `SELECT p.user_id, u.email, p.reason, p.paused_by, p.paused_at, p.kind, p.appeal_message, p.appeal_at, p.appeal_by
       FROM user_sending_pauses p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.paused_at DESC`
    )
    .all() as Array<PauseRow & { user_id: string; email: string | null }>;
  return rows.map((r) => ({ userId: r.user_id, email: r.email || r.user_id, paused: toPause(r) }));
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
  const pauses = db
    .prepare("SELECT org_id, reason, paused_by, paused_at, kind, appeal_message, appeal_at, appeal_by FROM org_sending_pauses")
    .all() as Array<PauseRow & { org_id: string }>;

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
      paused: p ? toPause(p) : null,
    });
  }
  return rows.sort((a, b) => Number(Boolean(b.paused)) - Number(Boolean(a.paused)) || Number(b.flagged) - Number(a.flagged) || b.bounceRate - a.bounceRate || b.sent - a.sent);
}
