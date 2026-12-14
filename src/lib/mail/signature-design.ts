/**
 * Designed signatures: the person fills in their details and picks a layout,
 * and the email carries it as real HTML (tables and inline styles, which is
 * what mail apps display reliably). The plain-text version is what shows in
 * the compose window and in text-only mail apps. No server-only imports: the
 * Settings preview and the compose window use this too.
 */

export const SIGNATURE_STYLES = ["plain", "modern", "classic", "compact"] as const;
export type SignatureStyle = (typeof SIGNATURE_STYLES)[number];

export const SIGNATURE_STYLE_LABELS: Record<SignatureStyle, string> = {
  plain: "Plain text",
  modern: "Modern",
  classic: "Classic",
  compact: "One line",
};

export interface SignatureDesign {
  style: SignatureStyle;
  fullName: string;
  role: string;
  company: string;
  phone: string;
  website: string;
  /** #RRGGBB */
  accent: string;
}

export const DEFAULT_SIGNATURE_ACCENT = "#B4481C";

export function emptySignatureDesign(style: SignatureStyle = "modern"): SignatureDesign {
  return { style, fullName: "", role: "", company: "", phone: "", website: "", accent: DEFAULT_SIGNATURE_ACCENT };
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clean = (s: string | undefined, max: number) => (s || "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

function safeAccent(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value || "") ? value : DEFAULT_SIGNATURE_ACCENT;
}

/** A web address people can click, or "" when what was typed is not one. Only http and https are allowed. */
export function signatureWebsiteUrl(value: string): string {
  const raw = clean(value, 200);
  if (!raw || /\s/.test(raw)) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (!url.hostname.includes(".")) return "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

function parts(design: SignatureDesign) {
  const website = signatureWebsiteUrl(design.website);
  return {
    name: clean(design.fullName, 80),
    role: clean(design.role, 80),
    company: clean(design.company, 80),
    phone: clean(design.phone, 40),
    website,
    websiteLabel: website.replace(/^https?:\/\//, ""),
    accent: safeAccent(design.accent),
  };
}

/** The signature as plain text, for the compose window and text-only mail apps. */
export function signatureText(design: SignatureDesign): string {
  const p = parts(design);
  const title = [p.role, p.company].filter(Boolean).join(", ");
  if (design.style === "compact") return [p.name, title, p.phone, p.websiteLabel].filter(Boolean).join(" · ");
  return [p.name, title, p.phone, p.websiteLabel].filter(Boolean).join("\n");
}

const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** The signature as email-safe HTML, or "" for a plain-text signature or one with nothing filled in. */
export function signatureHtml(design: SignatureDesign | undefined | null): string {
  if (!design || design.style === "plain") return "";
  const p = parts(design);
  if (!p.name && !p.role && !p.company && !p.phone && !p.website) return "";
  const title = [p.role, p.company].filter(Boolean).map(esc).join(", ");
  const phone = p.phone
    ? `<a href="tel:${esc(p.phone.replace(/[^\d+]/g, ""))}" style="color:#4b5563;text-decoration:none">${esc(p.phone)}</a>`
    : "";
  const site = p.website
    ? `<a href="${esc(p.website)}" style="color:${p.accent};text-decoration:none">${esc(p.websiteLabel)}</a>`
    : "";

  if (design.style === "compact") {
    const bits = [
      p.name ? `<strong style="color:#111827">${esc(p.name)}</strong>` : "",
      title,
      phone,
      site,
    ].filter(Boolean);
    return `<p style="margin:16px 0 0;${FONT};font-size:13px;line-height:1.5;color:#4b5563">${bits.join(
      ` <span style="color:${p.accent}">&middot;</span> `
    )}</p>`;
  }

  const nameRow = p.name
    ? `<tr><td style="${FONT};font-size:15px;font-weight:600;line-height:1.3;color:#111827">${esc(p.name)}</td></tr>`
    : "";
  const titleRow = title
    ? `<tr><td style="${FONT};font-size:13px;line-height:1.5;color:${design.style === "modern" ? p.accent : "#4b5563"}">${title}</td></tr>`
    : "";
  const contact = [phone, site].filter(Boolean);
  const contactRow = contact.length
    ? `<tr><td style="${FONT};font-size:13px;line-height:1.5;color:#4b5563;padding-top:${design.style === "classic" ? 8 : 4}px">${contact.join(
        design.style === "classic" ? ' <span style="color:#d1d5db">|</span> ' : "<br>"
      )}</td></tr>`
    : "";
  const inner = `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${nameRow}${titleRow}${contactRow}</table>`;

  if (design.style === "modern") {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px"><tr><td style="border-left:3px solid ${p.accent};padding:2px 0 2px 12px">${inner}</td></tr></table>`;
  }
  // classic
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px"><tr><td style="border-top:2px solid ${p.accent};padding-top:10px">${inner}</td></tr></table>`;
}
