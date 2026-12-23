/**
 * Company signature: an admin sets one layout for the whole organisation and
 * Zinq fills in each person's name, job title and phone. Webmail shows it in
 * the compose window; mail sent from mail apps and AI assistants gets it here.
 * Same plans as company branding. State lives in side tables created lazily.
 */
import type { DatabaseSync } from "node:sqlite";
import { canUseCompanyLook, companyEmailLogoUrl, getOrgLook } from "../branding";
import { quoteStart } from "./quote";
import { getSharedInboxSettings } from "./shared-inbox-settings";
import {
  DEFAULT_SIGNATURE_ACCENT,
  SIGNATURE_LAYOUTS,
  signatureHtml,
  signatureText,
  type SignatureDesign,
  type SignatureLayout,
} from "./signature-design";
import { webmailUrl } from "./system-email";

export interface CompanySignatureSettings {
  enabled: boolean;
  layout: SignatureLayout;
  company: string;
  website: string;
  /** Shown for people who have no phone number of their own. */
  phone: string;
  /** #RRGGBB, or "" for the company colour. */
  accent: string;
  showLogo: boolean;
  onReplies: boolean;
}

export const DEFAULT_COMPANY_SIGNATURE: CompanySignatureSettings = {
  enabled: false,
  layout: "modern",
  company: "",
  website: "",
  phone: "",
  accent: "",
  showLogo: true,
  onReplies: true,
};

export interface CompanySignature {
  text: string;
  design: SignatureDesign;
  onReplies: boolean;
}

export interface SignaturePerson {
  id: string;
  name: string;
  email: string;
  jobTitle: string;
  phone: string;
}

const ensuredDbs = new WeakSet<object>();

function ensureTables(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS org_signatures (
      org_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      settings TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS user_signature_details (
      user_id TEXT PRIMARY KEY,
      job_title TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  ensuredDbs.add(db);
}

export function getCompanySignatureSettings(db: DatabaseSync, orgId: string): CompanySignatureSettings {
  ensureTables(db);
  const row = db.prepare("SELECT enabled, settings FROM org_signatures WHERE org_id = ?").get(orgId) as
    | { enabled: number; settings: string }
    | undefined;
  if (!row) return { ...DEFAULT_COMPANY_SIGNATURE };
  let saved: Partial<CompanySignatureSettings> = {};
  try {
    saved = JSON.parse(row.settings || "{}") as Partial<CompanySignatureSettings>;
  } catch {
    saved = {};
  }
  const merged = { ...DEFAULT_COMPANY_SIGNATURE, ...saved, enabled: Number(row.enabled) === 1 };
  if (!SIGNATURE_LAYOUTS.includes(merged.layout)) merged.layout = "modern";
  return merged;
}

export function saveCompanySignatureSettings(db: DatabaseSync, orgId: string, next: CompanySignatureSettings): void {
  ensureTables(db);
  const { enabled, ...rest } = next;
  db.prepare(
    `INSERT INTO org_signatures (org_id, enabled, settings, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT (org_id) DO UPDATE SET
       enabled = EXCLUDED.enabled,
       settings = EXCLUDED.settings,
       updated_at = datetime('now')`
  ).run(orgId, enabled ? 1 : 0, JSON.stringify(rest));
}

export function getSignatureDetails(db: DatabaseSync, userId: string): { jobTitle: string; phone: string } {
  ensureTables(db);
  const row = db.prepare("SELECT job_title, phone FROM user_signature_details WHERE user_id = ?").get(userId) as
    | { job_title: string; phone: string }
    | undefined;
  return { jobTitle: row?.job_title || "", phone: row?.phone || "" };
}

export function saveSignatureDetails(
  db: DatabaseSync,
  userId: string,
  details: { jobTitle: string; phone: string }
): { jobTitle: string; phone: string } {
  ensureTables(db);
  const jobTitle = details.jobTitle.trim().slice(0, 80);
  const phone = details.phone.trim().slice(0, 40);
  db.prepare(
    `INSERT INTO user_signature_details (user_id, job_title, phone, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT (user_id) DO UPDATE SET
       job_title = EXCLUDED.job_title,
       phone = EXCLUDED.phone,
       updated_at = datetime('now')`
  ).run(userId, jobTitle, phone);
  return { jobTitle, phone };
}

export function listSignaturePeople(db: DatabaseSync, orgId: string): SignaturePerson[] {
  ensureTables(db);
  const rows = db
    .prepare(
      `SELECT u.id, u.name, u.email, COALESCE(d.job_title, '') AS job_title, COALESCE(d.phone, '') AS phone
       FROM users u LEFT JOIN user_signature_details d ON d.user_id = u.id
       WHERE u.org_id = ? AND u.status = 'active'
       ORDER BY u.email`
    )
    .all(orgId) as unknown as Array<{ id: string; name: string; email: string; job_title: string; phone: string }>;
  return rows.map((r) => ({ id: r.id, name: r.name, email: r.email, jobTitle: r.job_title, phone: r.phone }));
}

/** The signature one person gets from these settings. */
export function buildCompanySignature(
  settings: CompanySignatureSettings,
  person: { name: string; jobTitle: string; phone: string },
  look: { accent: string; logoUrl: string }
): CompanySignature {
  const design: SignatureDesign = {
    style: settings.layout,
    fullName: person.name,
    role: person.jobTitle,
    company: settings.company,
    phone: person.phone || settings.phone,
    website: settings.website,
    accent: settings.accent || look.accent || DEFAULT_SIGNATURE_ACCENT,
    ...(settings.showLogo && look.logoUrl ? { logoUrl: look.logoUrl } : {}),
  };
  return { text: signatureText(design), design, onReplies: settings.onReplies };
}

/** The signature this person's mail must carry, or null when the company has none switched on. */
export function companySignatureFor(
  db: DatabaseSync,
  user: { id: string; name: string; org_id?: string | null }
): CompanySignature | null {
  const orgId = user.org_id || "";
  if (!orgId) return null;
  const settings = getCompanySignatureSettings(db, orgId);
  if (!settings.enabled || !canUseCompanyLook(db, orgId)) return null;
  const signature = buildCompanySignature(
    settings,
    { name: user.name, ...getSignatureDetails(db, user.id) },
    { accent: getOrgLook(db, orgId).accent, logoUrl: companyEmailLogoUrl(db, orgId, webmailUrl()) }
  );
  return signature.text ? signature : null;
}

/** Where the earlier email starts in plain text from any mail app, or -1. */
function earlierTextStart(text: string): number {
  const first = (patterns: RegExp[]) => {
    const hits = patterns.map((re) => re.exec(text)?.index ?? -1).filter((i) => i !== -1);
    return hits.length ? Math.min(...hits) : -1;
  };
  const block = first([/^-{2,} ?(?:Original|Forwarded) Message ?-{2,}/im, /^_{20,}\s*$/m, /^From: .+\n(?:Sent|Date): /m]);
  const marked = first([/^>/m]);
  // Answers written under or between ">" lines: the whole text is theirs.
  if (marked !== -1 && (block === -1 || marked < block)) {
    const last = text.trimEnd().split("\n").pop() || "";
    if (!last.startsWith(">")) return -1;
  }
  const hits = [quoteStart(text), block, marked].filter((i) => i !== -1);
  return hits.length ? Math.min(...hits) : -1;
}

/** Where the earlier email starts in HTML from Zinq, Gmail, Apple Mail, Outlook, Thunderbird or Yahoo, or -1. */
const EARLIER_HTML =
  /<div\b[^>]*\bclass=["']?[^"'>]*(?:gmail_quote|zinq_quote|zinq_forward|moz-cite-prefix|moz-forward-container|yahoo_quoted)|<div\b[^>]*\bid=["']?(?:divRplyFwdMsg|appendonsend)|<blockquote\b/i;

const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Puts the signature under what the person wrote and above any earlier email. Null when nothing should change. */
export function addCompanySignature(
  signature: CompanySignature,
  mail: { textBody: string; htmlBody: string; isReply: boolean }
): { textBody: string; htmlBody: string } | null {
  const text = mail.textBody || "";
  const html = mail.htmlBody || "";
  const at = earlierTextStart(text);
  const quoted = html.search(EARLIER_HTML);
  if ((mail.isReply || at !== -1 || quoted !== -1) && !signature.onReplies) return null;
  // Text and HTML agree on whether the signature goes above the earlier email or at the end.
  const htmlAt = at === -1 && text.trim() ? -1 : quoted;

  const own = at === -1 ? text : text.slice(0, at);
  const written = squash(own);
  // Already there: every line of it is in what the person wrote.
  if (signature.text.split("\n").every((line) => written.includes(squash(line)))) return null;

  const rest = at === -1 ? "" : text.slice(at);
  const textBody = `${own.trimEnd()}\n\n--\n${signature.text}${rest ? `\n\n${rest}` : ""}`;
  if (!html) return { textBody, htmlBody: "" };
  const block = signatureHtml(signature.design);
  const bodyEnd = html.search(/<\/body\s*>/i);
  const cut = htmlAt !== -1 ? htmlAt : bodyEnd !== -1 ? bodyEnd : html.length;
  return { textBody, htmlBody: `${html.slice(0, cut)}${block}${html.slice(cut)}` };
}

/** The message with the company signature, when the sender's company has one and it is missing. */
export function withCompanySignature(
  db: DatabaseSync,
  user: { id: string; name: string; org_id?: string | null },
  mail: { fromEmail: string; textBody: string; htmlBody: string; isReply: boolean }
): { textBody: string; htmlBody: string; changed: boolean } {
  const same = { textBody: mail.textBody, htmlBody: mail.htmlBody, changed: false };
  const signature = companySignatureFor(db, user);
  if (!signature) return same;
  // A shared inbox with its own signature keeps that one.
  const shared = db
    .prepare("SELECT id FROM aliases WHERE lower(address) = ? AND type = 'shared'")
    .get(mail.fromEmail.toLowerCase()) as { id: string } | undefined;
  if (shared && getSharedInboxSettings(db, shared.id).signature.trim()) return same;
  const next = addCompanySignature(signature, mail);
  return next ? { ...next, changed: true } : same;
}

/** Whether a mail app's message can be rebuilt without breaking it: not signed, encrypted or a calendar message. */
export function canRebuildMessage(raw: Buffer, attachments: Array<{ contentType?: string }>): boolean {
  const source = raw.toString("latin1");
  if (/^content-type:\s*(?:multipart\/(?:signed|encrypted|report)|application\/(?:x-)?pkcs7-mime|text\/calendar)/im.test(source)) return false;
  if (source.includes("-----BEGIN PGP ")) return false;
  return !attachments.some((a) => /^text\/calendar/i.test(a.contentType || ""));
}

/** A picture shown inside the text, which the parsed HTML already contains. */
export function isPictureInText(att: { related?: boolean; contentType?: string } | undefined, html: string): boolean {
  return Boolean(att?.related) && /^image\/(png|jpe?g|gif|webp)$/i.test(att?.contentType || "") && html.includes("data:image/");
}
