import crypto from "node:crypto";
import { companyColours, normalizeHex } from "@/lib/company-colour";
import { localeDir, type Locale } from "../../i18n/locales";
import { isCloudEdition } from "../edition";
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

/** Where people can get help, or "" on a self-hosted install that hasn't set one. */
export function supportEmail(): string {
  return (process.env.ZINQ_SUPPORT_EMAIL || (isCloudEdition() ? "support@zinqmail.com" : "")).trim();
}

export interface SystemEmail {
  /** Not needed when only rendering. */
  to?: string;
  subject: string;
  /** Title inside the email; the subject when not set. */
  heading?: string;
  /** The grey line inboxes show next to the subject; the first paragraphs when not set. */
  preview?: string;
  /** Paragraphs of plain text. */
  paragraphs: string[];
  /** Short list after the paragraphs. */
  bullets?: string[];
  /** Things to do next, each with its own link, shown under the button. */
  steps?: { title: string; items: Array<{ label: string; text: string; url: string }> };
  /** Small rows at the very end of the card, for technical details. */
  details?: { title: string; rows: Array<[string, string]> };
  /** A one-time code, shown large after the first paragraph. */
  code?: string;
  /** Label and value rows (device, time, address), shown after the first paragraph. */
  facts?: Array<[string, string]>;
  /** Optional button: label and absolute URL. */
  action?: { label: string; url: string };
  /** Also show the button's address as text, for links people can't get any other way. */
  showLink?: boolean;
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
  /** No name or logo at the top (delivery notices, which come from the person's own domain). */
  noHeader?: boolean;
  /** Domain to send from when the install has none set. */
  fallbackDomain?: string;
  /** The company's colour for the button (Business plan and larger); copper when not set. */
  accent?: string;
  /** Files sent with the email, like a calendar file (.ics) for a booked meeting. */
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }>;
  /** Recipient language for the shared footer and text direction. */
  locale?: Locale;
}

const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * Dark colours. Mail apps that support it apply them by themselves; our own
 * reader switches them on or off to match the app's theme (EmailBody.tsx),
 * which is why the wrapper has the class "zq-sys".
 */
const DARK_CSS = `@media (prefers-color-scheme: dark){
.zq-sys{background:#17191E !important}
.zq-card{background:#1E2128 !important;border-color:#32363F !important}
.zq-line{border-color:#32363F !important}
.zq-text{color:#E6E8EC !important}
.zq-muted{color:#A3ABB8 !important}
.zq-link{color:#F08A62 !important}
}`;

const br = (v: string) => escapeHtml(v).replace(/\n/g, "<br>");

export function renderSystemEmail(mail: SystemEmail): { text: string; html: string } {
  const locale = resolveEmailLocale(mail.locale);
  const t = getEmailTranslator(locale);
  const dirAttr = localeDir(locale) === "rtl" ? ' dir="rtl"' : "";
  const start = localeDir(locale) === "rtl" ? "right" : "left";
  const end = start === "left" ? "right" : "left";
  const heading = mail.heading || mail.subject;
  // The default line names Zinq Mail, so it is left out when the company hides it.
  const sentBecause = mail.sentBecause || (mail.hideZinq ? "" : t("common.sentBecauseDefault"));
  // No help line when a reply goes to a person (a booking, a DNS request).
  const support = mail.hideZinq || mail.replyTo ? "" : supportEmail();
  const help = support ? t("common.help", { email: support }) : "";

  const text = [
    ...(mail.heading ? [mail.heading] : []),
    ...mail.paragraphs.slice(0, 1),
    ...(mail.code ? [mail.code] : []),
    ...(mail.facts?.length ? [mail.facts.map(([k, v]) => `${k}: ${v}`).join("\n")] : []),
    ...mail.paragraphs.slice(1),
    ...(mail.bullets?.length ? [mail.bullets.map((b) => `- ${b}`).join("\n")] : []),
    ...(mail.action ? [`${mail.action.label}:\n${mail.action.url}`] : []),
    ...(mail.steps?.items.length
      ? [mail.steps.title, ...mail.steps.items.map((i) => `${i.label}\n${i.text}\n${i.url}`)]
      : []),
    ...(mail.footnote ? [mail.footnote] : []),
    ...(mail.details ? [`${mail.details.title}\n${mail.details.rows.map(([k, v]) => `${k}: ${v}`).join("\n")}`] : []),
    ...(mail.noHeader ? [] : ["--", sentBecause, help, mail.hideZinq ? mail.brand?.name || "" : "Zinq Mail"]),
  ].filter(Boolean).join("\n\n");

  const para = (p: string) => `<p class="zq-text" style="margin:0 0 14px;color:#11151B">${br(p)}</p>`;
  const codeHtml = mail.code
    ? `<p class="zq-text" style="margin:6px 0 18px;font-size:30px;line-height:1.3;font-weight:600;letter-spacing:6px;color:#11151B">${escapeHtml(mail.code)}</p>`
    : "";
  const rows = (list: Array<[string, string]>) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;font-size:14px;line-height:1.5">${list
      .map(
        ([k, v]) =>
          `<tr><td class="zq-muted zq-line" style="padding:8px 0;padding-${end}:16px;border-top:1px solid #E5E7EB;color:#5B6475;vertical-align:top;width:32%">${escapeHtml(k)}</td><td class="zq-text zq-line" style="padding:8px 0;border-top:1px solid #E5E7EB;color:#11151B;vertical-align:top;word-break:break-word">${br(v)}</td></tr>`
      )
      .join("")}</table>`;
  const factsHtml = mail.facts?.length ? rows(mail.facts) : "";
  const bulletsHtml = mail.bullets?.length
    ? `<ul class="zq-text" style="margin:0 0 14px;padding-${start}:20px;color:#11151B">${mail.bullets.map((b) => `<li class="zq-text" style="margin:0 0 6px">${escapeHtml(b)}</li>`).join("")}</ul>`
    : "";

  const colours = mail.accent && normalizeHex(mail.accent) ? companyColours(normalizeHex(mail.accent)!).light : null;
  const bg = colours?.bg || "#C94A1E";
  const url = mail.action ? escapeHtml(mail.action.url) : "";
  // The colour sits on the cell too, because Outlook ignores padding on links.
  const button = mail.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 10px"><tr><td bgcolor="${bg}" style="background:${bg};border-radius:999px;mso-padding-alt:12px 22px"><a href="${url}" style="display:inline-block;padding:12px 22px;font-weight:600;font-size:15px;line-height:20px;color:${colours?.text || "#ffffff"};text-decoration:none;border-radius:999px">${escapeHtml(mail.action.label)}</a></td></tr></table>`
    : "";
  const small = "margin:16px 0 0;font-size:13px;line-height:1.55;color:#5B6475";
  const linkHtml =
    mail.action && mail.showLink
      ? `<p class="zq-muted" style="${small};word-break:break-all">${escapeHtml(t("common.linkFallback"))}<br><a class="zq-link" href="${url}" style="color:#B43E16">${url}</a></p>`
      : "";
  const stepsHtml = mail.steps?.items.length
    ? `<p class="zq-text" style="margin:24px 0 8px;font-weight:600;color:#11151B">${escapeHtml(mail.steps.title)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.5">${mail.steps.items
        .map(
          (i) =>
            `<tr><td class="zq-line" style="padding:12px 0;border-top:1px solid #E5E7EB"><a class="zq-link" href="${escapeHtml(i.url)}" style="font-weight:600;color:#B43E16;text-decoration:none">${escapeHtml(i.label)}</a><br><span class="zq-muted" style="color:#5B6475">${escapeHtml(i.text)}</span></td></tr>`
        )
        .join("")}</table>`
    : "";
  const foot = mail.footnote ? `<p class="zq-muted" style="${small}">${br(mail.footnote)}</p>` : "";
  const detailsHtml = mail.details
    ? `<p class="zq-text" style="margin:22px 0 6px;font-size:13px;font-weight:600;color:#11151B">${escapeHtml(mail.details.title)}</p>${rows(mail.details.rows)}`
    : "";

  // One layout for every email Zinq Mail sends itself: logo, a white card with
  // a title, one copper button, a quiet footer. Tables and inline styles, so
  // it looks the same in every mail app.
  const name = (v: string) =>
    `<div class="zq-text" style="font-size:16px;font-weight:600;letter-spacing:-0.01em;color:#11151B">${escapeHtml(v)}</div>`;
  const header = mail.noHeader
    ? ""
    : mail.brand?.logoUrl
    ? `<img src="${escapeHtml(mail.brand.logoUrl)}" height="32" alt="${escapeHtml(mail.brand.name)}" style="display:block;height:32px;width:auto;max-width:200px;font-size:16px;font-weight:600;color:#11151B">`
    : mail.hideZinq && mail.brand?.name
    ? name(mail.brand.name)
    : `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="${escapeHtml(webmailUrl())}/zinq-mark-96.png" width="28" height="28" alt="" style="display:block"></td>
<td style="padding-${start}:9px">${name("Zinq Mail")}</td>
</tr></table>`;
  const helpHtml = help
    ? escapeHtml(help).replace(escapeHtml(support), `<a class="zq-link" href="mailto:${escapeHtml(support)}" style="color:#B43E16">${escapeHtml(support)}</a>`)
    : "";
  const footer = mail.noHeader
    ? ""
    : [escapeHtml(sentBecause), helpHtml, mail.hideZinq ? "" : escapeHtml(t("common.tagline"))].filter(Boolean).join("<br>");
  const preview = (mail.preview || mail.paragraphs.join(" ")).replace(/\s+/g, " ").slice(0, 140);
  const html = `<div class="zq-sys"${dirAttr} style="margin:0;padding:24px 12px;background:#F2F4F7;font-family:${FONT}">
<style>${DARK_CSS}</style>
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preview)}${"&#847; &zwnj; &nbsp; ".repeat(20)}</div>
<!--[if mso]><table role="presentation" width="560" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto">
${header ? `<tr><td style="padding:0 4px 14px">\n${header}\n</td></tr>` : ""}
<tr><td class="zq-card zq-text" style="background:#ffffff;border:1px solid #E5E7EB;border-radius:16px;padding:28px 26px 24px;font-size:15px;line-height:1.6;color:#11151B"><h1 class="zq-text" style="margin:0 0 14px;font-size:21px;line-height:1.35;font-weight:600;letter-spacing:-0.01em;color:#11151B">${escapeHtml(heading)}</h1>${para(mail.paragraphs[0] || "")}${codeHtml}${factsHtml}${mail.paragraphs.slice(1).map(para).join("")}${bulletsHtml}${button}${linkHtml}${stepsHtml}${foot}${detailsHtml}</td></tr>
${footer ? `<tr><td class="zq-muted" style="padding:14px 6px 0;font-size:12px;line-height:1.6;color:#5B6475">${footer}</td></tr>` : ""}
</table>
<!--[if mso]></td></tr></table><![endif]--></div><!--/zq-sys-->`;
  return { text, html };
}

/** The whole page around a rendered email, for mail that leaves Zinq: mail apps read the language and dark mode support from it. */
export function emailDocument(html: string, locale?: Locale): string {
  const lang = resolveEmailLocale(locale);
  return `<!doctype html>
<html lang="${lang}" dir="${localeDir(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>${DARK_CSS}</style></head>
<body style="margin:0;padding:0">${html}</body></html>`;
}

export async function sendSystemEmail(mail: SystemEmail): Promise<boolean> {
  const to = (mail.to || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return false;
  const domain = (process.env.ZINQ_SYSTEM_MAIL_DOMAIN || process.env.ZINQ_DEFAULT_DOMAIN || mail.fallbackDomain || "zinqmail.com").trim();
  const { text, html } = renderSystemEmail(mail);
  try {
    const { deliverViaTransport } = await import("./outbound-queue");
    await deliverViaTransport({
      fromEmail: `no-reply@${domain}`,
      fromName: (mail.fromName || "Zinq Mail").replace(/[\r\n"<>]/g, " ").slice(0, 80),
      // "no-reply" is only the address it comes from: an answer still reaches people.
      replyTo: mail.replyTo || (mail.hideZinq ? undefined : supportEmail() || undefined),
      to: [to],
      cc: [],
      bcc: [],
      recipients: [to],
      subject: mail.subject,
      textBody: text,
      htmlBody: emailDocument(html, mail.locale),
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
