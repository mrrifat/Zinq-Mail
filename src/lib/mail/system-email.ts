import crypto from "node:crypto";
import { companyColours, normalizeHex } from "@/lib/company-colour";
import { localeDir, type Locale } from "../../i18n/locales";
import { getEmailTranslator, resolveEmailLocale } from "./email-i18n";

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
  /** Not needed when only rendering. */
  to?: string;
  subject: string;
  /** Paragraphs of plain text. */
  paragraphs: string[];
  /** A one-time code, shown large after the first paragraph. */
  code?: string;
  /** Label and value rows (device, time, address), shown after the first paragraph. */
  facts?: Array<[string, string]>;
  /** Optional button: label and absolute URL. */
  action?: { label: string; url: string };
  /** Small print under the button. */
  footnote?: string;
  /** Why the reader got this, shown under the card. */
  sentBecause?: string;
  /** Replies go here instead of the no-reply address. */
  replyTo?: string;
  /** Sender name shown in the inbox; "Zinq Mail" when not set. */
  fromName?: string;
  /** Company shown at the top instead of Zinq Mail (Business plan and larger). */
  brand?: { name: string; logoUrl: string };
  /** No Zinq Mail name or tagline anywhere: the brand's name is shown at the top instead (Business plan and larger). */
  hideZinq?: boolean;
  /** The company's colour for the button (Business plan and larger); copper when not set. */
  accent?: string;
  /** Files sent with the email, like a calendar file (.ics) for a booked meeting. */
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }>;
  /** Recipient language for the shared footer and text direction. */
  locale?: Locale;
}

export function renderSystemEmail(mail: SystemEmail): { text: string; html: string } {
  const locale = resolveEmailLocale(mail.locale);
  const t = getEmailTranslator(locale);
  const dirAttr = localeDir(locale) === "rtl" ? ' dir="rtl"' : "";
  const text = [
    ...mail.paragraphs.slice(0, 1),
    ...(mail.code ? [mail.code] : []),
    ...(mail.facts?.length ? [mail.facts.map(([k, v]) => `${k}: ${v}`).join("\n")] : []),
    ...mail.paragraphs.slice(1),
    ...(mail.action ? [`${mail.action.label}: ${mail.action.url}`] : []),
    ...(mail.footnote ? [mail.footnote] : []),
    mail.hideZinq ? mail.brand?.name || "" : "Zinq Mail",
  ].filter(Boolean).join("\n\n");
  const paraHtml = mail.paragraphs.map((p) => `<p style="margin:0 0 14px">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`);
  const codeHtml = mail.code
    ? `<p style="margin:4px 0 18px;font-size:28px;font-weight:600;letter-spacing:6px;color:#11151B">${escapeHtml(mail.code)}</p>`
    : "";
  const factsHtml = mail.facts?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:2px 0 16px;font-size:14px">${mail.facts
        .map(([k, v]) => `<tr><td style="padding:3px 18px 3px 0;color:#5A6370;vertical-align:top">${escapeHtml(k)}</td><td style="padding:3px 0;color:#11151B">${escapeHtml(v)}</td></tr>`)
        .join("")}</table>`
    : "";
  const paras = [paraHtml[0] || "", codeHtml, factsHtml, ...paraHtml.slice(1)].join("");
  const buttonColours = mail.accent && normalizeHex(mail.accent) ? companyColours(normalizeHex(mail.accent)!).light : null;
  const button = mail.action
    ? `<p style="margin:22px 0 8px"><a href="${escapeHtml(mail.action.url)}" style="display:inline-block;background:${buttonColours?.bg || "#C94A1E"};color:${buttonColours?.text || "#ffffff"};text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:999px">${escapeHtml(mail.action.label)}</a></p>`
    : "";
  const foot = mail.footnote
    ? `<p style="margin:16px 0 0;font-size:13px;line-height:1.55;color:#5A6370">${escapeHtml(mail.footnote)}</p>`
    : "";
  // One branded layout for every email Zinq Mail sends itself: logo, a
  // white card on a soft grey page, copper button, quiet footer. Tables and
  // inline styles only, so it looks the same in every mail app.
  const site = webmailUrl();
  // The default line names Zinq Mail, so it is left out when the company hides it.
  const sentBecause = mail.sentBecause || (mail.hideZinq ? "" : t("common.sentBecauseDefault"));
  const tagline = mail.hideZinq ? "" : t("common.tagline");
  const header = mail.brand?.logoUrl
    ? `<img src="${escapeHtml(mail.brand.logoUrl)}" height="32" alt="${escapeHtml(mail.brand.name)}" style="display:block;height:32px;width:auto;max-width:200px;font-size:16px;font-weight:600;color:#11151B">`
    : mail.hideZinq && mail.brand?.name
    ? `<div style="font-size:16px;font-weight:600;letter-spacing:-0.01em;color:#11151B">${escapeHtml(mail.brand.name)}</div>`
    : `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="${escapeHtml(site)}/icon-192.png" width="28" height="28" alt="" style="display:block;border-radius:7px"></td>
<td style="padding-left:9px;font-size:16px;font-weight:600;letter-spacing:-0.01em;color:#11151B">Zinq Mail</td>
</tr></table>`;
  const html = `<div${dirAttr} style="margin:0;padding:24px 12px;background:#F2F4F7;font-family:Inter,-apple-system,'Segoe UI',Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto">
<tr><td style="padding:0 4px 14px">
${header}
</td></tr>
<tr><td style="background:#ffffff;border-radius:18px;padding:26px 26px 22px;font-size:15px;line-height:1.6;color:#11151B">${paras}${button}${foot}</td></tr>
<tr><td style="padding:14px 6px 0;font-size:12px;line-height:1.5;color:#7A828E">${[sentBecause, tagline].filter(Boolean).map(escapeHtml).join("<br>")}</td></tr>
</table></div>`;
  return { text, html };
}

export async function sendSystemEmail(mail: SystemEmail): Promise<boolean> {
  const to = (mail.to || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return false;
  const domain = (process.env.ZINQ_SYSTEM_MAIL_DOMAIN || process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com").trim();
  const { text, html } = renderSystemEmail(mail);
  try {
    const { deliverViaTransport } = await import("./outbound-queue");
    await deliverViaTransport({
      fromEmail: `no-reply@${domain}`,
      fromName: (mail.fromName || "Zinq Mail").replace(/[\r\n"<>]/g, " ").slice(0, 80),
      replyTo: mail.replyTo,
      to: [to],
      cc: [],
      bcc: [],
      recipients: [to],
      subject: mail.subject,
      textBody: text,
      htmlBody: html,
      messageIdHeader: `<${crypto.randomUUID()}@zinq-system>`,
      inReplyTo: "",
      attachments: mail.attachments || [],
    });
    return true;
  } catch (err) {
    console.error("[system-email] not sent:", err instanceof Error ? err.message : err);
    return false;
  }
}
