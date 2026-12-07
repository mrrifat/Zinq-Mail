import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { allocateImapUid, notifyMailboxChange } from "../mail/imap-store";
import { getUserPreferences } from "../settings/preferences";
import { logSecurityEvent } from "./events";

/**
 * "New sign-in" alerts. When someone signs in from a browser and network the
 * account hasn't used before, we drop a notice in the user's inbox, send a
 * push notification, and email the recovery address if one is set.
 */

export function describeUserAgent(ua: string): string {
  const s = ua || "";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /OPR\/|Opera/.test(s)
      ? "Opera"
      : /Firefox\//.test(s)
        ? "Firefox"
        : /Chrome\//.test(s)
          ? "Chrome"
          : /Safari\//.test(s)
            ? "Safari"
            : "";
  const os = /iPhone|iPad/.test(s)
    ? "iOS"
    : /Android/.test(s)
      ? "Android"
      : /Mac OS X|Macintosh/.test(s)
        ? "macOS"
        : /Windows/.test(s)
          ? "Windows"
          : /Linux/.test(s)
            ? "Linux"
            : "";
  if (browser && os) return `${browser} on ${os}`;
  return browser || os || "an unknown device";
}

/** Network part of an IP: /24 for IPv4, /48 for IPv6, so a changing last octet isn't "new". */
export function networkOf(ip: string): string {
  const v = (ip || "").replace(/^::ffff:/i, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) return v.split(".").slice(0, 3).join(".");
  if (v.includes(":")) return v.toLowerCase().split(":").slice(0, 3).join(":");
  return v;
}

/**
 * True when no earlier session of this user (other than `currentSessionId`)
 * used the same browser on the same network. A user's very first session
 * is never "new".
 */
export function isNewDevice(
  db: DatabaseSync,
  userId: string,
  currentSessionId: string,
  meta: { ip: string; userAgent: string }
): boolean {
  const rows = db
    .prepare("SELECT ip, user_agent FROM sessions WHERE user_id = ? AND id != ? ORDER BY created_at DESC LIMIT 200")
    .all(userId, currentSessionId) as Array<{ ip: string; user_agent: string }>;
  if (rows.length === 0) return false;
  const net = networkOf(meta.ip);
  const device = describeUserAgent(meta.userAgent);
  return !rows.some((r) => networkOf(r.ip || "") === net && describeUserAgent(r.user_agent || "") === device);
}

function fromAddress(): string {
  const domain = (process.env.ZINQ_SYSTEM_MAIL_DOMAIN || process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com").trim();
  return `security-noreply@${domain}`;
}

function formatWhen(d: Date): string {
  return d.toUTCString().replace("GMT", "UTC");
}

export function buildLoginAlert(input: { email: string; ip: string; userAgent: string; when: Date; appUrl: string }) {
  const device = describeUserAgent(input.userAgent);
  const subject = `New sign-in to ${input.email}`;
  const text = [
    `Someone just signed in to your Zinq Mail account ${input.email} from a device we haven't seen before.`,
    "",
    `Device: ${device}`,
    `IP address: ${input.ip || "unknown"}`,
    `Time: ${formatWhen(input.when)}`,
    "",
    "If this was you, you don't need to do anything.",
    "",
    "If it wasn't you, change your password now and sign out the other device in Settings > Security:",
    input.appUrl.replace(/\/+$/, ""),
    "Turning on two-factor authentication stops this happening again.",
    "",
    "Zinq Mail Security",
  ].join("\n");
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#11151B">
<p>Someone just signed in to your Zinq Mail account <b>${esc(input.email)}</b> from a device we haven't seen before.</p>
<table style="border-collapse:collapse;margin:12px 0">
<tr><td style="padding:2px 16px 2px 0;color:#5A6370">Device</td><td>${esc(device)}</td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#5A6370">IP address</td><td>${esc(input.ip || "unknown")}</td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#5A6370">Time</td><td>${esc(formatWhen(input.when))}</td></tr>
</table>
<p>If this was you, you don't need to do anything.</p>
<p><b>If it wasn't you</b>, change your password now and sign out the other device in Settings → Security. Turning on two-factor authentication stops this happening again.</p>
<p style="color:#5A6370">Zinq Mail Security</p></div>`;
  return { subject, text, html, device };
}

/** Puts the alert straight into the user's own inbox (no outside delivery). */
function deliverToInbox(db: DatabaseSync, userId: string, email: string, alert: { subject: string; text: string; html: string }) {
  const id = crypto.randomUUID();
  const uid = allocateImapUid(db, userId, "inbox");
  db.prepare(
    `INSERT INTO messages (
      id, user_id, thread_id, folder, from_email, from_name, to_emails,
      subject, snippet, text_body, html_body, is_read, imap_uid, message_id_header,
      auth_spf, auth_dkim, auth_dmarc
    ) VALUES (?, ?, ?, 'inbox', ?, 'Zinq Mail Security', ?, ?, ?, ?, ?, 0, ?, ?, 'pass', 'pass', 'pass')`
  ).run(
    id,
    userId,
    id,
    fromAddress(),
    JSON.stringify([email]),
    alert.subject,
    alert.text.slice(0, 140),
    alert.text,
    alert.html,
    uid,
    `<${id}@zinq-security>`
  );
  notifyMailboxChange(userId, "inbox");
}

async function deliverToRecoveryEmail(to: string, alert: { subject: string; text: string; html: string }) {
  const { deliverViaTransport } = await import("../mail/outbound-queue");
  const id = crypto.randomUUID();
  await deliverViaTransport({
    fromEmail: fromAddress(),
    fromName: "Zinq Mail Security",
    to: [to],
    cc: [],
    bcc: [],
    recipients: [to],
    subject: alert.subject,
    textBody: alert.text,
    htmlBody: alert.html,
    messageIdHeader: `<${id}@zinq-security>`,
    inReplyTo: "",
    attachments: [],
  });
}

/**
 * Call after a successful sign-in. Never throws: an alert failing must not
 * stop the sign-in.
 */
export async function maybeSendLoginAlert(
  db: DatabaseSync,
  user: { id: string; email: string; org_id: string },
  sessionId: string,
  meta: { ip: string; userAgent: string }
): Promise<boolean> {
  try {
    if (!isNewDevice(db, user.id, sessionId, meta)) return false;
    logSecurityEvent(db, {
      orgId: user.org_id,
      userId: user.id,
      actorEmail: user.email,
      type: "login.new_device",
      ip: meta.ip,
      userAgent: meta.userAgent,
      detail: describeUserAgent(meta.userAgent),
    });
    const prefs = getUserPreferences(db, user.id);
    if (!prefs.loginAlerts) return false;

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://mail.zinqmail.com";
    const alert = buildLoginAlert({ email: user.email, ip: meta.ip, userAgent: meta.userAgent, when: new Date(), appUrl });
    deliverToInbox(db, user.id, user.email, alert);

    try {
      const { sendWebPushToUser } = await import("../push");
      await sendWebPushToUser(user.id, {
        title: "New sign-in to your account",
        body: `${alert.device}, IP ${meta.ip || "unknown"}. Not you? Change your password.`,
        url: "/",
        tag: "login-alert",
      });
    } catch {
      // Push is optional.
    }

    const recovery = (prefs.recoveryEmail || "").trim();
    if (recovery && recovery.toLowerCase() !== user.email.toLowerCase() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recovery)) {
      deliverToRecoveryEmail(recovery, alert).catch((err) =>
        console.warn("[login-alert] recovery email not sent:", err instanceof Error ? err.message : err)
      );
    }
    return true;
  } catch (err) {
    console.error("[login-alert] failed", err);
    return false;
  }
}
