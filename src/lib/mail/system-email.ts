import crypto from "node:crypto";

/**
 * Short service emails from no-reply@ (account deletion, billing notices,
 * pause notices). Same transport as the sign-up code email. Never throws:
 * returns false when the mail couldn't be handed over.
 */

export function escapeHtml(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function webmailUrl(): string {
  return (
    process.env.ZINQ_WEBMAIL_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://app.zinqmail.com"
  ).replace(/\/+$/, "");
}

export interface SystemEmail {
  to: string;
  subject: string;
  /** Paragraphs of plain text. */
  paragraphs: string[];
  /** Optional button: label and absolute URL. */
  action?: { label: string; url: string };
  /** Small print under the button. */
  footnote?: string;
}

export function renderSystemEmail(mail: SystemEmail): { text: string; html: string } {
  const text = [
    ...mail.paragraphs,
    ...(mail.action ? [`${mail.action.label}: ${mail.action.url}`] : []),
    ...(mail.footnote ? [mail.footnote] : []),
    "Zinq Mail",
  ].join("\n\n");
  const paras = mail.paragraphs.map((p) => `<p style="margin:0 0 12px">${escapeHtml(p)}</p>`).join("");
  const button = mail.action
    ? `<p style="margin:16px 0"><a href="${escapeHtml(mail.action.url)}" style="display:inline-block;background:#C94A1E;color:#ffffff;text-decoration:none;font-weight:500;padding:9px 16px;border-radius:6px">${escapeHtml(mail.action.label)}</a></p>`
    : "";
  const foot = mail.footnote
    ? `<p style="margin:12px 0 0;font-size:13px;color:#4B5563">${escapeHtml(mail.footnote)}</p>`
    : "";
  const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#111827;max-width:480px">${paras}${button}${foot}</div>`;
  return { text, html };
}

export async function sendSystemEmail(mail: SystemEmail): Promise<boolean> {
  const to = mail.to.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return false;
  const domain = (process.env.ZINQ_SYSTEM_MAIL_DOMAIN || process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com").trim();
  const { text, html } = renderSystemEmail(mail);
  try {
    const { deliverViaTransport } = await import("./outbound-queue");
    await deliverViaTransport({
      fromEmail: `no-reply@${domain}`,
      fromName: "Zinq Mail",
      to: [to],
      cc: [],
      bcc: [],
      recipients: [to],
      subject: mail.subject,
      textBody: text,
      htmlBody: html,
      messageIdHeader: `<${crypto.randomUUID()}@zinq-system>`,
      inReplyTo: "",
      attachments: [],
    });
    return true;
  } catch (err) {
    console.error("[system-email] not sent:", err instanceof Error ? err.message : err);
    return false;
  }
}
