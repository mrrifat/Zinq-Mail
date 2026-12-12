import crypto from "node:crypto";
import dns from "node:dns/promises";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import { isFreeEdition } from "../edition";
import { resolveMailgunRoute, type MailgunRoute } from "./mailgun-domains";
import { getBlobStorage } from "../storage/blob";
import { deliverBounceNotice } from "./bounce-notice";

export interface QueuedAttachmentRef {
  filename: string;
  contentType: string;
  size: number;
  storageKey?: string;
  contentBase64?: string;
}

export interface DeliveryPayload {
  fromEmail: string;
  fromName: string;
  recipients: string[];
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
  messageIdHeader: string;
  inReplyTo?: string;
  /** Optional Reply-To (support form: replies go to the person who wrote). */
  replyTo?: string;
  attachments: Array<{
    filename: string;
    content: Buffer;
    contentType: string;
  }>;
  dkim?: {
    domainName: string;
    keySelector: string;
    privateKey: string;
  };
  localAddress?: string;
  pool?: "free" | "paid";
  /** Person-to-person mail: add the sender's Autocrypt key and encrypt when every recipient has a key. */
  pgp?: boolean;
}

export interface OutboundQueueRow {
  id: string;
  sent_message_id: string;
  sender_user_id: string;
  from_email: string;
  from_name: string;
  recipient: string;
  to_emails: string;
  cc_emails: string;
  subject: string;
  text_body: string;
  html_body: string;
  message_id_header: string;
  in_reply_to: string;
  attachments_json: string;
  status: "pending" | "processing" | "sent" | "failed";
  attempts: number;
  max_attempts: number;
  last_error: string;
  last_smtp_code: number;
  next_attempt_at: string;
  created_at: string;
  updated_at: string;
}

const TRANSIENT_NET_CODES = new Set([
  "ETIMEDOUT",
  "ESOCKET",
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

const BACKOFF_SECONDS = [
  60, // 1 min
  300, // 5 min
  900, // 15 min
  1800, // 30 min
  3600, // 1 hour
  7200, // 2 hours
  14400, // 4 hours
  28800, // 8 hours, then every 8 hours
];

/** Keep retrying a temporary failure for up to 5 days (RFC 5321 4.5.4.1). */
export const QUEUE_LIFETIME_MS = 5 * 24 * 60 * 60 * 1000;
/** After 4 hours the sender gets one "delivery delayed" notice. */
export const QUEUE_DELAY_WARNING_MS = 4 * 60 * 60 * 1000;

function sqlTimeMs(s: string): number {
  const t = Date.parse(`${(s || "").replace(" ", "T")}Z`);
  return Number.isFinite(t) ? t : 0;
}

export function formatUtcSqlTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export function computeNextAttemptAt(attempts: number, now = new Date()): string {
  const idx = Math.max(0, Math.min(attempts - 1, BACKOFF_SECONDS.length - 1));
  const delaySec = BACKOFF_SECONDS[idx];
  return formatUtcSqlTimestamp(new Date(now.getTime() + delaySec * 1000));
}

export function classifyDeliveryError(err: unknown): {
  transient: boolean;
  smtpCode: number;
  message: string;
} {
  const e = err as {
    message?: string;
    responseCode?: number;
    statusCode?: number;
    code?: string;
    response?: string;
  };
  const message = e?.message || String(err || "Delivery failed");
  const netCode = typeof e?.code === "string" ? e.code.toUpperCase() : "";

  let smtpCode = 0;
  if (typeof e?.responseCode === "number" && e.responseCode >= 100) {
    smtpCode = e.responseCode;
  } else if (typeof e?.statusCode === "number" && e.statusCode >= 100) {
    smtpCode = e.statusCode;
  } else {
    const mgMatch = message.match(/Mailgun HTTP (\d{3})/);
    if (mgMatch) {
      const httpCode = Number(mgMatch[1]);
      const transient = httpCode === 429 || httpCode >= 500;
      return { transient, smtpCode: httpCode, message };
    }
    const smtpMatch =
      (e?.response || message).match(/\b([45]\d{2})\b/);
    if (smtpMatch) {
      smtpCode = Number(smtpMatch[1]);
    }
  }

  if (smtpCode >= 400 && smtpCode < 500) {
    return { transient: true, smtpCode, message };
  }
  if (smtpCode >= 500 && smtpCode < 600) {
    return { transient: false, smtpCode, message };
  }
  if (TRANSIENT_NET_CODES.has(netCode)) {
    return { transient: true, smtpCode: 0, message };
  }

  // Unknown transport errors (e.g. temporary DNS/socket failure) default to transient
  return { transient: true, smtpCode: 0, message };
}

/**
 * Which Mailgun domain and key to send through for a sender domain, or null
 * to use the SMTP relay / direct MX path. Free edition uses one shared
 * Mailgun domain; otherwise each customer domain sends through its own
 * Mailgun domain once Mailgun has verified it.
 */
export function pickMailgunRoute(senderDomain: string): MailgunRoute | null {
  const freeDomain = process.env.MAILGUN_FREE_DOMAIN?.trim();
  const sendingKey = process.env.MAILGUN_API_KEY?.trim();
  if (isFreeEdition() && freeDomain && sendingKey) {
    return { key: sendingKey, domain: freeDomain };
  }
  return resolveMailgunRoute(senderDomain);
}

export async function deliverViaTransport(
  payload: DeliveryPayload
): Promise<{ method: "relayed" | "mx_sent"; detail?: string }> {
  const senderDomainName = payload.fromEmail.split("@")[1]?.toLowerCase() || "";
  const route = pickMailgunRoute(senderDomainName);
  const relayHost = process.env.SMTP_RELAY_HOST;

  // Easy PGP: Autocrypt header always (when on), encryption only when every
  // recipient of this delivery has a key. Never fall back silently mid-way:
  // if encryption was planned and fails, the error goes back to the caller.
  let extraHeaders: Record<string, string> = {};
  let encryptedRaw: Buffer | null = null;
  if (payload.pgp) {
    const pgpLib = await import("../crypto/pgp-keys");
    const plan = await pgpLib
      .planOutgoingPgp(payload.fromEmail, payload.recipients)
      .catch((err) => {
        console.warn("[Zinq PGP] planning failed, sending normally:", err);
        return {} as Awaited<ReturnType<typeof pgpLib.planOutgoingPgp>>;
      });
    if (plan.autocrypt) extraHeaders = { Autocrypt: plan.autocrypt };
    const alreadyEncrypted =
      /-----BEGIN PGP MESSAGE-----/.test(payload.textBody || "") ||
      payload.attachments.some(
        (a) =>
          a.contentType === "application/pgp-encrypted" ||
          a.content.subarray(0, 64).toString("latin1").includes("-----BEGIN PGP MESSAGE-----")
      );
    if (plan.encryptTo && !alreadyEncrypted) {
      const recSet = new Set(payload.recipients.map((r) => r.toLowerCase()));
      const composer = new MailComposer({
        from: payload.fromName
          ? `"${payload.fromName}" <${payload.fromEmail}>`
          : payload.fromEmail,
        to: payload.to.filter((r) => recSet.has(r.toLowerCase())).length
          ? payload.to.filter((r) => recSet.has(r.toLowerCase()))
          : payload.to.length
            ? payload.to
            : payload.recipients,
        cc: payload.cc.filter((r) => recSet.has(r.toLowerCase())),
        subject: payload.subject || "(No subject)",
        text: payload.textBody,
        html: payload.htmlBody || undefined,
        messageId: payload.messageIdHeader,
        inReplyTo: payload.inReplyTo || undefined,
        replyTo: payload.replyTo || undefined,
        attachments: payload.attachments,
        headers: extraHeaders,
      });
      const plain = await composer.compile().build();
      encryptedRaw = await pgpLib.encryptMimeMessage(plain, {
        encryptTo: plan.encryptTo,
        signingKey: plan.signingKey,
      });
    }
  }

  if (encryptedRaw) {
    return deliverRawMime(payload, encryptedRaw, route, relayHost);
  }

  if (route) {
    const mailgunKey = route.key;
    const mailgunDomain = route.domain;
    const apiBase = (
      process.env.MAILGUN_API_BASE || "https://api.mailgun.net"
    ).replace(/\/+$/, "");
    const form = new FormData();
    form.append(
      "from",
      payload.fromName
        ? `"${payload.fromName}" <${payload.fromEmail}>`
        : payload.fromEmail
    );
    const recSet = new Set(payload.recipients.map((r) => r.toLowerCase()));
    const extTo = payload.to.filter((r) => recSet.has(r.toLowerCase()));
    const extCc = payload.cc.filter((r) => recSet.has(r.toLowerCase()));
    const extBcc = payload.bcc.filter((r) => recSet.has(r.toLowerCase()));
    for (const r of extTo.length ? extTo : payload.recipients) {
      form.append("to", r);
    }
    for (const r of extCc) form.append("cc", r);
    for (const r of extBcc) form.append("bcc", r);
    form.append("subject", payload.subject || "(No subject)");
    if (payload.textBody) form.append("text", payload.textBody);
    if (payload.htmlBody) form.append("html", payload.htmlBody);
    form.append("h:Message-Id", payload.messageIdHeader);
    if (payload.inReplyTo) form.append("h:In-Reply-To", payload.inReplyTo);
    if (payload.replyTo) form.append("h:Reply-To", payload.replyTo);
    if (payload.pool) form.append("o:tag", `pool-${payload.pool}`);
    for (const [k, v] of Object.entries(extraHeaders)) form.append(`h:${k}`, v);
    // Never let Mailgun add open/click tracking to people's mail.
    form.append("o:tracking", "no");

    for (const att of payload.attachments) {
      const bytes = new Uint8Array(att.content);
      form.append(
        "attachment",
        new Blob([bytes], { type: att.contentType || "application/octet-stream" }),
        att.filename
      );
    }

    const authHeader = Buffer.from(`api:${mailgunKey}`).toString("base64");
    const mgRes = await fetch(
      `${apiBase}/v3/${encodeURIComponent(mailgunDomain)}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Basic ${authHeader}` },
        body: form,
      }
    );

    if (!mgRes.ok) {
      const errText = await mgRes.text().catch(() => "Mailgun error");
      throw new Error(`Mailgun HTTP ${mgRes.status}: ${errText.slice(0, 160)}`);
    }

    return { method: "relayed", detail: "Mailgun" };
  }

  if (relayHost) {
    const recSet = new Set(payload.recipients.map((r) => r.toLowerCase()));
    const transporter = nodemailer.createTransport({
      host: relayHost,
      port: Number(process.env.SMTP_RELAY_PORT || 587),
      secure: process.env.SMTP_RELAY_SECURE === "true",
      auth: process.env.SMTP_RELAY_USER
        ? {
            user: process.env.SMTP_RELAY_USER,
            pass: process.env.SMTP_RELAY_PASS || "",
          }
        : undefined,
      dkim: payload.dkim,
      ...(payload.localAddress ? { localAddress: payload.localAddress } : {}),
    });

    await transporter.sendMail({
      from: payload.fromName
        ? `"${payload.fromName}" <${payload.fromEmail}>`
        : payload.fromEmail,
      to: payload.to.filter((r) => recSet.has(r.toLowerCase())),
      cc: payload.cc.filter((r) => recSet.has(r.toLowerCase())),
      bcc: payload.bcc.filter((r) => recSet.has(r.toLowerCase())),
      subject: payload.subject,
      text: payload.textBody,
      html: payload.htmlBody,
      messageId: payload.messageIdHeader,
      inReplyTo: payload.inReplyTo || undefined,
      replyTo: payload.replyTo || undefined,
      attachments: payload.attachments,
      headers: extraHeaders,
    });

    return { method: "relayed" };
  }

  // Direct MX delivery (single recipient per queue item or per-recipient call)
  const recipient = payload.recipients[0];
  const domain = recipient.split("@")[1];
  let mxRecords: Awaited<ReturnType<typeof dns.resolveMx>>;
  try {
    mxRecords = await dns.resolveMx(domain);
  } catch (err) {
    const code = (err as { code?: string }).code || "";
    // The domain doesn't exist or has no mail servers: a permanent failure.
    // Other DNS errors (timeouts, SERVFAIL) stay temporary and are retried.
    if (code === "ENOTFOUND" || code === "ENODATA") {
      const nx = new Error(`5.1.2 Domain ${domain} does not exist or accepts no mail`) as Error & { responseCode?: number };
      nx.responseCode = 550;
      throw nx;
    }
    throw err;
  }
  mxRecords.sort((a, b) => a.priority - b.priority);
  if (!mxRecords.length) {
    const noMxErr = new Error(`No MX records found for ${domain}`) as Error & {
      responseCode?: number;
    };
    noMxErr.responseCode = 550;
    throw noMxErr;
  }

  let lastErr: unknown;
  for (const mx of mxRecords.slice(0, 3)) {
    try {
      const transporter = nodemailer.createTransport({
        host: mx.exchange,
        port: 25,
        secure: false,
        tls: { rejectUnauthorized: false },
        dkim: payload.dkim,
        connectionTimeout: 10000,
      });

      await transporter.sendMail({
        from: payload.fromName
          ? `"${payload.fromName}" <${payload.fromEmail}>`
          : payload.fromEmail,
        to: recipient,
        subject: payload.subject,
        text: payload.textBody,
        html: payload.htmlBody,
        messageId: payload.messageIdHeader,
        inReplyTo: payload.inReplyTo || undefined,
        replyTo: payload.replyTo || undefined,
        attachments: payload.attachments,
        headers: extraHeaders,
      });

      return { method: "mx_sent", detail: `Sent via ${mx.exchange}` };
    } catch (err) {
      lastErr = err;
      const classified = classifyDeliveryError(err);
      if (!classified.transient) {
        throw err;
      }
    }
  }

  throw lastErr;
}

/** Sends a finished MIME message (used for PGP/MIME) through the same routes. */
async function deliverRawMime(
  payload: DeliveryPayload,
  raw: Buffer,
  route: MailgunRoute | null,
  relayHost: string | undefined
): Promise<{ method: "relayed" | "mx_sent"; detail?: string }> {
  if (route) {
    const apiBase = (
      process.env.MAILGUN_API_BASE || "https://api.mailgun.net"
    ).replace(/\/+$/, "");
    const form = new FormData();
    for (const r of payload.recipients) form.append("to", r);
    if (payload.pool) form.append("o:tag", `pool-${payload.pool}`);
    form.append("o:tracking", "no");
    form.append("message", new Blob([new Uint8Array(raw)], { type: "message/rfc822" }), "message.mime");
    const authHeader = Buffer.from(`api:${route.key}`).toString("base64");
    const mgRes = await fetch(
      `${apiBase}/v3/${encodeURIComponent(route.domain)}/messages.mime`,
      { method: "POST", headers: { Authorization: `Basic ${authHeader}` }, body: form }
    );
    if (!mgRes.ok) {
      const errText = await mgRes.text().catch(() => "Mailgun error");
      throw new Error(`Mailgun HTTP ${mgRes.status}: ${errText.slice(0, 160)}`);
    }
    return { method: "relayed", detail: "Mailgun (PGP encrypted)" };
  }

  const envelope = (to: string[]) => ({ from: payload.fromEmail, to });
  if (relayHost) {
    const transporter = nodemailer.createTransport({
      host: relayHost,
      port: Number(process.env.SMTP_RELAY_PORT || 587),
      secure: process.env.SMTP_RELAY_SECURE === "true",
      auth: process.env.SMTP_RELAY_USER
        ? { user: process.env.SMTP_RELAY_USER, pass: process.env.SMTP_RELAY_PASS || "" }
        : undefined,
      dkim: payload.dkim,
      ...(payload.localAddress ? { localAddress: payload.localAddress } : {}),
    });
    await transporter.sendMail({ envelope: envelope(payload.recipients), raw });
    return { method: "relayed", detail: "PGP encrypted" };
  }

  const recipient = payload.recipients[0];
  const domain = recipient.split("@")[1];
  let mxRecords: Awaited<ReturnType<typeof dns.resolveMx>>;
  try {
    mxRecords = await dns.resolveMx(domain);
  } catch (err) {
    const code = (err as { code?: string }).code || "";
    if (code === "ENOTFOUND" || code === "ENODATA") {
      const nx = new Error(`5.1.2 Domain ${domain} does not exist or accepts no mail`) as Error & { responseCode?: number };
      nx.responseCode = 550;
      throw nx;
    }
    throw err;
  }
  mxRecords.sort((a, b) => a.priority - b.priority);
  if (!mxRecords.length) {
    const noMxErr = new Error(`No MX records found for ${domain}`) as Error & {
      responseCode?: number;
    };
    noMxErr.responseCode = 550;
    throw noMxErr;
  }
  let lastErr: unknown;
  for (const mx of mxRecords.slice(0, 3)) {
    try {
      const transporter = nodemailer.createTransport({
        host: mx.exchange,
        port: 25,
        secure: false,
        tls: { rejectUnauthorized: false },
        dkim: payload.dkim,
        connectionTimeout: 10000,
      });
      await transporter.sendMail({ envelope: envelope([recipient]), raw });
      return { method: "mx_sent", detail: `Sent via ${mx.exchange} (PGP encrypted)` };
    } catch (err) {
      lastErr = err;
      if (!classifyDeliveryError(err).transient) throw err;
    }
  }
  throw lastErr;
}

export function enqueueOutboundRetry(
  db: DatabaseSync,
  params: {
    sentMessageId: string;
    senderUserId: string;
    fromEmail: string;
    fromName: string;
    recipient: string;
    toEmails: string[];
    ccEmails: string[];
    subject: string;
    textBody: string;
    htmlBody: string;
    messageIdHeader: string;
    inReplyTo?: string;
    attachments: QueuedAttachmentRef[];
    lastError: string;
    lastSmtpCode: number;
    maxAttempts?: number;
    now?: Date;
  }
): string {
  const id = crypto.randomUUID();
  const now = params.now || new Date();
  const nextAttemptAt = computeNextAttemptAt(1, now);
  // Enough attempts to cover the 5-day lifetime at the 8-hour step.
  const maxAttempts = params.maxAttempts ?? 25;

  db.prepare(
    `INSERT INTO outbound_queue (
      id, sent_message_id, sender_user_id, from_email, from_name,
      recipient, to_emails, cc_emails, subject, text_body, html_body,
      message_id_header, in_reply_to, attachments_json,
      status, attempts, max_attempts, last_error, last_smtp_code,
      next_attempt_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.sentMessageId,
    params.senderUserId,
    params.fromEmail,
    params.fromName,
    params.recipient,
    JSON.stringify(params.toEmails),
    JSON.stringify(params.ccEmails),
    params.subject,
    params.textBody,
    params.htmlBody,
    params.messageIdHeader,
    params.inReplyTo || "",
    JSON.stringify(params.attachments),
    maxAttempts,
    params.lastError.slice(0, 500),
    params.lastSmtpCode,
    nextAttemptAt,
    formatUtcSqlTimestamp(now),
    formatUtcSqlTimestamp(now)
  );

  return id;
}

export async function processOutboundQueue(options?: {
  db?: DatabaseSync;
  limit?: number;
  now?: Date;
  deliverFn?: (payload: DeliveryPayload) => Promise<unknown>;
}): Promise<{ processed: number; sent: number; retried: number; failed: number }> {
  const db = options?.db || getDb();
  const now = options?.now || new Date();
  const nowStr = formatUtcSqlTimestamp(now);
  const limit = options?.limit ?? 20;

  // Recover any rows stuck in 'processing' for > 10 minutes after a crash
  const staleCutoff = formatUtcSqlTimestamp(new Date(now.getTime() - 10 * 60 * 1000));
  db.prepare(
    `UPDATE outbound_queue
     SET status = 'pending', updated_at = ?
     WHERE status = 'processing' AND updated_at <= ?`
  ).run(nowStr, staleCutoff);

  const dueRows = db
    .prepare(
      `SELECT * FROM outbound_queue
       WHERE status = 'pending' AND next_attempt_at <= ?
       ORDER BY next_attempt_at ASC
       LIMIT ?`
    )
    .all(nowStr, limit) as unknown as OutboundQueueRow[];

  if (dueRows.length === 0) {
    return { processed: 0, sent: 0, retried: 0, failed: 0 };
  }

  const blob = getBlobStorage();
  const deliver = options?.deliverFn || deliverViaTransport;

  let sent = 0;
  let retried = 0;
  let failed = 0;

  for (const row of dueRows) {
    const claimed = db
      .prepare(
        `UPDATE outbound_queue SET status = 'processing', updated_at = ?
         WHERE id = ? AND status = 'pending'`
      )
      .run(nowStr, row.id);
    if (!claimed.changes) continue;

    try {
      const senderDomainName = row.from_email.split("@")[1]?.toLowerCase() || "";
      const senderDomain = db
        .prepare(
          "SELECT name, dkim_selector, dkim_private_key FROM domains WHERE name = ?"
        )
        .get(senderDomainName) as
        | { name: string; dkim_selector: string; dkim_private_key: string }
        | undefined;

      const attRefs = JSON.parse(
        row.attachments_json || "[]"
      ) as QueuedAttachmentRef[];
      const attachments: DeliveryPayload["attachments"] = [];
      for (const ref of attRefs) {
        if (ref.storageKey) {
          const buf = await blob.get(ref.storageKey);
          if (buf) {
            attachments.push({
              filename: ref.filename,
              content: buf,
              contentType: ref.contentType,
            });
            continue;
          }
        }
        if (ref.contentBase64) {
          attachments.push({
            filename: ref.filename,
            content: Buffer.from(ref.contentBase64, "base64"),
            contentType: ref.contentType,
          });
        }
      }

      await deliver({
        fromEmail: row.from_email,
        fromName: row.from_name,
        recipients: [row.recipient],
        to: JSON.parse(row.to_emails || "[]"),
        cc: JSON.parse(row.cc_emails || "[]"),
        bcc: [],
        subject: row.subject,
        textBody: row.text_body,
        htmlBody: row.html_body,
        messageIdHeader: row.message_id_header,
        inReplyTo: row.in_reply_to || undefined,
        attachments,
        dkim: senderDomain
          ? {
              domainName: senderDomain.name,
              keySelector: senderDomain.dkim_selector,
              privateKey: senderDomain.dkim_private_key,
            }
          : undefined,
        pgp: true,
      });

      db.prepare(
        `UPDATE outbound_queue SET status = 'sent', updated_at = ? WHERE id = ?`
      ).run(nowStr, row.id);
      sent++;
    } catch (err) {
      const classified = classifyDeliveryError(err);
      const nextAttempts = row.attempts + 1;
      const ageMs = now.getTime() - (sqlTimeMs(row.created_at) || now.getTime());
      const expired = ageMs >= QUEUE_LIFETIME_MS || nextAttempts >= row.max_attempts;

      if (classified.transient && !expired) {
        const nextAt = computeNextAttemptAt(nextAttempts, now);
        db.prepare(
          `UPDATE outbound_queue
           SET status = 'pending', attempts = ?, last_error = ?, last_smtp_code = ?,
               next_attempt_at = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          nextAttempts,
          classified.message.slice(0, 500),
          classified.smtpCode,
          nextAt,
          nowStr,
          row.id
        );
        if (ageMs >= QUEUE_DELAY_WARNING_MS) {
          try {
            await deliverBounceNotice(db, {
              senderUserId: row.sender_user_id,
              fromEmail: row.from_email,
              recipient: row.recipient,
              subject: row.subject,
              originalMessageId: row.message_id_header,
              smtpCode: classified.smtpCode || undefined,
              diagnostic: classified.message,
              attempts: nextAttempts,
              local: "delayed",
              dedupeKey: `queue-delay:${row.id}`,
              now,
            });
          } catch (noticeErr) {
            console.error("[Zinq Queue] Failed to store delay notice:", noticeErr);
          }
        }
        retried++;
      } else {
        db.prepare(
          `UPDATE outbound_queue
           SET status = 'failed', attempts = ?, last_error = ?, last_smtp_code = ?,
               updated_at = ?
           WHERE id = ?`
        ).run(
          nextAttempts,
          classified.message.slice(0, 500),
          classified.smtpCode,
          nowStr,
          row.id
        );
        try {
          await deliverBounceNotice(db, {
            senderUserId: row.sender_user_id,
            fromEmail: row.from_email,
            recipient: row.recipient,
            subject: row.subject,
            originalMessageId: row.message_id_header,
            smtpCode: classified.smtpCode || undefined,
            diagnostic: classified.message,
            attempts: nextAttempts,
            local: classified.transient ? "expired" : undefined,
            dedupeKey: `queue-fail:${row.id}`,
            now,
          });
        } catch (dsnErr) {
          console.error("[Zinq Queue] Failed to store bounce notice:", dsnErr);
        }
        failed++;
      }
    }
  }

  return { processed: sent + retried + failed, sent, retried, failed };
}

const globalForQueue = globalThis as unknown as {
  __zinqQueueTimer?: NodeJS.Timeout;
};

export function startOutboundQueueWorker(intervalMs = 30_000): () => void {
  if (globalForQueue.__zinqQueueTimer) {
    return () => {
      if (globalForQueue.__zinqQueueTimer) {
        clearInterval(globalForQueue.__zinqQueueTimer);
        globalForQueue.__zinqQueueTimer = undefined;
      }
    };
  }

  const timer = setInterval(() => {
    void processOutboundQueue().catch((err) => {
      console.error("[Zinq Queue] Worker tick failed:", err);
    });
  }, intervalMs);
  timer.unref();
  globalForQueue.__zinqQueueTimer = timer;

  return () => {
    clearInterval(timer);
    if (globalForQueue.__zinqQueueTimer === timer) {
      globalForQueue.__zinqQueueTimer = undefined;
    }
  };
}
