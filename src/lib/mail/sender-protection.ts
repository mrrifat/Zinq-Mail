/**
 * Automatic sender protection, the way large mail hosts do it:
 * - pause sending when too much mail bounces or is marked as spam,
 * - pause sending on a sudden burst far above a team's normal volume,
 * - check outgoing mail with our own spam filter (rspamd) and stop mail
 *   that is clearly spam; repeated spam pauses sending.
 *
 * A pause covers an organisation, or one person for Zinq Free and Personal
 * (they all share one organisation). Owners are emailed, webmail and the
 * admin console show why, and an owner can ask for a review. Staff switch
 * sending back on in Superadmin > Sending health.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import MailComposer from "nodemailer/lib/mail-composer";
import { FREE_ORG_ID } from "../free/constants";
import { isCloudEdition, isFreeEdition } from "../edition";
import {
  ensureSendingTables,
  getPause,
  isSystemSender,
  lastResumedAt,
  scopeKey,
  setPause,
  type PauseKind,
  type PauseScope,
  type SendingPause,
} from "../superadmin/sending-health";
import { sendSystemEmail, webmailUrl } from "./system-email";
import { getUserPreferences } from "../settings/preferences";
import { decideFromRspamd, type RspamdSymbol } from "./spam";

/** Same lines as the staff view: above these, mailbox providers start blocking. */
export const AUTO_BOUNCE_RATE = 0.05;
export const AUTO_COMPLAINT_RATE = 0.001;
/** Never pause on a handful of events: a small sender with 2 bounces is not a spammer. */
export const MIN_BOUNCES = 10;
export const MIN_COMPLAINTS = 3;
export const WINDOW_DAYS = 7;
/** Burst: more than this many outside recipients in one hour, and 10x the usual hour. */
export const BURST_FLOOR = 300;
export const BURST_FLOOR_TRIAL = 100;
export const BURST_FLOOR_PERSON = 60;
export const BURST_MULTIPLIER = 10;
/** This many messages stopped as spam in 24 hours pauses sending. */
export const SPAM_BLOCKS_TO_PAUSE = 3;

const PLATFORM_ORG = "org-default";

function enabled(): boolean {
  return isCloudEdition() || isFreeEdition();
}

const ready = new WeakSet<object>();
function ensureTables(db: DatabaseSync) {
  ensureSendingTables(db);
  if (ready.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS outbound_send_hourly (
      scope TEXT NOT NULL,
      hour TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (scope, hour)
    );
    CREATE TABLE IF NOT EXISTS outbound_spam_blocks (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      user_id TEXT NOT NULL,
      score REAL NOT NULL,
      symbols TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_outbound_spam_blocks_scope ON outbound_spam_blocks(scope, created_at);
  `);
  ready.add(db);
}

/** Who a pause for this person would cover, or null when nothing should be paused. */
export function scopeForUser(db: DatabaseSync, userId: string): PauseScope | null {
  const u = db.prepare("SELECT org_id FROM users WHERE id = ?").get(userId) as { org_id: string | null } | undefined;
  if (!u) return null;
  if (u.org_id === FREE_ORG_ID) return { type: "user", id: userId };
  if (!u.org_id || u.org_id === PLATFORM_ORG) return null;
  return { type: "org", id: u.org_id };
}

/** The pause that stops this person sending, if any (org-wide or their own). */
export function getPauseForUser(db: DatabaseSync, userId: string): { scope: PauseScope; pause: SendingPause } | null {
  const scope = scopeForUser(db, userId);
  if (!scope) return null;
  const pause = getPause(db, scope);
  return pause ? { scope, pause } : null;
}

/** The short sentence shown to people when their sending is paused. */
export function pauseMessage(pause: SendingPause, scope: PauseScope): string {
  const who = scope.type === "org" ? "your organisation" : "your account";
  return `Sending is paused for ${who}: ${pause.reason} Incoming mail still arrives.`;
}

// ---------------------------------------------------------------------------
// Pausing

const KIND_SUBJECT: Record<PauseKind, string> = {
  manual: "Sending is paused",
  bounces: "Sending is paused: too many messages bounced",
  complaints: "Sending is paused: messages were marked as spam",
  burst: "Sending is paused: unusual sending volume",
  spam: "Sending is paused: messages looked like spam",
};

function recipientsFor(db: DatabaseSync, scope: PauseScope): { to: string[]; name: string } {
  if (scope.type === "org") {
    const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(scope.id) as { name: string } | undefined;
    const owners = db
      .prepare("SELECT email FROM users WHERE org_id = ? AND role = 'owner' AND status = 'active'")
      .all(scope.id) as Array<{ email: string }>;
    const set = new Set(owners.map((o) => o.email.toLowerCase()));
    try {
      const c = db.prepare("SELECT contact_email FROM org_contacts WHERE org_id = ?").get(scope.id) as
        | { contact_email?: string }
        | undefined;
      if (c?.contact_email) set.add(c.contact_email.toLowerCase());
    } catch {
      /* table may not exist yet */
    }
    return { to: [...set], name: org?.name || "your organisation" };
  }
  const u = db.prepare("SELECT email FROM users WHERE id = ?").get(scope.id) as { email: string } | undefined;
  const set = new Set<string>(u ? [u.email.toLowerCase()] : []);
  try {
    const recovery = (getUserPreferences(db, scope.id).recoveryEmail || "").trim();
    if (recovery) set.add(recovery.toLowerCase());
  } catch {
    /* no preferences saved yet */
  }
  return { to: [...set], name: u?.email || "your account" };
}

/**
 * Pause sending automatically and tell the owners. Does nothing when sending
 * is already paused. Returns true when this call paused it.
 */
export async function autoPause(
  db: DatabaseSync,
  scope: PauseScope,
  kind: Exclude<PauseKind, "manual">,
  reason: string,
  now = new Date()
): Promise<boolean> {
  if (getPause(db, scope)) return false;
  setPause(db, scope, { reason, by: "automatic", kind }, now);
  console.warn(`[sender-protection] paused ${scopeKey(scope)} (${kind}): ${reason}`);

  try {
    const { openAbuseCaseIfNew } = await import("../cloud/abuse");
    openAbuseCaseIfNew({
      orgId: scope.type === "org" ? scope.id : FREE_ORG_ID,
      userId: scope.type === "user" ? scope.id : "",
      email: scope.type === "user" ? recipientsFor(db, scope).name : scopeKey(scope),
      reason: `Sending paused automatically (${kind})`,
      severity: kind === "spam" || kind === "complaints" ? "high" : "medium",
      evidence: { reason },
    });
  } catch {
    /* the pause itself is what matters */
  }

  const { to, name } = recipientsFor(db, scope);
  const where = scope.type === "org" ? `${webmailUrl()}/admin` : webmailUrl();
  for (const addr of to) {
    await sendSystemEmail({
      to: addr,
      subject: scope.type === "org" ? `${KIND_SUBJECT[kind]} for ${name}` : KIND_SUBJECT[kind],
      paragraphs: [
        scope.type === "org"
          ? `We've paused outgoing mail for ${name} to protect your domain's reputation and everyone else's delivery.`
          : "We've paused outgoing mail from your Zinq Mail account to protect your address's reputation and everyone else's delivery.",
        reason,
        "Incoming mail still arrives and nothing has been deleted. Messages you send while paused are not delivered; you'll see a note in your Sent conversation for each one.",
        "When you've found the cause, ask for a review and tell us what you changed. We'll email you once we've looked at it.",
      ],
      action: { label: "Ask for a review", url: where },
    });
  }
  await tellPlatformOwners(name, reason);
  return true;
}

/** Platform owners (ZINQ_SUPERADMIN_EMAILS) hear about every automatic pause. */
async function tellPlatformOwners(name: string, reason: string) {
  const owners = (process.env.ZINQ_SUPERADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  for (const addr of owners) {
    try {
      await sendSystemEmail({
        to: addr,
        subject: `Sending paused automatically: ${name}`,
        paragraphs: [
          `Zinq paused outgoing mail for ${name}.`,
          reason,
          "They have been emailed and can ask for a review. You can see each bounce and resume sending in the Platform dashboard under Sending health.",
        ],
        action: { label: "Open Sending health", url: `${webmailUrl()}/superadmin` },
      });
    } catch (err) {
      console.error("[sender-protection] owner alert failed:", err);
    }
  }
}

// ---------------------------------------------------------------------------
// Bounce and complaint rates

function windowStart(db: DatabaseSync, scope: PauseScope, now: number): string {
  const weekAgo = new Date(now - WINDOW_DAYS * 86_400_000).toISOString();
  const resumed = lastResumedAt(db, scope);
  return resumed && resumed > weekAgo ? resumed : weekAgo;
}

export interface RateCheck {
  sent: number;
  bounced: number;
  complained: number;
}

/** Sent, bounced and complained since the window start (7 days, or since staff last resumed). */
export function ratesFor(db: DatabaseSync, scope: PauseScope, now = Date.now()): RateCheck {
  ensureSendingTables(db);
  const since = windowStart(db, scope, now);
  const sinceDate = since.slice(0, 10);
  if (scope.type === "user") {
    const user = db.prepare("SELECT email FROM users WHERE id = ?").get(scope.id) as { email: string } | undefined;
    const sent = db
      .prepare("SELECT COALESCE(SUM(count), 0) AS n FROM outbound_send_log WHERE user_id = ? AND sent_date >= ?")
      .get(scope.id, sinceDate) as { n: number | string };
    const ev = db
      .prepare(
        `SELECT event, COUNT(*) AS n FROM mail_events WHERE sender_email = ? AND created_at >= ? GROUP BY event`
      )
      .all((user?.email || "").toLowerCase(), since) as Array<{ event: string; n: number | string }>;
    return {
      sent: Number(sent?.n || 0),
      bounced: Number(ev.find((e) => e.event === "bounced")?.n || 0),
      complained: Number(ev.find((e) => e.event === "complained")?.n || 0),
    };
  }
  const sent = db
    .prepare(
      `SELECT COALESCE(SUM(osl.count), 0) AS n FROM outbound_send_log osl
       JOIN users u ON u.id = osl.user_id WHERE u.org_id = ? AND osl.sent_date >= ?`
    )
    .get(scope.id, sinceDate) as { n: number | string };
  // Service mail (sign-up codes, invites) from the org's domain isn't the org's doing.
  const ev = (
    db
      .prepare(
        `SELECT e.event AS event, e.sender_email AS sender_email, COUNT(*) AS n FROM mail_events e
         JOIN domains d ON d.name = e.sender_domain
         WHERE d.org_id = ? AND e.created_at >= ? GROUP BY e.event, e.sender_email`
      )
      .all(scope.id, since) as Array<{ event: string; sender_email: string; n: number | string }>
  ).filter((e) => !isSystemSender(e.sender_email));
  const total = (event: string) => ev.filter((e) => e.event === event).reduce((t, e) => t + Number(e.n || 0), 0);
  return {
    sent: Number(sent?.n || 0),
    bounced: total("bounced"),
    complained: total("complained"),
  };
}

/** Which line, if any, these numbers cross. Exported for tests. */
export function judgeRates(r: RateCheck): { kind: "bounces" | "complaints"; reason: string } | null {
  const base = Math.max(r.sent, 1);
  if (r.complained >= MIN_COMPLAINTS && r.complained / base > AUTO_COMPLAINT_RATE) {
    return {
      kind: "complaints",
      reason: `Recipients marked ${r.complained} of your last ${r.sent} messages as spam. Mailbox providers start blocking senders above 1 in 1,000.`,
    };
  }
  if (r.bounced >= MIN_BOUNCES && r.bounced / base > AUTO_BOUNCE_RATE) {
    const pct = Math.round((r.bounced / base) * 100);
    return {
      kind: "bounces",
      reason: `${r.bounced} of your last ${r.sent} messages bounced (${pct}%). That usually means old, mistyped or bought addresses. Providers start blocking senders above 5%.`,
    };
  }
  return null;
}

/**
 * After a bounce or complaint arrives: find who sent it and pause them if
 * they are now over the line.
 */
export async function checkAfterMailEvent(
  db: DatabaseSync,
  input: { senderEmail: string; senderDomain: string },
  now = new Date()
): Promise<boolean> {
  if (!enabled()) return false;
  let scope: PauseScope | null = null;
  const email = input.senderEmail.toLowerCase();
  if (email) {
    const u = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(email) as { id: string } | undefined;
    if (u) scope = scopeForUser(db, u.id);
  }
  if (!scope && input.senderDomain) {
    const d = db.prepare("SELECT org_id FROM domains WHERE name = ?").get(input.senderDomain.toLowerCase()) as
      | { org_id: string }
      | undefined;
    if (d?.org_id && d.org_id !== FREE_ORG_ID && d.org_id !== PLATFORM_ORG) scope = { type: "org", id: d.org_id };
  }
  if (!scope || getPause(db, scope)) return false;
  const verdict = judgeRates(ratesFor(db, scope, now.getTime()));
  if (!verdict) return false;
  return autoPause(db, scope, verdict.kind, verdict.reason, now);
}

// ---------------------------------------------------------------------------
// Bursts

function hourKey(t: number): string {
  return new Date(t).toISOString().slice(0, 13);
}

/** Usual outside recipients per active hour over the last 14 days (current hour left out). */
function usualHour(db: DatabaseSync, key: string, now: number): number {
  const since = hourKey(now - 14 * 86_400_000);
  const r = db
    .prepare(
      "SELECT COALESCE(SUM(count), 0) AS total, COUNT(*) AS hours FROM outbound_send_hourly WHERE scope = ? AND hour >= ? AND hour < ?"
    )
    .get(key, since, hourKey(now)) as { total: number | string; hours: number | string };
  const hours = Number(r?.hours || 0);
  return hours > 0 ? Number(r.total) / hours : 0;
}

function burstLimit(db: DatabaseSync, scope: PauseScope, now: number): number {
  let floor = BURST_FLOOR_PERSON;
  if (scope.type === "org") {
    const org = db.prepare("SELECT billing_status FROM organisations WHERE id = ?").get(scope.id) as
      | { billing_status?: string }
      | undefined;
    floor = !org?.billing_status || org.billing_status === "trialing" ? BURST_FLOOR_TRIAL : BURST_FLOOR;
  }
  return Math.max(floor, Math.ceil(usualHour(db, scopeKey(scope), now) * BURST_MULTIPLIER));
}

function sentThisHour(db: DatabaseSync, key: string, now: number): number {
  const r = db.prepare("SELECT count FROM outbound_send_hourly WHERE scope = ? AND hour = ?").get(key, hourKey(now)) as
    | { count: number | string }
    | undefined;
  return Number(r?.count || 0);
}

/** Count outside recipients that were actually handed over for delivery. */
export function recordHourlySend(db: DatabaseSync, userId: string, count: number, now = Date.now()) {
  if (!enabled() || count <= 0) return;
  const scope = scopeForUser(db, userId);
  if (!scope) return;
  ensureTables(db);
  db.prepare(
    `INSERT INTO outbound_send_hourly (scope, hour, count) VALUES (?, ?, ?)
     ON CONFLICT (scope, hour) DO UPDATE SET count = outbound_send_hourly.count + EXCLUDED.count`
  ).run(scopeKey(scope), hourKey(now), count);
}

// ---------------------------------------------------------------------------
// Outgoing spam check

export interface OutboundMessage {
  fromEmail: string;
  fromName?: string;
  to: string[];
  cc?: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
  messageIdHeader?: string;
  rawMessage?: Buffer;
  attachments?: Array<{ filename: string; contentType: string; contentBase64: string }>;
}

const MAX_SCAN_ATTACHMENT_BYTES = 5 * 1024 * 1024;

async function buildRaw(msg: OutboundMessage): Promise<Buffer> {
  if (msg.rawMessage) return msg.rawMessage;
  const atts = msg.attachments || [];
  const total = atts.reduce((n, a) => n + Math.floor((a.contentBase64.length * 3) / 4), 0);
  const composer = new MailComposer({
    from: msg.fromName ? { name: msg.fromName, address: msg.fromEmail } : msg.fromEmail,
    to: msg.to.length ? msg.to : undefined,
    cc: msg.cc?.length ? msg.cc : undefined,
    subject: msg.subject || "(No subject)",
    text: msg.textBody || undefined,
    html: msg.htmlBody || undefined,
    messageId: msg.messageIdHeader,
    attachments:
      total <= MAX_SCAN_ATTACHMENT_BYTES
        ? atts.map((a) => ({ filename: a.filename, contentType: a.contentType, content: Buffer.from(a.contentBase64, "base64") }))
        : [],
  });
  return composer.compile().build();
}

/**
 * Ask rspamd about an outgoing message, as an authenticated sender (so it
 * judges the content, not our own server's IP). Null when rspamd isn't set
 * up or doesn't answer: outgoing mail is never held up by a filter outage.
 */
export async function scanOutbound(msg: OutboundMessage): Promise<{ reject: boolean; score: number; reasons: string[] } | null> {
  const url = process.env.ZINQ_RSPAMD_URL;
  if (!url) return null;
  try {
    const raw = await buildRaw(msg);
    const headers: Record<string, string> = { User: msg.fromEmail, From: msg.fromEmail };
    if (msg.to[0]) headers["Rcpt"] = msg.to[0];
    const res = await fetch(`${url.replace(/\/$/, "")}/checkv2`, {
      method: "POST",
      headers,
      body: new Uint8Array(raw),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      score?: number;
      required_score?: number;
      action?: string;
      symbols?: Record<string, RspamdSymbol>;
    };
    const d = decideFromRspamd(data);
    if (!d) return null;
    return { reject: Boolean(d.reject), score: d.score, reasons: d.reasons };
  } catch (err) {
    console.warn("[sender-protection] outgoing spam check skipped:", err instanceof Error ? err.message : err);
    return null;
  }
}

function spamBlocksLastDay(db: DatabaseSync, key: string, now: number): number {
  const r = db
    .prepare("SELECT COUNT(*) AS n FROM outbound_spam_blocks WHERE scope = ? AND created_at >= ?")
    .get(key, new Date(now - 86_400_000).toISOString()) as { n: number | string };
  return Number(r?.n || 0);
}

export type OutboundVerdict = { ok: true } | { ok: false; detail: string };

/**
 * Run before mail leaves for outside recipients: personal pause, spam check,
 * burst check. On "not ok", nothing should be delivered to them.
 */
export async function checkOutbound(
  db: DatabaseSync,
  userId: string,
  externalRecipients: string[],
  msg: OutboundMessage,
  now = new Date()
): Promise<OutboundVerdict> {
  if (!enabled() || externalRecipients.length === 0) return { ok: true };
  const scope = scopeForUser(db, userId);
  if (!scope) return { ok: true };
  ensureTables(db);

  const existing = getPause(db, scope);
  if (existing) return { ok: false, detail: pauseMessage(existing, scope) };

  const key = scopeKey(scope);
  const t = now.getTime();

  const scan = await scanOutbound(msg);
  if (scan?.reject) {
    db.prepare(
      "INSERT INTO outbound_spam_blocks (id, scope, user_id, score, symbols, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(crypto.randomUUID(), key, userId, scan.score, scan.reasons.join(" ").slice(0, 500), now.toISOString());
    const blocks = spamBlocksLastDay(db, key, t);
    if (blocks >= SPAM_BLOCKS_TO_PAUSE) {
      await autoPause(
        db,
        scope,
        "spam",
        `Our spam filter stopped ${blocks} messages in the last 24 hours because they looked like spam (for example links or wording often used in scams or bulk mail).`,
        now
      );
    }
    return {
      ok: false,
      detail:
        "Our spam filter stopped this message because it looks like spam. Check the links and wording, then try again",
    };
  }

  const limit = burstLimit(db, scope, t);
  const already = sentThisHour(db, key, t);
  if (already + externalRecipients.length > limit) {
    const total = already + externalRecipients.length;
    await autoPause(
      db,
      scope,
      "burst",
      `${scope.type === "org" ? "Your team" : "Your account"} tried to send to ${total} outside recipients within one hour, far more than usual. This is what we see when an account is taken over or used for bulk mail.`,
      now
    );
    const p = getPause(db, scope);
    return { ok: false, detail: p ? pauseMessage(p, scope) : "sending is paused" };
  }
  return { ok: true };
}
