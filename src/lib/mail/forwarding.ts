import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import { isCloudEdition, isFreeEdition } from "../edition";
import { FREE_ORG_ID } from "../free/constants";
import { getOrgBillingAccess } from "../cloud/billing-access";
import {
  senderOnTrial,
  TRIAL_DAILY_SEND_PER_MAILBOX,
  TRIAL_DAILY_SEND_PER_ORG,
  ZINQ_PLANS,
  type PlanId,
} from "../cloud/plans";
import { getUserPreferences } from "../settings/preferences";
import { getBlobStorage, normalizeDataRegion } from "../storage/blob";
import { deliverBounceNotice } from "./bounce-notice";
import { allocateImapUid, bumpMailboxModseq, notifyMailboxChange } from "./imap-store";
import { poolForPlan } from "./ip-pools";
import {
  classifyDeliveryError,
  computeNextAttemptAt,
  deliverViaTransport,
  formatUtcSqlTimestamp,
  QUEUE_LIFETIME_MS,
  type DeliveryPayload,
} from "./outbound-queue";
import type { ForwardSource } from "./routing";
import { getPauseForUser } from "./sender-protection";
import { isEmailSuppressed } from "./suppression";

/**
 * Forwarding of incoming mail to addresses outside Zinq (a mailbox's
 * forwarding address, and outside members of aliases and groups).
 *
 * The copy goes out from the forwarding address itself ("Maya via sales"
 * <sales@acme.com>) with replies going to the original sender. Sending it
 * under the original sender's address would fail their SPF and DMARC checks,
 * so many mail services would refuse it.
 *
 * Every copy is written to forward_queue before the sending server is told
 * the message was accepted, so a crash or a refused delivery never loses it.
 */

/** Names the addresses a message was already forwarded by, to stop loops. */
const LOOP_HEADER = "X-Zinq-Forwarded-By";
const MAX_FORWARD_HOPS = 5;
/** RFC 5321 6.3: a message that passed this many servers is going in circles. */
const MAX_RECEIVED = 50;

const ready = new WeakSet<DatabaseSync>();
export function ensureForwardTable(db: DatabaseSync) {
  if (ready.has(db)) return;
  db.exec(
    `CREATE TABLE IF NOT EXISTS forward_queue (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      user_id TEXT NOT NULL DEFAULT '',
      via_address TEXT NOT NULL,
      recipient TEXT NOT NULL,
      original_from TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      message_id_header TEXT NOT NULL DEFAULT '',
      raw_key TEXT NOT NULL,
      data_region TEXT NOT NULL DEFAULT '',
      local_message_id TEXT NOT NULL DEFAULT '',
      after_forward TEXT NOT NULL DEFAULT 'keep',
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT NOT NULL DEFAULT '',
      next_attempt_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  );
  db.exec("CREATE INDEX IF NOT EXISTS idx_forward_queue_due ON forward_queue(status, next_attempt_at)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_forward_queue_via ON forward_queue(via_address, created_at)");
  ready.add(db);
}

interface ForwardRow {
  id: string;
  org_id: string;
  user_id: string;
  via_address: string;
  recipient: string;
  original_from: string;
  subject: string;
  message_id_header: string;
  raw_key: string;
  data_region: string;
  local_message_id: string;
  after_forward: string;
  attempts: number;
  created_at: string;
}

// ---------------------------------------------------------------------------
// The forwarded copy

/** Headers that would be wrong or invalid on a copy sent by someone else. */
const DROPPED_HEADERS =
  /^(from|sender|return-path|bcc|resent-[a-z-]+|dkim-signature|domainkey-signature|arc-[a-z-]+|authentication-results|autocrypt|disposition-notification-to|return-receipt-to|x-mailgun-[a-z-]+|x-original-from)$/i;

function splitMessage(raw: Buffer): { headers: string[]; body: Buffer } {
  const text = raw.toString("latin1");
  const m = /\r?\n\r?\n/.exec(text);
  const head = m ? text.slice(0, m.index) : text;
  const headers: string[] = [];
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1] += `\r\n${line}`;
    else if (line) headers.push(line);
  }
  return { headers, body: m ? raw.subarray(m.index + m[0].length) : Buffer.alloc(0) };
}

const headerName = (header: string) => header.slice(0, header.indexOf(":")).trim().toLowerCase();

function encodePhrase(s: string): string {
  const clean = s.replace(/[\r\n\t]+/g, " ").replace(/["\\]/g, "").trim().slice(0, 120);
  if (/^[\x20-\x7e]*$/.test(clean)) return `"${clean}"`;
  // RFC 2047: an encoded word holds at most 75 characters.
  const words: string[] = [];
  let part = "";
  for (const ch of clean) {
    if (Buffer.byteLength(part + ch, "utf8") > 42) {
      words.push(part);
      part = "";
    }
    part += ch;
  }
  words.push(part);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join("\r\n ");
}

export function buildForwardedCopy(
  raw: Buffer,
  input: { via: string; fromEmail: string; fromName: string; messageIdHeader: string }
): Buffer {
  const { headers, body } = splitMessage(raw);
  const kept = headers.filter((h) => h.includes(":") && !DROPPED_HEADERS.test(headerName(h)));
  const has = (name: string) => kept.some((h) => headerName(h) === name);
  const from = input.fromEmail.replace(/[\r\n<>]/g, "");
  const label = `${input.fromName.trim() || from} via ${input.via.split("@")[0]}`;
  const added = [
    `${LOOP_HEADER}: ${input.via}`,
    `From: ${encodePhrase(label)} <${input.via}>`,
    ...(has("reply-to") ? [] : [`Reply-To: <${from}>`]),
    `X-Original-From: ${from}`,
    ...(has("message-id") ? [] : [`Message-ID: ${input.messageIdHeader}`]),
  ];
  return Buffer.concat([Buffer.from(`${[...added, ...kept].join("\r\n")}\r\n\r\n`, "latin1"), body]);
}

/** Why this message must not be forwarded by this address, or "" when it may. */
export function forwardingLoop(raw: Buffer, via: string, envelopeFrom: string): string {
  const { headers } = splitMessage(raw);
  const values = (name: string) =>
    headers.filter((h) => headerName(h) === name).map((h) => h.slice(h.indexOf(":") + 1).trim().toLowerCase());
  const hops = values(LOOP_HEADER.toLowerCase());
  if (hops.includes(via.toLowerCase())) return "already forwarded by this address";
  if (hops.length >= MAX_FORWARD_HOPS || values("received").length >= MAX_RECEIVED) return "forwarded too many times";
  // A delivery failure notice about a forwarded copy would bounce for ever.
  if (!envelopeFrom && (/^multipart\/report\b/.test(values("content-type")[0] || "") || /mailer-daemon@/.test(values("from")[0] || ""))) {
    return "delivery failure notice";
  }
  return "";
}

// ---------------------------------------------------------------------------
// Who may forward, and how much

/** The person told about forwarding problems: the mailbox owner, or the organisation's owner for an alias or group. */
function responsibleUser(db: DatabaseSync, source: ForwardSource): string {
  if (source.userId) return source.userId;
  const owner = db
    .prepare("SELECT id FROM users WHERE org_id = ? AND role = 'owner' AND status = 'active' ORDER BY created_at ASC LIMIT 1")
    .get(source.orgId) as { id: string } | undefined;
  return owner?.id || "";
}

function forwardedToday(db: DatabaseSync, column: "via_address" | "org_id", value: string, now: Date): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM forward_queue WHERE ${column} = ? AND created_at >= ?`)
    .get(value, `${now.toISOString().slice(0, 10)} 00:00:00`) as { n: number | string };
  return Number(row.n);
}

/** Forwarding has its own daily allowance, the size of a mailbox's sending limit, so it never uses up a person's own. */
function overDailyLimit(db: DatabaseSync, source: ForwardSource, userId: string, count: number, now: Date): boolean {
  if (!isCloudEdition() && !isFreeEdition()) return false;
  const org = db.prepare("SELECT plan_id FROM organisations WHERE id = ?").get(source.orgId) as { plan_id?: string } | undefined;
  const plan = ZINQ_PLANS[(org?.plan_id || "business") as PlanId] || ZINQ_PLANS.business;
  let limit = plan.dailySendLimitPerMailbox;
  if (userId && senderOnTrial(db, userId)) {
    limit = Math.min(limit, TRIAL_DAILY_SEND_PER_MAILBOX);
    if (forwardedToday(db, "org_id", source.orgId, now) + count > TRIAL_DAILY_SEND_PER_ORG) return true;
  }
  return forwardedToday(db, "via_address", source.address, now) + count > limit;
}

export type ForwardCheck =
  | { ok: true; recipients: string[]; userId: string }
  /** temporary: the sending server should try again later. */
  | { ok: false; temporary: boolean; reason: string };

/** Whether this address may forward right now, and to which of its outside addresses. */
export function checkForwarding(
  db: DatabaseSync,
  source: ForwardSource,
  destinations: string[],
  now = new Date()
): ForwardCheck {
  ensureForwardTable(db);
  const domainName = source.address.split("@")[1] || "";
  const userId = responsibleUser(db, source);

  if (isCloudEdition() && source.orgId !== "org-default" && source.orgId !== FREE_ORG_ID) {
    const domain = db.prepare("SELECT verified FROM domains WHERE name = ?").get(domainName) as { verified: number } | undefined;
    if (Number(domain?.verified) !== 1) return { ok: false, temporary: true, reason: "domain is not verified" };
  }
  if (!getOrgBillingAccess(db, source.orgId).canSend || (userId && getPauseForUser(db, userId))) {
    return { ok: false, temporary: true, reason: "sending is paused" };
  }

  const recipients = [...new Set(destinations)].filter((d) => !isEmailSuppressed(db, d, domainName));
  for (const stopped of destinations.filter((d) => !recipients.includes(d))) {
    void tellOwner(db, userId, source.address, stopped, {
      // Once a month, not once per email.
      dedupeKey: `forward-stopped:${source.address}:${stopped}:${now.toISOString().slice(0, 7)}`,
      local: "suppressed",
      subject: "",
      now,
    });
  }
  if (!recipients.length) return { ok: false, temporary: false, reason: "forwarding address no longer accepts mail" };
  if (overDailyLimit(db, source, userId, recipients.length, now)) {
    return { ok: false, temporary: true, reason: "daily forwarding limit reached" };
  }
  return { ok: true, recipients, userId };
}

async function tellOwner(
  db: DatabaseSync,
  userId: string,
  via: string,
  recipient: string,
  notice: { dedupeKey: string; subject: string; from?: string; diagnostic?: string; smtpCode?: number; local?: "suppressed" | "expired"; now: Date }
) {
  if (!userId) return;
  try {
    await deliverBounceNotice(db, {
      senderUserId: userId,
      fromEmail: via,
      recipient,
      subject: notice.subject,
      diagnostic: notice.diagnostic,
      smtpCode: notice.smtpCode,
      local: notice.local,
      forwarded: { from: notice.from || "" },
      dedupeKey: notice.dedupeKey,
      now: notice.now,
    });
  } catch (err) {
    console.error("[Zinq Forward] could not store the notice:", err);
  }
}

// ---------------------------------------------------------------------------
// Queue

/** Stores the copies to send. Throws when they can't be stored, so the sending server keeps the message. */
export async function queueForwards(
  db: DatabaseSync,
  input: {
    source: ForwardSource;
    recipients: string[];
    userId: string;
    raw: Buffer;
    fromEmail: string;
    fromName: string;
    subject: string;
    messageIdHeader: string;
    /** The copy kept in the forwarding mailbox, when there is one. */
    localMessageId?: string;
    now?: Date;
  }
): Promise<void> {
  ensureForwardTable(db);
  const via = input.source.address;
  const now = formatUtcSqlTimestamp(input.now || new Date());
  const copy = buildForwardedCopy(input.raw, { ...input, via });
  // The same message delivered twice (a retrying server) is forwarded once.
  const digest = crypto.createHash("sha256").update(via).update("\0").update(input.raw).digest("hex");
  const org = db.prepare("SELECT data_region FROM organisations WHERE id = ?").get(input.source.orgId) as
    | { data_region?: string | null }
    | undefined;
  const region = org?.data_region || "";
  const rawKey = `forward/${digest}.eml`;
  await forwardStorage(region).put(rawKey, copy, "message/rfc822");

  const after = input.source.userId && input.localMessageId ? getUserPreferences(db, input.source.userId).forwardMode : "keep";
  const insert = db.prepare(
    `INSERT OR IGNORE INTO forward_queue (
      id, org_id, user_id, via_address, recipient, original_from, subject, message_id_header,
      raw_key, data_region, local_message_id, after_forward, next_attempt_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const recipient of input.recipients) {
    insert.run(
      `${digest}:${recipient}`,
      input.source.orgId,
      input.userId,
      via,
      recipient,
      input.fromEmail,
      input.subject.slice(0, 500),
      input.messageIdHeader,
      rawKey,
      region,
      input.localMessageId || "",
      after,
      now,
      now,
      now
    );
  }
}

function forwardStorage(region: string) {
  return region ? getBlobStorage(normalizeDataRegion(region)) : getBlobStorage();
}

async function dropRawWhenDone(db: DatabaseSync, row: ForwardRow) {
  const open = db
    .prepare("SELECT 1 AS x FROM forward_queue WHERE raw_key = ? AND status IN ('pending', 'processing') LIMIT 1")
    .get(row.raw_key);
  if (open) return;
  try {
    await forwardStorage(row.data_region).delete(row.raw_key);
  } catch (err) {
    console.warn("[Zinq Forward] could not remove a sent copy:", err);
  }
}

/** "After forwarding" in Settings: move the mailbox's own copy once the forwarded one is on its way. */
export function moveAfterForward(db: DatabaseSync, messageId: string, mode: string) {
  if (!messageId || (mode !== "archive" && mode !== "delete")) return;
  const msg = db.prepare("SELECT user_id FROM messages WHERE id = ? AND folder = 'inbox'").get(messageId) as
    | { user_id: string }
    | undefined;
  if (!msg) return;
  const folder = mode === "archive" ? "archive" : "trash";
  db.prepare("UPDATE messages SET folder = ?, imap_uid = ? WHERE id = ?").run(
    folder,
    allocateImapUid(db, msg.user_id, folder),
    messageId
  );
  bumpMailboxModseq(db, msg.user_id, "inbox");
  notifyMailboxChange(msg.user_id, folder);
}

export async function processForwardQueue(options?: {
  db?: DatabaseSync;
  limit?: number;
  now?: Date;
  deliverFn?: (payload: DeliveryPayload) => Promise<unknown>;
}): Promise<{ sent: number; retried: number; failed: number }> {
  const db = options?.db || getDb();
  ensureForwardTable(db);
  const now = options?.now || new Date();
  const nowStr = formatUtcSqlTimestamp(now);
  const deliver = options?.deliverFn || deliverViaTransport;
  const result = { sent: 0, retried: 0, failed: 0 };

  // Pick up copies left behind by a crash.
  db.prepare("UPDATE forward_queue SET status = 'pending' WHERE status = 'processing' AND updated_at <= ?").run(
    formatUtcSqlTimestamp(new Date(now.getTime() - 10 * 60 * 1000))
  );
  const due = db
    .prepare("SELECT * FROM forward_queue WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at ASC LIMIT ?")
    .all(nowStr, options?.limit ?? 20) as unknown as ForwardRow[];

  for (const row of due) {
    const claimed = db
      .prepare("UPDATE forward_queue SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'pending'")
      .run(nowStr, row.id);
    if (!claimed.changes) continue;

    const finish = (status: string, error = "") =>
      db
        .prepare("UPDATE forward_queue SET status = ?, attempts = ?, last_error = ?, updated_at = ? WHERE id = ?")
        .run(status, row.attempts + 1, error.slice(0, 500), nowStr, row.id);

    try {
      const raw = await forwardStorage(row.data_region).get(row.raw_key);
      if (!raw) throw Object.assign(new Error("The stored copy could not be read"), { code: "ETIMEDOUT" });
      const domain = db
        .prepare("SELECT name, dkim_selector, dkim_private_key FROM domains WHERE name = ?")
        .get(row.via_address.split("@")[1] || "") as
        | { name: string; dkim_selector: string; dkim_private_key: string }
        | undefined;
      const org = db.prepare("SELECT plan_id FROM organisations WHERE id = ?").get(row.org_id) as { plan_id?: string } | undefined;
      await deliver({
        fromEmail: row.via_address,
        fromName: "",
        recipients: [row.recipient],
        to: [],
        cc: [],
        bcc: [],
        subject: row.subject,
        textBody: "",
        htmlBody: "",
        messageIdHeader: row.message_id_header,
        attachments: [],
        rawMime: raw,
        pool: poolForPlan(org?.plan_id),
        dkim: domain?.dkim_private_key
          ? { domainName: domain.name, keySelector: domain.dkim_selector, privateKey: domain.dkim_private_key }
          : undefined,
      });
    } catch (err) {
      const why = classifyDeliveryError(err);
      const ageMs = now.getTime() - Date.parse(`${row.created_at.replace(" ", "T")}Z`);
      if (why.transient && ageMs < QUEUE_LIFETIME_MS) {
        db.prepare(
          "UPDATE forward_queue SET status = 'pending', attempts = ?, last_error = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?"
        ).run(row.attempts + 1, why.message.slice(0, 500), computeNextAttemptAt(row.attempts + 1, now), nowStr, row.id);
        result.retried++;
        continue;
      }
      finish("failed", why.message);
      result.failed++;
      console.warn(`[Zinq Forward] ${row.via_address} -> ${row.recipient} failed: ${why.message}`);
      await tellOwner(db, row.user_id, row.via_address, row.recipient, {
        dedupeKey: `forward-fail:${row.id}`,
        subject: row.subject,
        from: row.original_from,
        diagnostic: why.message,
        smtpCode: why.smtpCode || undefined,
        local: why.transient ? "expired" : undefined,
        now,
      });
      await dropRawWhenDone(db, row);
      continue;
    }

    // The copy is out: nothing below may put it back in the queue.
    finish("sent");
    result.sent++;
    try {
      moveAfterForward(db, row.local_message_id, row.after_forward);
    } catch (err) {
      console.warn("[Zinq Forward] could not move the original:", err);
    }
    await dropRawWhenDone(db, row);
  }
  return result;
}

let running: Promise<unknown> | null = null;
let again = false;

/** Sends waiting copies now, one run at a time. Never throws. */
export function sendForwardsNow(): void {
  if (running) {
    again = true;
    return;
  }
  running = processForwardQueue()
    .catch((err) => console.error("[Zinq Forward] queue run failed:", err))
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        sendForwardsNow();
      }
    });
}

/** The forwarded copy a Mailgun event is about, if it is one. */
export function findForward(db: DatabaseSync, messageId: string, recipient: string) {
  const bare = messageId.replace(/^<|>$/g, "").trim();
  if (!bare) return null;
  ensureForwardTable(db);
  return (
    (db
      .prepare(
        `SELECT user_id, via_address, original_from, subject, created_at FROM forward_queue
         WHERE recipient = ? AND (message_id_header = ? OR message_id_header = ?)
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(recipient, `<${bare}>`, bare) as
      | { user_id: string; via_address: string; original_from: string; subject: string; created_at: string }
      | undefined) || null
  );
}
